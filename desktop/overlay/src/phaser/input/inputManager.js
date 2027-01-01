import { createInputState, diffJustPressed, DEFAULT_KEY_MAP, DEFAULT_GAMEPAD_MAP } from '../../domain/controls.js';

const TAP_LATCH_MS = 120;

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/**
 * Unified multitouch + keyboard + Gamepad API input manager.
 * Drives both menus and gameplay with the exact SNES layout:
 * D-pad (left/right/up/down) and diamond ABXY (X top blue, Y left green, A right red, B bottom yellow).
 * Includes a single-consume brief edge latch so ultra-fast (< 1 frame) taps are never lost.
 */
export class InputManager {
  constructor(keyMap = DEFAULT_KEY_MAP, gamepadMap = DEFAULT_GAMEPAD_MAP) {
    this.keyMap = { ...DEFAULT_KEY_MAP, ...keyMap };
    this.gamepadMap = { ...DEFAULT_GAMEPAD_MAP, ...gamepadMap };
    this.keyboardDown = new Set();
    this.touchState = createInputState();
    this.prevState = createInputState();
    this.currState = createInputState();
    this.justPressed = createInputState();
    this.pendingLatch = new Map(); // button -> expireAtMs
    this.bound = false;
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    this.bindKeyboard();
  }

  bindKeyboard() {
    if (this.bound || typeof window === 'undefined') return;
    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibility);
    }
    this.bound = true;
  }

  destroy() {
    if (!this.bound || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibility);
    }
    this.bound = false;
  }

  _latchButton(btn) {
    if (!btn || !(btn in this.touchState)) return;
    this.pendingLatch.set(btn, nowMs() + TAP_LATCH_MS);
  }

  _onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return; // Preserve native desktop shortcuts.
    const code = e.code;
    let matched = false;
    for (const [btn, list] of Object.entries(this.keyMap)) {
      if (list.includes(code)) {
        matched = true;
        if (!e.repeat && !this.keyboardDown.has(code)) {
          this._latchButton(btn);
        }
      }
    }
    if (matched) e.preventDefault();
    this.keyboardDown.add(code);
  }

  _onKeyUp(e) {
    this.keyboardDown.delete(e.code);
  }

  _onBlur() {
    this.clearAll();
  }

  _onVisibility() {
    if (typeof document !== 'undefined' && document.hidden) {
      this.clearAll();
    }
  }

  clearAll() {
    this.keyboardDown.clear();
    this.touchState = createInputState();
    this.prevState = createInputState();
    this.currState = createInputState();
    this.justPressed = createInputState();
    this.pendingLatch.clear();
  }

  setTouchButton(button, active) {
    if (!(button in this.touchState)) return;
    const next = Boolean(active);
    const prev = this.touchState[button];
    this.touchState[button] = next;
    if (next && !prev) {
      this._latchButton(button);
    }
  }

  pollGamepad() {
    const gpState = createInputState();
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return gpState;
    let pads;
    try { pads = navigator.getGamepads() || []; } catch { return gpState; }
    for (let i = 0; i < pads.length; i += 1) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      for (const [btn, idx] of Object.entries(this.gamepadMap)) {
        if (gp.buttons[idx]?.pressed) {
          gpState[btn] = true;
        }
      }
      if (gp.axes && gp.axes.length >= 2) {
        if (gp.axes[0] < -0.5) gpState.left = true;
        if (gp.axes[0] > 0.5) gpState.right = true;
        if (gp.axes[1] < -0.5) gpState.up = true;
        if (gp.axes[1] > 0.5) gpState.down = true;
      }
    }
    return gpState;
  }

  update() {
    this.prevState = { ...this.currState };
    const gp = this.pollGamepad();
    const next = createInputState();
    for (const btn of Object.keys(next)) {
      const kbCodes = this.keyMap[btn] || [];
      const kbActive = kbCodes.some((c) => this.keyboardDown.has(c));
      next[btn] = Boolean(kbActive || this.touchState[btn] || gp[btn]);
    }
    this.currState = next;
    const jp = diffJustPressed(this.prevState, this.currState);

    // Consume brief edge latch at most once so sub-frame taps register cleanly
    // without repeating attacks/nuggets or causing accidental jumps on hold.
    const t = nowMs();
    for (const [btn, exp] of this.pendingLatch.entries()) {
      if (t <= exp && !this.prevState[btn] && !jp[btn]) {
        jp[btn] = true;
      }
      this.pendingLatch.delete(btn);
    }

    this.justPressed = jp;
    return this.currState;
  }

  get state() {
    return this.currState;
  }

  pressed(btn) {
    return Boolean(this.justPressed[btn]);
  }

  down(btn) {
    return Boolean(this.currState[btn]);
  }
}
