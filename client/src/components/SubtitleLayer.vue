<template>
  <!-- Subtitles, drawn by the player itself over the picture.
       Text: the browser's own subtitle drawing differs per browser (Firefox
       drew them tiny and in the wrong place: it reads a size as a share of the
       page's 16 px, and can't be told to make room for the control bar), and
       knows nothing of the picture modes. Here they are sized from the
       picture's height and placed inside the part of it that shows.
       Pictures: Blu-ray's PGS subtitles, which no browser shows at all, drawn
       on a canvas laid over the video the way the video itself is fitted. -->
  <div class="subs-layer" aria-hidden="true">
    <div v-show="pictureUrl" class="pgs-box" :style="pgsBoxStyle">
      <!-- Drawn at the screen's own pixels, from libpgs's frame (see paint). -->
      <canvas ref="canvas" class="pgs" />
    </div>
    <div class="text-box" :style="textBoxStyle">
      <div v-for="r in regions" :key="r.name" class="region" :class="r.name" :style="r.style">
        <div v-for="c in r.cues" :key="c.key" class="cue" :style="c.style">
          <!-- The cue's own markup as the browser's WebVTT parser made it:
               only <i>, <b>, <u>, ruby and voice spans, its text escaped. -->
          <span class="line" :style="bg" v-html="c.html" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { PgsRenderer } from 'libpgs';
import { fixPgsColours } from '../pgsColor.js';

const props = defineProps({
  video: { type: Object, default: null },        // the <video>
  track: { type: Object, default: null },        // the chosen text track (mode 'hidden')
  pictureUrl: { type: String, default: null },   // the chosen PGS subtitle (.sup)
  offset: { type: Number, default: 0 },          // ms; positive shows them later
  crop: { type: String, default: 'fit' },        // the picture mode
  lifted: { type: Boolean, default: false },     // the control bar is showing: stay above it
  size: { type: Number, default: 100 },          // % of the normal size
  bg: { type: String, default: '' },             // CSS for the text's background
});
const emit = defineEmits(['status']);

const canvas = ref(null);

// ─── Where the picture is ────────────────────────────────────────────────────
// In the screen's coordinates: the video element's box, and the part of it
// the picture fills (all of it when filled or stretched, the fitted rectangle
// otherwise — zoomed by a third and cut to the box in Zoom).
const geo = ref({ box: { x: 0, y: 0, w: 0, h: 0 }, pic: { x: 0, y: 0, w: 0, h: 0 }, screenH: 0, barH: 0 });

function measure() {
  const v = props.video;
  const screen = v?.parentElement;
  if (!v || !screen) return;
  const box = { x: v.offsetLeft, y: v.offsetTop, w: v.offsetWidth, h: v.offsetHeight };
  let pic = { ...box };
  const vw = v.videoWidth, vh = v.videoHeight;
  if (vw && vh && (props.crop === 'fit' || props.crop === 'zoom')) {
    const s = Math.min(box.w / vw, box.h / vh) * (props.crop === 'zoom' ? 4 / 3 : 1);
    const w = vw * s, h = vh * s;
    const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
    const x0 = Math.max(x, box.x), y0 = Math.max(y, box.y);
    pic = { x: x0, y: y0, w: Math.min(x + w, box.x + box.w) - x0, h: Math.min(y + h, box.y + box.h) - y0 };
  }
  const bar = screen.querySelector('.controls');
  geo.value = { box, pic, screenH: screen.clientHeight, barH: bar ? bar.offsetHeight : 0 };
  sourceChanged = true;   // the picture subtitles are redrawn at the new size
}

const fontPx = computed(() => Math.max(12, geo.value.pic.h * 0.05 * (props.size / 100)));

/** How far above the picture's bottom edge bottom lines sit: a little in, and clear of the bar while it shows. */
const bottomGap = computed(() => {
  const { pic, screenH, barH } = geo.value;
  const margin = Math.max(8, pic.h * 0.05);
  if (!props.lifted || !barH) return margin;
  const picBottomToScreenBottom = screenH - (pic.y + pic.h);
  return Math.max(margin, barH - picBottomToScreenBottom + 8);
});

const textBoxStyle = computed(() => {
  const { pic } = geo.value;
  return { left: `${pic.x}px`, top: `${pic.y}px`, width: `${pic.w}px`, height: `${pic.h}px`, fontSize: `${fontPx.value}px` };
});

// ─── Text ────────────────────────────────────────────────────────────────────

const active = ref([]);   // the cues showing now

function readCues() {
  const t = props.track;
  const cues = t && t.mode !== 'disabled' ? [...(t.activeCues || [])] : [];
  cues.sort((a, b) => a.startTime - b.startTime);
  active.value = cues.map((c) => {
    const div = document.createElement('div');
    try { div.appendChild(c.getCueAsHTML()); } catch (_) { div.textContent = c.text; }
    return { key: `${c.startTime}|${c.text}`, html: div.innerHTML, line: c.line, snap: c.snapToLines, align: c.align, position: c.position };
  });
}

/** Top, middle or bottom: from the cue's line setting ({\an8} arrives as line:5%). */
function placeOf(c) {
  if (c.line === 'auto' || c.line === undefined || c.line === null) return 'bottom';
  if (c.snap) return c.line >= 0 ? 'top' : 'bottom';
  if (c.line < 35) return 'top';
  if (c.line > 65) return 'bottom';
  return 'middle';
}

function cueStyle(c) {
  const pos = typeof c.position === 'number' ? c.position : null;
  if (c.align === 'left' || c.align === 'start') return { alignSelf: 'flex-start', marginLeft: `${pos ?? 5}%`, textAlign: 'left' };
  if (c.align === 'right' || c.align === 'end') return { alignSelf: 'flex-end', marginRight: `${100 - (pos ?? 95)}%`, textAlign: 'right' };
  return { alignSelf: 'center', textAlign: 'center' };
}

const regions = computed(() => {
  const by = { top: [], middle: [], bottom: [] };
  for (const c of active.value) by[placeOf(c)].push({ key: c.key, html: c.html, style: cueStyle(c) });
  const { pic } = geo.value;
  const out = [];
  if (by.top.length) out.push({ name: 'top', cues: by.top, style: { top: `${Math.max(8, pic.h * 0.05)}px` } });
  if (by.middle.length) out.push({ name: 'middle', cues: by.middle, style: { top: '50%', transform: 'translateY(-50%)' } });
  if (by.bottom.length) out.push({ name: 'bottom', cues: by.bottom, style: { bottom: `${bottomGap.value}px` } });
  return out;
});

let boundTrack = null;
function bindTrack(t) {
  boundTrack?.removeEventListener('cuechange', readCues);
  boundTrack = t;
  t?.addEventListener('cuechange', readCues);
  readCues();
}

// ─── Pictures (PGS) ──────────────────────────────────────────────────────────

const pgsFit = computed(() => ({ fill: 'cover', stretch: 'fill' }[props.crop] || 'contain'));
const pgsBoxStyle = computed(() => {
  const { box, pic, screenH, barH } = geo.value;
  // Lifted with the bar like text: the picture subtitles sit near the frame's
  // bottom edge, about 6% in.
  const below = screenH - (pic.y + pic.h);
  const lift = props.lifted && barH ? Math.max(0, barH - below - pic.h * 0.06) : 0;
  return { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, transform: lift ? `translateY(${-lift}px)` : '' };
});

// libpgs draws a frame at the subtitle's own size (usually 1920×1080) into
// a canvas off screen; it is copied to the one on screen at the screen's
// pixel size with the browser's best scaling. Left to CSS, the canvas was
// stretched with plain scaling: blocky curves on a big screen, jagged ones
// on a small window.
let renderer = null;
let loadToken = 0;
let source = null;          // libpgs's canvas
let sourceChanged = false;
let raf = 0;

function newSource() {
  source = document.createElement('canvas');
  const ctx = source.getContext('2d');
  // Told when libpgs draws, so the screen copy is only redone then.
  for (const m of ['putImageData', 'clearRect']) {
    const f = ctx[m].bind(ctx);
    ctx[m] = (...a) => { f(...a); sourceChanged = true; };
  }
}

/** Copy libpgs's frame to the screen, fitted like the picture. */
function paint() {
  const c = canvas.value;
  if (!c) return;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(c.clientWidth * dpr)), H = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  if (!renderer || !source?.width || !source?.height) return;
  let sx = W / source.width, sy = H / source.height;
  if (pgsFit.value === 'contain') sx = sy = Math.min(sx, sy);
  else if (pgsFit.value === 'cover') sx = sy = Math.max(sx, sy);
  const dw = source.width * sx, dh = source.height * sy;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

/**
 * Every frame: the subtitle for this moment (libpgs itself only looks at the
 * 4-a-second timeupdate, so a subtitle could come up to ¼ s late), and the
 * screen copy when it changed.
 */
function tick() {
  raf = requestAnimationFrame(tick);
  const v = props.video;
  if (renderer && v) renderer.renderAtTimestamp(v.currentTime - props.offset / 1000);
  if (sourceChanged) { sourceChanged = false; paint(); }
}

function dropRenderer() {
  cancelAnimationFrame(raf);
  raf = 0;
  try { renderer?.dispose(); } catch (_) {}
  renderer = null;
  source = null;
  paint();   // clears the screen copy
}

async function loadPictures(url) {
  const token = ++loadToken;
  dropRenderer();
  emit('status', '');
  if (!url || !props.video || !canvas.value) return;
  // The server copies the track out of the video first; a big file takes a
  // while, and it says so (202) rather than keep the request waiting.
  let res;
  for (;;) {
    try { res = await fetch(url, { credentials: 'same-origin' }); } catch (_) { res = null; }
    if (token !== loadToken) return;
    if (res && res.status === 202) {
      let pct = 0;
      try { pct = Math.round(((await res.json()).progress || 0) * 100); } catch (_) {}
      if (token !== loadToken) return;
      // Copying them out means reading the whole video once: say how far.
      emit('status', pct > 0 ? `Preparing subtitles… ${pct}%` : 'Preparing subtitles…');
      await new Promise(r => setTimeout(r, 3000));
      if (token !== loadToken) return;
      continue;
    }
    break;
  }
  if (!res || !res.ok) {
    let msg = 'These subtitles could not be loaded';
    try { msg = (await res.json()).error || msg; } catch (_) {}
    if (token === loadToken) emit('status', msg);
    return;
  }
  const buf = fixPgsColours(await res.arrayBuffer());
  if (token !== loadToken || !canvas.value) return;
  newSource();
  // In this thread: its frames are copied from here (see paint). No video:
  // tick tells it the time, every frame.
  renderer = new PgsRenderer({ canvas: source, mode: 'mainThread' });
  try {
    await renderer.loadFromBuffer(buf);
    if (token !== loadToken) return;
    emit('status', '');
    // libpgs skips a subtitle whose number is the one it last drew, and that
    // starts at 0 — so the first subtitle was never drawn when the first time
    // asked about already fell inside it. Start it from "before everything".
    renderer.renderAtTimestamp(-1);
    raf = requestAnimationFrame(tick);
  } catch (err) {
    if (token === loadToken) emit('status', `These subtitles could not be drawn: ${err.message}`);
  }
}

// ─── Wiring ──────────────────────────────────────────────────────────────────

let ro = null;
const VIDEO_EVENTS = ['loadedmetadata', 'resize', 'seeked', 'timeupdate'];
function onVideoEvent(e) { if (e.type === 'timeupdate') readCues(); else { measure(); readCues(); } }
function bindVideo(v, on) { for (const e of VIDEO_EVENTS) v?.[on ? 'addEventListener' : 'removeEventListener'](e, onVideoEvent); }

watch(() => props.video, (v, old) => {
  bindVideo(old, false);
  bindVideo(v, true);
  ro?.disconnect();
  if (v && window.ResizeObserver) { ro = new ResizeObserver(measure); ro.observe(v); if (v.parentElement) ro.observe(v.parentElement); }
  measure();
});
watch(() => props.track, bindTrack);
watch(() => props.pictureUrl, (u) => { loadPictures(u); });
watch(() => props.offset, () => readCues());   // pictures: tick reads it each frame
watch(() => [props.crop, props.lifted], () => requestAnimationFrame(() => { measure(); sourceChanged = true; }));

onMounted(() => {
  bindVideo(props.video, true);
  if (props.video && window.ResizeObserver) { ro = new ResizeObserver(measure); ro.observe(props.video); if (props.video.parentElement) ro.observe(props.video.parentElement); }
  window.addEventListener('resize', measure);
  document.addEventListener('fullscreenchange', measure);
  measure();
  bindTrack(props.track);
  if (props.pictureUrl) loadPictures(props.pictureUrl);
});
onBeforeUnmount(() => {
  loadToken++;
  dropRenderer();
  bindVideo(props.video, false);
  boundTrack?.removeEventListener('cuechange', readCues);
  ro?.disconnect();
  window.removeEventListener('resize', measure);
  document.removeEventListener('fullscreenchange', measure);
});

defineExpose({ measure });
</script>

<style scoped>
.subs-layer { position: absolute; inset: 0; pointer-events: none; z-index: 1; overflow: hidden; }
.pgs-box { position: absolute; transition: transform .2s; }
.pgs { width: 100%; height: 100%; display: block; }
.text-box { position: absolute; }
.region { position: absolute; left: 0; right: 0; display: flex; flex-direction: column; align-items: center; gap: .15em; padding: 0 4%; transition: bottom .2s; }
.cue { max-width: 100%; line-height: 1.25; white-space: pre-line; color: #fff; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }
.line { padding: .05em .3em; border-radius: 3px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
</style>
