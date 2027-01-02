import { GAME_CONSTANTS } from './constants.js';

export function createInventoryState() {
  return {
    hearts: GAME_CONSTANTS.MAX_HEARTS,
    maxHearts: GAME_CONSTANTS.MAX_HEARTS,
    sticks: 0,
    stickDurability: 0,
    nuggets: 0,
    levelNuggetsSpawned: 0,
    diamondActive: false,
    diamondHitsAbsorbed: 0,
    assisted: false,
  };
}

export function resetLevelSpawns(inv) {
  return { ...inv, levelNuggetsSpawned: 0 };
}

export function canSpawnLevelNugget(inv, amount = 1) {
  return inv.levelNuggetsSpawned + amount <= GAME_CONSTANTS.MAX_NUGGETS_PER_LEVEL;
}

export function recordLevelNuggetSpawn(inv, amount = 1) {
  const allowed = Math.max(0, Math.min(amount, GAME_CONSTANTS.MAX_NUGGETS_PER_LEVEL - inv.levelNuggetsSpawned));
  return {
    inv: { ...inv, levelNuggetsSpawned: inv.levelNuggetsSpawned + allowed },
    spawned: allowed,
  };
}

export function addNuggets(inv, amount = 1) {
  const next = Math.min(GAME_CONSTANTS.MAX_NUGGETS_INVENTORY, inv.nuggets + Math.max(0, amount));
  const added = next - inv.nuggets;
  return { inv: { ...inv, nuggets: next }, added };
}

export function spendNugget(inv, amount = 1) {
  if (inv.nuggets < amount) return { inv, ok: false };
  return { inv: { ...inv, nuggets: inv.nuggets - amount }, ok: true };
}

export function addSticks(inv, amount = 1) {
  const nextSticks = Math.min(GAME_CONSTANTS.MAX_STICKS, inv.sticks + Math.max(0, amount));
  const added = nextSticks - inv.sticks;
  const nextDurability =
    nextSticks > 0 && inv.stickDurability === 0 ? GAME_CONSTANTS.STICK_DURABILITY : inv.stickDurability;
  return {
    inv: { ...inv, sticks: nextSticks, stickDurability: nextDurability },
    added,
  };
}

export function useStickHit(inv) {
  // Diamond sword is indestructible until death.
  if (inv.diamondActive) {
    return { inv, used: true, brokeStick: false, damage: GAME_CONSTANTS.BASE_PLAYER_DAMAGE * GAME_CONSTANTS.DIAMOND_DAMAGE_MULTIPLIER };
  }
  if (inv.sticks <= 0) {
    return { inv, used: false, brokeStick: false, damage: 0 };
  }
  const nextDurability = Math.max(1, inv.stickDurability) - 1;
  if (nextDurability <= 0) {
    const remainingSticks = inv.sticks - 1;
    return {
      inv: {
        ...inv,
        sticks: remainingSticks,
        stickDurability: remainingSticks > 0 ? GAME_CONSTANTS.STICK_DURABILITY : 0,
      },
      used: true,
      brokeStick: true,
      damage: GAME_CONSTANTS.BASE_PLAYER_DAMAGE,
    };
  }
  return {
    inv: { ...inv, stickDurability: nextDurability },
    used: true,
    brokeStick: false,
    damage: GAME_CONSTANTS.BASE_PLAYER_DAMAGE,
  };
}

export function healWithNugget(inv) {
  if (inv.hearts >= inv.maxHearts || inv.nuggets <= 0) {
    return { inv, healed: false };
  }
  return {
    inv: {
      ...inv,
      nuggets: inv.nuggets - 1,
      hearts: Math.min(inv.maxHearts, inv.hearts + 1),
    },
    healed: true,
  };
}

export function activateDiamondGear(inv) {
  return {
    ...inv,
    nuggets: GAME_CONSTANTS.MAX_NUGGETS_INVENTORY,
    diamondActive: true,
    diamondHitsAbsorbed: 0,
    hearts: inv.maxHearts,
    assisted: true,
  };
}

/**
 * Damage with diamond armor: resistance x3 (damage taken / 3).
 * Tracks absorbed hits so 3 hits of 1 damage take 1 heart.
 */
export function applyDamage(inv, rawDamage = 1) {
  if (rawDamage <= 0) return { inv, heartLost: 0, died: false };
  if (inv.diamondActive) {
    const total = inv.diamondHitsAbsorbed + rawDamage;
    const heartLost = Math.floor(total / GAME_CONSTANTS.DIAMOND_RESISTANCE_MULTIPLIER);
    const remainder = total % GAME_CONSTANTS.DIAMOND_RESISTANCE_MULTIPLIER;
    const nextHearts = Math.max(0, inv.hearts - heartLost);
    return {
      inv: { ...inv, hearts: nextHearts, diamondHitsAbsorbed: remainder },
      heartLost,
      died: nextHearts <= 0,
    };
  }
  const nextHearts = Math.max(0, inv.hearts - rawDamage);
  return {
    inv: { ...inv, hearts: nextHearts },
    heartLost: inv.hearts - nextHearts,
    died: nextHearts <= 0,
  };
}

export function resetAfterDeath(inv) {
  return {
    ...inv,
    hearts: inv.maxHearts,
    diamondActive: false,
    diamondHitsAbsorbed: 0,
  };
}

export function ensureCompanionNuggetGuarantee(inv) {
  if (inv.nuggets >= 1) return { inv, granted: false };
  if (!canSpawnLevelNugget(inv, 1)) return { inv, granted: false };
  return {
    inv: {
      ...inv,
      nuggets: 1,
      levelNuggetsSpawned: inv.levelNuggetsSpawned + 1,
    },
    granted: true,
  };
}

export function computePlayerAttackDamage(inv, source = 'stick') {
  if(source==='parrot') return 0;
  if (source === 'stick' && inv.sticks <= 0 && !inv.diamondActive) return 0;
  const base =
    source === 'dog'
      ? GAME_CONSTANTS.DOG_BITE_DAMAGE
      : source === 'cat'
        ? GAME_CONSTANTS.CAT_SCRATCH_DAMAGE
        : source === 'parrot'
          ? GAME_CONSTANTS.PARROT_PECK_DAMAGE
          : GAME_CONSTANTS.BASE_PLAYER_DAMAGE;
  return inv.diamondActive && source === 'stick'
    ? base * GAME_CONSTANTS.DIAMOND_DAMAGE_MULTIPLIER
    : base;
}
