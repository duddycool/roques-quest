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
    parrotExhausted: false,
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
    dogMounted: name === "dog" && state.dogMounted,
    parrotFlying: false,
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
    dogMounted: nextSelected === 'dog' && state.dogMounted,
    parrotFlying: false,
    // Keep riding dog if still unlocked? Better UX: dismount only when explicitly toggling X on dog.
  };
}

export function toggleDogMount(state) {
  if (!state.unlocked.dog) return state;
  return { ...state, dogMounted: !state.dogMounted, parrotFlying: false };
}

export function updateCompanionTimers(state, deltaMs, holdingParrotFly, isGrounded) {
  let nextStamina=state.parrotStaminaMs, exhausted=Boolean(state.parrotExhausted), flying=false;
  const eligible=holdingParrotFly && state.unlocked.parrot && state.selected==='parrot' && !state.dogMounted;
  if(eligible && !exhausted && nextStamina>0){
    nextStamina=Math.max(0,nextStamina-deltaMs);
    flying=nextStamina>0;
    if(!flying)exhausted=true;
  } else if(!eligible && isGrounded) {
    // Must release X and land before refilling. Full recharge clears exhaustion.
    nextStamina=Math.min(GAME_CONSTANTS.PARROT_FLIGHT_MAX_MS,nextStamina+deltaMs*1.5);
    if(nextStamina===GAME_CONSTANTS.PARROT_FLIGHT_MAX_MS)exhausted=false;
  }
  return {...state,parrotFlying:flying,parrotExhausted:exhausted,parrotStaminaMs:nextStamina,catCooldownMs:Math.max(0,state.catCooldownMs-deltaMs),dogCooldownMs:Math.max(0,state.dogCooldownMs-deltaMs)};
}
