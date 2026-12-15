'use strict';

// HDR web versions made with the old, too-dark conversion (Hable) are made
// again the next time someone wants them — and only those.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { freshDb } = require('./helpers');

freshDb();
process.env.AMAGNET_NO_SCHEDULER = '1';
const { db } = require('../server/db');
const media = require('../server/media');

const probe = (transfer) => JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'hevc', pix_fmt: 'yuv420p10le', color_transfer: transfer }], format: { duration: '60' } });
db.prepare("INSERT INTO movies (id, title, year, status) VALUES (1, 'Old Hdr', 2024, 'done'), (2, 'New Hdr', 2024, 'done'), (3, 'Sdr', 2024, 'done')").run();
const ready = (id, transfer, look) => {
  media.rows.upsert('movie', id, { path: `/nowhere/${id}.mkv`, size: 1, plan: 'transcode', plan_reason: 'x', probe: probe(transfer), web_state: 'ready', web_look: look });
  fs.mkdirSync(media.webDir('movie', id), { recursive: true });
  fs.writeFileSync(path.join(media.webDir('movie', id), 'master.m3u8'), '#EXTM3U\n');
};
ready(1, 'smpte2084', null);
ready(2, 'smpte2084', 'mobius');
ready(3, 'bt709', null);

test('only HDR made the old way counts as outdated', () => {
  assert.equal(media.lookOutdated(media.rows.get('movie', 1)), true);
  assert.equal(media.lookOutdated(media.rows.get('movie', 2)), false);
  assert.equal(media.lookOutdated(media.rows.get('movie', 3)), false, 'SDR is converted no differently');
});

test('wanted for watching: an outdated one is made again; nothing else is touched', () => {
  for (const id of [1, 2, 3]) media.enqueue('movie', id, { priority: media.DEMAND_PRIORITY });
  assert.notEqual(media.rows.get('movie', 1).web_state, 'ready');
  assert.ok(!fs.existsSync(path.join(media.webDir('movie', 1), 'master.m3u8')), 'the old one is gone');
  for (const id of [2, 3]) {
    assert.equal(media.rows.get('movie', id).web_state, 'ready');
    assert.ok(fs.existsSync(path.join(media.webDir('movie', id), 'master.m3u8')));
  }
});

test('a background look at it (low priority) leaves it be', () => {
  ready(1, 'smpte2084', null);
  media.enqueue('movie', 1, { priority: 0 });
  assert.equal(media.rows.get('movie', 1).web_state, 'ready');
});
