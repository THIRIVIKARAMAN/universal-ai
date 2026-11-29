// Classic photo sharpening, blur removal and resizing: plain image processing, no AI model.
// Used by the chat's photo edits. (The neural photo models in superres.js, matting.js and
// facerestore.js are switched off in this build, so that all of the app's AI runs through
// Firebase AI Logic; see src/config.js.)
import { deblurPixels } from "./deblur.js";

function toCanvas(src, w = src.naturalWidth || src.width, h = src.naturalHeight || src.height) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingQuality = "high";
  x.drawImage(src, 0, 0, w, h);
  return c;
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / n;
      s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Smart sharpen: boosts real edges, skips noise, stops halos. amount 0..2. */
export function smartSharpen(source, { amount = 1, radius = 0 } = {}) {
  const c = toCanvas(source);
  const w = c.width, h = c.height, n = w * h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const r = radius || Math.max(1, Math.round(Math.min(w, h) / 600));
  // Three box blurs ~ a Gaussian blur.
  const blur = boxBlur(boxBlur(boxBlur(L, w, h, r), w, h, r), w, h, r);
  for (let i = 0; i < n; i++) {
    const detail = L[i] - blur[i], mag = Math.abs(detail);
    // Noise gate: tiny differences are mostly noise; real edges are bigger.
    const gate = Math.min(1, Math.max(0, (mag - 2) / 6));
    let v = L[i] + amount * 1.6 * detail * gate;
    // Halo control: stay within the 3x3 neighbourhood's range (plus a little).
    const x = i % w, y = (i / w) | 0;
    let lo = 255, hi = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.min(w - 1, Math.max(0, x + dx)), yy = Math.min(h - 1, Math.max(0, y + dy));
      const l = L[yy * w + xx];
      if (l < lo) lo = l; if (l > hi) hi = l;
    }
    v = Math.min(hi + 4, Math.max(lo - 4, v));
    const delta = v - L[i];
    d[i * 4] += delta; d[i * 4 + 1] += delta; d[i * 4 + 2] += delta;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function luma(c) {
  const d = c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  const L = new Float32Array(c.width * c.height);
  for (let i = 0; i < L.length; i++) L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return L;
}

/** Sharpness score: average edge strength (higher = crisper). */
export function sharpness(c) {
  const w = c.width, h = c.height, L = luma(c);
  let s = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; s += Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + w] - L[i - w]); }
  return s / ((w - 2) * (h - 2));
}

function prepare(source, maxPixels) {
  let w = source.naturalWidth || source.width, h = source.naturalHeight || source.height;
  if (w * h > maxPixels) { const k = Math.sqrt(maxPixels / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
  const c = toCanvas(source, w, h);
  return { c, ctx: c.getContext("2d", { willReadFrequently: true }), w, h };
}

/** High-quality resize (no AI): enlarges in steps of 2x with smooth interpolation, then a light sharpen. */
export function resizeClassic(source, scale = 2) {
  let c = toCanvas(source);
  const W = c.width * scale, H = c.height * scale;
  while (c.width < W) c = toCanvas(c, Math.min(W, c.width * 2), Math.min(H, c.height * 2));
  return smartSharpen(c, { amount: 0.5 });
}

/**
 * Remove blur with deconvolution, in a background worker. Returns { canvas, kind, sigma }:
 * "focus" undone; "heavy" reversed as far as is safe (no halos); "shake"/"light" sharpened gently;
 * "sharp" left unchanged.
 */
export async function removeBlurClassic(source, { maxPixels = 2_000_000 } = {}) {
  const { c, ctx, w, h } = prepare(source, maxPixels);
  const run = (force) => new Promise((resolve, reject) => {
    const img = ctx.getImageData(0, 0, w, h);
    const worker = new Worker(new URL("./deblur-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (e) => { resolve(e.data); worker.terminate(); };
    worker.onerror = (e) => { reject(e); worker.terminate(); };
    worker.postMessage({ data: img.data.buffer, w, h, force }, [img.data.buffer]);
  });
  let res;
  try { res = await run(); if (res.kind === "heavy") res = { ...(await run(Math.min(res.sigma, 2.4))), kind: "heavy", sigma: res.sigma }; }
  catch (e) {
    console.warn("Background deblur unavailable, running on the page", e);
    const img = ctx.getImageData(0, 0, w, h);
    res = deblurPixels(img.data, w, h);
    if (res.kind === "heavy") { const s = res.sigma; res = { ...deblurPixels(img.data, w, h, { force: Math.min(s, 2.4) }), kind: "heavy", sigma: s }; }
    res.data = img.data.buffer;
  }
  if (res.kind === "sharp") return { canvas: c, kind: res.kind, sigma: res.sigma };
  if (res.kind === "shake" || res.kind === "light") return { canvas: smartSharpen(c, { amount: res.kind === "shake" ? 1.3 : 0.6 }), kind: res.kind, sigma: res.sigma };
  ctx.putImageData(new ImageData(new Uint8ClampedArray(res.data), w, h), 0, 0);
  return { canvas: res.kind === "heavy" ? smartSharpen(c, { amount: 0.6 }) : c, kind: res.kind, sigma: res.sigma };
}
