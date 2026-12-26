<template>
  <RouterLink :to="to" class="wcard" :class="{ wide }">
    <div class="art">
      <img v-if="image" :key="image" :src="image" :alt="''" loading="lazy" @error="failed++" />
      <div v-else class="art-fallback">{{ initials }}</div>
      <span v-if="item.progress?.watched" class="badge watched" title="Watched">✓</span>
      <span v-else-if="badge" class="badge">{{ badge }}</span>
      <div v-if="pct > 0 && !item.progress?.watched" class="bar"><div :style="{ width: pct + '%' }" /></div>
      <button v-if="removable" class="drop" :aria-label="`Remove ${title} from Continue watching`"
        title="Remove from Continue watching (starts from the beginning next time)" @click.prevent.stop="$emit('remove', item)">✕</button>
    </div>
    <div class="meta">
      <div class="title" :title="title">{{ title }}</div>
      <div class="sub">{{ sub }}</div>
    </div>
  </RouterLink>
</template>

<script setup>
import { computed, ref, watch } from 'vue';

const props = defineProps({
  item: { type: Object, required: true },
  // Episodes in "next up" read better as a 16:9 still than as the show poster.
  wide: { type: Boolean, default: false },
  // A show tile (from /watch/shows) rather than a playable item.
  show: { type: Boolean, default: false },
  // A show's newly added episodes, together (Recently added): opens the show.
  group: { type: Boolean, default: false },
  // Continue watching: can be dropped from the row.
  removable: { type: Boolean, default: false },
});
defineEmits(['remove']);
const pad = (n) => String(n).padStart(2, '0');

const ep = (i) => `S${String(i.season).padStart(2, '0')}E${String(i.episode).padStart(2, '0')}`;

// A film opens its page — except to carry on watching (Continue watching),
// which plays straight away; an episode plays.
const to = computed(() => {
  const i = props.item;
  if (props.show || props.group) return `/watch/show/${i.show_id || i.id}`;
  if (i.kind === 'movie' && !props.removable) return `/watch/movie/${i.id}`;
  return `/play/${i.kind}/${i.id}`;
});
// What to show, best first: an episode's TMDB picture, then a frame from the
// episode itself, then the show's poster. One that won't load gives way to
// the next.
const images = computed(() => [...(props.wide ? [props.item.still_url, props.item.frame_url] : []), props.item.poster_url].filter(Boolean));
const failed = ref(0);
watch(images, () => { failed.value = 0; });
const image = computed(() => images.value[failed.value] || null);
const title = computed(() => (props.show || props.group || props.item.kind === 'movie') ? props.item.title : props.item.show_title);
const sub = computed(() => {
  const i = props.item;
  if (props.show) return i.unwatched > 0 ? `${i.unwatched} unwatched` : `${i.available} episode${i.available === 1 ? '' : 's'}`;
  if (props.group) {
    const s = i.seasons || [];
    const where = s.length === 1 ? `Season ${s[0]}` : s.length ? `S${pad(s[0])}–S${pad(s[s.length - 1])}` : '';
    return `${i.count} new episodes${where ? ` · ${where}` : ''}`;
  }
  if (i.kind === 'movie') return i.year || '';
  return `${ep(i)} · ${i.title}`;
});
const initials = computed(() => String(title.value || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase());
const pct = computed(() => {
  const p = props.item.progress;
  const d = p?.duration || props.item.duration;
  return p && d ? Math.min(100, (p.position / d) * 100) : 0;
});
const badge = computed(() => ((props.show || props.group) && props.item.unwatched > 0 ? String(props.item.unwatched) : ''));
</script>

<style scoped>
.wcard { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.art {
  position: relative; aspect-ratio: 2 / 3; border-radius: var(--radius); overflow: hidden;
  background: var(--surface); border: 1px solid var(--border);
}
.wide .art { aspect-ratio: 16 / 9; }
.art img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .2s; }
.wcard:hover .art img { transform: scale(1.03); }
.art-fallback { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 28px; color: var(--muted); }
.badge {
  position: absolute; top: 6px; right: 6px; background: var(--accent); color: #fff;
  font-size: 11px; font-weight: 700; border-radius: 999px; min-width: 22px; height: 22px;
  padding: 0 6px; display: flex; align-items: center; justify-content: center;
}
.badge.watched { background: var(--green); }
.drop {
  position: absolute; top: 6px; left: 6px; width: 24px; height: 24px; border-radius: 999px; border: 0; padding: 0;
  background: rgba(0, 0, 0, .65); color: #fff; font-size: 12px; cursor: pointer; opacity: 0; transition: opacity .15s;
}
.wcard:hover .drop, .wcard:focus-within .drop { opacity: 1; }
@media (hover: none) { .drop { opacity: .85; } }
.bar { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(0,0,0,.5); }
.bar div { height: 100%; background: var(--accent); }
.title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub { font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
