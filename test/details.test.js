'use strict';

// Film and show pages: TMDB's description, backdrop and genres, fetched once
// and kept; never a long wait for them.

const test = require('node:test');
const assert = require('node:assert/strict');
const { freshDb } = require('./helpers');

freshDb();
const { db, movies, settings } = require('../server/db');
const tmdb = require('../server/tmdb');
const { withDetails } = require('../server/details');

db.prepare("INSERT INTO movies (id, tmdb_id, title, year, status) VALUES (1, 603, 'The Matrix', 1999, 'done'), (2, 604, 'Slow One', 2003, 'done')").run();
let calls = 0;
tmdb.getMovieDetails = async (id) => {
  calls++;
  if (id === 604) await new Promise(r => setTimeout(r, 4500));
  return { overview: 'A hacker learns the truth.', backdrop_url: 'https://image.tmdb.org/t/p/w1280/x.jpg', genres: 'Action, Science Fiction', runtime: 136 };
};

test('no TMDB key: nothing looked up, nothing waited for', async () => {
  const t0 = Date.now();
  const r = await withDetails('movie', movies.byId(1));
  assert.equal(r.overview, null);
  assert.equal(calls, 0);
  assert.ok(Date.now() - t0 < 100);
});

test('fetched once, then kept', async () => {
  settings.set('tmdb_api_key', 'k');
  const r = await withDetails('movie', movies.byId(1));
  assert.equal(r.overview, 'A hacker learns the truth.');
  assert.equal(r.genres, 'Action, Science Fiction');
  assert.equal(r.runtime, 136);
  await withDetails('movie', movies.byId(1));
  assert.equal(calls, 1, 'not again');
});

test('a slow TMDB: the page goes on without, and has them next time', async () => {
  const t0 = Date.now();
  const r = await withDetails('movie', movies.byId(2));
  assert.ok(Date.now() - t0 < 3500, 'at most a few seconds');
  assert.equal(r.overview, null);
  await new Promise(res => setTimeout(res, 2000));
  assert.equal(movies.byId(2).overview, 'A hacker learns the truth.');
});
