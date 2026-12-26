'use strict';

// What a film's or show's page says about it: TMDB's description, backdrop,
// genres and (films) running time. Fetched the first time the page is opened
// and kept; looked up again after a month, in case TMDB filled something in.
// A page never waits long for it: after a few seconds it shows without.

const { movies, shows } = require('./db');
const log = require('./log');

const STALE_MS = 30 * 24 * 3600e3;
const RETRY_MS = 24 * 3600e3;       // after a failed look-up
const WAIT_MS = 3000;
const failedAt = new Map();          // "kind:id" → when the last look-up failed
const running = new Map();

const fresh = (row) => row.details_at && Date.now() - Date.parse(row.details_at) < STALE_MS;

async function fetchDetails(kind, row) {
  const tmdb = require('./tmdb');
  const d = kind === 'movie' ? await tmdb.getMovieDetails(row.tmdb_id) : await tmdb.getTvDetails(row.tmdb_id);
  if (!d) throw new Error('TMDB had nothing');
  const changes = { details_at: new Date().toISOString() };
  for (const k of ['overview', 'backdrop_url', 'genres', ...(kind === 'movie' ? ['runtime'] : [])]) {
    if (d[k] != null && d[k] !== '') changes[k] = d[k];
  }
  (kind === 'movie' ? movies : shows).update(row.id, changes);
}

/**
 * The row with its details, fetching them first if they are missing or old —
 * waiting at most a few seconds; what arrives later is there next time.
 */
async function withDetails(kind, row) {
  if (!row?.tmdb_id || fresh(row) || !require('./tmdb').hasKey()) return row;
  const key = `${kind}:${row.id}`;
  if (Date.now() - (failedAt.get(key) || 0) < RETRY_MS) return row;
  if (!running.has(key)) {
    running.set(key, fetchDetails(kind, row)
      .catch((err) => { failedAt.set(key, Date.now()); log.warn(`details for ${kind} "${row.title}" not fetched: ${err.message}`, { type: kind === 'movie' ? 'movie' : 'show', id: row.id }); })
      .finally(() => running.delete(key)));
  }
  await Promise.race([running.get(key), new Promise(r => setTimeout(r, WAIT_MS))]);
  return (kind === 'movie' ? movies : shows).byId(row.id) || row;
}

module.exports = { withDetails };
