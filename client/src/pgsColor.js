// Blu-ray subtitle colours, put right for libpgs.
//
// A PGS palette is in TV range — Y from 16 (black) to 235 (white), BT.709
// for HD, BT.601 for SD — but libpgs converts it as full range (0–255,
// BT.601): white came out as grey 235, black outlines as grey 16, and the
// shades between them muddy. Each palette entry is rewritten here so that
// libpgs's own conversion lands on the right colour. The .sup itself on the
// server stays as it is.

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** The right RGB for a TV-range YCbCr palette entry. */
export function pgsToRgb(y, cb, cr, hd = true) {
  const yy = 1.164383 * (y - 16);
  const u = cb - 128, v = cr - 128;
  return hd
    ? [clamp(yy + 1.792741 * v), clamp(yy - 0.213249 * u - 0.532909 * v), clamp(yy + 2.112402 * u)]
    : [clamp(yy + 1.596027 * v), clamp(yy - 0.391762 * u - 0.812968 * v), clamp(yy + 2.017232 * u)];
}

/** RGB as the full-range BT.601 YCbCr that libpgs turns back into that RGB. */
export function rgbToFullRange([r, g, b]) {
  return {
    y: clamp(0.299 * r + 0.587 * g + 0.114 * b),
    cb: clamp(128 - 0.168736 * r - 0.331264 * g + 0.5 * b),
    cr: clamp(128 + 0.5 * r - 0.418688 * g - 0.081312 * b),
  };
}

/** A copy of a .sup with every palette rewritten (see above). */
export function fixPgsColours(buffer) {
  const b = new Uint8Array(buffer.slice(0));
  let height = 1080;
  for (let i = 0; i + 13 <= b.length;) {
    if (b[i] !== 0x50 || b[i + 1] !== 0x47) break;   // "PG": a segment starts here
    const type = b[i + 10];
    const size = (b[i + 11] << 8) | b[i + 12];
    const d = i + 13;
    if (type === 0x16 && size >= 4) height = (b[d + 2] << 8) | b[d + 3];   // composition: the video's size
    if (type === 0x14) {
      // Palette: id, version, then entries of id, Y, Cr, Cb, alpha.
      for (let e = d + 2; e + 5 <= d + size; e += 5) {
        const full = rgbToFullRange(pgsToRgb(b[e + 1], b[e + 3], b[e + 2], height > 576));
        b[e + 1] = full.y;
        b[e + 2] = full.cr;
        b[e + 3] = full.cb;
      }
    }
    i = d + size;
  }
  return b.buffer;
}
