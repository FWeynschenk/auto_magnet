'use strict';

// Picture subtitles (Blu-ray PGS): listed as drawable, copied out of the
// video as .sup for the web player, kept once copied.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { freshDb, tmpdir } = require('./helpers');
const { makeSup } = require('./pgs-fixture');

freshDb();
const { db, settings } = require('../server/db');
const media = require('../server/media');

const lib = tmpdir();
const dir = path.join(lib, 'Movies', 'Pgs.Film.2024');
fs.mkdirSync(dir, { recursive: true });
settings.set('movie_path', path.join(lib, 'Movies'));
settings.set('shows_path', path.join(lib, 'Series'));
const v = path.join(dir, 'v.mp4');
const sup = path.join(dir, 'eng.sup');
const file = path.join(dir, 'Pgs.Film.2024.1080p.BluRay.mkv');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=10', '-f', 'lavfi', '-i', 'sine=d=10',
  '-c:v', 'libx264', '-c:a', 'aac', '-shortest', v]);
fs.writeFileSync(sup, makeSup([{ start: 1, end: 3, x: 440, y: 600, w: 400, h: 60 }]));
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', v, '-i', sup, '-i', sup, '-map', '0', '-map', '1', '-map', '2', '-c', 'copy',
  '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=fre', file]);
fs.rmSync(v); fs.rmSync(sup);
db.prepare("INSERT INTO movies (id, title, year, status) VALUES (1, 'Pgs Film', 2024, 'done')").run();

test('PGS tracks are listed as pictures the player draws — not as text', async () => {
  const row = await media.record('movie', 1, file);
  const subs = media.listSubtitles(row).filter(s => s.source === 'embedded');
  assert.equal(subs.length, 2);
  for (const s of subs) {
    assert.equal(s.picture, true);
    assert.equal(s.available, false, 'other players (the app) still see it as not loadable as text');
  }
  await assert.rejects(media.vttFor(row, subs[0].id), /can't be shown as text/);
});

test('copied out once, every track in one pass, then served from disk', async () => {
  const row = media.rows.get('movie', 1);
  const [eng, fre] = media.listSubtitles(row).filter(s => s.picture);
  const r = await media.supFor(row, eng.id, { waitMs: 60_000 });
  assert.ok(r.file);
  const bytes = fs.readFileSync(r.file);
  assert.equal(bytes.subarray(0, 2).toString(), 'PG', 'a PGS stream');
  assert.ok(bytes.length > 100);
  // The other language came out in the same pass: no wait at all.
  const t0 = Date.now();
  const r2 = await media.supFor(row, fre.id, { waitMs: 0 });
  assert.ok(r2.file && Date.now() - t0 < 100);
});

test('a long copy answers pending instead of holding the request', async () => {
  const row = media.rows.get('movie', 1);
  const eng = media.listSubtitles(row).find(s => s.picture);
  for (const n of fs.readdirSync(path.join(media.WEB_ROOT, 'subs', 'movie-1'))) fs.rmSync(path.join(media.WEB_ROOT, 'subs', 'movie-1', n));
  const r = await media.supFor(row, eng.id, { waitMs: 0 });
  assert.deepEqual(r, { pending: true });
  // …and it is there a moment later.
  let done = null;
  for (let i = 0; i < 100 && !done; i++) { await new Promise(res => setTimeout(res, 100)); done = (await media.supFor(row, eng.id)).file; }
  assert.ok(done);
});

test('kept once the original is removed after seeding', async () => {
  const row = media.rows.get('movie', 1);
  const eng = media.listSubtitles(row).find(s => s.picture);
  // As the seed cleanup snapshots it: the subtitles it kept.
  const kept = media.listSubtitles(row).filter(s => s.picture).map(({ file, stream, ...rest }) => rest);
  const removed = { ...row, original_removed_at: new Date().toISOString(), subs_snapshot: JSON.stringify(kept) };
  assert.ok((await media.supFor(removed, eng.id)).file);
});
