'use strict';

// A tiny PGS (Blu-ray picture subtitle) stream, built by hand — ffmpeg can't
// encode PGS, so tests have no other way to get one. Each cue is a solid
// rectangle (or, with shape: 'disc', a circle) in palette colour 1 — white,
// in TV range (Y 235) as on a disc — shown from `start` to `end` (seconds).

function segment(type, pts, data) {
  const head = Buffer.alloc(13);
  head.write('PG', 0, 'ascii');
  head.writeUInt32BE(Math.round(pts * 90000), 2);   // PTS, 90 kHz
  head.writeUInt32BE(0, 6);                          // DTS
  head.writeUInt8(type, 10);
  head.writeUInt16BE(data.length, 11);
  return Buffer.concat([head, data]);
}

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; }

function pcs(width, height, num, state, objects) {
  return Buffer.concat([u16(width), u16(height), Buffer.from([0x10]), u16(num), Buffer.from([state, 0, 0, objects.length]),
    ...objects.map(o => Buffer.concat([u16(0), Buffer.from([0, 0]), u16(o.x), u16(o.y)]))]);
}

function wds(x, y, w, h) { return Buffer.concat([Buffer.from([1, 0]), u16(x), u16(y), u16(w), u16(h)]); }

function pds() {
  // Entry 1: white (Y 235, Cr/Cb 128), opaque.
  return Buffer.from([0, 0, 1, 235, 128, 128, 255]);
}

/** A run of `n` pixels of `colour`, run-length coded as PGS does. */
function run(n, colour) {
  if (n <= 0) return Buffer.alloc(0);
  if (colour === 0) return n < 64 ? Buffer.from([0x00, n]) : Buffer.from([0x00, 0x40 | (n >> 8), n & 0xff]);
  return n < 64 ? Buffer.from([0x00, 0x80 | n, colour]) : Buffer.from([0x00, 0xC0 | (n >> 8), n & 0xff, colour]);
}

function ods(w, h, shape = 'box') {
  const rows = [];
  for (let y = 0; y < h; y++) {
    // A box: every pixel colour 1. A disc: colour 1 inside the circle, clear outside.
    let from = 0, to = w;
    if (shape === 'disc') {
      const r = Math.min(w, h) / 2, dy = y + 0.5 - h / 2;
      const half = Math.sqrt(Math.max(0, r * r - dy * dy));
      from = Math.round(w / 2 - half); to = Math.round(w / 2 + half);
    }
    rows.push(run(from, 0), run(to - from, 1), run(w - to, 0), Buffer.from([0x00, 0x00]));
  }
  const rle = Buffer.concat(rows);
  const len = rle.length + 4;
  return Buffer.concat([u16(0), Buffer.from([0, 0xC0, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]), u16(w), u16(h), rle]);
}

/** A .sup with these cues: [{ start, end, x, y, w, h }], on a width × height canvas. */
function makeSup(cues, { width = 1280, height = 720 } = {}) {
  const parts = [];
  let n = 0;
  for (const c of cues) {
    parts.push(segment(0x16, c.start, pcs(width, height, n++, 0x80, [{ x: c.x, y: c.y }])));
    parts.push(segment(0x17, c.start, wds(c.x, c.y, c.w, c.h)));
    parts.push(segment(0x14, c.start, pds()));
    parts.push(segment(0x15, c.start, ods(c.w, c.h, c.shape)));
    parts.push(segment(0x80, c.start, Buffer.alloc(0)));
    // Cleared at its end: a composition with no objects.
    parts.push(segment(0x16, c.end, pcs(width, height, n++, 0x00, [])));
    parts.push(segment(0x17, c.end, wds(c.x, c.y, c.w, c.h)));
    parts.push(segment(0x80, c.end, Buffer.alloc(0)));
  }
  return Buffer.concat(parts);
}

module.exports = { makeSup };
