// Adaptives Ausräumen einer Z-Ebene (2D) mit konstanter Werkzeugumschlingung – dieselbe Rechnung wie adaptiveClear in
// src/core/adaptive.js (dort steht das Verfahren ausführlich beschrieben). Gleiche Formeln, Schwellen und Reihenfolge,
// damit beide Fassungen dieselben Bahnen liefern; schneller, und die Wegsuche (A*) legt ihre Felder nicht bei jedem
// Aufruf neu an (Generationszähler statt Füllen).

use crate::edt_impl;

const TWO_PI: f64 = std::f64::consts::PI * 2.0;
const PI: f64 = std::f64::consts::PI;
const INF: f64 = f64::INFINITY;

// Math.hypot wie in V8 (skaliert, Kahan-Summe) – damit Abstände bitgleich zur JavaScript-Fassung sind
#[inline]
pub fn js_hypot(a: f64, b: f64) -> f64 {
    let (x, y) = (a.abs(), b.abs());
    if x == INF || y == INF { return INF; }
    if x.is_nan() || y.is_nan() { return f64::NAN; }
    let max = if x > y { x } else { y };
    if max == 0.0 { return 0.0; }
    let mut sum = 0.0f64;
    let mut comp = 0.0f64;
    for v in [x, y] {
        let n = v / max;
        let summand = n * n - comp;
        let pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
    }
    sum.sqrt() * max
}
// Materialzellen in einem Zeilenstück zählen (vektorisierbar)
#[inline(always)]
fn count_run(row: &[u8]) -> i64 { row.iter().fold(0u32, |a, &v| a + v as u32) as i64 }
#[inline]
fn clamp(v: f64, a: f64, b: f64) -> f64 { if v < a { a } else if v > b { b } else { v } }

// Binärer Heap wie MinHeap in adaptive.js (gleiche Reihenfolge bei gleichen Prioritäten)
struct MinHeap { k: Vec<u32>, p: Vec<f64> }
impl MinHeap {
    fn new() -> Self { MinHeap { k: Vec::new(), p: Vec::new() } }
    fn clear(&mut self) { self.k.clear(); self.p.clear(); }
    fn len(&self) -> usize { self.k.len() }
    fn push(&mut self, key: u32, pr: f64) {
        let mut i = self.k.len();
        self.k.push(key); self.p.push(pr);
        while i > 0 {
            let par = (i - 1) >> 1;
            if self.p[par] <= pr { break; }
            self.k[i] = self.k[par]; self.p[i] = self.p[par]; i = par;
        }
        self.k[i] = key; self.p[i] = pr;
    }
    fn pop(&mut self) -> u32 {
        let top = self.k[0];
        let lk = self.k.pop().unwrap();
        let lp = self.p.pop().unwrap();
        let n = self.k.len();
        if n > 0 {
            let mut i = 0usize;
            loop {
                let mut c = 2 * i + 1;
                if c >= n { break; }
                if c + 1 < n && self.p[c + 1] < self.p[c] { c += 1; }
                if self.p[c] >= lp { break; }
                self.k[i] = self.k[c]; self.p[i] = self.p[c]; i = c;
            }
            self.k[i] = lk; self.p[i] = lp;
        }
        top
    }
}

pub struct Params {
    pub nx: usize, pub ny: usize, pub r: f64, pub load: f64, pub max_load_factor: f64, pub climb: bool,
    pub max_stay_down: f64, pub lift_cost: f64, pub helix_r: f64, pub helix_r_min: f64, pub allow_plunge: bool,
    pub slot: bool, pub start: Option<(f64, f64)>,
}

pub enum Seg {
    Cut { pts: Vec<f64>, slot: bool },
    Link { stay: bool, pts: Vec<f64> },
    Helix { cx: f64, cy: f64, r: f64, dir: f64 },
    Plunge { x: f64, y: f64 },
}

#[derive(Default)]
pub struct Why { pub follow: u32, pub nobest: u32, pub over: u32, pub slot: u32, pub air: u32, pub tiny: u32 }

pub struct Out {
    pub segs: Vec<Seg>, pub plunge_warn: u32, pub k: usize, pub passes: u32, pub why: Why,
    pub re: f64, pub ds: f64, pub t: f64, pub tmax: f64, pub remaining: i64, pub initial: i64,
}

struct StepRes { ang: f64, qx: f64, qy: f64, a: f64, contact: bool }
struct PassRes { pts: Vec<f64>, removed: f64, bb: [f64; 4] }

struct St<'a> {
    nx: usize, ny: usize, a: &'a [u8], k: usize, kf: f64, nxe: usize, nye: usize, re: f64, r2: f64, ds: f64,
    t: f64, tmax: f64, min_area: f64, side: f64, max_air: f64,
    me: Vec<u8>, remaining: i64,
    kc: usize, kcf: f64, ncx: usize, ncy: usize, mc: Vec<u8>, ac: Vec<u8>, dead_c: Vec<u8>, d2c: Vec<f32>,
    free_lo: f64, free_hi: f64,
    da: Option<Vec<f32>>,
    // mögliche Startpunkte (Abstand zum Material im Band, zulässig), aufsteigend; neu nach jeder Änderung von d2c
    cand: Vec<u32>, cand_dirty: bool,
    // abgeräumte Zellen während eines Versuchs (für den Verbindungsweg mit dem Material davor)
    logging: bool, log: Vec<u32>,
    why: Why,
    // A*: Felder mit Generationszähler
    g_s: Vec<f32>, prev: Vec<i32>, g_gen: Vec<u32>, done_gen: Vec<u32>, gen: u32, heap: MinHeap,
}

impl<'a> St<'a> {
    #[inline]
    fn allowed_f(&self, fx: f64, fy: f64) -> bool {
        let i0 = (fx - 0.5).floor(); let j0 = (fy - 0.5).floor();
        if i0 < 0.0 || j0 < 0.0 || i0 + 1.0 >= self.nx as f64 || j0 + 1.0 >= self.ny as f64 { return false; }
        let q = j0 as usize * self.nx + i0 as usize;
        let a = self.a;
        a[q] != 0 && a[q + 1] != 0 && a[q + self.nx] != 0 && a[q + self.nx + 1] != 0
    }
    #[inline]
    fn allowed_e(&self, ex: f64, ey: f64) -> bool { self.allowed_f(ex * self.kf, ey * self.kf) }

    // Sichel (neue Scheibe minus alte Scheibe): Anzahl Materialzellen; clear = abräumen
    fn crescent(&mut self, px: f64, py: f64, qx: f64, qy: f64, clear: bool) -> f64 {
        let re = self.re;
        let mut j0 = (qy - re - 0.5).ceil() as isize;
        let mut j1 = (qy + re - 0.5).floor() as isize;
        if j0 < 0 { j0 = 0; }
        if j1 > self.nye as isize - 1 { j1 = self.nye as isize - 1; }
        let mut sum: i64 = 0;
        let nxe = self.nxe as isize;
        let mut j = j0;
        while j <= j1 {
            let yc = j as f64 + 0.5;
            let dq = yc - qy;
            let hq = self.r2 - dq * dq;
            if hq < 0.0 { j += 1; continue; }
            let wq = hq.sqrt();
            let mut a0 = (qx - wq - 0.5).ceil() as isize;
            let mut a1 = (qx + wq - 0.5).floor() as isize;
            if a0 < 0 { a0 = 0; }
            if a1 > nxe - 1 { a1 = nxe - 1; }
            if a0 > a1 { j += 1; continue; }
            let o = (j * nxe) as usize;
            let dp = yc - py;
            let hp = self.r2 - dp * dp;
            if hp < 0.0 {
                for i in a0..=a1 { let c = o + i as usize; if self.me[c] != 0 { sum += 1; if clear { self.me[c] = 0; if self.logging { self.log.push(c as u32); } } } }
            } else {
                let wp = hp.sqrt();
                let b0 = (px - wp - 0.5).ceil() as isize;
                let b1 = (px + wp - 0.5).floor() as isize;
                let e1 = a1.min(b0 - 1);
                let mut i = a0;
                while i <= e1 { let c = o + i as usize; if self.me[c] != 0 { sum += 1; if clear { self.me[c] = 0; if self.logging { self.log.push(c as u32); } } } i += 1; }
                let s0 = a0.max(b1 + 1);
                let mut i = s0;
                while i <= a1 { let c = o + i as usize; if self.me[c] != 0 { sum += 1; if clear { self.me[c] = 0; if self.logging { self.log.push(c as u32); } } } i += 1; }
            }
            j += 1;
        }
        if clear { self.remaining -= sum; }
        sum as f64
    }
    fn crescent_ro(&self, px: f64, py: f64, qx: f64, qy: f64) -> f64 {
        // nur zählen (ohne &mut) – gleiche Rechnung wie crescent(…, false)
        let re = self.re;
        let mut j0 = (qy - re - 0.5).ceil() as isize;
        let mut j1 = (qy + re - 0.5).floor() as isize;
        if j0 < 0 { j0 = 0; }
        if j1 > self.nye as isize - 1 { j1 = self.nye as isize - 1; }
        let mut sum: i64 = 0;
        let nxe = self.nxe as isize;
        let me = &self.me;
        let mut j = j0;
        while j <= j1 {
            let yc = j as f64 + 0.5;
            let dq = yc - qy;
            let hq = self.r2 - dq * dq;
            if hq < 0.0 { j += 1; continue; }
            let wq = hq.sqrt();
            let mut a0 = (qx - wq - 0.5).ceil() as isize;
            let mut a1 = (qx + wq - 0.5).floor() as isize;
            if a0 < 0 { a0 = 0; }
            if a1 > nxe - 1 { a1 = nxe - 1; }
            if a0 > a1 { j += 1; continue; }
            let o = (j * nxe) as usize;
            let dp = yc - py;
            let hp = self.r2 - dp * dp;
            if hp < 0.0 {
                sum += count_run(&me[o + a0 as usize..=o + a1 as usize]);
            } else {
                let wp = hp.sqrt();
                let b0 = (px - wp - 0.5).ceil() as isize;
                let b1 = (px + wp - 0.5).floor() as isize;
                let e1 = a1.min(b0 - 1);
                if a0 <= e1 { sum += count_run(&me[o + a0 as usize..=o + e1 as usize]); }
                let s0 = a0.max(b1 + 1);
                if s0 <= a1 { sum += count_run(&me[o + s0 as usize..=o + a1 as usize]); }
            }
            j += 1;
        }
        sum as f64
    }
    fn disk_count(&mut self, px: f64, py: f64, r: f64, clear: bool, stop_at_first: bool) -> f64 {
        let rr = r * r;
        let mut j0 = (py - r - 0.5).ceil() as isize;
        let mut j1 = (py + r - 0.5).floor() as isize;
        if j0 < 0 { j0 = 0; }
        if j1 > self.nye as isize - 1 { j1 = self.nye as isize - 1; }
        let nxe = self.nxe as isize;
        let mut sum: i64 = 0;
        let mut j = j0;
        while j <= j1 {
            let dy = j as f64 + 0.5 - py;
            let hq = rr - dy * dy;
            if hq < 0.0 { j += 1; continue; }
            let w = hq.sqrt();
            let mut a0 = (px - w - 0.5).ceil() as isize;
            let mut a1 = (px + w - 0.5).floor() as isize;
            if a0 < 0 { a0 = 0; }
            if a1 > nxe - 1 { a1 = nxe - 1; }
            let o = (j * nxe) as usize;
            if !clear && a0 <= a1 {
                let row = &self.me[o + a0 as usize..=o + a1 as usize];
                if stop_at_first { if row.iter().any(|&v| v != 0) { return 1.0; } } else { sum += count_run(row); }
                j += 1; continue;
            }
            let mut i = a0;
            while i <= a1 {
                let c = o + i as usize;
                if self.me[c] != 0 {
                    sum += 1;
                    if clear { self.me[c] = 0; if self.logging { self.log.push(c as u32); } } else if stop_at_first { return 1.0; }
                }
                i += 1;
            }
            j += 1;
        }
        if clear { self.remaining -= sum; }
        sum as f64
    }
    fn any_in_disk(&mut self, px: f64, py: f64, r: f64) -> bool { self.disk_count(px, py, r, false, true) != 0.0 }

    fn seg_free(&mut self, ax: f64, ay: f64, bx: f64, by: f64) -> bool {
        let l = js_hypot(bx - ax, by - ay);
        let n = ((l / 0.5).ceil() as usize).max(1);
        let lo2 = self.free_lo * self.free_lo;
        for s in 0..=n {
            let t = s as f64 / n as f64;
            let x = ax + (bx - ax) * t;
            let y = ay + (by - ay) * t;
            if !self.allowed_e(x, y) { return false; }
            let ic = (x / self.kcf).floor(); let jc = (y / self.kcf).floor();
            if ic >= 0.0 && jc >= 0.0 && ic < self.ncx as f64 && jc < self.ncy as f64 && self.d2c[jc as usize * self.ncx + ic as usize] as f64 >= lo2 { continue; }
            if self.any_in_disk(x, y, self.re) { return false; }
        }
        true
    }

    fn rebuild_coarse(&mut self, bb: Option<[f64; 4]>) {
        self.cand_dirty = true;
        let (ncx, ncy, kc) = (self.ncx, self.ncy, self.kc);
        let (ic0, ic1, jc0, jc1) = match bb {
            Some(b) => (
                ((b[0] / self.kcf).floor().max(0.0)) as usize,
                ((b[2] / self.kcf).floor().min(ncx as f64 - 1.0)).max(-1.0) as isize,
                ((b[1] / self.kcf).floor().max(0.0)) as usize,
                ((b[3] / self.kcf).floor().min(ncy as f64 - 1.0)).max(-1.0) as isize,
            ),
            None => (0, ncx as isize - 1, 0, ncy as isize - 1),
        };
        let mut jc = jc0 as isize;
        while jc <= jc1 {
            let mut ic = ic0 as isize;
            while ic <= ic1 {
                let mut any = 0u8;
                let jm = self.nye.min((jc as usize + 1) * kc);
                let im = self.nxe.min((ic as usize + 1) * kc);
                let mut j = jc as usize * kc;
                'outer: while j < jm {
                    for i in ic as usize * kc..im { if self.me[j * self.nxe + i] != 0 { any = 1; break 'outer; } }
                    j += 1;
                }
                self.mc[jc as usize * ncx + ic as usize] = any;
                ic += 1;
            }
            jc += 1;
        }
        if bb.is_none() { edt_impl(&self.mc, ncx, ncy, &mut self.d2c); return; }
        let mg = self.free_hi.ceil() as isize + 2;
        let (ic0, jc0) = (ic0 as isize, jc0 as isize);
        let wi0 = (ic0 - 2 * mg).max(0); let wj0 = (jc0 - 2 * mg).max(0);
        let wi1 = (ic1 + 2 * mg).min(ncx as isize - 1); let wj1 = (jc1 + 2 * mg).min(ncy as isize - 1);
        let ww = wi1 - wi0 + 1;
        let wh = wj1 - wj0 + 1;
        if (ww * wh) as f64 > 0.6 * (ncx * ncy) as f64 { edt_impl(&self.mc, ncx, ncy, &mut self.d2c); return; }
        if ww <= 0 || wh <= 0 { return; }
        let (ww, wh) = (ww as usize, wh as usize);
        let mut sub = vec![0u8; ww * wh];
        for j in 0..wh { for i in 0..ww { sub[j * ww + i] = self.mc[(j + wj0 as usize) * ncx + i + wi0 as usize]; } }
        let mut d = vec![0f32; ww * wh];
        edt_impl(&sub, ww, wh, &mut d);
        let ii0 = (ic0 - mg).max(0); let jj0 = (jc0 - mg).max(0); let ii1 = (ic1 + mg).min(ncx as isize - 1); let jj1 = (jc1 + mg).min(ncy as isize - 1);
        let mut j = jj0;
        while j <= jj1 {
            let mut i = ii0;
            while i <= ii1 {
                self.d2c[j as usize * ncx + i as usize] = d[(j - wj0) as usize * ww + (i - wi0) as usize];
                i += 1;
            }
            j += 1;
        }
    }

    // wie findCandidate in adaptive.js; die Kandidatenliste ändert sich nur mit d2c (fehlgeschlagene Versuche markieren
    // nur dead_c) – darum nicht bei jedem Versuch das ganze Raster durchsuchen. Gleiche Reihenfolge, gleiches Ergebnis.
    fn find_candidate(&mut self, pos: Option<(f64, f64)>) -> isize {
        let lo2 = self.free_lo * self.free_lo; let hi2 = self.free_hi * self.free_hi;
        let ncx = self.ncx;
        if self.cand_dirty {
            self.cand.clear();
            for q in 0..ncx * self.ncy {
                let d2 = self.d2c[q] as f64;
                if d2 < lo2 || d2 > hi2 || self.ac[q] == 0 || self.dead_c[q] != 0 { continue; }
                self.cand.push(q as u32);
            }
            self.cand_dirty = false;
        }
        let mut best: isize = -1;
        let mut best_d = INF;
        for &qq in self.cand.iter() {
            let q = qq as usize;
            if self.dead_c[q] != 0 { continue; }
            let d2 = self.d2c[q] as f64;
            let dist = match pos {
                Some((px, py)) => { let dx = ((q % ncx) as f64 + 0.5) * self.kcf - px; let dy = ((q / ncx) as f64 + 0.5) * self.kcf - py; dx * dx + dy * dy }
                None => d2,
            };
            if dist < best_d { best_d = dist; best = q as isize; }
        }
        best
    }
    fn grad_toward_material(&self, ic: isize, jc: isize) -> Option<(f64, f64)> {
        let at = |a: isize, b: isize| -> f64 {
            let bb = b.max(0).min(self.ncy as isize - 1) as usize;
            let aa = a.max(0).min(self.ncx as isize - 1) as usize;
            self.d2c[bb * self.ncx + aa] as f64
        };
        let g0 = at(ic + 1, jc).sqrt() - at(ic - 1, jc).sqrt();
        let g1 = at(ic, jc + 1).sqrt() - at(ic, jc - 1).sqrt();
        let l = js_hypot(g0, g1);
        if l < 1e-9 { return None; }
        Some((-g0 / l, -g1 / l))
    }

    // Abtrag beim Schritt in Richtung ang (Infinity: unzulässig)
    #[inline]
    fn eval_a(&self, px: f64, py: f64, ang: f64) -> f64 {
        let qx = px + self.ds * ang.cos(); let qy = py + self.ds * ang.sin();
        if !self.allowed_e(qx, qy) || !self.allowed_e((px + qx) * 0.5, (py + qy) * 0.5) { return INF; }
        self.crescent_ro(px, py, qx, qy)
    }
    fn search_angle(&self, px: f64, py: f64, th: f64, sd: f64, target: f64, tmax: f64) -> Option<StepRes> {
        let mut max_seen = 0.0f64;
        let g = |phi: f64, ms: &mut f64| -> f64 {
            let v = self.eval_a(px, py, th - sd * phi);
            if v != INF && v > *ms { *ms = v; }
            v - target
        };
        let tol_a = 0.3f64.max(0.08 * target);
        let best: Option<f64>;
        let g0 = g(0.0, &mut max_seen);
        if (g0).abs() < tol_a { best = Some(0.0); }
        else if g0 < 0.0 {
            let (mut p_phi, mut p_g) = (0.0f64, g0);
            let mut found = false;
            let (mut best_under, mut best_under_g) = (0.0f64, g0);
            let mut b = None;
            for &phi in [0.05, 0.12, 0.25, 0.45, 0.75, 1.1, 1.55, 2.0, 2.5].iter() {
                let gv = g(phi, &mut max_seen);
                if gv >= 0.0 { b = Some(refine(&g, &mut max_seen, p_phi, p_g, phi, gv, tol_a)); found = true; break; }
                if gv > best_under_g { best_under_g = gv; best_under = phi; }
                p_phi = phi; p_g = gv;
            }
            if !found {
                b = Some(best_under);
                if !g(best_under, &mut max_seen).is_finite() { b = None; }
            }
            best = b;
        } else {
            let (mut p_phi, mut p_g) = (0.0f64, g0);
            let mut found = false;
            let mut best_over: Option<f64> = if g0.is_finite() { Some(0.0) } else { None };
            let mut best_over_g = if g0.is_finite() { g0 } else { INF };
            let mut b = None;
            for &phi in [-0.05, -0.12, -0.25, -0.45, -0.75, -1.1, -1.55, -2.0, -2.5].iter() {
                let gv = g(phi, &mut max_seen);
                if gv <= 0.0 { b = Some(refine(&g, &mut max_seen, phi, gv, p_phi, p_g, tol_a)); found = true; break; }
                if gv < best_over_g { best_over_g = gv; best_over = Some(phi); }
                p_phi = phi; p_g = gv;
            }
            if !found { b = if best_over.is_some() && best_over_g + target <= tmax { best_over } else { None }; }
            best = b;
        }
        let best = best?;
        let ang = th - sd * best;
        let qx = px + self.ds * ang.cos(); let qy = py + self.ds * ang.sin();
        if !self.allowed_e(qx, qy) { return None; }
        let a = self.crescent_ro(px, py, qx, qy);
        Some(StepRes { ang, qx, qy, a, contact: max_seen >= 0.5 })
    }

    fn dist_allowed(&mut self) {
        if self.da.is_none() {
            let n = self.nx * self.ny;
            let mut not_a = vec![0u8; n];
            for q in 0..n { not_a[q] = if self.a[q] != 0 { 0 } else { 1 }; }
            let mut d = vec![0f32; n];
            edt_impl(&not_a, self.nx, self.ny, &mut d);
            self.da = Some(d);
        }
    }
    fn slot_step(&mut self, px: f64, py: f64, th: f64, tmax: f64) -> Option<StepRes> {
        self.dist_allowed();
        for &f in [1.0, 0.5, 0.25].iter() {
            let st = 0.3f64.max(self.ds * f);
            let mut best: Option<StepRes> = None;
            let mut best_s = -INF;
            for &phi in [0.0, 0.05, -0.05, 0.12, -0.12, 0.25, -0.25, 0.45, -0.45, 0.75, -0.75, 1.1, -1.1].iter() {
                let ang = th + phi;
                let qx = px + st * ang.cos(); let qy = py + st * ang.sin();
                if !self.allowed_e(qx, qy) || !self.allowed_e((px + qx) * 0.5, (py + qy) * 0.5) { continue; }
                let a = self.crescent_ro(px, py, qx, qy);
                if a > tmax { continue; }
                let fi = (qx * self.kf).floor().max(0.0).min(self.nx as f64 - 1.0) as usize;
                let fj = (qy * self.kf).floor().max(0.0).min(self.ny as f64 - 1.0) as usize;
                let dv = self.da.as_ref().unwrap()[fj * self.nx + fi] as f64;
                let sc = (dv.sqrt() * 2.0).floor() - phi.abs() * 0.01;
                if sc > best_s { best_s = sc; best = Some(StepRes { ang, qx, qy, a, contact: a >= 0.5 }); }
            }
            if best.is_some() { return best; }
            if st <= 0.3 { break; }
        }
        None
    }

    fn run_pass(&mut self, p0x: f64, p0y: f64, theta0: f64, tmax: f64) -> PassRes {
        let (mut px, mut py, mut th) = (p0x, p0y, theta0);
        let mut pts = vec![px, py];
        let mut last_cut = 0usize;
        let mut air = 0.0f64;
        let mut removed = 0.0f64;
        let (mut bx0, mut by0, mut bx1, mut by1) = (px, py, px, py);
        removed += self.disk_count(px, py, self.re, true, false);
        let mut debt = 0.0f64;
        let (t, tm) = (self.t, self.tmax);
        for _step in 0..400000 {
            let tgt = clamp(t + debt, 0.5 * t, tmax.min(tm) * 0.95);
            let mut r = self.search_angle(px, py, th, self.side, tgt, tmax);
            if r.is_none() && tmax > tm { r = self.slot_step(px, py, th, tmax); if r.is_some() { self.why.follow += 1; } }
            let r = match r { Some(r) => r, None => { self.why.nobest += 1; break; } };
            if r.a > tmax { self.why.over += 1; break; }
            let a = self.crescent(px, py, r.qx, r.qy, true);
            debt = if a >= self.min_area { clamp(debt + t - a, -t, t) } else { 0.0 };
            removed += a;
            px = r.qx; py = r.qy; th = r.ang;
            pts.push(px); pts.push(py);
            if px < bx0 { bx0 = px; } if py < by0 { by0 = py; } if px > bx1 { bx1 = px; } if py > by1 { by1 = py; }
            if a >= self.min_area { last_cut = pts.len() / 2 - 1; air = 0.0; }
            else { air += self.ds; if air > self.max_air { self.why.air += 1; break; } }
            if self.remaining <= 0 { break; }
        }
        let n = (pts.len() / 2).min(last_cut + 2);
        pts.truncate(n * 2);
        let re = self.re;
        PassRes { pts, removed, bb: [bx0 - re - 1.0, by0 - re - 1.0, bx1 + re + 1.0, by1 + re + 1.0] }
    }

    fn trace_back(&mut self, px: f64, py: f64, theta: f64) -> Option<(f64, f64, f64)> {
        let (mut x, mut y, mut th) = (px, py, theta + PI);
        let (mut cx, mut cy, mut cth) = (x, y, th);
        let mut air = 0.0f64;
        let max_b = (4.0 * (self.nxe + self.nye) as f64 / self.ds).ceil() as usize;
        let mut travelled = 0.0f64;
        for _ in 0..max_b {
            let r = match self.search_angle(x, y, th, -self.side, 0.5, INF) { Some(r) => r, None => break };
            if r.a > self.t { break; }
            x = r.qx; y = r.qy; th = r.ang; travelled += self.ds;
            if r.contact { cx = x; cy = y; cth = th; air = 0.0; }
            else { air += self.ds; if air > 2.0 * self.ds { break; } }
            if travelled > 6.0 * self.ds && js_hypot(x - px, y - py) < self.ds * 0.9 { return None; }
        }
        x = cx; y = cy; th = cth;
        if travelled < self.ds * 0.5 { return None; }
        let mut w = 0;
        while w < 6 && self.any_in_disk(x, y, self.re) {
            let nxp = x - th.sin() * self.side * 0.5; let nyp = y + th.cos() * self.side * 0.5;
            if !self.allowed_e(nxp, nyp) { break; }
            x = nxp; y = nyp;
            w += 1;
        }
        if self.any_in_disk(x, y, self.re) { return None; }
        Some((x, y, th + PI))
    }

    fn astar(&mut self, from: (f64, f64), to: (f64, f64), max_len: f64) -> Option<Vec<(f64, f64)>> {
        let (ncx, ncy) = (self.ncx, self.ncy);
        let ci = |x: f64, y: f64| -> usize {
            let jy = (y / self.kcf).floor().max(0.0).min(ncy as f64 - 1.0) as usize;
            let ix = (x / self.kcf).floor().max(0.0).min(ncx as f64 - 1.0) as usize;
            jy * ncx + ix
        };
        let s = ci(from.0, from.1);
        let t = ci(to.0, to.1);
        if s == t { return Some(vec![from, to]); }
        let lo2 = self.free_lo * self.free_lo;
        // neue Generation: alle Werte gelten als „unendlich“ bzw. „nicht abgeschlossen“
        self.gen = self.gen.wrapping_add(1);
        if self.gen == 0 { for v in self.g_gen.iter_mut() { *v = 0; } for v in self.done_gen.iter_mut() { *v = 0; } self.gen = 1; }
        let gen = self.gen;
        let tx = (t % ncx) as isize;
        let ty = (t / ncx) as isize;
        self.heap.clear();
        self.g_s[s] = 0.0; self.g_gen[s] = gen; self.prev[s] = -1;
        self.heap.push(s as u32, 0.0);
        let max_c = max_len / self.kcf;
        let mut found = false;
        while self.heap.len() > 0 {
            let q = self.heap.pop() as usize;
            if self.done_gen[q] == gen { continue; }
            self.done_gen[q] = gen;
            if q == t { found = true; break; }
            let qx = (q % ncx) as isize;
            let qy = (q / ncx) as isize;
            let gq = if self.g_gen[q] == gen { self.g_s[q] as f64 } else { INF };
            if gq > max_c { continue; }
            for dy in -1isize..=1 {
                for dx in -1isize..=1 {
                    if dx == 0 && dy == 0 { continue; }
                    let ax = qx + dx;
                    let ay = qy + dy;
                    if ax < 0 || ay < 0 || ax >= ncx as isize || ay >= ncy as isize { continue; }
                    let r = ay as usize * ncx + ax as usize;
                    let passable = r == s || r == t || (self.ac[r] != 0 && self.d2c[r] as f64 >= lo2);
                    if !passable { continue; }
                    let ng = gq + if dx != 0 && dy != 0 { 1.4142 } else { 1.0 };
                    let gr = if self.g_gen[r] == gen { self.g_s[r] as f64 } else { INF };
                    let hdist = js_hypot((ax - tx) as f64, (ay - ty) as f64);
                    if ng < gr && ng + hdist <= max_c {
                        self.g_s[r] = ng as f32; self.g_gen[r] = gen; self.prev[r] = q as i32;
                        self.heap.push(r as u32, ng + hdist);
                    }
                }
            }
        }
        if !found { return None; }
        let mut cells = Vec::new();
        let mut q = t as i32;
        while q != -1 { cells.push(q as usize); q = if q as usize == s { -1 } else { self.prev[q as usize] }; }
        cells.reverse();
        let mut raw = vec![from];
        for c in 1..cells.len().saturating_sub(1) {
            raw.push((((cells[c] % ncx) as f64 + 0.5) * self.kcf, (((cells[c] / ncx) as f64) + 0.5) * self.kcf));
        }
        raw.push(to);
        // Fadenziehen
        let mut res = vec![raw[0]];
        let mut i = 0usize;
        while i < raw.len() - 1 {
            let mut j = raw.len() - 1;
            while j > i + 1 && !self.seg_free(raw[i].0, raw[i].1, raw[j].0, raw[j].1) { j -= 1; }
            if j == i + 1 && !self.seg_free(raw[i].0, raw[i].1, raw[j].0, raw[j].1) { return None; }
            res.push(raw[j]);
            i = j;
        }
        Some(res)
    }

    // Verbindungsweg nach einem gelungenen Versuch, aber mit dem Material von vorher (wie in adaptive.js, wo er vor
    // dem Versuch berechnet wird): abgeräumte Zellen kurz zurücksetzen. Spart die Wegsuche für jeden misslungenen Versuch.
    fn link_before(&mut self, segs: &mut Vec<Seg>, p: &Params, from: Option<(f64, f64)>, to: (f64, f64), cleared: &[u32]) {
        for &q in cleared { self.me[q as usize] = 1; }
        self.link(segs, p, from, to);
        for &q in cleared { self.me[q as usize] = 0; }
    }
    fn to_fine(&self, arr: &[f64]) -> Vec<f64> { arr.iter().map(|v| v * self.kf).collect() }

    fn link(&mut self, segs: &mut Vec<Seg>, p: &Params, from: Option<(f64, f64)>, to: (f64, f64)) {
        let from = match from { Some(f) => f, None => return };
        let d = js_hypot(to.0 - from.0, to.1 - from.1);
        if d < 1e-6 { return; }
        let budget = if p.max_stay_down > 0.0 { p.max_stay_down.max((d * self.kf + p.lift_cost) * 0.9) / self.kf } else { 0.0 };
        if d <= budget && self.seg_free(from.0, from.1, to.0, to.1) {
            segs.push(Seg::Link { stay: true, pts: self.to_fine(&[from.0, from.1, to.0, to.1]) });
            return;
        }
        if p.max_stay_down > 0.0 {
            if let Some(path) = self.astar(from, to, budget) {
                let mut l = 0.0;
                for q in 1..path.len() { l += js_hypot(path[q].0 - path[q - 1].0, path[q].1 - path[q - 1].1); }
                if l <= budget {
                    let mut flat = Vec::with_capacity(path.len() * 2);
                    for pt in &path { flat.push(pt.0); flat.push(pt.1); }
                    segs.push(Seg::Link { stay: true, pts: self.to_fine(&flat) });
                    return;
                }
            }
        }
        segs.push(Seg::Link { stay: false, pts: self.to_fine(&[from.0, from.1, to.0, to.1]) });
    }

    fn find_entry(&mut self, pos: Option<(f64, f64)>, p: &Params) -> Option<(usize, f64)> {
        self.dist_allowed();
        let da = self.da.as_ref().unwrap();
        let (rh, rmin) = (p.helix_r, p.helix_r_min);
        let (mut best_full, mut best_full_d, mut best_any, mut best_any_v) = (-1isize, INF, -1isize, 0.0f64);
        let k = self.k;
        for je in 0..self.nye {
            for ie in 0..self.nxe {
                if self.me[je * self.nxe + ie] == 0 { continue; }
                let fi = (self.nx - 1).min(ie * k + (k >> 1));
                let fj = (self.ny - 1).min(je * k + (k >> 1));
                let q = fj * self.nx + fi;
                if self.a[q] == 0 { continue; }
                let dav = (da[q] as f64).sqrt() - 1.5;
                if dav >= rh {
                    let dist = match pos {
                        Some((px, py)) => { let dx = ie as f64 + 0.5 - px; let dy = je as f64 + 0.5 - py; dx * dx + dy * dy }
                        None => -dav,
                    };
                    if dist < best_full_d { best_full_d = dist; best_full = q as isize; }
                }
                if dav > best_any_v { best_any_v = dav; best_any = q as isize; }
            }
        }
        if best_full >= 0 { return Some((best_full as usize, rh)); }
        if best_any >= 0 && best_any_v >= rmin { return Some((best_any as usize, best_any_v)); }
        if best_any >= 0 && p.allow_plunge { return Some((best_any as usize, 0.0)); }
        None
    }
}

fn refine<G: Fn(f64, &mut f64) -> f64>(g: &G, ms: &mut f64, mut a: f64, mut ga: f64, mut b: f64, mut gb: f64, tol_a: f64) -> f64 {
    for _ in 0..6 {
        let mut m;
        if ga.is_finite() && gb.is_finite() && gb != ga {
            m = a + (b - a) * (-ga) / (gb - ga);
            let lo = a.min(b); let hi = a.max(b); let span = hi - lo;
            if m < lo + 0.1 * span || m > hi - 0.1 * span { m = (a + b) / 2.0; }
        } else { m = (a + b) / 2.0; }
        let gm = g(m, ms);
        if gm.abs() < tol_a { return m; }
        if gm <= 0.0 { a = m; ga = gm; } else { b = m; gb = gm; }
        if (b - a).abs() < 0.004 { break; }
    }
    a
}

pub fn adaptive_clear(p: &Params, a: &[u8], m: &[u8]) -> Out {
    let (nx, ny) = (p.nx, p.ny);
    let rf = p.r;
    let k = (rf / 24.0).round().max(1.0) as usize;
    let kf = k as f64;
    let nxe = (nx + k - 1) / k;
    let nye = (ny + k - 1) / k;
    let re = rf / kf;
    let load_e = 0.3f64.max(p.load / kf);
    let mut ds = clamp(load_e * 0.6, 0.4, 0.4f64.max(re * 0.25));
    // Soll je Schritt mindestens eine Zelle (wie adaptive.js)
    if load_e * ds < 1.0 { ds = ds.max(1.0 / load_e).min(0.4f64.max(re * 0.5)); }
    let t = load_e * ds;
    let tmax = t * p.max_load_factor;
    let tslot = 2.0 * re * ds * 1.1;
    let min_area = t * 0.04;
    let side = if p.climb { 1.0 } else { -1.0 };
    let max_air = (re * 1.2).max(3.0 * ds);
    let mut segs: Vec<Seg> = Vec::new();
    let mut plunge_warn = 0u32;

    // Material vergröbert (Mehrheit)
    let mut me = vec![0u8; nxe * nye];
    for je in 0..nye {
        for ie in 0..nxe {
            let (mut c, mut tot) = (0u32, 0u32);
            let jmax = ny.min((je + 1) * k);
            let imax = nx.min((ie + 1) * k);
            for j in je * k..jmax { for i in ie * k..imax { tot += 1; c += m[j * nx + i] as u32; } }
            me[je * nxe + ie] = if c * 2 >= tot && c > 0 { 1 } else { 0 };
        }
    }
    let mut remaining: i64 = 0;
    for &v in me.iter() { remaining += v as i64; }
    let initial = remaining;
    let empty = Out { segs: Vec::new(), plunge_warn: 0, k, passes: 0, why: Why::default(), re, ds, t, tmax, remaining: 0, initial: 0 };
    if remaining == 0 { return empty; }

    let kc = ((re / 5.0).round().max(1.0)) as usize;
    let kcf = kc as f64;
    let ncx = (nxe + kc - 1) / kc;
    let ncy = (nye + kc - 1) / kc;
    let nc = ncx * ncy;
    let mut st = St {
        nx, ny, a, k, kf, nxe, nye, re, r2: re * re, ds, t, tmax, min_area, side, max_air, me, remaining,
        kc, kcf, ncx, ncy, mc: vec![0u8; nc], ac: vec![0u8; nc], dead_c: vec![0u8; nc], d2c: vec![0f32; nc],
        free_lo: (re + 0.5 + 0.71 * kcf) / kcf, free_hi: (re + 0.5 + 3.2 * kcf) / kcf,
        da: None, why: Why::default(), cand: Vec::new(), cand_dirty: true, logging: false, log: Vec::new(),
        g_s: vec![0f32; nc], prev: vec![-1i32; nc], g_gen: vec![0u32; nc], done_gen: vec![0u32; nc], gen: 0, heap: MinHeap::new(),
    };
    for jc in 0..ncy { for ic in 0..ncx {
        st.ac[jc * ncx + ic] = if st.allowed_e((ic as f64 + 0.5) * kcf, (jc as f64 + 0.5) * kcf) { 1 } else { 0 };
    } }
    st.rebuild_coarse(None);

    let mut pos: Option<(f64, f64)> = p.start.map(|(x, y)| (x / kf, y / kf));
    let mut passes = 0u32;
    let mut guard = 0u32;
    let mut dead_e: Option<Vec<u8>> = None;
    let mut clean_de: Option<Vec<f32>> = None;
    let mut clean_count = 0u32;
    // Zellen nahe Restmaterial (Abstand ≤ Re + 0,3, zulässig) – nur neu, wenn das Abstandsfeld neu ist
    let mut clean_list: Vec<u32> = Vec::new();
    while st.remaining > 0 && guard < 20000 {
        guard += 1;
        let c = st.find_candidate(pos);
        if c >= 0 {
            let c = c as usize;
            let (ic, jc) = ((c % ncx) as isize, (c / ncx) as isize);
            let (mut px, mut py) = ((ic as f64 + 0.5) * kcf, (jc as f64 + 0.5) * kcf);
            let g = st.grad_toward_material(ic, jc);
            let gg = match g { Some(g) => g, None => { st.dead_c[c] = 1; continue; } };
            if !st.allowed_e(px, py) || st.any_in_disk(px, py, re) { st.dead_c[c] = 1; continue; }
            for _ in 0..8 * kc {
                let nxp = px + gg.0 * 0.5; let nyp = py + gg.1 * 0.5;
                if !st.allowed_e(nxp, nyp) || st.any_in_disk(nxp, nyp, re) { break; }
                px = nxp; py = nyp;
            }
            let mut theta = gg.1.atan2(gg.0) + side * PI / 2.0;
            if let Some(tb) = st.trace_back(px, py, theta) { px = tb.0; py = tb.1; theta = tb.2; }
            st.logging = true; st.log.clear();
            let mut r = st.run_pass(px, py, theta, tmax);
            if p.slot && (r.pts.len() < 4 || r.removed < t * 0.5) {
                r = st.run_pass(px, py, theta, tslot);
                if r.pts.len() >= 4 { st.why.slot += 1; }
            }
            st.logging = false;
            if r.pts.len() < 4 || r.removed < t * 0.5 { st.dead_c[c] = 1; continue; }
            let cleared = std::mem::take(&mut st.log);
            st.link_before(&mut segs, p, pos, (px, py), &cleared);
            st.log = cleared;
            let n = r.pts.len();
            pos = Some((r.pts[n - 2], r.pts[n - 1]));
            segs.push(Seg::Cut { pts: st.to_fine(&r.pts), slot: false });
            passes += 1;
            st.rebuild_coarse(Some(r.bb));
            continue;
        }
        if let Some((q, er)) = st.find_entry(pos, p) {
            let fx = (q % nx) as f64 + 0.5; let fy = (q / nx) as f64 + 0.5;
            let (cx, cy) = (fx / kf, fy / kf);
            let r_e = er / kf;
            if er > 0.0 {
                let (sx, sy) = (cx + r_e, cy);
                st.link(&mut segs, p, pos, (sx, sy));
                segs.push(Seg::Helix { cx: fx, cy: fy, r: er, dir: side });
                st.disk_count(cx, cy, r_e + re, true, false);
                st.rebuild_coarse(Some([cx - r_e - re - 2.0, cy - r_e - re - 2.0, cx + r_e + re + 2.0, cy + r_e + re + 2.0]));
                let r = st.run_pass(sx, sy, side * PI / 2.0, if p.slot { tslot } else { tmax });
                if r.pts.len() >= 4 {
                    let n = r.pts.len();
                    segs.push(Seg::Cut { pts: st.to_fine(&r.pts), slot: false });
                    pos = Some((r.pts[n - 2], r.pts[n - 1]));
                    st.rebuild_coarse(Some(r.bb));
                } else { pos = Some((sx, sy)); }
            } else {
                st.link(&mut segs, p, pos, (cx, cy));
                segs.push(Seg::Plunge { x: fx, y: fy });
                plunge_warn += 1;
                st.disk_count(cx, cy, re, true, false);
                st.rebuild_coarse(Some([cx - re - 2.0, cy - re - 2.0, cx + re + 2.0, cy + re + 2.0]));
                pos = Some((cx, cy));
                if p.slot {
                    let (mut best_a, mut best_v) = (None, 0.0f64);
                    for ai in 0..16 {
                        let ang = ai as f64 * PI / 8.0;
                        let (qx, qy) = (cx + ds * ang.cos(), cy + ds * ang.sin());
                        if !st.allowed_e(qx, qy) { continue; }
                        let v = st.crescent_ro(cx, cy, qx, qy);
                        if v > best_v { best_v = v; best_a = Some(ang); }
                    }
                    if let Some(ba) = best_a {
                        let r = st.run_pass(cx, cy, ba, tslot);
                        if r.pts.len() >= 4 {
                            let n = r.pts.len();
                            segs.push(Seg::Cut { pts: st.to_fine(&r.pts), slot: true });
                            pos = Some((r.pts[n - 2], r.pts[n - 1]));
                            st.rebuild_coarse(Some(r.bb));
                            st.why.slot += 1;
                        }
                    }
                }
            }
            passes += 1;
            continue;
        }
        // Aufräumen: Restmaterial, das nur mit Vollnut erreichbar ist
        if dead_e.is_none() { dead_e = Some(vec![0u8; nxe * nye]); }
        let recompute = match clean_de { None => true, Some(_) => { let c = clean_count; clean_count += 1; c % 25 == 0 } };
        let lim = (re + 0.3) * (re + 0.3);
        if recompute {
            let mut d = vec![0f32; nxe * nye]; edt_impl(&st.me, nxe, nye, &mut d);
            clean_list.clear();
            for q in 0..nxe * nye { if d[q] as f64 <= lim && st.allowed_e((q % nxe) as f64 + 0.5, (q / nxe) as f64 + 0.5) { clean_list.push(q as u32); } }
            clean_de = Some(d);
        }
        let de = clean_de.as_ref().unwrap();
        let de_ref: &Vec<f32> = de;
        let (mut bq, mut bd) = (-1isize, INF);
        {
            let dd = dead_e.as_ref().unwrap();
            for &qq in clean_list.iter() {
                let q = qq as usize;
                if st.me[q] != 0 || dd[q] != 0 { continue; }
                let (ie, je) = (q % nxe, q / nxe);
                let dist = match pos { Some((px, py)) => { let dx = ie as f64 + 0.5 - px; let dy = je as f64 + 0.5 - py; dx * dx + dy * dy } None => 0.0 };
                if dist < bd { bd = dist; bq = q as isize; }
            }
        }
        if bq < 0 { break; }
        let bq = bq as usize;
        dead_e.as_mut().unwrap()[bq] = 1;
        let (ie, je) = ((bq % nxe) as isize, (bq / nxe) as isize);
        let at = |a: isize, b: isize| -> f64 { de_ref[(b.max(0).min(nye as isize - 1)) as usize * nxe + a.max(0).min(nxe as isize - 1) as usize] as f64 };
        let tgx = -(at(ie + 1, je).sqrt() - at(ie - 1, je).sqrt());
        let tgy = -(at(ie, je + 1).sqrt() - at(ie, je - 1).sqrt());
        let theta = tgy.atan2(tgx) + side * PI / 2.0;
        let before = st.remaining;
        let (sx, sy) = (ie as f64 + 0.5, je as f64 + 0.5);
        st.logging = true; st.log.clear();
        let r = st.run_pass(sx, sy, theta, tslot);
        st.logging = false;
        if p.slot && r.pts.len() < 8 && ((before - st.remaining) as f64) < 2.0 * t { st.why.tiny += 1; continue; }
        if before - st.remaining > 0 {
            let cleared = std::mem::take(&mut st.log);
            st.link_before(&mut segs, p, pos, (sx, sy), &cleared);
            st.log = cleared;
            if r.pts.len() >= 4 {
                let n = r.pts.len();
                segs.push(Seg::Cut { pts: st.to_fine(&r.pts), slot: true });
                pos = Some((r.pts[n - 2], r.pts[n - 1]));
            } else {
                segs.push(Seg::Plunge { x: sx * kf, y: sy * kf });
                pos = Some((sx, sy));
            }
            st.rebuild_coarse(Some(r.bb));
        }
    }
    let _ = TWO_PI;
    Out { segs, plunge_warn, k, passes, why: st.why, re, ds, t, tmax, remaining: st.remaining, initial }
}
