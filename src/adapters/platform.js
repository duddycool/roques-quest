/**
 * Platform adapter for Web/PWA and future Tauri shell.
 * Keeps DOM/window access isolated from domain logic.
 * Handles safe PWA Service Worker updates without clearing localStorage or reloading mid-game.
 */
export function createPlatformAdapter() {
  const isTouch =
    typeof window !== 'undefined' &&
    (('ontouchstart' in window) || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0));

  let updateWaiting = false;
  let waitingWorker = null;
  const updateListeners = new Set();

  const notifyUpdate = () => {
    updateWaiting = true;
    if (typeof window !== 'undefined') window.__RQ_UPDATE_READY__ = true;
    updateListeners.forEach((cb) => {
      try { cb(true); } catch { /* ignore */ }
    });
  };

  return {
    isTauri: typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__),
    isTouchDevice: Boolean(isTouch),
    isUpdateReady() {
      return updateWaiting;
    },
    onUpdateReady(cb) {
      if (typeof cb === 'function') updateListeners.add(cb);
      if (updateWaiting) {
        try { cb(true); } catch { /* ignore */ }
      }
      return () => updateListeners.delete(cb);
    },
    applyUpdateAndReload(versionTag = '17') {
      if (waitingWorker) {
        try { waitingWorker.postMessage({ type: 'SKIP_WAITING' }); } catch { /* ignore */ }
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('v', versionTag);
        window.location.replace(url.toString());
      }
    },
    getViewport() {
      if (typeof window === 'undefined') return { width: 1280, height: 720 };
      return { width: window.innerWidth, height: window.innerHeight };
    },
    onVisibilityChange(cb) {
      if (typeof document === 'undefined') return () => {};
      const handler = () => cb(document.hidden);
      document.addEventListener('visibilitychange', handler);
      return () => document.removeEventListener('visibilitychange', handler);
    },
    registerServiceWorker(swPath = './sw.js', onUpdate = null) {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
      if (this.isTauri) return; // Tauri serves local bundled assets directly.
      if (typeof onUpdate === 'function') updateListeners.add(onUpdate);

      navigator.serviceWorker.register(swPath, { updateViaCache: 'none' }).then((reg) => {
        // Trigger immediate freshness check on startup.
        reg.update().catch(() => {});

        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting;
          notifyUpdate();
        }

        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = nw;
              notifyUpdate();
            }
          });
        });

        // Re-check gently when app returns to foreground (never reloads mid-game!).
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', () => {
            if (!document.hidden) reg.update().catch(() => {});
          });
        }
      }).catch(() => {});

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        // Notify UI safely instead of forcing a mid-game reload loop.
        if (typeof window !== 'undefined' && window.__RQ_CONTROLLER_NOTIFIED__) return;
        if (typeof window !== 'undefined') window.__RQ_CONTROLLER_NOTIFIED__ = true;
        notifyUpdate();
      });
    },
    resolveAssetUrl(relativePath) {
      return relativePath.startsWith('./') ? relativePath : `./${relativePath}`;
    },
  };
}
