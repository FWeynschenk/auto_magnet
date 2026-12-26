<template>
  <div id="shell">
    <nav v-if="!bare && user" class="navbar">
      <span class="nav-brand">⚡ auto_magnet</span>
      <div class="nav-links">
        <RouterLink to="/watch">Watch</RouterLink>
        <template v-if="isAdmin">
          <!-- What to download — not the library, which is under Watch. -->
          <span class="nav-group" role="group" aria-label="Downloads">
            <span class="nav-label">Downloads</span>
            <RouterLink to="/movies">Movies</RouterLink>
            <RouterLink to="/shows">Shows</RouterLink>
          </span>
          <RouterLink to="/activity">Activity</RouterLink>
          <RouterLink to="/settings">Settings</RouterLink>
        </template>
      </div>
      <span v-if="isAdmin" class="tx-status" :class="txStatus.connected ? 'ok' : 'err'">
        ● {{ txStatus.connected ? 'Transmission' : 'No Transmission' }}
      </span>
      <span class="who" :class="{ 'push-right': !isAdmin }">
        <router-link to="/account" class="who-link" title="Your languages">{{ user.username }}</router-link>
        <button class="btn-ghost btn-sm" @click="logout">Sign out</button>
      </span>
    </nav>

    <main v-if="!bare">
      <RouterView />
    </main>
    <RouterView v-else />

    <TimelineStrip v-if="showTimeline && isAdmin" />
    <ToastHost />
    <DialogHost />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { settings } from './api.js';
import { user, isAdmin, signOut } from './session.js';
import { usePolling } from './composables/usePolling.js';
import TimelineStrip from './components/TimelineStrip.vue';
import ToastHost     from './components/ToastHost.vue';
import DialogHost    from './components/DialogHost.vue';

const txStatus = ref({ connected: false });

// The release timeline is about what is coming up, which is meaningless on the
// Settings and Activity pages — it was only ever shown there by accident.
const route = useRoute();
const router = useRouter();
const bare = computed(() => !!route.meta.bare);
const showTimeline = computed(() => ['/movies', '/shows', '/'].includes(route.path));

async function checkStatus() {
  if (!isAdmin.value) return;
  try { txStatus.value = await settings.status(); } catch (_) {}
}

async function logout() {
  await signOut();
  router.replace('/login');
}

// Notification permission is requested from Settings on an explicit click, not
// on load — browsers penalise (and some suppress) unprompted permission requests.
usePolling(checkStatus, 30000);
onMounted(checkStatus);
watch(isAdmin, checkStatus);
</script>

<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

:root {
  --bg:       #111827;
  --surface:  #1f2937;
  --border:   #374151;
  --text:     #f9fafb;
  --muted:    #9ca3af;
  --accent:   #6366f1;
  --accent-h: #818cf8;
  --green:    #22c55e;
  --yellow:   #f59e0b;
  --red:      #ef4444;
  --blue:     #3b82f6;
  --radius:   8px;
}

body {
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 14px;
  line-height: 1.5;
}

a { color: inherit; text-decoration: none; }

button {
  cursor: pointer; border: none; border-radius: var(--radius);
  padding: 6px 14px; font-size: 13px; font-weight: 500;
  transition: opacity .15s;
}
button:hover   { opacity: .85; }
button:disabled { opacity: .4; cursor: default; }

.btn-primary { background: var(--accent); color: #fff; }
.btn-ghost   { background: transparent; color: var(--muted); border: 1px solid var(--border); }
.btn-danger  { background: var(--red); color: #fff; }
.btn-sm      { padding: 4px 10px; font-size: 12px; }
</style>

<style scoped>
#shell { display: flex; flex-direction: column; min-height: 100vh; }

.navbar {
  display: flex; align-items: center; gap: 24px;
  padding: 0 24px; height: 56px;
  background: var(--surface); border-bottom: 1px solid var(--border);
  position: sticky; top: 0; z-index: 100;
}

.nav-brand { font-weight: 700; font-size: 16px; color: var(--accent); letter-spacing: .5px; }

.nav-links { display: flex; gap: 4px; }
.nav-links a {
  padding: 6px 14px; border-radius: var(--radius);
  color: var(--muted); font-weight: 500;
  transition: color .15s, background .15s;
}
.nav-links a:hover              { color: var(--text); background: var(--border); }
.nav-links a.router-link-active { color: var(--accent); }
.nav-group {
  display: flex; align-items: center; gap: 2px; padding: 0 6px; margin: 0 4px;
  border-left: 1px solid var(--border); border-right: 1px solid var(--border);
}
.nav-label { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding: 0 6px 0 4px; opacity: .8; }

.tx-status { margin-left: auto; font-size: 12px; font-weight: 500; white-space: nowrap; }
.who { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); white-space: nowrap; }
.who.push-right { margin-left: auto; }
.who-link { color: var(--muted); text-decoration: none; }
.who-link:hover, .who-link.router-link-active { color: var(--text); text-decoration: underline; }
.tx-status.ok  { color: var(--green); }
.tx-status.err { color: var(--red); }

main { flex: 1; padding: 24px; max-width: 1400px; margin: 0 auto; width: 100%; }

@media (max-width: 640px) {
  .navbar {
    height: auto; flex-wrap: wrap; gap: 8px 12px;
    padding: 10px 14px; position: static;
  }
  .nav-brand { font-size: 15px; }
  .nav-links { flex: 1 1 100%; order: 3; }
  .nav-links a { padding: 6px 10px; font-size: 13px; }
  .tx-status { margin-left: auto; }
  main { padding: 16px 14px; }
}
</style>
