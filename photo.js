// Photo work: shrinking, cutting out a plain background, and keeping pictures on this device.
import { COLOURS } from './logic.js';
import { segment, alpha } from './segment.js';

/* ---------- pure pixel work (testable in Node) ---------- */
const median = list => list.sort((a, b) => a - b)[list.length >> 1];

// Finds the item in the middle of RGBA pixels. `strength` is 5–100: higher removes more.
// Returns { see: 0–255 per pixel, x, y, w, h }, or null when it can't tell the item from its surroundings.
export function cutout(d, w, h, strength) {
  const found = segment(d, w, h, strength);
  if (!found) return null;
  const see = alpha(found, w, h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1, kept = 0, centre = 0, middle = 0;
  for (let p = 0; p < w * h; p++) {
    const x = p % w, y = (p / w) | 0, mid = x > w / 3 && x < w * 2 / 3 && y > h / 3 && y < h * 2 / 3;
    if (mid) centre++;
    if (see[p] < 20) continue;
    kept++; if (mid) middle++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const share = kept / (w * h);
  // Nothing found, everything kept, or the middle thrown away: not a usable cut-out.
  if (share < 0.03 || share > 0.97 || middle < centre * 0.2) return null;
  return { see, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Closest named colour to the middle of the kept pixels.
export function guessColour(d, w, h, keep) {
  const rgb = [[], [], []];
  for (let p = 0; p < w * h; p += 7) if (!keep || keep[p] > 200) for (let n = 0; n < 3; n++) rgb[n].push(d[p * 4 + n]);
  if (!rgb[0].length) return 'White';
  const [r, g, b] = rgb.map(median);
  let best = 'White', gap = Infinity;
  for (const [name, hex] of Object.entries(COLOURS)) {
    const [R, G, B] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), m = (r + R) / 2;
    const dist = (2 + m / 256) * (r - R) ** 2 + 4 * (g - G) ** 2 + (2 + (255 - m) / 256) * (b - B) ** 2;
    if (dist < gap) { gap = dist; best = name; }
  }
  return best;
}

/* ---------- browser side ---------- */
const MAX = 800;

export async function openPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('no image'))), type, q));

// Returns { blob, colour, cut }. `cut` is false when the background couldn't be found.
export async function finishPhoto(source, remove, strength) {
  const { width: w, height: h } = source;
  const image = source.getContext('2d').getImageData(0, 0, w, h), d = image.data;
  const found = remove ? cutout(d, w, h, strength) : null;
  const colour = guessColour(d, w, h, found?.see);
  if (!found) return { blob: await toBlob(source, 'image/jpeg', 0.85), colour, cut: false };
  for (let p = 0; p < w * h; p++) d[p * 4 + 3] = found.see[p];
  const c = document.createElement('canvas');
  c.width = found.w; c.height = found.h;
  c.getContext('2d').putImageData(image, -found.x, -found.y);
  return { blob: await toBlob(c, 'image/png'), colour, cut: true };
}

/* ---------- picture store (IndexedDB) ---------- */
let opening;
// A dropped connection is reopened once before giving up.
const store = (mode, work) => attempt(mode, work).catch(() => { opening = null; return attempt(mode, work); });
function attempt(mode, work) {
  opening ||= new Promise((ok, no) => {
    const r = indexedDB.open('outfit-picker', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => {
      r.result.onclose = r.result.onversionchange = () => { r.result.close(); opening = null; };
      ok(r.result);
    };
    r.onerror = () => { opening = null; no(r.error); };
  });
  return opening.then(db => new Promise((ok, no) => {
    const t = db.transaction('photos', mode);
    const req = work(t.objectStore('photos'));
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('storage failed'));
  }));
}

// Saves all of them or none of them.
export const putPhotos = list => store('readwrite', s => { for (const { id, blob } of list) s.put({ id, blob, unused: 0 }); });
export const countPhotos = () => store('readonly', s => s.count());
export const getPhoto = id => store('readonly', s => s.get(id)).then(r => r?.blob || null);

// Clears pictures nothing uses, a day after they were first seen unused, so Undo and other tabs stay safe.
export async function tidyPhotos(used) {
  const now = Date.now();
  const all = await store('readonly', s => s.getAll());
  const change = all.filter(p => (used.has(p.id) ? p.unused : !p.unused || p.unused < now - 864e5));
  if (change.length) await store('readwrite', s => {
    for (const p of change) {
      if (used.has(p.id)) s.put({ ...p, unused: 0 });
      else if (!p.unused) s.put({ ...p, unused: now });
      else s.delete(p.id);
    }
  });
}

const urls = new Map();
export function photoUrl(id) {
  if (!urls.has(id)) urls.set(id, getPhoto(id).then(b => (b ? URL.createObjectURL(b) : '')).catch(() => { urls.delete(id); return ''; }));
  return urls.get(id);
}

export const blobToText = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

// Only real picture data is accepted from a backup file.
export function textToBlob(text) {
  const m = typeof text === 'string' && text.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/);
  if (!m) throw new Error('not a picture');
  return new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] });
}
