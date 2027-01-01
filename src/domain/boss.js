export const BOSS_PHASES = Object.freeze({
  1: { name: 'Rey Goloso', speed: 88, jumpVel: -310, attackIntervalMs: 2200, color: 0x7b2cbf },
  2: { name: 'Rey Furioso', speed: 122, jumpVel: -360, attackIntervalMs: 1650, color: 0x9d4edd },
  3: { name: 'Rey Corona Suprema', speed: 150, jumpVel: -400, attackIntervalMs: 1250, color: 0xc77dff },
});

export function createBossState() {
  return {
    hp: 18,
    maxHp: 18,
    phase: 1,
    defeated: false,
    phaseChanged: false,
    invulnMs: 0,
    actionTimerMs: 1600,
    currentAction: 'patrol',
  };
}

export function getBossPhaseForHp(hp, maxHp = 18) {
  const ratio = hp / maxHp;
  if (ratio <= 0.34) return 3;
  if (ratio <= 0.67) return 2;
  return 1;
}

export function damageBoss(boss, amount = 1) {
  if (boss.defeated || boss.invulnMs > 0 || amount <= 0) {
    return { boss: { ...boss, phaseChanged: false }, hit: false };
  }
  const nextHp = Math.max(0, boss.hp - amount);
  const nextPhase = getBossPhaseForHp(nextHp, boss.maxHp);
  const phaseChanged = nextPhase !== boss.phase && nextHp > 0;
  return {
    boss: {
      ...boss,
      hp: nextHp,
      phase: nextPhase,
      defeated: nextHp <= 0,
      phaseChanged,
      invulnMs: phaseChanged ? 650 : 220,
    },
    hit: true,
  };
}

export function tickBossState(boss, deltaMs) {
  if (boss.defeated) return boss;
  const invulnMs = Math.max(0, boss.invulnMs - deltaMs);
  let actionTimerMs = boss.actionTimerMs - deltaMs;
  let currentAction = boss.currentAction;
  if (actionTimerMs <= 0) {
    const cfg = BOSS_PHASES[boss.phase];
    actionTimerMs = cfg.attackIntervalMs;
    if (boss.phase === 1) {
      currentAction = currentAction === 'hop' ? 'patrol' : 'hop';
    } else if (boss.phase === 2) {
      currentAction = currentAction === 'charge' ? 'shockwave' : 'charge';
    } else {
      currentAction = currentAction === 'slam' ? 'barrage' : 'slam';
    }
  }
  return {
    ...boss,
    invulnMs,
    actionTimerMs,
    currentAction,
    phaseChanged: false,
  };
}
