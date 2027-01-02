import { DEFAULT_KEY_MAP, DEFAULT_GAMEPAD_MAP } from './controls.js';
import { GAME_CONSTANTS } from './constants.js';

export const SAVE_KEY = 'roque_quest_web_v21_save_v1';

export function createDefaultSave() {
  return {
    version: 1,
    unlockedLevel: 1,
    completedLevels: [],
    companionsUnlocked: [],
    recordsNormal: {},
    recordsAssisted: {},
    scoresNormal: {},
    scoresAssisted: {},
    chestsNormal: {},
    chestsAssisted: {},
    muted: false,
    musicMuted: false,
    musicVolume: 0.34,
    sfxVolume: 0.7,
    keyMap: { ...DEFAULT_KEY_MAP },
    gamepadMap: { ...DEFAULT_GAMEPAD_MAP },
  };
}

export function normalizeSave(raw) {
  const base = createDefaultSave();
  if (!raw || typeof raw !== 'object') return base;
  const unlockedLevel = Math.max(
    1,
    Math.min(GAME_CONSTANTS.TOTAL_LEVELS, Number(raw.unlockedLevel) || 1)
  );
  return {
    ...base,
    unlockedLevel,
    completedLevels: Array.isArray(raw.completedLevels)
      ? raw.completedLevels.filter((n) => n >= 1 && n <= GAME_CONSTANTS.TOTAL_LEVELS)
      : [],
    companionsUnlocked: Array.isArray(raw.companionsUnlocked)
      ? raw.companionsUnlocked.filter((c) => GAME_CONSTANTS.COMPANION_ORDER.includes(c))
      : [],
    recordsNormal: raw.recordsNormal && typeof raw.recordsNormal === 'object' ? { ...raw.recordsNormal } : {},
    scoresNormal: raw.scoresNormal && typeof raw.scoresNormal === 'object' ? {...raw.scoresNormal}: {},
    scoresAssisted: raw.scoresAssisted && typeof raw.scoresAssisted === 'object' ? {...raw.scoresAssisted}: {},
    recordsAssisted: raw.recordsAssisted && typeof raw.recordsAssisted === 'object' ? { ...raw.recordsAssisted } : {},
    chestsNormal: raw.chestsNormal && typeof raw.chestsNormal === 'object' ? { ...raw.chestsNormal } : {},
    chestsAssisted: raw.chestsAssisted && typeof raw.chestsAssisted === 'object' ? { ...raw.chestsAssisted } : {},
    muted: Boolean(raw.muted),
    musicMuted: Boolean(raw.musicMuted),
    musicVolume: typeof raw.musicVolume === 'number' ? Math.max(0, Math.min(1, raw.musicVolume)) : 0.45,
    sfxVolume: typeof raw.sfxVolume === 'number' ? Math.max(0, Math.min(1, raw.sfxVolume)) : 0.7,
    keyMap: raw.keyMap && typeof raw.keyMap === 'object' ? { ...DEFAULT_KEY_MAP, ...raw.keyMap } : base.keyMap,
    gamepadMap: raw.gamepadMap && typeof raw.gamepadMap === 'object'
      ? { ...DEFAULT_GAMEPAD_MAP, ...raw.gamepadMap }
      : base.gamepadMap,
  };
}

export function recordLevelCompletion(save, levelId, elapsedMs, assisted = false, unlockedCompanion = null, chestsOpened = 0, score = 0) {
  const next = normalizeSave(save);
  if (!next.completedLevels.includes(levelId)) {
    next.completedLevels.push(levelId);
    next.completedLevels.sort((a, b) => a - b);
  }
  next.unlockedLevel = Math.max(next.unlockedLevel, Math.min(GAME_CONSTANTS.TOTAL_LEVELS, levelId + 1));
  if (unlockedCompanion && GAME_CONSTANTS.COMPANION_ORDER.includes(unlockedCompanion)) {
    if (!next.companionsUnlocked.includes(unlockedCompanion)) {
      next.companionsUnlocked.push(unlockedCompanion);
    }
  }
  const bucket = assisted ? 'recordsAssisted' : 'recordsNormal';
  const chestBucket = assisted ? 'chestsAssisted' : 'chestsNormal';
  const prevBest = next[bucket][levelId];
  const rounded = Math.max(0, Math.floor(elapsedMs));
  const isNewRecord = typeof prevBest !== 'number' || rounded < prevBest;
  if (isNewRecord) {
    next[bucket][levelId] = rounded;
  }
  const prevChests = Number(next[chestBucket][levelId]) || 0;
  next[chestBucket][levelId] = Math.max(prevChests, Math.min(GAME_CONSTANTS.OPTIONAL_CHESTS_PER_LEVEL, chestsOpened));
  const scoreBucket=assisted?'scoresAssisted':'scoresNormal';
  const prevScore=Number(next[scoreBucket][levelId])||0;
  const isNewScore=score>prevScore;
  next[scoreBucket][levelId]=Math.max(prevScore, Math.max(0,Math.floor(score)));
  return { save: next, isNewRecord, isNewScore };
}

export function getBestRecordMs(save, levelId, assisted = false) {
  const bucket = assisted ? save.recordsAssisted : save.recordsNormal;
  const val = bucket?.[levelId];
  return typeof val === 'number' ? val : null;
}

export function getBestScore(save,id,assisted=false){return Number(save[assisted?'scoresAssisted':'scoresNormal']?.[id])||0;}
