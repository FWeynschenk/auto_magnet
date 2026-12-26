'use strict';

// A whole show (or season) at once: watched, unwatched from the start, or
// deleted from disk; recently added grouped by show; what lists sort by.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { freshDb, tmpdir } = require('./helpers');

freshDb();
process.env.AMAGNET_NO_SCHEDULER = '1';
const { db, settings } = require('../server/db');
const progress = require('../server/progress');

const lib = tmpdir();
const SHOWS = path.join(lib, 'Series');
settings.set('shows_path', SHOWS);
settings.set('movie_path', path.join(lib, 'Movies'));
db.prepare("INSERT INTO users (id, username, password_hash, role) VALUES (1, 'admin', 'x', 'admin')").run();
db.prepare("INSERT INTO shows (id, tmdb_id, title, first_air_year) VALUES (1, 10, 'Bulk Show', 1999), (2, 20, 'Other Show', 2010)").run();
const eps = [];
let n = 0;
for (const [s, e] of [[1, 1], [1, 2], [2, 1], [2, 2]]) {
  const id = ++n;
  const file = path.join(SHOWS, 'Bulk Show', `Bulk.Show.S0${s}E0${e}.mkv`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(1000));
  db.prepare("INSERT INTO episodes (id, show_id, season, episode, status, completed_at) VALUES (?, 1, ?, ?, 'done', ?)").run(id, s, e, `2026-12-0${id}`);
  require('../server/media').rows.upsert('episode', id, { path: file, size: 1000, plan: 'direct', plan_reason: 'x', probe: '{"streams":[],"format":{}}' });
  eps.push({ id, file });
}
db.prepare("INSERT INTO episodes (id, show_id, season, episode, status, completed_at) VALUES (9, 2, 1, 1, 'done', '2026-12-20')").run();
db.prepare("INSERT INTO movies (id, title, year, status, completed_at) VALUES (1, 'A Film', 2020, 'done', '2026-12-10')").run();

const app = express();
app.use(express.json());
app.use((req, _res, next) => { req.user = { id: 1, username: 'admin', role: 'admin' }; next(); });
app.use('/api/watch', require('../server/api/watch'));
let base;
const srv = app.listen(0);
test.before(() => { base = `http://127.0.0.1:${srv.address().port}/api/watch`; });
test.after(() => srv.close());
const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const get = async (p) => (await fetch(base + p)).json();

test('a whole show watched; then unwatched, half-way points gone too', async () => {
  progress.report(1, 'episode', 3, { position: 600, duration: 1500 });   // half-way through S02E01
  assert.equal((await post('/shows/1/watched', { watched: true })).updated, 4);
  for (const { id } of eps) assert.equal(progress.get(1, 'episode', id).watched, 1);
  assert.equal((await post('/shows/1/watched', { watched: false })).updated, 4);
  for (const { id } of eps) {
    const p = progress.get(1, 'episode', id);
    assert.equal(p.watched, 0);
    assert.equal(p.position, 0, 'from the beginning again');
  }
});

test("recently added: a show's episodes together, a lone one stays an episode", async () => {
  const home = await get('/home');
  const kinds = home.recentGroups.map(g => `${g.kind}:${g.id}`);
  assert.deepEqual(kinds, ['episode:9', 'movie:1', 'group:1'], 'newest first; Bulk Show as one');
  const g = home.recentGroups.find(x => x.kind === 'group');
  assert.equal(g.count, 4);
  assert.deepEqual(g.seasons, [1, 2]);
  assert.equal(g.unwatched, 4);
  assert.ok(Array.isArray(home.recent) && home.recent.length === 6, 'the ungrouped list stays, for the app');
});

test('lists carry what they sort by', async () => {
  const shows = await get('/shows');
  const bulk = shows.find(s => s.id === 1);
  assert.equal(bulk.year, 1999);
  assert.ok(bulk.last_watched, 'when last watched');
  const movies = await get('/movies');
  assert.equal(movies[0].added_at, '2026-12-10');
});

test('delete a season, then the rest of the show', async () => {
  const r1 = await post('/shows/1/delete', { season: 1 });
  assert.equal(r1.deleted, 2);
  assert.ok(!fs.existsSync(eps[0].file) && !fs.existsSync(eps[1].file));
  assert.ok(fs.existsSync(eps[2].file), 'season 2 untouched');
  const r2 = await post('/shows/1/delete', {});
  assert.equal(r2.deleted, 2);
  assert.ok(!fs.existsSync(eps[2].file) && !fs.existsSync(eps[3].file));
  const statuses = db.prepare('SELECT status FROM episodes WHERE show_id = 1').all().map(r => r.status);
  assert.deepEqual([...new Set(statuses)], ['deleted'], 'not downloaded again');
  assert.equal(db.prepare('SELECT status FROM episodes WHERE id = 9').get().status, 'done', 'another show untouched');
});
