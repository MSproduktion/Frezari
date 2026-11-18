// Rechenkern übersetzen: node kern/bauen.mjs (braucht Rust mit Ziel wasm32-unknown-unknown:
// rustup target add wasm32-unknown-unknown). Ergebnis: src/core/kern.wasm – für Linux, Windows und Mac dieselbe Datei.
import { execFileSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const target = process.env.CARGO_TARGET_DIR || path.join(dir, 'target');
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', path.join(dir, 'Cargo.toml')], {
  stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target, RUSTFLAGS: '-C target-feature=+simd128,+bulk-memory,+nontrapping-fptoint' },
});
const out = path.join(dir, '..', 'src', 'core', 'kern.wasm');
copyFileSync(path.join(target, 'wasm32-unknown-unknown', 'release', 'fwkern.wasm'), out);
console.log('kern.wasm:', statSync(out).size, 'Bytes');
