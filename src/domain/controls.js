export const DEFAULT_KEY_MAP = Object.freeze({
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  b: ['Space', 'KeyZ', 'KeyJ', 'KeyB'],
  y: ['KeyX', 'KeyK', 'KeyY', 'ShiftLeft'],
  a: ['Enter', 'KeyC', 'KeyL', 'KeyE'],
  x: ['KeyV', 'KeyI', 'KeyU', 'KeyQ'],
});

export const DEFAULT_GAMEPAD_MAP = Object.freeze({
  // Standard SNES / USB / Bluetooth mapping without L/R/Start/Select/analog dependency.
  left: 14,
  right: 15,
  up: 12,
  down: 13,
  b: 0, // Bottom face button (SNES B)
  a: 1, // Right face button (SNES A)
  y: 2, // Left face button (SNES Y)
  x: 3, // Top face button (SNES X)
});

export function createInputState() {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    a: false,
    b: false,
    x: false,
    y: false,
  };
}

export function diffJustPressed(prev, curr) {
  const pressed = {};
  for (const k of Object.keys(curr)) {
    pressed[k] = Boolean(curr[k] && !prev[k]);
  }
  return pressed;
}

/**
 * Determine whether holding Y+direction should sprint instead of repeating attack.
 */
export function resolveMovementIntent(input) {
  const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const sprinting = Boolean(input.y && moveX !== 0);
  return { moveX, sprinting };
}
