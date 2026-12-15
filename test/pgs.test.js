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
// The English one starts late (100 s), as real ones do: its timing must survive the copy.
fs.writeFileSync(sup, makeSup([{ start: 100, end: 103, x: 440, y: 600, w: 400, h: 60 }]));
// -copyts: ffmpeg would otherwise start each input at 0, moving the subtitles.
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', v, '-copyts', '-i', sup, '-copyts', '-i', sup, '-map', '0', '-map', '1', '-map', '2', '-c', 'copy',
  '-copyts', '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=fre', file]);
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
  // Its first subtitle still at 100 s (PTS, 90 kHz, after "PG").
  assert.ok(Math.abs(bytes.readUInt32BE(2) / 90000 - 100) < 0.1, 'timing kept');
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
  assert.equal(r.pending, true);
  assert.equal(typeof r.progress, 'number', 'with how far it is');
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

test('a copy that fails says why, once — and is not started again on every ask', async () => {
  // A second film whose probe names a picture track the file doesn't have.
  const copy = path.join(path.dirname(file), 'Pgs.Film.2024.copy.mkv');
  fs.copyFileSync(file, copy);
  db.prepare("INSERT INTO movies (id, title, year, status) VALUES (2, 'Broken Pgs', 2024, 'done')").run();
  const row = await media.record('movie', 2, copy);
  const info = JSON.parse(row.probe);
  info.streams.push({ index: 9, codec_type: 'subtitle', codec_name: 'hdmv_pgs_subtitle', tags: { language: 'ger' } });
  media.rows.update('movie', 2, { probe: JSON.stringify(info) });
  const broken = media.rows.get('movie', 2);
  const ger = media.listSubtitles(broken).find(s => s.id === 's9');
  await assert.rejects(media.supFor(broken, ger.id, { waitMs: 30_000 }), (e) => e.status === 500 && /couldn't be copied out of the video/.test(e.message));
  const t0 = Date.now();
  await assert.rejects(media.supFor(broken, ger.id, { waitMs: 30_000 }), /couldn't be copied out/);
  assert.ok(Date.now() - t0 < 200, 'answered from the failure, not a new pass');
});
