<template>
  <div>
    <RouterLink to="/watch/shows" class="back">← Shows</RouterLink>
    <div v-if="loading" class="state-msg">Loading…</div>
    <div v-else-if="error" class="state-msg err">{{ error }}</div>
    <template v-else>
      <div class="head" :class="{ backdrop: !!data.show.backdrop_url }" :style="data.show.backdrop_url ? { backgroundImage: `url(${data.show.backdrop_url})` } : null">
        <div v-if="data.show.backdrop_url" class="head-shade" />
        <img v-if="data.show.poster_url" :src="data.show.poster_url" alt="" class="poster" />
        <div class="head-info">
          <h1>{{ data.show.title }}</h1>
          <div class="muted">
            <template v-if="data.show.year">{{ data.show.year }} · </template>
            <template v-if="data.show.genres">{{ data.show.genres }} · </template>
            {{ availableCount }} episode{{ availableCount === 1 ? '' : 's' }} available
            <template v-if="availableCount"> · {{ watchedCount }} watched</template>
            <template v-if="data.show.show_status"> · {{ data.show.show_status }}</template></div>
          <p v-if="data.show.overview" class="show-overview">{{ data.show.overview }}</p>
          <div class="head-actions">
            <RouterLink v-if="resume" :to="`/play/episode/${resume.id}`" class="btn-primary play-btn">
              ▶ {{ resume.progress?.position ? 'Resume' : 'Play' }} {{ ep(resume) }}
            </RouterLink>
            <!-- The whole show at once: watched, start over, or (admins) off the disk. -->
            <div v-if="availableCount" class="show-menu-wrap">
              <button class="btn-ghost btn-sm" aria-haspopup="menu" :aria-expanded="menuOpen" :disabled="!!busy" @click="menuOpen = !menuOpen">
                {{ busy || 'More ▾' }}</button>
              <div v-if="menuOpen" class="show-menu" role="menu">
                <button role="menuitem" @click="markShow(true)">Mark whole show watched</button>
                <button role="menuitem" @click="markShow(false)">Mark whole show unwatched<span>Every episode from the beginning again</span></button>
                <template v-if="isAdmin">
                  <button v-if="current?.episodes.some(e => e.status === 'done')" role="menuitem" class="danger" @click="deleteFromDisk(season)">
                    Delete season {{ season }} from disk<span>{{ seasonDone }} episode{{ seasonDone === 1 ? '' : 's' }} — not downloaded again</span></button>
                  <button role="menuitem" class="danger" @click="deleteFromDisk(null)">
                    Delete whole show from disk<span>{{ availableCount }} episode{{ availableCount === 1 ? '' : 's' }} — not downloaded again</span></button>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="season-tabs">
        <button v-for="s in data.seasons" :key="s.season" class="btn-ghost btn-sm" :class="{ on: s.season === season, done: seasonStats(s).all }"
          :title="seasonStats(s).total ? `${seasonStats(s).watched} of ${seasonStats(s).total} watched` : 'Nothing downloaded yet'"
          @click="pickSeason(s.season)">Season {{ s.season }}<span v-if="seasonStats(s).total" class="count">{{ seasonStats(s).all ? '✓' : `${seasonStats(s).watched}/${seasonStats(s).total}` }}</span></button>
        <label v-if="current && current.episodes.some(e => e.status !== 'done')" class="hide-off">
          <input v-model="onlyDownloaded" type="checkbox" /> Only downloaded</label>
        <button v-if="current && current.episodes.some(e => e.status === 'done')" class="btn-ghost btn-sm mark"
          :title="seasonWatched ? 'Every episode of this season from the beginning again' : ''" @click="markSeason">
          Mark season {{ seasonWatched ? 'unwatched' : 'watched' }}
        </button>
      </div>

      <ol v-if="current" class="eps">
        <li v-for="e in shownEpisodes" :key="e.id" :class="{ off: e.status !== 'done', seen: e.progress?.watched, next: resume?.id === e.id }">
          <component :is="e.status === 'done' ? 'RouterLink' : 'div'" :to="`/play/episode/${e.id}`" class="ep">
            <div class="still">
              <!-- TMDB's picture of the episode, else a frame from it (or when TMDB's won't load). -->
              <img v-if="stillOf(e)" :key="stillOf(e)" :src="stillOf(e)" alt="" loading="lazy" @error="noStill[e.id] = (noStill[e.id] || 0) + 1" />
              <div v-if="pct(e) > 0 && !e.progress?.watched" class="bar"><div :style="{ width: pct(e) + '%' }" /></div>
            </div>
            <div class="ep-meta">
              <div class="ep-title">{{ e.episode }}. {{ e.title }}<span v-if="resume?.id === e.id" class="tag">Up next</span></div>
              <div class="muted small">
                <template v-if="e.status !== 'done'">
                  <span :class="`st st-${e.status}`">{{ statusText(e) }}</span>
                  <span v-if="e.status === 'downloading'" class="dl"><span :style="{ width: (e.download_progress || 0) + '%' }" /></span>
                </template>
                <template v-else>
                  <template v-if="e.duration">{{ Math.round(e.duration / 60) }} min</template>
                  <template v-if="e.progress?.watched"> · Watched</template>
                  <template v-else-if="pct(e) > 0"> · {{ Math.round(pct(e)) }}% watched</template>
                </template>
              </div>
              <div v-if="e.overview" class="overview">{{ e.overview }}</div>
            </div>
          </component>
          <!-- Out already, though the dates (days, not times) say not yet. -->
          <button v-if="canTryNow(e)" class="btn-ghost btn-sm try" :disabled="trying === e.id"
            :title="`Search for ${ep(e)} now, without waiting for its air date to pass`" @click="tryNow(e)">
            {{ trying === e.id ? 'Searching…' : 'Try now' }}</button>
          <button v-if="e.status === 'done'" class="tick" :class="{ on: e.progress?.watched }"
            :aria-label="e.progress?.watched ? 'Mark unwatched' : 'Mark watched'"
            :title="e.progress?.watched ? 'Watched — click to unmark' : 'Mark watched'"
            @click="toggle(e)">✓</button>
          <button v-if="isAdmin && e.status === 'done'" class="trash" :disabled="deletingId === e.id"
            :aria-label="`Delete episode ${e.episode} from disk`" title="Delete from disk"
            @click="removeEp(e)">🗑</button>
        </li>
      </ol>
    </template>
  </div>
</template>

<script setup>
import { ask } from '../dialog.js';
import { ref, computed, onMounted, onBeforeUnmount, watch as watch_ } from 'vue';
import { watch } from '../api.js';
import { notifyError, notifySuccess, pushToast } from '../toast.js';
import { isAdmin } from '../session.js';
import { lastSeason, rememberSeason } from '../seasons.js';
import { shows as showsApi } from '../api.js';

const props = defineProps({ id: { type: String, required: true } });
const data = ref(null);
const loading = ref(true);
const error = ref('');
const season = ref(null);

// How many of an episode's pictures failed to load, so the next one is tried.
const noStill = ref({});
const stillOf = (e) => [e.still_url, e.frame_url].filter(Boolean)[noStill.value[e.id] || 0] || null;
const ep = (e) => `S${String(e.season).padStart(2, '0')}E${String(e.episode).padStart(2, '0')}`;
const pct = (e) => (e.progress && (e.progress.duration || e.duration) ? (e.progress.position / (e.progress.duration || e.duration)) * 100 : 0);
/** "Airs tomorrow", "Airs Fri 12 Dec", "Aired yesterday" — by this browser's calendar. */
function airsText(date) {
  if (!date) return 'Upcoming';
  const [y, mo, d] = date.split('-').map(Number);
  const day = new Date(y, mo - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const n = Math.round((day - today) / 86400e3);
  if (n === 0) return 'Airs today';
  if (n === 1) return 'Airs tomorrow';
  if (n === -1) return 'Aired yesterday';
  if (n > 1 && n < 7) return `Airs ${day.toLocaleDateString(undefined, { weekday: 'long' })}`;
  return `${n < 0 ? 'Aired' : 'Airs'} ${day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(day.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })}`;
}
const statusText = (e) => ({
  downloading: `Downloading ${Math.round(e.download_progress || 0)}%`,
  upcoming: airsText(e.air_date),
  pending: e.air_date ? `${airsText(e.air_date)} · waiting for a release` : 'Waiting for a release',
  deleted: 'Deleted from disk',
}[e.status] || e.status);

// Only what can be played, if wanted: remembered in this browser.
const ONLY_KEY = 'amagnet_only_downloaded';
const onlyDownloaded = ref((() => { try { return localStorage.getItem(ONLY_KEY) === '1'; } catch (_) { return false; } })());
watch_(onlyDownloaded, (v) => { try { localStorage.setItem(ONLY_KEY, v ? '1' : '0'); } catch (_) {} });
const shownEpisodes = computed(() => (current.value?.episodes || []).filter(e => !onlyDownloaded.value || e.status === 'done'));

const current = computed(() => data.value?.seasons.find(s => s.season === season.value));
const done = computed(() => (data.value?.seasons || []).flatMap(s => s.episodes).filter(e => e.status === 'done'));
const availableCount = computed(() => done.value.length);
const seasonWatched = computed(() => current.value?.episodes.filter(e => e.status === 'done').every(e => e.progress?.watched));
// Where to pick up: from the episode watched most recently — itself if it is
// half-watched, else the next one not yet watched. Not the first half-watched
// episode in the list: one opened for a minute in season 3 would otherwise
// win over season 1, being watched now.
const resume = computed(() => {
  const eps = done.value;
  const latest = eps.filter(e => e.progress?.updated_at)
    .sort((a, b) => String(b.progress.updated_at).localeCompare(String(a.progress.updated_at)))[0];
  if (latest && !latest.progress.watched && latest.progress.position > 0) return latest;
  if (latest) {
    const after = eps.slice(eps.indexOf(latest) + 1).find(e => !e.progress?.watched);
    if (after) return after;
  }
  return eps.find(e => e.progress?.position > 0 && !e.progress.watched) || eps.find(e => !e.progress?.watched) || null;
});

// Try now: for an episode waiting for a release, or airing today or tomorrow
// by its date — releases come out hours before our day-based dates allow.
const trying = ref(null);
const localDay = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86400e3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const canTryNow = (e) => isAdmin.value && (e.status === 'pending'
  || (e.status === 'upcoming' && (!e.air_date || e.air_date <= localDay(1))));
async function tryNow(e) {
  trying.value = e.id;
  try {
    const r = await showsApi.searchNow(Number(props.id), e.id);
    if (r.found) { notifySuccess(`${ep(e)} found — downloading: ${r.release}`); await load(); }
    else pushToast(r.message, 'info', 8000);
  } catch (err) {
    notifyError(err.message);
  } finally {
    trying.value = null;
  }
}

function pickSeason(s) {
  season.value = s;
  rememberSeason(Number(props.id), s);
}

async function load() {
  try {
    data.value = await watch.show(props.id);
    if (season.value === null) {
      // The season last picked or played in this browser, while it is still here.
      const last = lastSeason(Number(props.id));
      season.value = (last !== null && data.value.seasons.some(s => s.season === last) ? last : null)
        ?? resume.value?.season ?? data.value.seasons.find(s => s.episodes.some(e => e.status === 'done'))?.season
        ?? data.value.seasons[0]?.season ?? null;
    }
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

const deletingId = ref(null);

async function removeEp(e) {
  const code = `S${String(e.season).padStart(2, '0')}E${String(e.episode).padStart(2, '0')}`;
  if (!(await ask({ title: `Delete ${code} "${e.title}" from disk?`, confirmLabel: 'Delete from disk',
    message: "The file, its subtitles and its web version are removed, and it won't be downloaded again. (Redo in Shows brings it back.)" }))) return;
  deletingId.value = e.id;
  try {
    const r = await watch.deleteAll('episode', e.id);
    notifySuccess(`${code} deleted — ${r.freed >= 1e9 ? `${(r.freed / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(r.freed / 1e6))} MB`} freed`);
    await load();
  } catch (err) { notifyError(err.message); }
  finally { deletingId.value = null; }
}

async function toggle(e) {
  try {
    e.progress = await watch.setWatched('episode', e.id, !e.progress?.watched);
  } catch (err) { notifyError(err.message); }
}

// ─── The whole show ──────────────────────────────────────────────────────────
const menuOpen = ref(false);
const busy = ref('');
const watchedCount = computed(() => done.value.filter(e => e.progress?.watched).length);
const seasonDone = computed(() => current.value?.episodes.filter(e => e.status === 'done').length || 0);
function seasonStats(s) {
  const d = s.episodes.filter(e => e.status === 'done');
  const w = d.filter(e => e.progress?.watched).length;
  return { total: d.length, watched: w, all: d.length > 0 && w === d.length };
}
const gbText = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round((b || 0) / 1e6))} MB`);

async function markShow(watched) {
  menuOpen.value = false;
  if (!watched && !(await ask({ title: `Mark all of ${data.value.show.title} unwatched?`, confirmLabel: 'Mark unwatched',
    message: 'Every episode counts as not watched, and starts from the beginning again — half-way points go too.' }))) return;
  busy.value = 'Working…';
  try {
    const r = await watch.showWatched(Number(props.id), null, watched);
    notifySuccess(`${r.updated} episode${r.updated === 1 ? '' : 's'} marked ${watched ? 'watched' : 'unwatched'}`);
    await load();
  } catch (err) { notifyError(err.message); }
  finally { busy.value = ''; }
}

async function deleteFromDisk(s) {
  menuOpen.value = false;
  const n = s === null ? availableCount.value : seasonDone.value;
  const what = s === null ? `all of ${data.value.show.title}` : `season ${s} of ${data.value.show.title}`;
  if (!(await ask({ title: `Delete ${what} from disk?`, confirmLabel: 'Delete from disk',
    message: `${n} episode${n === 1 ? '' : 's'}: the files, their subtitles and web versions are removed, and they won't be downloaded again. `
      + 'A pack seeding in Transmission goes once its last episode does. (Redo in Shows brings an episode back.)' }))) return;
  busy.value = 'Deleting…';
  try {
    const r = await watch.deleteShow(Number(props.id), s);
    const more = [
      r.failed?.length ? `${r.failed.length} couldn't be: ${r.failed[0].error}` : '',
      r.downloading ? `${r.downloading} still downloading, left alone` : '',
    ].filter(Boolean).join('; ');
    (r.failed?.length ? notifyError : notifySuccess)(`${r.deleted} episode${r.deleted === 1 ? '' : 's'} deleted — ${gbText(r.freed)} freed${more ? `. ${more}` : ''}`);
    await load();
  } catch (err) { notifyError(err.message); }
  finally { busy.value = ''; }
}
// A click elsewhere closes the menu.
const onDocClick = (e) => { if (menuOpen.value && !e.target.closest?.('.show-menu-wrap')) menuOpen.value = false; };
onMounted(() => document.addEventListener('click', onDocClick, true));
onBeforeUnmount(() => document.removeEventListener('click', onDocClick, true));

async function markSeason() {
  try {
    await watch.showWatched(Number(props.id), season.value, !seasonWatched.value);
    await load();
  } catch (err) { notifyError(err.message); }
}

onMounted(load);
</script>

<style scoped>
.back { color: var(--muted); font-size: 13px; display: inline-block; margin-bottom: 14px; }
.head { display: flex; gap: 20px; align-items: flex-end; margin-bottom: 20px; position: relative; }
.head.backdrop { background: var(--surface) center / cover no-repeat; border-radius: var(--radius); padding: 22px; overflow: visible; }
.head-shade { position: absolute; inset: 0; border-radius: var(--radius); background: linear-gradient(90deg, rgba(10, 14, 23, .96) 0%, rgba(10, 14, 23, .85) 50%, rgba(10, 14, 23, .55) 100%); }
.head > .poster, .head-info { position: relative; }
.head-info { min-width: 0; max-width: 760px; }
.show-overview { font-size: 14px; line-height: 1.5; margin: 8px 0 0; opacity: .9; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.hide-off { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); margin-left: auto; }
.season-tabs .hide-off + .mark { margin-left: 12px; }
.tag { margin-left: 8px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; background: var(--accent); color: #fff; border-radius: 4px; padding: 2px 6px; vertical-align: 2px; }
.eps li.seen .ep-title { color: var(--muted); font-weight: 500; }
.eps li.next .ep { background: color-mix(in srgb, var(--accent) 10%, transparent); }
.st-downloading { color: var(--accent); }
.st-pending { color: var(--yellow); }
.dl { display: inline-block; width: 90px; height: 4px; background: var(--border); border-radius: 2px; overflow: hidden; margin-left: 8px; vertical-align: middle; }
.dl span { display: block; height: 100%; background: var(--accent); }
.poster { width: 120px; border-radius: var(--radius); border: 1px solid var(--border); }
h1 { font-size: 24px; margin-bottom: 4px; }
.muted { color: var(--muted); font-size: 13px; }
.small { font-size: 12px; }
.play-btn { display: inline-block; padding: 8px 18px; border-radius: var(--radius); color: #fff; font-weight: 600; }
.head-actions { display: flex; align-items: center; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
.show-menu-wrap { position: relative; }
.show-menu {
  position: absolute; left: 0; top: calc(100% + 6px); z-index: 10; width: 290px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  display: flex; flex-direction: column; padding: 4px; box-shadow: 0 8px 24px rgba(0, 0, 0, .4);
}
.show-menu button {
  background: transparent; color: var(--text); text-align: left; padding: 8px 10px; border: 0;
  display: flex; flex-direction: column; gap: 2px; border-radius: 6px; font-size: 13px; cursor: pointer;
}
.show-menu button:hover { background: var(--border); opacity: 1; }
.show-menu button span { font-size: 11px; color: var(--muted); }
.show-menu .danger { color: var(--red); }
.season-tabs .count { margin-left: 6px; font-size: 11px; color: var(--muted); }
.season-tabs .done .count { color: var(--green); }
.season-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.season-tabs .on { color: var(--text); border-color: var(--accent); }
.season-tabs .mark { margin-left: auto; }
.eps { list-style: none; display: flex; flex-direction: column; gap: 10px; }
.eps li { display: flex; align-items: center; gap: 10px; }
.eps li.off .ep { opacity: .55; }
.try { flex-shrink: 0; white-space: nowrap; }
.ep { flex: 1; display: flex; gap: 14px; padding: 8px; border-radius: var(--radius); min-width: 0; }
a.ep:hover { background: var(--surface); }
.still { position: relative; width: 180px; flex-shrink: 0; aspect-ratio: 16/9; background: var(--surface); border-radius: 6px; overflow: hidden; }
.still img { width: 100%; height: 100%; object-fit: cover; }
.bar { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(0,0,0,.5); }
.bar div { height: 100%; background: var(--accent); }
.ep-meta { min-width: 0; }
.ep-title { font-weight: 600; }
.overview { font-size: 12px; color: var(--muted); margin-top: 4px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tick { background: transparent; border: 1px solid var(--border); color: var(--muted); border-radius: 999px; width: 30px; height: 30px; padding: 0; flex-shrink: 0; }
.tick.on { background: var(--green); border-color: var(--green); color: #fff; }
.trash { background: transparent; border: 1px solid var(--border); border-radius: 999px; width: 30px; height: 30px; padding: 0; flex-shrink: 0; font-size: 13px; opacity: .6; }
.trash:hover { opacity: 1; border-color: var(--red); }
.state-msg { color: var(--muted); padding: 40px 0; text-align: center; }
.state-msg.err { color: var(--red); }
@media (max-width: 640px) {
  .still { width: 120px; }
  .poster { width: 80px; }
  .overview { display: none; }
}
</style>
