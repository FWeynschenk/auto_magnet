<template>
  <div>
    <div class="view-header">
      <h1>Watch</h1>
      <div class="tabs" role="tablist">
        <RouterLink to="/watch" :class="{ on: tab === 'home' }">Home</RouterLink>
        <RouterLink to="/watch/movies" :class="{ on: tab === 'movies' }">Movies</RouterLink>
        <RouterLink to="/watch/shows" :class="{ on: tab === 'shows' }">Shows</RouterLink>
      </div>
      <div v-if="tab !== 'home'" class="list-ctrls">
        <input v-model="filter" type="search" class="ctrl-search" placeholder="Filter…" aria-label="Filter by title" />
        <label class="ctrl-sort">Sort
          <select v-model="sort" aria-label="Sort by">
            <option v-for="(label, k) in SORTS" :key="k" :value="k">{{ label }}</option>
          </select>
        </label>
        <label class="ctrl-hide"><input v-model="hideWatched" type="checkbox" /> Hide watched</label>
      </div>
    </div>

    <div v-if="loading" class="state-msg">Loading…</div>
    <div v-else-if="error" class="state-msg err">{{ error }}</div>

    <template v-else-if="tab === 'home'">
      <section v-if="home.continue.length">
        <h2>Continue watching</h2>
        <div class="row wide-row"><WatchCard v-for="i in home.continue" :key="key(i)" :item="i" wide removable @remove="dropContinue" /></div>
      </section>
      <section v-if="home.nextUp.length">
        <h2>Next up</h2>
        <div class="row wide-row"><WatchCard v-for="i in home.nextUp" :key="key(i)" :item="i" wide /></div>
      </section>
      <section v-if="recent.length">
        <h2>Recently added</h2>
        <!-- A show's new episodes as one card: a pack of 72 doesn't fill the row. -->
        <div class="row"><WatchCard v-for="i in recent" :key="key(i)" :item="i" :group="i.kind === 'group'" /></div>
      </section>
      <div v-if="!home.continue.length && !home.nextUp.length && !recent.length" class="empty-state">
        <div class="empty-icon">🍿</div>
        <p>Nothing has finished downloading yet.</p>
      </div>
    </template>

    <template v-else>
      <div v-if="filtered.length === 0" class="empty-state"><p>{{ list.length ? (hideWatched && !filter ? 'All watched.' : 'Nothing matches the filter.') : 'Nothing here yet.' }}</p></div>
      <div v-else class="grid">
        <WatchCard v-for="i in filtered" :key="i.id" :item="i" :show="tab === 'shows'" />
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch as watchRef } from 'vue';
import { watch } from '../api.js';
import { notifyError } from '../toast.js';
import WatchCard from '../components/WatchCard.vue';

const props = defineProps({ tab: { type: String, default: 'home' } });

const loading = ref(true);
const error = ref('');
const home = ref({ continue: [], nextUp: [], recent: [] });
const list = ref([]);
const filter = ref('');

const key = (i) => `${i.kind}:${i.id}`;
const recent = computed(() => home.value.recentGroups || home.value.recent || []);

// ─── Sorting and hiding, remembered per browser for each tab ─────────────────
const SORT_SETS = {
  movies: { title: 'Name', added: 'Recently added', year: 'Newest first', watched: 'Recently watched', unwatched: 'Not watched first' },
  shows: { title: 'Name', added: 'Recently added', year: 'Newest first', watched: 'Recently watched', unwatched: 'Most to watch' },
};
const SORTS = computed(() => SORT_SETS[props.tab] || {});
const PREF_KEY = 'amagnet_watch_list';
const readPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (_) { return {}; } };
const sort = ref('title');
const hideWatched = ref(false);
function loadPrefs() {
  const p = readPrefs()[props.tab] || {};
  sort.value = SORT_SETS[props.tab]?.[p.sort] ? p.sort : 'title';
  hideWatched.value = !!p.hideWatched;
}
watchRef([sort, hideWatched], () => {
  if (props.tab === 'home') return;
  const all = readPrefs();
  all[props.tab] = { sort: sort.value, hideWatched: hideWatched.value };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(all)); } catch (_) {}
});

const isWatched = (i) => (props.tab === 'shows' ? i.available > 0 && i.unwatched === 0 : !!i.progress?.watched);
const byTitle = (a, b) => String(a.title).localeCompare(String(b.title), undefined, { sensitivity: 'base', numeric: true });
const desc = (f) => (a, b) => String(f(b) || '').localeCompare(String(f(a) || '')) || byTitle(a, b);
const SORTERS = {
  title: byTitle,
  added: desc(i => i.added_at || i.latest),
  year: (a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || byTitle(a, b),
  watched: desc(i => i.last_watched || i.progress?.updated_at),
  unwatched: (a, b) => (props.tab === 'shows'
    ? (b.unwatched || 0) - (a.unwatched || 0)
    : Number(isWatched(a)) - Number(isWatched(b))) || byTitle(a, b),
};
const filtered = computed(() => {
  const f = filter.value.trim().toLowerCase();
  let l = f ? list.value.filter(i => i.title.toLowerCase().includes(f)) : list.value;
  if (hideWatched.value) l = l.filter(i => !isWatched(i));
  return [...l].sort(SORTERS[sort.value] || byTitle);
});

/** Off Continue watching: back to the beginning, not marked watched. */
async function dropContinue(i) {
  home.value.continue = home.value.continue.filter(x => key(x) !== key(i));
  try { await watch.setWatched(i.kind, i.id, false, { reset: true }); } catch (err) { notifyError(err.message); load(); }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    if (props.tab === 'home') home.value = await watch.home();
    else list.value = props.tab === 'movies' ? await watch.movies() : await watch.shows();
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

watchRef(() => props.tab, () => { filter.value = ''; loadPrefs(); load(); }, { immediate: true });
</script>

<style scoped>
.view-header { display: flex; align-items: center; gap: 20px; margin-bottom: 20px; flex-wrap: wrap; }
.view-header h1 { font-size: 22px; }
.tabs { display: flex; gap: 4px; }
.tabs a { padding: 6px 14px; border-radius: var(--radius); color: var(--muted); font-weight: 500; }
.tabs a.on, .tabs a:hover { color: var(--text); background: var(--surface); }
.list-ctrls { margin-left: auto; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ctrl-search {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  color: var(--text); padding: 6px 12px; font-size: 13px; outline: none; min-width: 200px;
}
.ctrl-sort, .ctrl-hide { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); }
.ctrl-sort select {
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--text);
  padding: 5px 8px; font-size: 13px;
}
section { margin-bottom: 28px; }
h2 { font-size: 15px; margin-bottom: 12px; color: var(--muted); font-weight: 600; }
.row { display: grid; grid-auto-flow: column; grid-auto-columns: 150px; gap: 14px; overflow-x: auto; padding-bottom: 6px; }
.wide-row { grid-auto-columns: 260px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 18px 14px; }
.state-msg { color: var(--muted); padding: 40px 0; text-align: center; }
.state-msg.err { color: var(--red); }
.empty-state { text-align: center; color: var(--muted); padding: 60px 0; }
.empty-icon { font-size: 40px; margin-bottom: 10px; }
@media (max-width: 640px) {
  .list-ctrls { margin-left: 0; width: 100%; }
  .ctrl-search { width: 100%; min-width: 0; }
  .row { grid-auto-columns: 120px; }
  .wide-row { grid-auto-columns: 220px; }
  .grid { grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); }
}
</style>
