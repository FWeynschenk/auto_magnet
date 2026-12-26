<template>
  <div>
    <RouterLink to="/watch/movies" class="back">← Movies</RouterLink>
    <div v-if="loading" class="state-msg">Loading…</div>
    <div v-else-if="error" class="state-msg err">{{ error }}</div>
    <template v-else>
      <div class="hero" :class="{ backdrop: !!m.backdrop_url }" :style="m.backdrop_url ? { backgroundImage: `url(${m.backdrop_url})` } : null">
        <div class="hero-shade" />
        <div class="hero-body">
          <img v-if="m.poster_url" :src="m.poster_url" alt="" class="poster" />
          <div class="info">
            <h1>{{ m.title }}</h1>
            <div class="facts">
              <span v-if="m.year">{{ m.year }}</span>
              <span v-if="runtime">{{ runtime }}</span>
              <span v-if="m.genres">{{ m.genres }}</span>
              <span v-if="m.progress?.watched" class="watched">✓ Watched</span>
            </div>
            <p v-if="m.overview" class="overview">{{ m.overview }}</p>

            <div v-if="playable" class="actions">
              <RouterLink :to="`/play/movie/${m.id}`" class="btn-primary play">
                ▶ {{ resumeAt ? `Resume at ${fmt(resumeAt)}` : 'Play' }}</RouterLink>
              <RouterLink v-if="resumeAt" :to="`/play/movie/${m.id}?from=start`" class="btn-ghost">From the start</RouterLink>
              <button class="btn-ghost" @click="toggleWatched">{{ m.progress?.watched ? 'Mark unwatched' : 'Mark watched' }}</button>
              <a v-if="m.playback?.original !== false" class="btn-ghost" :href="`/api/watch/items/movie/${m.id}/file?download=1`">Download</a>
              <button v-if="isAdmin" class="btn-ghost danger" :disabled="deleting" @click="remove">{{ deleting ? 'Deleting…' : 'Delete from disk' }}</button>
            </div>
            <div v-else class="unavailable">{{ unavailableText }}</div>
            <div v-if="resumeAt" class="bar" :title="`${pct}% watched`"><div :style="{ width: pct + '%' }" /></div>
          </div>
        </div>
      </div>

      <!-- What the file holds, so there are no surprises in the player. -->
      <dl v-if="playable" class="details">
        <template v-if="m.audio?.length">
          <dt>Audio</dt>
          <dd>{{ m.audio.map(a => `${a.name} (${channels(a.channels)})`).join(' · ') }}</dd>
        </template>
        <dt>Subtitles</dt>
        <dd>{{ subs || 'None' }}</dd>
        <dt>In the browser</dt>
        <dd>{{ howItPlays }}</dd>
        <template v-if="m.size">
          <dt>File</dt>
          <dd>{{ gb(m.size) }}</dd>
        </template>
        <template v-if="isAdmin && m.release">
          <dt>Release</dt>
          <dd class="mono">{{ m.release }}</dd>
        </template>
      </dl>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { watch } from '../api.js';
import { ask } from '../dialog.js';
import { notifyError, notifySuccess } from '../toast.js';
import { isAdmin } from '../session.js';

const props = defineProps({ id: { type: String, required: true } });
const router = useRouter();
const m = ref(null);
const loading = ref(true);
const error = ref('');
const deleting = ref(false);

const fmt = (s) => {
  s = Math.floor(s);
  const h = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
  return `${h ? h + ':' : ''}${String(mm).padStart(h ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`;
};
const gb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
const channels = (n) => ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' }[n] || `${n} ch`);

const runtime = computed(() => {
  const min = m.value?.runtime || (m.value?.duration ? Math.round(m.value.duration / 60) : 0);
  return min ? `${Math.floor(min / 60) ? `${Math.floor(min / 60)} h ` : ''}${min % 60} min` : '';
});
const resumeAt = computed(() => {
  const p = m.value?.progress;
  return p && !p.watched && p.position > 30 ? p.position : 0;
});
const pct = computed(() => {
  const d = m.value?.progress?.duration || m.value?.duration;
  return d ? Math.min(100, Math.round((resumeAt.value / d) * 100)) : 0;
});
const playable = computed(() => m.value && m.value.playback?.mode !== 'unavailable');
const unavailableText = computed(() => m.value?.playback?.error || "This can't be played right now");
const subs = computed(() => (m.value?.subtitles || []).filter(s => s.available || s.picture).map(s => s.label.replace(/ · embedded$/, '')).filter((v, i, a) => a.indexOf(v) === i).join(', '));
const howItPlays = computed(() => {
  const p = m.value?.playback || {};
  if (p.mode === 'file') return 'Plays as it is';
  if (p.plan === 'remux') return `Repackaged for the browser (${p.reason}) — the picture is untouched`;
  if (p.plan === 'transcode') return `Converted for the browser (${p.reason})`;
  return p.reason || '—';
});

async function load() {
  try {
    m.value = await watch.item('movie', props.id);
  } catch (err) { error.value = err.message; }
  finally { loading.value = false; }
}

async function toggleWatched() {
  try { m.value.progress = await watch.setWatched('movie', m.value.id, !m.value.progress?.watched); }
  catch (err) { notifyError(err.message); }
}

async function remove() {
  if (!(await ask({ title: `Delete ${m.value.title} from disk?`, confirmLabel: 'Delete from disk',
    message: "The file, its subtitles and its web version are removed, and it won't be downloaded again. (Redo in Movie downloads brings it back.)" }))) return;
  deleting.value = true;
  try {
    const r = await watch.deleteAll('movie', m.value.id);
    notifySuccess(`${m.value.title} deleted — ${gb(r.freed || 0)} freed`);
    router.replace('/watch/movies');
  } catch (err) { notifyError(err.message); }
  finally { deleting.value = false; }
}

onMounted(load);
</script>

<style scoped>
.back { color: var(--muted); font-size: 13px; display: inline-block; margin-bottom: 14px; }
.hero {
  position: relative; border-radius: var(--radius); overflow: hidden; background: var(--surface) center / cover no-repeat;
  margin-bottom: 20px;
}
.hero.backdrop { min-height: 300px; }
.hero-shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(10, 14, 23, .96) 0%, rgba(10, 14, 23, .85) 45%, rgba(10, 14, 23, .55) 100%); }
.hero-body { position: relative; display: flex; gap: 24px; padding: 24px; align-items: flex-start; }
.poster { width: 160px; border-radius: var(--radius); border: 1px solid var(--border); flex-shrink: 0; }
.info { min-width: 0; max-width: 720px; }
h1 { font-size: 28px; margin-bottom: 6px; }
.facts { display: flex; flex-wrap: wrap; gap: 6px 14px; color: var(--muted); font-size: 13px; margin-bottom: 12px; }
.facts .watched { color: var(--green); }
.overview { color: var(--text); opacity: .9; line-height: 1.5; font-size: 14px; margin-bottom: 16px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.actions .play { padding: 9px 20px; border-radius: var(--radius); color: #fff; font-weight: 600; }
.actions .btn-ghost { padding: 8px 14px; font-size: 13px; line-height: 1.2; display: inline-flex; align-items: center; }
.actions .danger { color: var(--red); }
.unavailable { color: var(--yellow); font-size: 13px; }
.bar { margin-top: 14px; height: 4px; width: 260px; max-width: 100%; background: rgba(255, 255, 255, .15); border-radius: 2px; overflow: hidden; }
.bar div { height: 100%; background: var(--accent); }
.details { display: grid; grid-template-columns: max-content 1fr; gap: 8px 18px; font-size: 13px; max-width: 900px; }
.details dt { color: var(--muted); }
.details .mono { font-family: ui-monospace, monospace; font-size: 12px; overflow-wrap: anywhere; }
.state-msg { color: var(--muted); padding: 40px 0; text-align: center; }
.state-msg.err { color: var(--red); }
@media (max-width: 640px) {
  .hero-body { flex-direction: column; padding: 16px; }
  .poster { width: 110px; }
  h1 { font-size: 22px; }
}
</style>
