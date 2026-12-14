'use strict';

// A tiny PGS (Blu-ray picture subtitle) stream, built by hand — ffmpeg can't
// encode PGS, so tests have no other way to get one. Each cue is a solid
// rectangle in palette colour 1, shown from `start` to `end` (seconds).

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

function ods(w, h) {
  const line = Buffer.from([0x00, 0xC0 | (w >> 8), w & 0xff, 0x01, 0x00, 0x00]);   // w pixels of colour 1, end of line
  const rle = Buffer.concat(Array(h).fill(line));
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
    parts.push(segment(0x15, c.start, ods(c.w, c.h)));
    parts.push(segment(0x80, c.start, Buffer.alloc(0)));
    // Cleared at its end: a composition with no objects.
    parts.push(segment(0x16, c.end, pcs(width, height, n++, 0x00, [])));
    parts.push(segment(0x17, c.end, wds(c.x, c.y, c.w, c.h)));
    parts.push(segment(0x80, c.end, Buffer.alloc(0)));
  }
  return Buffer.concat(parts);
}

module.exports = { makeSup };
