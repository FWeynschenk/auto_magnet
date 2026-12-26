'use strict';

// Whole-series packs that name the season by folder and the episode by
// number — Red Dwarf played the same few files for every episode, the
// largest in the pack, since none of its names said S01E02.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { freshDb, tmpdir } = require('./helpers');

freshDb();
const { db, settings, seasonCache } = require('../server/db');
const { fileBelongsTo, seasonIn, episodeIn } = require('../server/identity');
const media = require('../server/media');

const lib = tmpdir();
const SHOWS = path.join(lib, 'Series');
settings.set('shows_path', SHOWS);
settings.set('movie_path', path.join(lib, 'Movies'));
db.prepare("INSERT INTO shows (id, tmdb_id, title) VALUES (1, 326, 'Red Dwarf')").run();
seasonCache.set(326, 1, { episodes: [{ episode_number: 1, name: 'The End' }, { episode_number: 2, name: 'Future Echoes' }] }, false);
const rows = [[1, 1, 1], [2, 1, 2], [3, 2, 1], [4, 3, 1], [5, 3, 2]];
for (const [id, s, e] of rows) db.prepare("INSERT INTO episodes (id, show_id, season, episode, status) VALUES (?, 1, ?, ?, 'done')").run(id, s, e);
const ep = (id) => media.itemFor('episode', id);
const at = (rel) => path.join(SHOWS, 'Red Dwarf', rel);

test('season from a folder, roman numerals too; episode from the number', () => {
  assert.equal(seasonIn('Red Dwarf - Series III'), 3);
  assert.equal(seasonIn('Season 02'), 2);
  assert.equal(seasonIn('S03'), 3);
  assert.equal(seasonIn('Red Dwarf Series VIII (1999)'), 8);
  assert.equal(seasonIn('Ghosts'), null);
  assert.equal(seasonIn('Red Dwarf'), null);
  assert.equal(episodeIn('01 - Backwards', 3), 1);
  assert.equal(episodeIn('Red Dwarf - 02 - Better Than Life', 2), 2);
  assert.equal(episodeIn('Episode 5', 2), 5);
  assert.equal(episodeIn('E03 - Polymorph', 3), 3);
  assert.equal(episodeIn('301 Backwards', 3), 1);
  assert.equal(episodeIn('301 Backwards', 2), null, '301 is season 3');
  assert.equal(episodeIn('Red Dwarf 1080p', 1), null);
  assert.equal(episodeIn('1988 - Behind the scenes', 1), null, 'a year is no episode');
});

test('a pack named by folder and number: each episode is its own file', () => {
  assert.equal(fileBelongsTo(ep(4), at('Red Dwarf - Series III/01 - Backwards.avi'), [SHOWS]), 'yes');
  assert.equal(fileBelongsTo(ep(1), at('Red Dwarf - Series III/01 - Backwards.avi'), [SHOWS]), 'no', 'S01E01 is not series III');
  assert.equal(fileBelongsTo(ep(5), at('Red Dwarf - Series III/01 - Backwards.avi'), [SHOWS]), 'no', 'E02 is not 01');
  assert.equal(fileBelongsTo(ep(3), at('Season 2/Episode 01.mkv'), [SHOWS]), 'yes');
  assert.equal(fileBelongsTo(ep(4), at('S03/E01 - Backwards.mkv'), [SHOWS]), 'yes');
  assert.equal(fileBelongsTo(ep(1), at('Series 1/101 - The End.avi'), [SHOWS]), 'yes');
  // No number, but its season and its title.
  assert.equal(fileBelongsTo(ep(1), at('Series 1/The End.avi'), [SHOWS]), 'yes');
  assert.equal(fileBelongsTo(ep(2), at('Series 1/The End.avi'), [SHOWS]), 'unknown');
  // The usual names as before.
  assert.equal(fileBelongsTo(ep(4), at('Red.Dwarf.S03E01.720p.mkv'), [SHOWS]), 'yes');
  assert.equal(fileBelongsTo(ep(1), at('Red.Dwarf.S03E01.720p.mkv'), [SHOWS]), 'no');
});

const PACK = [
  { name: 'Red Dwarf Complete/Red Dwarf - Series I/01 - The End.avi', length: 350e6 },
  { name: 'Red Dwarf Complete/Red Dwarf - Series I/02 - Future Echoes.avi', length: 351e6 },
  { name: 'Red Dwarf Complete/Red Dwarf - Series II/01 - Kryten.avi', length: 352e6 },
  { name: 'Red Dwarf Complete/Red Dwarf - Series III/01 - Backwards.avi', length: 700e6 },
  { name: 'Red Dwarf Complete/Red Dwarf - Series III/02 - Marooned.avi', length: 699e6 },
];
const dl = path.join(SHOWS, 'Red Dwarf');

test('picking from the whole pack: the right file for each, never "the largest"', () => {
  const want = { 1: 'Series I/01', 2: 'Series I/02', 3: 'Series II/01', 4: 'Series III/01', 5: 'Series III/02' };
  for (const [id] of rows) {
    const f = media.pickFile(PACK, ep(id), { dir: dl, trusted: true });
    assert.ok(f && f.name.includes(want[id]), `episode ${id}: ${f?.name}`);
  }
});

test("a pack whose names can't be read: nothing picked, and not called a wrong download", () => {
  const unreadable = [{ name: 'RD/a.avi', length: 350e6 }, { name: 'RD/b.avi', length: 351e6 }, { name: 'RD/c.avi', length: 352e6 }];
  assert.equal(media.pickFile(unreadable, ep(1), { dir: dl, trusted: true }), null);
  assert.equal(media.packUnclear(unreadable, ep(1), { dir: dl }), true);
  // One episode's own torrent with an extra: its main video, as before.
  const single = [{ name: 'x/video.mkv', length: 900e6 }, { name: 'x/behind the scenes.mkv', length: 90e6 }];
  assert.equal(media.pickFile(single, ep(1), { dir: dl, trusted: true }).name, 'x/video.mkv');
});

test('repair: episodes linked to the largest file get their own', async () => {
  const HASH = 'ab'.repeat(20);
  const probe = JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p' }], format: { format_name: 'avi' } });
  for (const f of PACK) { fs.mkdirSync(path.dirname(path.join(dl, f.name)), { recursive: true }); fs.writeFileSync(path.join(dl, f.name), 'x'); }
  const wrong = path.join(dl, PACK[3].name);   // what every episode was linked to
  for (const [id] of rows) {
    db.prepare("UPDATE episodes SET torrent_hash = ?, torrent_id = 7, torrent_origin = 'added', completed_at = '2026-12-01' WHERE id = ?").run(HASH, id);
    media.rows.upsert('episode', id, { path: wrong, size: 1, plan: 'remux', plan_reason: 'x', probe });
  }
  const fakeTx = {
    resolveTarget: (n) => ({ name: n || 'default' }),
    listTorrents: async () => [{ id: 7, hashString: HASH, name: 'Red Dwarf Complete', downloadDir: dl, percentDone: 1, files: PACK }],
    getTorrentInfo: async () => ({ id: 7, hash: HASH, name: 'Red Dwarf Complete', downloadDir: dl, percentDone: 1, files: PACK.map(f => ({ ...f, wanted: true })) }),
    purgeTorrent: async () => { throw new Error('nothing may be removed'); },
  };
  await require('../server/relink').repairLibrary({ tx: fakeTx });
  // The wrong links are dropped (the right file is recorded at the next
  // look-up, from the torrent: picked as tested above); S03E01's, which was
  // its own file all along, stays. Nothing is replaced or removed.
  for (const [id] of rows) {
    const r = media.rows.get('episode', id);
    if (id === 4) assert.equal(r?.path, wrong, 'S03E01 keeps its own file');
    else assert.equal(r, undefined, `episode ${id}: the link to S03E01's file is dropped`);
    const e = db.prepare('SELECT status, torrent_hash FROM episodes WHERE id = ?').get(id);
    assert.equal(e.status, 'done');
    assert.equal(e.torrent_hash, HASH, 'still on its pack');
  }
});

// The real Red Dwarf pack: proper S01E02 names in "Season N" folders under a
// "S01-S12" folder, and the feature-length special — named with no episode,
// and the largest file — beside them. Every episode was linked to the special.
const BONE = 'Red Dwarf S01-S12 1988-2020 1080p BluRay HEVC x265 BONE';
const REAL = [
  { name: `${BONE}/Season 1/Red Dwarf S01E01 The End 1080p BluRay HEVC x265 BONE.mkv`, length: 500e6 },
  { name: `${BONE}/Season 1/Red Dwarf S01E02 Future Echoes 1080p BluRay HEVC x265 BONE.mkv`, length: 501e6 },
  { name: `${BONE}/Season 2/Red Dwarf S02E01 Kryten 1080p BluRay HEVC x265 BONE.mkv`, length: 502e6 },
  { name: `${BONE}/Season 3/Red Dwarf S03E01 Backwards 1080p BluRay HEVC x265 BONE.mkv`, length: 503e6 },
  { name: `${BONE}/Season 3/Red Dwarf S03E02 Marooned 1080p BluRay HEVC x265 BONE.mkv`, length: 504e6 },
  { name: `${BONE}/Red Dwarf The Promised Land 2020 1080p BluRay HEVC x265 5.1 BONE.mkv`, length: 1500e6 },
];

test('the real pack: "S01-S12" is no season, and the big special is no episode', () => {
  assert.equal(seasonIn(BONE), null);
  const special = path.join(dl, REAL[5].name);
  for (const [id] of rows) assert.notEqual(fileBelongsTo(ep(id), special, [SHOWS]), 'yes');
  const want = { 1: 'S01E01', 2: 'S01E02', 3: 'S02E01', 4: 'S03E01', 5: 'S03E02' };
  for (const [id] of rows) assert.ok(media.pickFile(REAL, ep(id), { dir: dl, trusted: true }).name.includes(want[id]), `episode ${id}`);
});

test('repair: every episode linked to the special is unlinked from it', async () => {
  const HASH = 'cd'.repeat(20);
  const probe = JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'hevc', pix_fmt: 'yuv420p10le' }], format: { format_name: 'matroska' } });
  for (const f of REAL) { fs.mkdirSync(path.dirname(path.join(dl, f.name)), { recursive: true }); fs.writeFileSync(path.join(dl, f.name), 'x'); }
  const special = path.join(dl, REAL[5].name);
  for (const [id] of rows) {
    db.prepare("UPDATE episodes SET torrent_hash = ?, torrent_id = 8, torrent_origin = 'added' WHERE id = ?").run(HASH, id);
    media.rows.upsert('episode', id, { path: special, size: 1, plan: 'transcode', plan_reason: 'x', probe });
  }
  const fakeTx = {
    resolveTarget: (n) => ({ name: n || 'default' }),
    listTorrents: async () => [{ id: 8, hashString: HASH, name: BONE, downloadDir: dl, percentDone: 1, files: REAL }],
    getTorrentInfo: async () => ({ id: 8, hash: HASH, name: BONE, downloadDir: dl, percentDone: 1, files: REAL.map(f => ({ ...f, wanted: true })) }),
    purgeTorrent: async () => { throw new Error('nothing may be removed'); },
  };
  await require('../server/relink').repairLibrary({ tx: fakeTx });
  for (const [id] of rows) {
    assert.equal(media.rows.get('episode', id), undefined, `episode ${id} no longer plays the special`);
    const e = db.prepare('SELECT status, torrent_hash FROM episodes WHERE id = ?').get(id);
    assert.equal(e.status, 'done');
    assert.equal(e.torrent_hash, HASH);
  }
  // Run again: nothing more to do (the next look-up records each one's own file).
  const again = await require('../server/relink').repairLibrary({ tx: fakeTx });
  assert.equal(again.dropped, 0);
});
