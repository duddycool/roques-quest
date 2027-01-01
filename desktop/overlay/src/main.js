import { GAME_CONSTANTS } from './domain/constants.js';
import { loadSaveData } from './adapters/storage.js';
import { DesktopStorageAdapter } from './adapters/desktopStorage.js';
import { createPlatformAdapter } from './adapters/platform.js';
import { InputManager } from './phaser/input/inputManager.js';
import { SfxPlayer } from './phaser/audio/sfx.js';
import { BootScene } from './phaser/scenes/BootScene.js';
import { MenuScene } from './phaser/scenes/MenuScene.js';
import { GameScene } from './phaser/scenes/GameScene.js';
import { VictoryScene } from './phaser/scenes/VictoryScene.js';

const platform = createPlatformAdapter();
const storage = await DesktopStorageAdapter.create();
const save = loadSaveData(storage);
const input = new InputManager(save.keyMap, save.gamepadMap);
const sfx = new SfxPlayer(save.muted, save.musicMuted, save.musicVolume, save.sfxVolume);

// Register offline service worker (skipped automatically under Tauri).
platform.registerServiceWorker('./sw.js');

const config = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: GAME_CONSTANTS.INTERNAL_WIDTH,
  height: GAME_CONSTANTS.INTERNAL_HEIGHT,
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { y: GAME_CONSTANTS.GRAVITY_Y },
      debug: false,
    },
  },
  scene: [BootScene, MenuScene, GameScene, VictoryScene],
};

const game = new Phaser.Game(config);
game.registry.set('rq', { platform, storage, save, input, sfx });
window.__RQ_GAME__ = game;

// Wire multitouch HTML overlay (D-pad left + SNES diamond X/Y/A/B right)
// Exact mapping preserved: B=Jump, A=Nugget/Dialogue, Y=Attack/Sprint, X=Companion.
// Hitboxes are fixed and independent of visual .pressed scaling.
function bindTouchControls() {
  const buttons = document.querySelectorAll('[data-rq-btn]');
  const dpadZone = document.getElementById('dpad-zone');
  const abxyZone = document.getElementById('abxy-zone');
  const activePointers = new Map(); // pointerId -> { zone, btn, seq }
  let pressSeq = 0;

  const syncFromPointers = () => {
    const active = { up: false, down: false, left: false, right: false, a: false, b: false, x: false, y: false };
    let latestLeft = 0;
    let latestRight = 0;
    for (const entry of activePointers.values()) {
      const btn = entry.btn;
      if (!btn || !(btn in active)) continue;
      if (btn === 'left') latestLeft = Math.max(latestLeft, entry.seq);
      if (btn === 'right') latestRight = Math.max(latestRight, entry.seq);
      active[btn] = true;
    }
    // Never allow contradictory left+right simultaneously: most recent finger wins.
    if (active.left && active.right) {
      if (latestLeft >= latestRight) active.right = false;
      else active.left = false;
    }
    for (const [btn, isOn] of Object.entries(active)) {
      input.setTouchButton(btn, isOn);
    }
    buttons.forEach((el) => {
      const name = el.getAttribute('data-rq-btn');
      el.classList.toggle('pressed', Boolean(active[name]));
    });
  };

  const clearAllPointers = () => {
    if (activePointers.size === 0) return;
    activePointers.clear();
    syncFromPointers();
  };

  // Full-zone D-pad direction resolver with center deadzone & soft hysteresis.
  const resolveDpadBtn = (clientX, clientY, prevBtn = null) => {
    if (!dpadZone) return null;
    const rect = dpadZone.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const radius = Math.min(rect.width, rect.height) * 0.5;
    const dist = Math.hypot(dx, dy);

    // Allow slight slide outside visual edge before releasing (generous hit tolerance)
    if (dist > radius * 1.38) return null;

    // Deadzone in the D-pad center releases cleanly without leaving previous direction stuck
    const deadzone = prevBtn ? radius * 0.2 : radius * 0.24;
    if (dist < deadzone) return null;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    // Soft hysteresis keeps the current axis slightly sticky along diagonals
    if (prevBtn === 'left' && dx < 0 && absX >= absY * 0.72) return 'left';
    if (prevBtn === 'right' && dx > 0 && absX >= absY * 0.72) return 'right';
    if (prevBtn === 'up' && dy < 0 && absY >= absX * 0.72) return 'up';
    if (prevBtn === 'down' && dy > 0 && absY >= absX * 0.72) return 'down';

    if (absX >= absY) {
      return dx < 0 ? 'left' : 'right';
    }
    return dy < 0 ? 'up' : 'down';
  };

  // ABXY nearest-circle resolver with generous finger tolerance & smooth Y+B transition.
  const resolveAbxyBtn = (clientX, clientY, prevBtn = null) => {
    if (!abxyZone) return null;
    const zoneRect = abxyZone.getBoundingClientRect();
    if (zoneRect.width <= 0 || zoneRect.height <= 0) return null;
    const pad = 26;
    if (
      clientX < zoneRect.left - pad ||
      clientX > zoneRect.right + pad ||
      clientY < zoneRect.top - pad ||
      clientY > zoneRect.bottom + pad
    ) {
      return null;
    }

    const abxyButtons = abxyZone.querySelectorAll('[data-rq-btn]');
    let bestName = null;
    let bestDist = Infinity;
    let bestRadius = 0;

    abxyButtons.forEach((el) => {
      const r = el.getBoundingClientRect();
      const bx = r.left + r.width / 2;
      const by = r.top + r.height / 2;
      const d = Math.hypot(clientX - bx, clientY - by);
      const name = el.getAttribute('data-rq-btn');
      // Small stickiness bias for currently pressed button prevents edge flicker
      const effectiveDist = name === prevBtn ? d * 0.88 : d;
      if (effectiveDist < bestDist) {
        bestDist = effectiveDist;
        bestName = name;
        bestRadius = Math.max(r.width, r.height) * 0.5;
      }
    });

    // Release if pointer drifts too far from all 4 button centers
    if (!bestName || bestDist > bestRadius * 1.55) return null;
    return bestName;
  };

  const bindZone = (zoneEl, zoneName, resolver) => {
    if (!zoneEl) return;
    zoneEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      sfx.unlock();
      zoneEl.setPointerCapture?.(e.pointerId);
      const btn = resolver(e.clientX, e.clientY, null);
      pressSeq += 1;
      activePointers.set(e.pointerId, { zone: zoneName, btn: btn || null, seq: pressSeq });
      syncFromPointers();
    });

    zoneEl.addEventListener('pointermove', (e) => {
      const prev = activePointers.get(e.pointerId);
      if (!prev || prev.zone !== zoneName) return;
      e.preventDefault();
      const nextBtn = resolver(e.clientX, e.clientY, prev.btn);
      if (nextBtn === prev.btn) return;
      pressSeq += 1;
      // Keep pointer tracked while finger is down (btn: null releases cleanly in center/outside
      // while allowing seamless slide-back onto Left/Right/Up/Down without lifting the thumb).
      activePointers.set(e.pointerId, { zone: zoneName, btn: nextBtn || null, seq: pressSeq });
      syncFromPointers();
    });

    const release = (e) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.delete(e.pointerId);
        syncFromPointers();
      }
    };
    zoneEl.addEventListener('pointerup', release);
    zoneEl.addEventListener('pointercancel', release);
    zoneEl.addEventListener('lostpointercapture', release);
  };

  bindZone(dpadZone, 'dpad', resolveDpadBtn);
  bindZone(abxyZone, 'abxy', resolveAbxyBtn);

  window.addEventListener('blur', clearAllPointers);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearAllPointers();
  });
  window.addEventListener('rq-scene-change', clearAllPointers);

  const pauseBtn = document.getElementById('pause-btn');
  if (pauseBtn) {
    pauseBtn.addEventListener('click', (e) => {
      e.preventDefault();
      sfx.unlock();
      window.dispatchEvent(new CustomEvent('rq-toggle-pause'));
    });
  }
}

bindTouchControls();

// Retry music unlock on ANY trusted gesture anywhere on the page (capture phase)
// including touchend/pointerup/click/keydown, without blocking overlays or restarting tracks.
const onAnyUserGesture = () => {
  if (!save.musicMuted && !sfx.isMusicPlaying()) {
    sfx.unlock();
  }
};
['touchend', 'pointerup', 'click', 'keydown'].forEach((evt) => {
  window.addEventListener(evt, onAnyUserGesture, { capture: true, passive: true });
});

// Desktop-only convenience, never modifies game button bindings.
if (platform.isTauri) {
  document.body.classList.add('desktop-port');
  const toggleControls = () => document.body.classList.toggle('show-touch');
  const desktopKeys = (e) => {
    if (e.repeat) return;
    if (e.code === 'F1') { e.preventDefault(); toggleControls(); }
    if (e.code === 'F11') { e.preventDefault(); window.__TAURI__.core.invoke('toggle_fullscreen').catch(console.warn); }
    if (e.code === 'Escape') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('rq-toggle-pause'));
    }
  };
  window.addEventListener('keydown', desktopKeys);
  // Mouse users may use the visible small toggle if F1 isn't available.
  const btn = document.createElement('button');
  btn.id = 'desktop-controls-toggle';
  btn.type = 'button';
  btn.textContent = '⌨ F1';
  btn.title = 'Mostrar / ocultar controles en pantalla (F1)';
  btn.setAttribute('aria-label', btn.title);
  btn.addEventListener('click', toggleControls);
  document.body.appendChild(btn);
  window.addEventListener('gamepadconnected', () => sfx.unlock());
}
