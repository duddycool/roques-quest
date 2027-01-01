import { SAVE_KEY, createDefaultSave, normalizeSave } from '../domain/save.js';

export class MemoryStorageAdapter {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

export class LocalStorageAdapter {
  getItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  setItem(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Ignore quota / privacy errors.
    }
  }
  removeItem(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore.
    }
  }
}

export function loadSaveData(adapter) {
  try {
    const raw = adapter.getItem(SAVE_KEY);
    if (!raw) return createDefaultSave();
    return normalizeSave(JSON.parse(raw));
  } catch {
    return createDefaultSave();
  }
}

export function persistSaveData(adapter, save) {
  const normalized = normalizeSave(save);
  adapter.setItem(SAVE_KEY, JSON.stringify(normalized));
  return normalized;
}
