// Persistencia de una única partida con IPC nativo; el juego conserva su API síncrona.
import { SAVE_KEY } from '../domain/save.js';
import { LocalStorageAdapter } from './storage.js';
const PENDING_KEY = SAVE_KEY + '.nativePending';

export class DesktopStorageAdapter extends LocalStorageAdapter {
  constructor(invoke, nativeSave = null) {
    super();
    this.invoke = invoke;
    this.cachedSave = nativeSave ?? super.getItem(SAVE_KEY);
    this.pending = Promise.resolve();
  }

  static async create() {
    const invoke = globalThis.window?.__TAURI__?.core?.invoke;
    if (!invoke) return new LocalStorageAdapter();
    let initial = null;
    try { initial = await invoke('read_game_save'); }
    catch (err) { console.warn('Lectura del progreso nativo:', err); }
    const local = new LocalStorageAdapter();
    const mirror = local.getItem(SAVE_KEY);
    const pending = local.getItem(PENDING_KEY);
    let validMirror = false;
    try { const x = JSON.parse(mirror); validMirror = !!x && typeof x === 'object' && !Array.isArray(x); } catch {}
    const adapter = new DesktopStorageAdapter(invoke, pending && validMirror ? mirror : initial);
    if (validMirror && (pending || initial === null)) adapter.setItem(SAVE_KEY, mirror);
    return adapter;
  }

  getItem(key) {
    if (key !== SAVE_KEY) return super.getItem(key);
    return this.cachedSave;
  }

  setItem(key, value) {
    super.setItem(key, value); // resguardo si se cierra justo al guardar
    if (key !== SAVE_KEY) return;
    this.cachedSave = String(value);
    const snapshot = this.cachedSave;
    super.setItem(PENDING_KEY, '1');
    this.pending = this.pending.then(() => this.invoke('write_game_save', { data: snapshot }))
      .then(() => { if (snapshot === this.cachedSave) super.removeItem(PENDING_KEY); })
      .catch((err) => console.warn('Escritura del progreso nativo:', err));
  }
}
