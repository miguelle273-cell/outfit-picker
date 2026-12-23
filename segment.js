// Separates the item in the middle of a photo from whatever is around it (GrabCut):
// learn the colours in the middle and at the edges, find the cleanest outline, repeat.
const K = 5;

function learn(px, idx, n) {
  // k-means, then one Gaussian per cluster
  const cen = [];
  for (let k = 0; k < K; k++) cen.push([0, 1, 2].map(c => px[idx[Math.floor((k + 0.5) * n / K)] * 3 + c]));
  const lab = new Uint8Array(n);
  for (let it = 0; it < 8; it++) {
    const sum = cen.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const p = idx[i] * 3; let b = 0, bd = Infinity;
      for (let k = 0; k < K; k++) { const q = cen[k], e = (px[p] - q[0]) ** 2 + (px[p + 1] - q[1]) ** 2 + (px[p + 2] - q[2]) ** 2; if (e < bd) { bd = e; b = k; } }
      lab[i] = b; const s = sum[b]; s[0] += px[p]; s[1] += px[p + 1]; s[2] += px[p + 2]; s[3]++;
    }
    sum.forEach((s, k) => { if (s[3]) cen[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const out = [];
  for (let k = 0; k < K; k++) {
    const m = cen[k]; let c = 0, a = 0, b = 0, d = 0, e = 0, f = 0, g = 0;
    for (let i = 0; i < n; i++) if (lab[i] === k) {
      const p = idx[i] * 3, x = px[p] - m[0], y = px[p + 1] - m[1], z = px[p + 2] - m[2];
      c++; a += x * x; b += x * y; d += x * z; e += y * y; f += y * z; g += z * z;
    }
    if (c < 10) continue;
    a = a / c + 12; b /= c; d /= c; e = e / c + 12; f /= c; g = g / c + 12;
    const A = e * g - f * f, B = d * f - b * g, C = b * f - d * e, det = a * A + b * B + d * C;
    out.push([m[0], m[1], m[2], A / det, B / det, C / det, (a * g - d * d) / det, (b * d - a * f) / det, (a * e - b * b) / det, Math.log(c / n) - 0.5 * Math.log(det)]);
  }
  return out;
}
function cost(model, r, g, b) {
  let s = 0;
  for (const m of model) {
    const x = r - m[0], y = g - m[1], z = b - m[2];
    s += Math.exp(m[9] - 0.5 * (x * x * m[3] + 2 * x * y * m[4] + 2 * x * z * m[5] + y * y * m[6] + 2 * y * z * m[7] + z * z * m[8]));
  }
  return -Math.log(s + 1e-12);
}

// Max-flow / min-cut on a 4-connected grid (Dinic). want[p] > 0 leans towards the item.
function cut(want, right, down, w, h) {
  const N = w * h, cap = [new Float32Array(N), new Float32Array(N), new Float32Array(N), new Float32Array(N)]; // R L D U
  for (let p = 0; p < N; p++) {
    if (p % w < w - 1) { cap[0][p] = right[p]; cap[1][p + 1] = right[p]; }
    if (p + w < N) { cap[2][p] = down[p]; cap[3][p + w] = down[p]; }
  }
  const step = [1, -1, w, -w], ex = Float32Array.from(want), lev = new Int32Array(N), q = new Int32Array(N), it = new Uint8Array(N), path = new Int32Array(N), dirs = new Uint8Array(N);
  const E = 1e-3;
  for (;;) {
    lev.fill(-1); it.fill(0);
    let a = 0, z = 0, hit = false;
    for (let p = 0; p < N; p++) if (ex[p] > E) { lev[p] = 0; q[z++] = p; }
    while (a < z) {
      const p = q[a++];
      if (ex[p] < -E) hit = true;
      for (let d = 0; d < 4; d++) if (cap[d][p] > E) { const t = p + step[d]; if (lev[t] < 0) { lev[t] = lev[p] + 1; q[z++] = t; } }
    }
    if (!hit) break;
    for (let s = 0; s < N; s++) {
      while (lev[s] === 0 && ex[s] > E) {
        let p = s, n = 0, ok = false;
        for (;;) {
          if (ex[p] < -E) { ok = true; break; }
          let go = false;
          for (; it[p] < 4; it[p]++) {
            const d = it[p];
            if (cap[d][p] > E && lev[p + step[d]] === lev[p] + 1) { path[n] = p; dirs[n++] = d; p += step[d]; go = true; break; }
          }
          if (!go) { if (!n) break; p = path[--n]; it[p]++; }
        }
        if (!ok) break;
        let f = Math.min(ex[s], -ex[p]);
        for (let i = 0; i < n; i++) f = Math.min(f, cap[dirs[i]][path[i]]);
        for (let i = 0; i < n; i++) { cap[dirs[i]][path[i]] -= f; cap[dirs[i] ^ 1][path[i] + step[dirs[i]]] += f; }
        ex[s] -= f; ex[p] += f;
      }
    }
  }
  return Uint8Array.from(lev, l => (l >= 0 ? 1 : 0));
}

const SIDE = 320;
export function segment(d, W, H, strength) {
  const s = Math.min(1, SIDE / Math.max(W, H)), w = Math.max(8, Math.round(W * s)), h = Math.max(8, Math.round(H * s)), N = w * h;
  const px = new Float32Array(N * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // average each block
    const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w)), y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h));
    let r = 0, g = 0, b = 0, c = 0;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * W + i) * 4; r += d[p]; g += d[p + 1]; b += d[p + 2]; c++; }
    const p = (y * w + x) * 3; // square root spreads out dark shades
    px[p] = Math.sqrt(r / c / 255) * 255; px[p + 1] = Math.sqrt(g / c / 255) * 255; px[p + 2] = Math.sqrt(b / c / 255) * 255;
  }
  // One flat colour: there is nothing to separate.
  let flat = true;
  for (let c = 0; c < 3 && flat; c++) {
    let lo = Infinity, hi = -Infinity;
    for (let p = c; p < N * 3; p += 3) { if (px[p] < lo) lo = px[p]; if (px[p] > hi) hi = px[p]; }
    if (hi - lo > 6) flat = false;
  }
  if (flat) return null;
  let beta = 0, cnt = 0;
  const diff = (p, q) => (px[p * 3] - px[q * 3]) ** 2 + (px[p * 3 + 1] - px[q * 3 + 1]) ** 2 + (px[p * 3 + 2] - px[q * 3 + 2]) ** 2;
  for (let p = 0; p < N; p++) { if (p % w < w - 1) { beta += diff(p, p + 1); cnt++; } if (p + w < N) { beta += diff(p, p + w); cnt++; } }
  beta = 1 / (2 * beta / cnt + 1e-6);
  const right = new Float32Array(N), down = new Float32Array(N), G = 30;
  for (let p = 0; p < N; p++) { if (p % w < w - 1) right[p] = 1 + G * Math.exp(-beta * diff(p, p + 1)); if (p + w < N) down[p] = 1 + G * Math.exp(-beta * diff(p, p + w)); }

  const place = new Float32Array(N); // the item is probably in the middle
  const fg = new Int32Array(N), bg = new Int32Array(N);
  let nf = 0, nb = 0;
  for (let p = 0; p < N; p++) {
    const x = ((p % w) + 0.5) / w * 2 - 1, y = (((p / w) | 0) + 0.5) / h * 2 - 1;
    const r = Math.max(Math.abs(x), Math.abs(y));
    place[p] = 2 - 4 * Math.hypot(x * 0.9, y) ** 2;
    if (Math.hypot(x, y) < 0.4) fg[nf++] = p;
    if (r > 0.88) bg[nb++] = p;
  }
  let keep = null, want;
  const lean = (50 - strength) / 25;
  for (let round = 0; round < 4; round++) {
    const F = learn(px, fg, nf), B = learn(px, bg, nb);
    want = new Float32Array(N);
    for (let p = 0; p < N; p++) want[p] = Math.max(-15, Math.min(15, cost(B, px[p * 3], px[p * 3 + 1], px[p * 3 + 2]) - cost(F, px[p * 3], px[p * 3 + 1], px[p * 3 + 2]))) + place[p] + lean;
    keep = middle(cut(want, right, down, w, h), w, h);
    nf = nb = 0;
    for (let p = 0; p < N; p++) if (keep[p]) fg[nf++] = p; else bg[nb++] = p;
    if (nf < N * 0.02 || nb < N * 0.02) return null;
  }
  return { keep: tidy(keep, want, w, h), w, h };
}
// Labels connected areas; calls each(mark, value, info) once per area.
function areas(m, w, h, each) {
  const N = w * h, id = new Int32Array(N), q = new Int32Array(N);
  let n = 0;
  for (let s = 0; s < N; s++) {
    if (id[s]) continue;
    const v = m[s]; let a = 0, z = 0, weight = 0, edge = false;
    id[s] = ++n; q[z++] = s;
    const go = t => { if (!id[t] && m[t] === v) { id[t] = n; q[z++] = t; } };
    while (a < z) {
      const p = q[a++], x = p % w, y = (p / w) | 0;
      weight += Math.max(0, 1 - Math.hypot(x / w * 2 - 1, y / h * 2 - 1));
      if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      if (x) go(p - 1); if (x < w - 1) go(p + 1); if (y) go(p - w); if (y < h - 1) go(p + w);
    }
    each(n, v, { weight, edge, size: z });
  }
  return id;
}
// Keep the piece with the most weight near the middle, then fill small holes in it (logos, prints).
function middle(m, w, h) {
  let best = 0, top = -1;
  const id = areas(m, w, h, (n, v, a) => { if (v && a.weight > top) { top = a.weight; best = n; } });
  const one = Uint8Array.from(id, i => (i === best ? 1 : 0));
  const hole = new Set();
  const id2 = areas(one, w, h, (n, v, a) => { if (!v && !a.edge && a.size < w * h * 0.03) hole.add(n); });
  return one.map((v, p) => (v || hole.has(id2[p]) ? 1 : 0));
}
// Grow (v = 1) or shrink (v = 0) by a round brush. Outside the photo counts as "same as the edge".
function brush(m, w, h, R, v) {
  const out = m.slice(), spots = [];
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= R * R + 1) spots.push([x, y]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (m[p] !== v || !((x && m[p - 1] !== v) || (x < w - 1 && m[p + 1] !== v) || (y && m[p - w] !== v) || (y < h - 1 && m[p + w] !== v))) continue;
    for (const [i, j] of spots) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = v; }
  }
  return out;
}
// Close narrow gaps (collar tape), then shave off thin spikes.
function tidy(m, want, w, h) {
  const closed = brush(brush(m, w, h, 4, 1), w, h, 4, 0);
  // A gap that clearly shows background (between trouser legs) stays open.
  m = middle(m.map((v, p) => (v || (closed[p] && want[p] > -5) ? 1 : 0)), w, h);
  return middle(brush(brush(m, w, h, 5, 0), w, h, 5, 1), w, h);
}
// Smooth, full-size transparency (0-255) from the small mask.
export function alpha({ keep, w, h }, W, H) {
  let a = Float32Array.from(keep);
  for (let n = 0; n < 2; n++) for (const [st, lim, at] of [[1, w, p => p % w], [w, h, p => (p / w) | 0]]) {
    const b = new Float32Array(a.length);
    for (let p = 0; p < a.length; p++) { let t = 0; const c = at(p); for (let i = -2; i <= 2; i++) t += a[p + (Math.max(0, Math.min(lim - 1, c + i)) - c) * st]; b[p] = t / 5; }
    a = b;
  }
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * h / H - 0.5)), y0 = fy | 0, y1 = Math.min(h - 1, y0 + 1), v = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * w / W - 0.5)), x0 = fx | 0, x1 = Math.min(w - 1, x0 + 1), u = fx - x0;
      const t = (a[y0 * w + x0] * (1 - u) + a[y0 * w + x1] * u) * (1 - v) + (a[y1 * w + x0] * (1 - u) + a[y1 * w + x1] * u) * v;
      out[y * W + x] = (t - 0.5) * 4 * 255 + 100; // sharp but not jagged, pulled in slightly
    }
  }
  return out;
}
