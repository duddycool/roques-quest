import { GAME_CONSTANTS } from './constants.js';

/**
 * Pure Konami code detector.
 * Active ONLY at the beginning of a level before the player has travelled.
 * Exact sequence: UP, UP, DOWN, DOWN, LEFT, RIGHT, LEFT, RIGHT, B, A (no Start).
 * Resets on any wrong input and rejects once locked out.
 */
export function createKonamiState() {
  return {
    index: 0,
    lockedOut: false,
    activated: false,
  };
}

export function lockKonamiIfTravelled(state, distanceFromStartPx) {
  if (state.activated || state.lockedOut) return state;
  if (Math.abs(distanceFromStartPx) >= GAME_CONSTANTS.KONAMI_TRAVEL_THRESHOLD_PX) {
    return { ...state, index: 0, lockedOut: true };
  }
  return state;
}

export function feedKonamiInput(state, inputButton) {
  if (state.activated || state.lockedOut) {
    return { state, triggered: false };
  }
  const expected = GAME_CONSTANTS.KONAMI_SEQUENCE[state.index];
  if (inputButton === expected) {
    const nextIndex = state.index + 1;
    if (nextIndex >= GAME_CONSTANTS.KONAMI_SEQUENCE.length) {
      return {
        state: { index: 0, lockedOut: true, activated: true },
        triggered: true,
      };
    }
    return {
      state: { ...state, index: nextIndex },
      triggered: false,
    };
  }
  // Strict reset on error.
  return {
    state: { ...state, index: 0 },
    triggered: false,
  };
}
