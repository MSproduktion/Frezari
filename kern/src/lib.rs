// Frezari Rechenkern (Rust → WebAssembly). Läuft auf Linux, Windows und Mac gleich (eine .wasm-Datei für alle).
// Enthält die rechenintensivsten Schleifen aus src/core: Werkzeug gegen Dreiecksnetz (MeshQuery in finish.js).
// Die JavaScript-Fassung bleibt als Rückfall und als Vergleich in den Tests; beide rechnen dieselbe Formel.
#![allow(static_mut_refs)]

use std::alloc::{alloc, dealloc, Layout};

mod adaptive;
use std::rc::Rc;

// ---------------------------------------------------------------------------
// Speicher für die Übergabe aus JavaScript
#[no_mangle]
pub extern "C" fn mem_alloc(n: usize) -> *mut u8 {
    unsafe { alloc(Layout::from_size_align(n.max(8), 8).unwrap()) }
}
#[no_mangle]
pub extern "C" fn mem_free(p: *mut u8, n: usize) {
    unsafe { dealloc(p, Layout::from_size_align(n.max(8), 8).unwrap()) }
}

// ---------------------------------------------------------------------------
// Werkzeugprofil p(r): Höhe der Schneide über der Spitze im Abstand r von der Achse (wie toolProfile in tools.js)
#[derive(Clone, Copy)]
struct Prof {
    kind: u32, // 0 flach, 1 Kugel, 2 Torus, 3 Kegel, 4 Kegel mit Kugelspitze
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    flute: f64,
    shift: f64, // Aufmaß seitlich: p(r) = 0 bis shift, danach Profil um shift versetzt
    clamp: f64, // p(min(r, clamp))
}

impl Prof {
    #[inline(always)]
    fn base(&self, r: f64) -> f64 {
        match self.kind {
            1 => {
                let rr = self.a;
                if r >= rr { rr } else { rr - (rr * rr - r * r).sqrt() }
            }
            2 => {
                let (rf, rc) = (self.a, self.b);
                if r <= rf { 0.0 } else {
                    let u = (r - rf).min(rc);
                    rc - (rc * rc - u * u).max(0.0).sqrt()
                }
            }
            3 => {
                let (tip, tana) = (self.a, self.b);
                if r <= tip { 0.0 } else { (r - tip) / tana }
            }
            4 => {
                let (rb, rt, ht, tanb) = (self.a, self.b, self.c, self.d);
                if r <= rt { rb - (rb * rb - r * r).max(0.0).sqrt() } else { ht + (r - rt) / tanb }
            }
            _ => 0.0,
        }
    }
    #[inline(always)]
    fn p(&self, r: f64) -> f64 {
        let r = if r < self.clamp { r } else { self.clamp };
        if r <= self.shift { return 0.0; }
        let v = self.base(r - self.shift);
        if v < self.flute { v } else { self.flute }
    }
}

const NEG: f64 = -1e9;
const GR: f64 = 0.6180339887498949; // (√5 − 1) / 2

#[inline(always)]
fn hyp(a: f64, b: f64) -> f64 { (a * a + b * b).sqrt() }
#[inline(always)]
fn fmax(a: f64, b: f64) -> f64 { if a > b { a } else { b } }
#[inline(always)]
fn fmin(a: f64, b: f64) -> f64 { if a < b { a } else { b } }

// ---------------------------------------------------------------------------
// Werkzeug gegen Dreiecksnetz (Drop-Cutter), Eimer-Raster in der Draufsicht, je Eimer nach höchstem Punkt sortiert
struct Mq {
    t: Rc<Vec<f64>>,
    zmax: Vec<f64>,
    bx: Vec<f64>,
    pl: Vec<f64>,
    ds: Vec<f64>,
    r: f64,
    flat: bool,
    prof: Prof,
    b: f64,
    bx0: f64,
    by0: f64,
    nbx: i64,
    nby: i64,
    start: Vec<u32>,
    idx: Vec<u32>,
    mark: Vec<u32>,
    stamp: u32,
}

impl Mq {
    fn new(t: Rc<Vec<f64>>, prof: Prof, r: f64, flat: bool) -> Mq {
        let nt = t.len() / 9;
        let mut zmax = vec![0.0; nt];
        let mut bx = vec![0.0; nt * 4];
        let mut pl = vec![0.0; nt * 4];
        let mut ds = vec![0.0; nt];
        let (mut xmin, mut ymin, mut xmax, mut ymax) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for k in 0..nt {
            let o = k * 9;
            let (ax, ay, az, bxx, by, bz, cx, cy, cz) = (t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4], t[o + 5], t[o + 6], t[o + 7], t[o + 8]);
            zmax[k] = fmax(fmax(az, bz), cz);
            let x0 = fmin(fmin(ax, bxx), cx);
            let x1 = fmax(fmax(ax, bxx), cx);
            let y0 = fmin(fmin(ay, by), cy);
            let y1 = fmax(fmax(ay, by), cy);
            bx[k * 4] = x0; bx[k * 4 + 1] = y0; bx[k * 4 + 2] = x1; bx[k * 4 + 3] = y1;
            if x0 < xmin { xmin = x0; }
            if x1 > xmax { xmax = x1; }
            if y0 < ymin { ymin = y0; }
            if y1 > ymax { ymax = y1; }
            let (ux, uy, uz, vx, vy, vz) = (bxx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az);
            let (nx, ny, nz) = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
            let nl = (nx * nx + ny * ny + nz * nz).sqrt();
            if nl > 0.0 && nz.abs() > 1e-9 * nl {
                let a = -nx / nz;
                let b = -ny / nz;
                pl[k * 4] = a; pl[k * 4 + 1] = b; pl[k * 4 + 2] = az - a * ax - b * ay; pl[k * 4 + 3] = 1.0;
                let g = hyp(a, b);
                if flat { ds[k] = if g > 1e-12 { r } else { 0.0 }; }
                else if g > 1e-12 {
                    let (mut lo, mut hi) = (0.0, r);
                    for _ in 0..40 {
                        let m1 = hi - GR * (hi - lo);
                        let m2 = lo + GR * (hi - lo);
                        if g * m1 - prof.p(m1) < g * m2 - prof.p(m2) { lo = m1; } else { hi = m2; }
                    }
                    ds[k] = (lo + hi) / 2.0;
                }
            }
        }
        if nt == 0 { xmin = 0.0; ymin = 0.0; xmax = 1.0; ymax = 1.0; }
        let bsz = fmax(0.5, r);
        let bx0 = xmin - bsz;
        let by0 = ymin - bsz;
        let nbx = 1i64.max(((xmax - xmin) / bsz).ceil() as i64 + 3);
        let nby = 1i64.max(((ymax - ymin) / bsz).ceil() as i64 + 3);
        let nb = (nbx * nby) as usize;
        let mut cnt = vec![0u32; nb + 1];
        let cells = |k: usize, f: &mut dyn FnMut(usize)| {
            let o = k * 4;
            let i0 = ((bx[o] - bx0) / bsz).floor() as i64;
            let i1 = ((bx[o + 2] - bx0) / bsz).floor() as i64;
            let j0 = ((bx[o + 1] - by0) / bsz).floor() as i64;
            let j1 = ((bx[o + 3] - by0) / bsz).floor() as i64;
            for j in j0..=j1 { for i in i0..=i1 { f((j * nbx + i) as usize); } }
        };
        for k in 0..nt { cells(k, &mut |q| cnt[q + 1] += 1); }
        for q in 0..nb { cnt[q + 1] += cnt[q]; }
        let mut idx = vec![0u32; cnt[nb] as usize];
        let mut fill: Vec<u32> = cnt[..nb].to_vec();
        for k in 0..nt { cells(k, &mut |q| { idx[fill[q] as usize] = k as u32; fill[q] += 1; }); }
        for q in 0..nb {
            let s = &mut idx[cnt[q] as usize..cnt[q + 1] as usize];
            if s.len() > 1 { s.sort_by(|u, v| zmax[*v as usize].partial_cmp(&zmax[*u as usize]).unwrap_or(std::cmp::Ordering::Equal)); }
        }
        Mq { t, zmax, bx, pl, ds, r, flat, prof, b: bsz, bx0, by0, nbx, nby, start: cnt, idx, mark: vec![0; nt], stamp: 0 }
    }

    #[inline(always)]
    fn inside(&self, k: usize, x: f64, y: f64) -> bool {
        let t = &self.t;
        let o = k * 9;
        let (ax, ay, bx, by, cx, cy) = (t[o], t[o + 1], t[o + 3], t[o + 4], t[o + 6], t[o + 7]);
        let d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if d.abs() < 1e-18 { return false; }
        let l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
        let l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
        l1 >= -1e-12 && l2 >= -1e-12 && 1.0 - l1 - l2 >= -1e-12
    }

    // höchste Werkzeugspitze über Dreieck k (NEG: Dreieck nicht unter dem Werkzeug)
    fn tri(&self, k: usize, x: f64, y: f64, best: f64) -> f64 {
        let r = self.r;
        let r2 = r * r;
        let o4 = k * 4;
        let b = &self.bx;
        let dx = fmax(0.0, fmax(b[o4] - x, x - b[o4 + 2]));
        let dy = fmax(0.0, fmax(b[o4 + 1] - y, y - b[o4 + 3]));
        if dx * dx + dy * dy > r2 { return NEG; }
        let pr = &self.prof;
        let t = &self.t;
        let o = k * 9;
        let mut m = NEG;
        let pl = &self.pl;
        if pl[o4 + 3] != 0.0 {
            let (a, bb, c) = (pl[o4], pl[o4 + 1], pl[o4 + 2]);
            let g = hyp(a, bb);
            let zc = a * x + bb * y + c;
            if g < 1e-12 { if self.inside(k, x, y) { m = zc; } } else {
                let (ux, uy, d1) = (a / g, bb / g, self.ds[k]);
                if self.inside(k, x + ux * d1, y + uy * d1) { m = fmax(m, zc + g * d1 - pr.p(d1)); }
                if d1 < r - 1e-12 && self.inside(k, x + ux * r, y + uy * r) { m = fmax(m, zc + g * r - pr.p(r)); }
            }
        }
        for e in 0..3 {
            let i = o + 3 * e;
            let j = o + 3 * ((e + 1) % 3);
            let (px, py, pz, qx, qy, qz) = (t[i], t[i + 1], t[i + 2], t[j], t[j + 1], t[j + 2]);
            if fmax(pz, qz) <= fmax(m, best) { continue; }
            let (ex, ey, fx, fy) = (qx - px, qy - py, px - x, py - y);
            let a = ex * ex + ey * ey;
            if a < 1e-18 {
                let d = hyp(fx, fy);
                if d <= r { m = fmax(m, fmax(pz, qz) - pr.p(d)); }
                continue;
            }
            let bq = 2.0 * (ex * fx + ey * fy);
            let cq = fx * fx + fy * fy - r2;
            let disc = bq * bq - 4.0 * a * cq;
            if disc < 0.0 { continue; }
            let sq = disc.sqrt();
            let t0 = fmax(0.0, (-bq - sq) / (2.0 * a));
            let t1 = fmin(1.0, (-bq + sq) / (2.0 * a));
            if t0 > t1 { continue; }
            let ez = qz - pz;
            if self.flat { m = fmax(m, pz + ez * if ez > 0.0 { t1 } else { t0 }); continue; }
            {
                let mut tc = -(ex * fx + ey * fy) / a;
                tc = if tc < t0 { t0 } else if tc > t1 { t1 } else { tc };
                if fmax(pz + ez * t0, pz + ez * t1) - pr.p(hyp(fx + ex * tc, fy + ey * tc)) <= fmax(m, best) { continue; }
            }
            let f = |s: f64| pz + ez * s - pr.p(hyp(fx + ex * s, fy + ey * s));
            let (mut lo, mut hi) = (t0, t1);
            let mut kk = 0;
            while kk < 32 && hi - lo > 1e-9 {
                let m1 = hi - GR * (hi - lo);
                let m2 = lo + GR * (hi - lo);
                if f(m1) < f(m2) { lo = m1; } else { hi = m2; }
                kk += 1;
            }
            m = fmax(m, fmax(f((lo + hi) / 2.0), fmax(f(t0), f(t1))));
        }
        m
    }

    #[inline(always)]
    fn next_stamp(&mut self) -> u32 {
        self.stamp += 1;
        if self.stamp > 4_000_000_000 { self.mark.iter_mut().for_each(|v| *v = 0); self.stamp = 1; }
        self.stamp
    }

    #[inline(always)]
    fn range(&self, x: f64, y: f64) -> (i64, i64, i64, i64) {
        let (r, b) = (self.r, self.b);
        let i0 = 0i64.max(((x - r - self.bx0) / b).floor() as i64);
        let i1 = (self.nbx - 1).min(((x + r - self.bx0) / b).floor() as i64);
        let j0 = 0i64.max(((y - r - self.by0) / b).floor() as i64);
        let j1 = (self.nby - 1).min(((y + r - self.by0) / b).floor() as i64);
        (i0, i1, j0, j1)
    }

    fn drop_at(&mut self, x: f64, y: f64, limit: f64) -> f64 {
        let mut best = NEG;
        let st = self.next_stamp();
        let (i0, i1, j0, j1) = self.range(x, y);
        for j in j0..=j1 {
            for i in i0..=i1 {
                let q = (j * self.nbx + i) as usize;
                for s in self.start[q] as usize..self.start[q + 1] as usize {
                    let k = self.idx[s] as usize;
                    if self.zmax[k] <= best { break; }
                    if self.mark[k] == st { continue; }
                    self.mark[k] = st;
                    let v = self.tri(k, x, y, best);
                    if v > best { best = v; if best > limit { return best; } }
                }
            }
        }
        best
    }

    fn hits(&mut self, x: f64, y: f64, z: f64) -> bool {
        let thr = z + 2e-4;
        let r = self.r;
        let st = self.next_stamp();
        let (i0, i1, j0, j1) = self.range(x, y);
        for j in j0..=j1 {
            for i in i0..=i1 {
                let q = (j * self.nbx + i) as usize;
                for s in self.start[q] as usize..self.start[q + 1] as usize {
                    let k = self.idx[s] as usize;
                    if self.zmax[k] <= thr { break; }
                    if self.mark[k] == st { continue; }
                    self.mark[k] = st;
                    let o4 = k * 4;
                    let b = &self.bx;
                    let dx = fmax(0.0, fmax(b[o4] - x, x - b[o4 + 2]));
                    let dy = fmax(0.0, fmax(b[o4 + 1] - y, y - b[o4 + 3]));
                    let d = hyp(dx, dy);
                    if d > r || (!self.flat && self.zmax[k] - self.prof.p(d) <= thr) { continue; }
                    if self.tri(k, x, y, thr) > thr { return true; }
                }
            }
        }
        false
    }
}

static mut MQS: Vec<Option<Box<Mq>>> = Vec::new();
static mut MESHES: Vec<Option<Rc<Vec<f64>>>> = Vec::new();

fn put<T>(v: &mut Vec<Option<T>>, e: T) -> u32 {
    if let Some(i) = v.iter().position(|x| x.is_none()) { v[i] = Some(e); return i as u32; }
    v.push(Some(e));
    (v.len() - 1) as u32
}

// Dreiecksnetz einmal ablegen (mehrere Werkzeuge teilen es): pos = n Zahlen (x, y, z je Ecke, 9 je Dreieck)
#[no_mangle]
pub extern "C" fn mesh_new(pos: *const f64, n: usize) -> u32 {
    let p = unsafe { std::slice::from_raw_parts(pos, n) };
    let nt = n / 9;
    unsafe { put(&mut MESHES, Rc::new(p[..nt * 9].to_vec())) }
}
#[no_mangle]
pub extern "C" fn mesh_free(h: u32) { unsafe { if (h as usize) < MESHES.len() { MESHES[h as usize] = None; } } }

#[inline(always)]
fn mq(h: u32) -> &'static mut Mq { unsafe { MQS[h as usize].as_mut().unwrap() } }

#[no_mangle]
pub extern "C" fn mq_new(mesh: u32, kind: u32, a: f64, b: f64, c: f64, d: f64, flute: f64, shift: f64, clamp: f64, r: f64, flat: u32) -> u32 {
    let t = unsafe { MESHES[mesh as usize].as_ref().unwrap().clone() };
    let prof = Prof { kind, a, b, c, d, flute, shift, clamp };
    unsafe { put(&mut MQS, Box::new(Mq::new(t, prof, r, flat != 0))) }
}
#[no_mangle]
pub extern "C" fn mq_free(h: u32) { unsafe { if (h as usize) < MQS.len() { MQS[h as usize] = None; } } }
#[no_mangle]
pub extern "C" fn mq_hits(h: u32, x: f64, y: f64, z: f64) -> u32 { mq(h).hits(x, y, z) as u32 }
#[no_mangle]
pub extern "C" fn mq_drop(h: u32, x: f64, y: f64, limit: f64) -> f64 { mq(h).drop_at(x, y, limit) }
#[no_mangle]
pub extern "C" fn mq_p(h: u32, r: f64) -> f64 { mq(h).prof.p(r) }

// ---------------------------------------------------------------------------
// Rohteil-Abtrag auf dem Höhenraster (StockSim in stocksim.js): viele Strecken auf einmal. JavaScript kopiert den
// betroffenen Ausschnitt des Rohteils hinein und danach wieder heraus; Ereignisse (Eilgang im Material, Schaft)
// kommen in derselben Reihenfolge zurück wie in der JavaScript-Fassung.
struct Sim {
    s: Vec<f32>,
    nx: i64,
    ny: i64,
    x0: f64,
    y0: f64,
    h: f64,
    rc: f64,
    flat: bool,
    lut: Vec<f32>,
    nlut: i32,
    flute: f64,
    tol: f64,
    step: f64,
    ev: Vec<f64>,
    dirty: [f64; 4],
    seg: usize,
    eng: f64, // Zellen mit Eingriff (> 0,02 mm) der letzten Kapsel, −1: keine Kapsel
    prev: [f64; 5], // vorige waagerechte Kapsel (Zellkoordinaten ax, ay, bx, by, z); z = NaN: keine
}

// Schnitt der Kapsel (Strecke a–b, Radius r, Zellkoordinaten) mit der Zeile yc: [lo, hi] (lo > hi: leer)
#[inline(always)]
fn row_span(ax: f64, ay: f64, bx: f64, by: f64, r: f64, yc: f64) -> (f64, f64) {
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    let r2 = r * r;
    for (px, py) in [(ax, ay), (bx, by)] {
        let dy = yc - py;
        let w2 = r2 - dy * dy;
        if w2 >= 0.0 { let w = w2.sqrt(); if px - w < lo { lo = px - w; } if px + w > hi { hi = px + w; } }
    }
    let (vx, vy) = (bx - ax, by - ay);
    let l = (vx * vx + vy * vy).sqrt();
    if l > 1e-9 {
        let (ux, uy) = (vx / l, vy / l);
        let cx = [ax - uy * r, bx - uy * r, bx + uy * r, ax + uy * r];
        let cy = [ay + ux * r, by + ux * r, by - ux * r, ay - ux * r];
        for e in 0..4 {
            let (pxa, pya, pxb, pyb) = (cx[e], cy[e], cx[(e + 1) & 3], cy[(e + 1) & 3]);
            if (pya - yc) * (pyb - yc) <= 0.0 && pya != pyb {
                let xx = pxa + (yc - pya) / (pyb - pya) * (pxb - pxa);
                if xx < lo { lo = xx; }
                if xx > hi { hi = xx; }
            }
        }
    }
    (lo, hi)
}

static mut SIM: Option<Sim> = None;

#[inline(always)]
fn sim() -> &'static mut Sim { unsafe { SIM.as_mut().unwrap() } }

impl Sim {
    #[inline(always)]
    fn mark(&mut self, i0: i64, j0: i64, i1: i64, j1: i64) {
        let b = &mut self.dirty;
        if b[2] < 0.0 { *b = [i0 as f64, j0 as f64, i1 as f64, j1 as f64]; return; }
        if (i0 as f64) < b[0] { b[0] = i0 as f64; }
        if (j0 as f64) < b[1] { b[1] = j0 as f64; }
        if (i1 as f64) > b[2] { b[2] = i1 as f64; }
        if (j1 as f64) > b[3] { b[3] = j1 as f64; }
    }
    #[inline(always)]
    fn event(&mut self, typ: f64, x: f64, y: f64, z: f64, d: f64) { let s = self.seg as f64; self.ev.extend_from_slice(&[s, typ, x, y, z, d]); }
    #[inline(always)]
    fn lut_at(&self, d: f64) -> f64 {
        let q = (d / self.rc * self.nlut as f64) as i32;
        self.lut[if q < self.nlut { q.max(0) } else { self.nlut } as usize] as f64
    }

    fn stamp(&mut self, x: f64, y: f64, z: f64, kind: u32) -> f64 {
        self.prev[4] = f64::NAN;
        let (h, nx) = (self.h, self.nx);
        let gx = (x - self.x0) / h;
        let gy = (y - self.y0) / h;
        let rc = self.rc;
        let r2 = rc * rc;
        let mut j0 = (gy - rc - 0.5).ceil() as i64;
        let mut j1 = (gy + rc - 0.5).floor() as i64;
        if j0 < 0 { j0 = 0; }
        if j1 > self.ny - 1 { j1 = self.ny - 1; }
        let (mut removed, mut coll, mut shank) = (0.0f64, 0.0f64, 0.0f64);
        let (flute, tol, flat) = (self.flute, self.tol, self.flat);
        // Eilgang im Material: Zellen im äußersten Ring (¾ Zelle) zählen nicht (wie stocksim.js)
        let rapid = kind == 0;
        let rin = (rc - 0.75).max(0.5);
        let in2 = rin * rin;
        let (mut mi0, mut mi1) = (1_000_000_000i64, -1i64);
        for j in j0..=j1 {
            let dy = j as f64 + 0.5 - gy;
            let w2 = r2 - dy * dy;
            if w2 < 0.0 { continue; }
            let w = w2.sqrt();
            let mut i0 = (gx - w - 0.5).ceil() as i64;
            let mut i1 = (gx + w - 0.5).floor() as i64;
            if i0 < 0 { i0 = 0; }
            if i1 > nx - 1 { i1 = nx - 1; }
            if i0 < mi0 { mi0 = i0; }
            if i1 > mi1 { mi1 = i1; }
            let o = (j * nx) as usize;
            for i in i0..=i1 {
                let mut zt = z;
                if !flat { let dx = i as f64 + 0.5 - gx; zt = z + self.lut_at((dx * dx + dy * dy).sqrt()); }
                let k = o + i as usize;
                let s = self.s[k] as f64;
                if s > zt {
                    let d = s - zt;
                    removed += d;
                    let dx = i as f64 + 0.5 - gx;
                    let inner = dx * dx + dy * dy <= in2;
                    if d > coll && (!rapid || inner) { coll = d; }
                    if s - z > flute + tol && s - z - flute > shank && inner { shank = s - z - flute; }
                    self.s[k] = zt as f32;
                }
            }
        }
        if mi1 >= 0 { self.mark(mi0, j0, mi1, j1); }
        if kind == 0 && coll > tol { self.event(0.0, x, y, z, coll); }
        if shank > 0.05 { self.event(1.0, x, y, z, shank); }
        removed * h * h
    }

    fn capsule(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, kind: u32) -> f64 {
        let (h, nx) = (self.h, self.nx);
        let ax = (x0 - self.x0) / h;
        let ay = (y0 - self.y0) / h;
        let bx = (x1 - self.x0) / h;
        let by = (y1 - self.y0) / h;
        let rc = self.rc;
        let r2 = rc * rc;
        let (vx, vy) = (bx - ax, by - ay);
        let l2 = vx * vx + vy * vy;
        if l2 < 1e-12 { return self.stamp(x0, y0, z, kind); }
        let mut j0 = (fmin(ay, by) - rc - 0.5).ceil() as i64;
        let mut j1 = (fmax(ay, by) + rc - 0.5).floor() as i64;
        if j0 < 0 { j0 = 0; }
        if j1 > self.ny - 1 { j1 = self.ny - 1; }
        let l = l2.sqrt();
        let (ux, uy) = (vx / l, vy / l);
        let cx = [ax - uy * rc, bx - uy * rc, bx + uy * rc, ax + uy * rc];
        let cy = [ay + ux * rc, by + ux * rc, by - ux * rc, ay - ux * rc];
        let (mut removed, mut coll, mut shank, mut eng) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
        let (flute, tol, flat) = (self.flute, self.tol, self.flat);
        let skip = flat && self.prev[4] == z;
        let rapid = kind == 0;
        let rin = (rc - 0.75).max(0.5);
        let in2 = rin * rin;
        let (mut mi0, mut mi1) = (1_000_000_000i64, -1i64);
        for j in j0..=j1 {
            let yc = j as f64 + 0.5;
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
            for (px, py) in [(ax, ay), (bx, by)] {
                let dy = yc - py;
                let w2 = r2 - dy * dy;
                if w2 >= 0.0 { let w = w2.sqrt(); if px - w < lo { lo = px - w; } if px + w > hi { hi = px + w; } }
            }
            for e in 0..4 {
                let (pxa, pya, pxb, pyb) = (cx[e], cy[e], cx[(e + 1) & 3], cy[(e + 1) & 3]);
                if (pya - yc) * (pyb - yc) <= 0.0 && pya != pyb {
                    let xx = pxa + (yc - pya) / (pyb - pya) * (pxb - pxa);
                    if xx < lo { lo = xx; }
                    if xx > hi { hi = xx; }
                }
            }
            if lo > hi { continue; }
            let mut i0 = (lo - 0.5).ceil() as i64;
            let mut i1 = (hi - 0.5).floor() as i64;
            if i0 < 0 { i0 = 0; }
            if i1 > nx - 1 { i1 = nx - 1; }
            if i0 > i1 { continue; }
            if i0 < mi0 { mi0 = i0; }
            if i1 > mi1 { mi1 = i1; }
            let o = (j * nx) as usize;
            // Schaftfräser, vorige Strecke waagerecht auf derselben Höhe: Zellen sicher in deren Kapsel stehen schon auf z
            let (mut s0, mut s1) = (1i64, 0i64);
            if skip {
                let (a, b) = row_span(self.prev[0], self.prev[1], self.prev[2], self.prev[3], rc - 0.01, yc);
                if a <= b { s0 = (a - 0.5).ceil() as i64; s1 = (b - 0.5).floor() as i64; }
            }
            for i in i0..=i1 {
                if i >= s0 && i <= s1 { continue; }
                let mut zt = z;
                if !flat {
                    let px = i as f64 + 0.5 - ax;
                    let py = yc - ay;
                    let mut t = (px * vx + py * vy) / l2;
                    t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
                    let dx = px - t * vx;
                    let dy = py - t * vy;
                    let d = (dx * dx + dy * dy).sqrt();
                    if d > rc { continue; }
                    zt = z + self.lut_at(d);
                }
                let k = o + i as usize;
                let s = self.s[k] as f64;
                if s > zt {
                    let dd = s - zt;
                    removed += dd;
                    let sh = s - z > flute + tol && s - z - flute > shank;
                    if (dd > coll && rapid) || sh {
                        let px = i as f64 + 0.5 - ax;
                        let py = yc - ay;
                        let mut t = (px * vx + py * vy) / l2;
                        t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
                        let ex = px - t * vx;
                        let ey = py - t * vy;
                        if ex * ex + ey * ey <= in2 { if dd > coll { coll = dd; } if sh { shank = s - z - flute; } }
                    } else if dd > coll { coll = dd; }
                    if dd > 0.02 { eng += 1.0; }
                    self.s[k] = zt as f32;
                }
            }
        }
        if mi1 >= 0 { self.mark(mi0, j0, mi1, j1); }
        self.eng = eng;
        self.prev = [ax, ay, bx, by, z];
        if kind == 0 && coll > tol { self.event(0.0, (x0 + x1) / 2.0, (y0 + y1) / 2.0, z, coll); }
        if shank > 0.05 { self.event(1.0, x1, y1, z, shank); }
        removed * h * h
    }

    fn segment(&mut self, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, kind: u32) -> f64 {
        let dz = z1 - z0;
        let l = hyp(x1 - x0, y1 - y0);
        if dz.abs() < 1e-6 { return self.capsule(x0, y0, x1, y1, z1, kind); }
        if l < self.h * 0.5 { return self.stamp(if dz < 0.0 { x1 } else { x0 }, if dz < 0.0 { y1 } else { y0 }, fmin(z0, z1), kind); }
        let n = 1i64.max((l / self.step).ceil() as i64);
        let mut r = 0.0;
        for s in 1..=n {
            let t = s as f64 / n as f64;
            r += self.stamp(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + dz * t, kind);
        }
        r
    }
}

// Einstellungen für die nächsten Strecken; liefert den Zeiger auf die Profiltabelle (nlut + 2 Werte, f32)
#[no_mangle]
pub extern "C" fn sim_cfg(nx: u32, ny: u32, x0: f64, y0: f64, h: f64, rc: f64, flat: u32, flute: f64, tol: f64, step: f64, nlut: u32) -> *mut f32 {
    unsafe {
        if SIM.is_none() { SIM = Some(Sim { s: Vec::new(), nx: 0, ny: 0, x0: 0.0, y0: 0.0, h: 1.0, rc: 1.0, flat: true, lut: Vec::new(), nlut: 0, flute: 0.0, tol: 0.0, step: 1.0, ev: Vec::new(), dirty: [0.0, 0.0, -1.0, 0.0], seg: 0, eng: -1.0, prev: [0.0, 0.0, 0.0, 0.0, f64::NAN] }); }
    }
    let m = sim();
    let n = (nx as usize) * (ny as usize);
    if m.s.len() < n { m.s.resize(n, 0.0); }
    m.nx = nx as i64; m.ny = ny as i64; m.x0 = x0; m.y0 = y0; m.h = h; m.rc = rc; m.flat = flat != 0;
    m.flute = flute; m.tol = tol; m.step = step; m.nlut = nlut as i32;
    if m.lut.len() < nlut as usize + 2 { m.lut.resize(nlut as usize + 2, 0.0); }
    m.lut.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn sim_s() -> *mut f32 { sim().s.as_mut_ptr() }
#[no_mangle]
pub extern "C" fn sim_ev() -> *const f64 { sim().ev.as_ptr() }
#[no_mangle]
pub extern "C" fn sim_dirty() -> *const f64 { sim().dirty.as_ptr() }

// count Strecken [x0, y0, z0, x1, y1, z1, Art] → out: Abtrag je Strecke (mm³), eng (wenn nicht 0): Eingriffszellen der
// Kapsel je Strecke (−1: keine); Rückgabe: Anzahl Ereignisse
#[no_mangle]
pub extern "C" fn sim_run(seg: *const f64, count: usize, out: *mut f64, eng: *mut f64) -> u32 {
    let sg = unsafe { std::slice::from_raw_parts(seg, count * 7) };
    let o = unsafe { std::slice::from_raw_parts_mut(out, count) };
    let mut en = if eng.is_null() { None } else { Some(unsafe { std::slice::from_raw_parts_mut(eng, count) }) };
    let m = sim();
    m.ev.clear();
    m.dirty = [0.0, 0.0, -1.0, 0.0];
    m.prev[4] = f64::NAN;
    for q in 0..count {
        let b = q * 7;
        m.seg = q;
        m.eng = -1.0;
        o[q] = m.segment(sg[b], sg[b + 1], sg[b + 2], sg[b + 3], sg[b + 4], sg[b + 5], sg[b + 6] as u32);
        if let Some(e) = en.as_mut() { e[q] = m.eng; }
    }
    (m.ev.len() / 6) as u32
}

// ---------------------------------------------------------------------------
// Werkzeug-Höhenkarte für gewölbte Fräser (computeCL in clmap.js): je Zelle das Maximum von H(Versatz) − p(Abstand)
// über die nach Profilhöhe sortierten Versätze; Abbruch, sobald die Scheiben-Obergrenze nichts Höheres mehr erlaubt.
// hp: Höhenraster mit Rand pad (Breite pw), upper: Scheiben-Maximum, oidx/op: Versatz (Index) und Profilhöhe.
#[no_mangle]
pub extern "C" fn cl_map(hp: *const f32, nhp: usize, upper: *const f32, out: *mut f32, nx: usize, ny: usize, pw: usize, pad: usize, oidx: *const i32, op: *const f32, no: usize) {
    let hp = unsafe { std::slice::from_raw_parts(hp, nhp) };
    let up = unsafe { std::slice::from_raw_parts(upper, nx * ny) };
    let out = unsafe { std::slice::from_raw_parts_mut(out, nx * ny) };
    let oi = unsafe { std::slice::from_raw_parts(oidx, no) };
    let opv = unsafe { std::slice::from_raw_parts(op, no) };
    for j in 0..ny {
        for i in 0..nx {
            let k = j * nx + i;
            let ub = up[k] as f64;
            if ub <= NEG / 2.0 { out[k] = NEG as f32; continue; }
            let base = ((j + pad) * pw + i + pad) as i64;
            let mut best = NEG;
            for q in 0..no {
                let pq = opv[q] as f64;
                if ub - pq <= best { break; }
                let v = hp[(base + oi[q] as i64) as usize] as f64 - pq;
                if v > best { best = v; }
            }
            out[k] = best as f32;
        }
    }
}

// ---------------------------------------------------------------------------
// Rasterbausteine (wie edt / diskMax in grid.js, gleiche Zahlentypen: Speicher f32, Rechnung f64)

const EDT_INF: f64 = 1e20;
// eindimensionale Abstandstransformation (Felzenszwalb/Huttenlocher) einer Zeile/Spalte
fn dt1(f: &[f64], n: usize, d: &mut [f64], v: &mut [usize], z: &mut [f64]) {
    let mut k: isize = -1;
    for q in 0..n {
        if f[q] >= EDT_INF { continue; }
        if k < 0 { k = 0; v[0] = q; z[0] = f64::NEG_INFINITY; z[1] = f64::INFINITY; continue; }
        let mut s;
        loop {
            let p = v[k as usize];
            s = ((f[q] + (q * q) as f64) - (f[p] + (p * p) as f64)) / (2.0 * q as f64 - 2.0 * p as f64);
            if s <= z[k as usize] && k > 0 { k -= 1; } else { break; }
        }
        let ku = k as usize;
        if s <= z[ku] { v[ku] = q; z[ku] = f64::NEG_INFINITY; z[ku + 1] = f64::INFINITY; }
        else { let kn = ku + 1; v[kn] = q; z[kn] = s; z[kn + 1] = f64::INFINITY; k += 1; }
    }
    if k < 0 { for q in 0..n { d[q] = EDT_INF; } return; }
    let mut k = 0usize;
    for q in 0..n {
        while z[k + 1] < q as f64 { k += 1; }
        let p = v[k];
        let dq = q as f64 - p as f64;
        d[q] = dq * dq + f[p];
    }
}
fn edt_impl(mask: &[u8], nx: usize, ny: usize, out: &mut [f32]) {
    let nmax = nx.max(ny);
    let mut tmp = vec![0f64; nmax];
    let mut d = vec![0f64; nmax];
    let mut z = vec![0f64; nmax + 1];
    let mut v = vec![0usize; nmax];
    for k in 0..nx * ny { out[k] = if mask[k] != 0 { 0.0 } else { EDT_INF as f32 }; }
    for i in 0..nx {
        for j in 0..ny { tmp[j] = out[j * nx + i] as f64; }
        dt1(&tmp, ny, &mut d, &mut v, &mut z);
        for j in 0..ny { out[j * nx + i] = d[j] as f32; }
    }
    for j in 0..ny {
        let o = j * nx;
        for i in 0..nx { tmp[i] = out[o + i] as f64; }
        dt1(&tmp, nx, &mut d, &mut v, &mut z);
        for i in 0..nx { out[o + i] = d[i] as f32; }
    }
}
// Quadrierter Abstand (Zellen) jeder Zelle zur nächsten Zelle mit mask != 0
#[no_mangle]
pub extern "C" fn edt(mask: *const u8, nx: usize, ny: usize, out: *mut f32) {
    let n = nx * ny;
    let m = unsafe { std::slice::from_raw_parts(mask, n) };
    let o = unsafe { std::slice::from_raw_parts_mut(out, n) };
    edt_impl(m, nx, ny, o);
}

const NEG_F32: f32 = -1e9;
// gleitendes Maximum je Zeile, Fensterhalbbreite w (van Herk / Gil-Werman)
fn row_max(src: &[f32], nx: usize, ny: usize, w: usize, dst: &mut [f32], g: &mut [f32], hh: &mut [f32]) {
    if w == 0 { dst.copy_from_slice(src); return; }
    let l = 2 * w + 1;
    let m = nx + 2 * w;
    for j in 0..ny {
        let o = j * nx;
        for q in 0..m {
            let x = q as isize - w as isize;
            let val = if x >= 0 && (x as usize) < nx { src[o + x as usize] } else { NEG_F32 };
            g[q] = if q % l == 0 { val } else if val > g[q - 1] { val } else { g[q - 1] };
        }
        for q in (0..m).rev() {
            let x = q as isize - w as isize;
            let val = if x >= 0 && (x as usize) < nx { src[o + x as usize] } else { NEG_F32 };
            hh[q] = if q == m - 1 || (q + 1) % l == 0 { val } else if val > hh[q + 1] { val } else { hh[q + 1] };
        }
        for i in 0..nx {
            let a = hh[i];
            let b = g[i + 2 * w];
            dst[o + i] = if a > b { a } else { b };
        }
    }
}
// Maximum über eine Kreisscheibe (Radius r in Zellen), zerlegt in Zeilenfenster
#[no_mangle]
pub extern "C" fn disk_max(src: *const f32, nx: usize, ny: usize, r: f64, out: *mut f32) {
    let n = nx * ny;
    let s = unsafe { std::slice::from_raw_parts(src, n) };
    let o = unsafe { std::slice::from_raw_parts_mut(out, n) };
    for v in o.iter_mut() { *v = NEG_F32; }
    let rr = r.floor().max(0.0) as usize;
    let mut tmp = vec![0f32; n];
    let mut g = vec![0f32; nx + 4 * rr + 4];
    let mut hh = vec![0f32; nx + 4 * rr + 4];
    for dy in 0..=rr {
        let w = ((r * r - (dy * dy) as f64).max(0.0).sqrt() + 1e-9).floor() as usize;
        row_max(s, nx, ny, w, &mut tmp, &mut g, &mut hh);
        let shifts: [isize; 2] = [dy as isize, -(dy as isize)];
        let cnt = if dy == 0 { 1 } else { 2 };
        for &sh in shifts.iter().take(cnt) {
            for j in 0..ny {
                let js = j as isize + sh;
                if js < 0 || js >= ny as isize { continue; }
                let oo = j * nx;
                let os = js as usize * nx;
                let (dst, srow) = (&mut o[oo..oo + nx], &tmp[os..os + nx]);
                for i in 0..nx { let v = srow[i]; if v > dst[i] { dst[i] = v; } }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Adaptives Ausräumen einer Ebene (adaptive.rs). Eingabe: zulässige Mitten A und Material M (je nx*ny Bytes),
// Werte prm = [nx, ny, R, load, maxLoadFactor, climb, maxStayDown, liftCost, helixR, helixRMin, allowPlunge, slot,
// startX, startY (NaN = keiner)]. Ergebnis als Zahlenfolge (adaptive_out_ptr / adaptive_out_len):
// Kopf [passes, remaining, initial, k, Re, ds, T, Tmax, Eintauch-Warnungen, follow, nobest, over, slot, air, tiny, Anzahl],
// dann je Abschnitt: Schnitt [1, slot, n, Punkte…], Verbindung [2, unten, n, Punkte…], Helix [3, cx, cy, r, dir],
// Eintauchen [4, x, y]
static mut AD_OUT: Vec<f64> = Vec::new();
#[no_mangle]
pub extern "C" fn adaptive_run(a: *const u8, m: *const u8, prm: *const f64) {
    let pr = unsafe { std::slice::from_raw_parts(prm, 14) };
    let (nx, ny) = (pr[0] as usize, pr[1] as usize);
    let n = nx * ny;
    let a = unsafe { std::slice::from_raw_parts(a, n) };
    let m = unsafe { std::slice::from_raw_parts(m, n) };
    let p = adaptive::Params {
        nx, ny, r: pr[2], load: pr[3], max_load_factor: pr[4], climb: pr[5] != 0.0, max_stay_down: pr[6], lift_cost: pr[7],
        helix_r: pr[8], helix_r_min: pr[9], allow_plunge: pr[10] != 0.0, slot: pr[11] != 0.0,
        start: if pr[12].is_nan() || pr[13].is_nan() { None } else { Some((pr[12], pr[13])) },
    };
    let o = adaptive::adaptive_clear(&p, a, m);
    let mut v: Vec<f64> = vec![o.passes as f64, o.remaining as f64, o.initial as f64, o.k as f64, o.re, o.ds, o.t, o.tmax, o.plunge_warn as f64,
        o.why.follow as f64, o.why.nobest as f64, o.why.over as f64, o.why.slot as f64, o.why.air as f64, o.why.tiny as f64, o.segs.len() as f64];
    for s in &o.segs {
        match s {
            adaptive::Seg::Cut { pts, slot } => { v.push(1.0); v.push(if *slot { 1.0 } else { 0.0 }); v.push(pts.len() as f64); v.extend_from_slice(pts); }
            adaptive::Seg::Link { stay, pts } => { v.push(2.0); v.push(if *stay { 1.0 } else { 0.0 }); v.push(pts.len() as f64); v.extend_from_slice(pts); }
            adaptive::Seg::Helix { cx, cy, r, dir } => { v.extend_from_slice(&[3.0, *cx, *cy, *r, *dir]); }
            adaptive::Seg::Plunge { x, y } => { v.extend_from_slice(&[4.0, *x, *y]); }
        }
    }
    unsafe { AD_OUT = v; }
}
#[no_mangle]
pub extern "C" fn adaptive_out_ptr() -> *const f64 { unsafe { AD_OUT.as_ptr() } }
#[no_mangle]
pub extern "C" fn adaptive_out_len() -> usize { unsafe { AD_OUT.len() } }
#[no_mangle]
pub extern "C" fn adaptive_out_free() { unsafe { AD_OUT = Vec::new(); } }
