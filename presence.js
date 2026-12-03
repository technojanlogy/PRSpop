/**
 * Live Online & Total Played tracker for PRS Pop.
 *
 * Works out-of-the-box for local & multi-tab testing on any static host.
 * To enable REAL worldwide counts across all players on GitHub Pages,
 * paste your free Firebase Realtime Database URL below (e.g. "https://your-app-default-rtdb.firebaseio.com").
 */
(() => {
  const FIREBASE_DB_URL = ''; // <-- Paste Firebase RTDB URL here for global live stats
  const HEARTBEAT_MS = 15000;
  const ACTIVE_WINDOW_MS = 45000;

  const clientId = (() => {
    try {
      let id = sessionStorage.getItem('prspop_client_id');
      if (!id) {
        id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        sessionStorage.setItem('prspop_client_id', id);
      }
      return id;
    } catch {
      return 'p_' + Math.random().toString(36).slice(2, 10);
    }
  })();

  class PresenceTracker {
    constructor() {
      this.onlineEl = null;
      this.playedEl = null;
      this.modeEl = null;
      this.localTabs = new Map();
      this.channel = null;
      this.hasRecordedInitialPlay = false;
      this.heartbeatTimer = null;
    }

    init() {
      this.onlineEl = document.getElementById('online-count');
      this.playedEl = document.getElementById('played-count');
      this.modeEl = document.getElementById('live-mode-badge');

      if (FIREBASE_DB_URL) {
        this.startGlobalSync();
      } else {
        this.startLocalSync();
      }

      window.addEventListener('pagehide', () => this.leave());
      window.addEventListener('beforeunload', () => this.leave());
    }

    isGlobal() {
      return Boolean(FIREBASE_DB_URL && FIREBASE_DB_URL.trim().startsWith('https://'));
    }

    getBaseUrl() {
      return FIREBASE_DB_URL.trim().replace(/\/+$/, '');
    }

    render(onlineCount, playedCount) {
      if (this.onlineEl) {
        this.onlineEl.textContent = Math.max(1, onlineCount).toLocaleString();
      }
      if (this.playedEl) {
        this.playedEl.textContent = Math.max(0, playedCount).toLocaleString();
      }
      if (this.modeEl) {
        this.modeEl.textContent = this.isGlobal() ? 'LIVE' : 'DEVICE';
        this.modeEl.title = this.isGlobal()
          ? 'Global real-time player counter'
          : 'Device counter (add FIREBASE_DB_URL in presence.js for global counts)';
      }
    }

    /* ---------------- LOCAL / MULTI-TAB MODE ---------------- */
    startLocalSync() {
      const now = Date.now();
      this.localTabs.set(clientId, now);

      try {
        if ('BroadcastChannel' in window) {
          this.channel = new BroadcastChannel('prspop_presence');
          this.channel.onmessage = (ev) => {
            const msg = ev.data || {};
            if (msg.type === 'ping' && msg.id) {
              this.localTabs.set(msg.id, Date.now());
              this.refreshLocalView();
            } else if (msg.type === 'bye' && msg.id) {
              this.localTabs.delete(msg.id);
              this.refreshLocalView();
            } else if (msg.type === 'played') {
              this.refreshLocalView();
            }
          };
          this.channel.postMessage({ type: 'ping', id: clientId });
        }
      } catch {}

      this.refreshLocalView();
      this.heartbeatTimer = setInterval(() => {
        this.localTabs.set(clientId, Date.now());
        try {
          if (this.channel) this.channel.postMessage({ type: 'ping', id: clientId });
        } catch {}
        this.refreshLocalView();
      }, HEARTBEAT_MS);
    }

    refreshLocalView() {
      const cutoff = Date.now() - ACTIVE_WINDOW_MS;
      for (const [id, ts] of this.localTabs.entries()) {
        if (ts < cutoff) this.localTabs.delete(id);
      }
      this.localTabs.set(clientId, Date.now());

      let totalPlayed = 0;
      try {
        totalPlayed = Number(localStorage.getItem('prspop_total_played') || 0);
      } catch {}
      this.render(this.localTabs.size, totalPlayed);
    }

    /* ---------------- GLOBAL FIREBASE RTDB MODE ---------------- */
    startGlobalSync() {
      this.syncGlobalPresence();
      this.heartbeatTimer = setInterval(() => this.syncGlobalPresence(), HEARTBEAT_MS);
    }

    async syncGlobalPresence() {
      const base = this.getBaseUrl();
      try {
        await fetch(`${base}/sessions/${encodeURIComponent(clientId)}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ts: Date.now() }),
        });

        const [sessionsRes, playedRes] = await Promise.all([
          fetch(`${base}/sessions.json`),
          fetch(`${base}/stats/totalPlayed.json`),
        ]);

        const sessionsData = (await sessionsRes.json()) || {};
        const playedData = Number((await playedRes.json()) || 0);
        const cutoff = Date.now() - ACTIVE_WINDOW_MS;

        let active = 0;
        const staleDeletes = [];
        for (const [id, info] of Object.entries(sessionsData)) {
          if (info && typeof info.ts === 'number' && info.ts >= cutoff) {
            active += 1;
          } else {
            staleDeletes.push(
              fetch(`${base}/sessions/${encodeURIComponent(id)}.json`, { method: 'DELETE' }).catch(() => {})
            );
          }
        }
        if (staleDeletes.length > 0) Promise.all(staleDeletes);

        this.render(Math.max(1, active), playedData);
      } catch {
        this.refreshLocalView();
      }
    }

    async incrementGlobalPlays() {
      const base = this.getBaseUrl();
      const url = `${base}/stats/totalPlayed.json`;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const res = await fetch(url, { headers: { 'X-Firebase-ETag': 'true' } });
          const etag = res.headers.get('ETag');
          const current = Number((await res.json()) || 0);
          const next = current + 1;

          const putRes = await fetch(url, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              ...(etag ? { 'if-match': etag } : {}),
            },
            body: JSON.stringify(next),
          });

          if (putRes.ok) {
            const currentOnline = Number((this.onlineEl && this.onlineEl.textContent.replace(/,/g, '')) || 1);
            this.render(currentOnline, next);
            return;
          }
        } catch {
          break;
        }
      }
    }

    /* ---------------- SHARED API ---------------- */
    recordPlay() {
      let localTotal = 0;
      try {
        localTotal = Number(localStorage.getItem('prspop_total_played') || 0) + 1;
        localStorage.setItem('prspop_total_played', String(localTotal));
        if (this.channel) this.channel.postMessage({ type: 'played' });
      } catch {}

      if (this.isGlobal()) {
        this.incrementGlobalPlays();
      } else {
        this.refreshLocalView();
      }
    }

    leave() {
      try {
        if (this.channel) this.channel.postMessage({ type: 'bye', id: clientId });
      } catch {}
      if (this.isGlobal() && navigator.sendBeacon) {
        // Best-effort cleanup of session on tab close
        const url = `${this.getBaseUrl()}/sessions/${encodeURIComponent(clientId)}.json`;
        fetch(url, { method: 'DELETE', keepalive: true }).catch(() => {});
      }
    }
  }

  window.presenceTracker = new PresenceTracker();
})();
