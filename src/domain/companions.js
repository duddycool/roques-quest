import { GAME_CONSTANTS } from './constants.js';

export function createCompanionState(initialUnlocked = []) {
  const unlocked = {
    dog: initialUnlocked.includes('dog'),
    cat: initialUnlocked.includes('cat'),
    parrot: initialUnlocked.includes('parrot'),
  };
  const selected = GAME_CONSTANTS.COMPANION_ORDER.find((c) => unlocked[c]) || null;
  return {
    unlocked,
    selected,
    dogMounted: false,
    parrotStaminaMs: GAME_CONSTANTS.PARROT_FLIGHT_MAX_MS,
    parrotFlying: false,
    catCooldownMs: 0,
    dogCooldownMs: 0,
  };
}

export function unlockCompanion(state, name) {
  if (!GAME_CONSTANTS.COMPANION_ORDER.includes(name)) return state;
  const unlocked = { ...state.unlocked, [name]: true };
  return {
    ...state,
    unlocked,
    selected: name,
  };
}

export function cycleCompanion(state, direction = 1) {
  const available = GAME_CONSTANTS.COMPANION_ORDER.filter((c) => state.unlocked[c]);
  if (available.length === 0) return state;
  if (!state.selected || !state.unlocked[state.selected]) {
    return { ...state, selected: available[0] };
  }
  const idx = available.indexOf(state.selected);
  const nextIdx = (idx + direction + available.length) % available.length;
  const nextSelected = available[nextIdx];
  return {
    ...state,
    selected: nextSelected,
    // Keep riding dog if still unlocked? Better UX: dismount only when explicitly toggling X on dog.
  };
}

export function toggleDogMount(state) {
  if (!state.unlocked.dog) return state;
  return { ...state, dogMounted: !state.dogMounted, parrotFlying: false };
}

export function updateCompanionTimers(state, deltaMs, holdingParrotFly, isGrounded) {
  let nextStamina = state.parrotStaminaMs;
  let flying = false;
  if (holdingParrotFly && state.unlocked.parrot && state.selected === 'parrot' && !state.dogMounted && nextStamina > 0) {
    flying = true;
    nextStamina = Math.max(0, nextStamina - deltaMs);
  } else {
    const rechargeMult = isGrounded ? 1.5 : GAME_CONSTANTS.PARROT_FLIGHT_RECHARGE_RATE;
    nextStamina = Math.min(GAME_CONSTANTS.PARROT_FLIGHT_MAX_MS, nextStamina + deltaMs * rechargeMult);
  }
  return {
    ...state,
    parrotFlying: flying,
    parrotStaminaMs: nextStamina,
    catCooldownMs: Math.max(0, state.catCooldownMs - deltaMs),
    dogCooldownMs: Math.max(0, state.dogCooldownMs - deltaMs),
  };
}
