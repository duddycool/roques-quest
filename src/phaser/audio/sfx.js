/**
 * ROQUE'S QUEST Audio Engine
 * - Original procedural Web Audio SFX (always available offline, zero copyrighted audio).
 * - Local CC0 soundtrack playback per scene (./assets/audio/music_<slot>.ogg).
 * - Separate SFX and Music mute/volume controls.
 * - Verifies actual play() promise & playing state before marking unlocked.
 */
export const MUSIC_SLOTS = Object.freeze({
  menu: './assets/audio/music_menu.ogg',
  village: './assets/audio/music_village.ogg',
  forest: './assets/audio/music_forest.ogg',
  mountain: './assets/audio/music_mountain.ogg',
  canopy: './assets/audio/music_canopy.ogg',
  cave: './assets/audio/music_cave.ogg',
  castle: './assets/audio/music_castle.ogg',
  boss: './assets/audio/music_boss.ogg',
  victory: './assets/audio/music_victory.ogg',
});

export class SfxPlayer {
  constructor(muted = false, musicMuted = false, musicVolume = 0.45, sfxVolume = 0.7) {
    this.muted = Boolean(muted);
    this.musicMuted = Boolean(musicMuted);
    this.musicVolume = Math.max(0, Math.min(1, Number(musicVolume) || 0.45));
    this.sfxVolume = Math.max(0, Math.min(1, Number(sfxVolume) || 0.7));
    this.ctx = null;
    this.currentSlot = null;
    this.musicAudio = null;
    this.unlocked = false;
    this.autoplayBlocked = false;
    this._stateListeners = new Set();
    this._playInFlight = false;
  }

  onStateChange(fn) {
    if (typeof fn === 'function') this._stateListeners.add(fn);
    return () => this._stateListeners.delete(fn);
  }

  _emitState() {
    const playing = this.isMusicPlaying();
    for (const fn of this._stateListeners) {
      try {
        fn({ unlocked: this.unlocked, autoplayBlocked: this.autoplayBlocked, playing, musicMuted: this.musicMuted });
      } catch {
        // Ignore listener errors.
      }
    }
  }

  isMusicPlaying() {
    return Boolean(this.musicAudio && !this.musicAudio.paused && !this.musicAudio.ended && !this.musicMuted);
  }

  _tryPlayAudio(audio) {
    if (!audio || this.musicMuted || this._playInFlight) return Promise.resolve(false);
    if (!audio.paused && !audio.ended) {
      this.unlocked = true;
      this.autoplayBlocked = false;
      this._emitState();
      return Promise.resolve(true);
    }
    this._playInFlight = true;
    try {
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        return p
          .then(() => {
            this._playInFlight = false;
            const ok = Boolean(this.musicAudio === audio && !audio.paused && !audio.ended);
            if (ok) {
              this.unlocked = true;
              this.autoplayBlocked = false;
            }
            this._emitState();
            return ok;
          })
          .catch(() => {
            this._playInFlight = false;
            if (this.musicAudio === audio && !this.musicMuted) {
              this.autoplayBlocked = true;
            }
            this._emitState();
            return false;
          });
      }
      this._playInFlight = false;
      const ok = !audio.paused && !audio.ended;
      if (ok) {
        this.unlocked = true;
        this.autoplayBlocked = false;
      }
      this._emitState();
      return Promise.resolve(ok);
    } catch {
      this._playInFlight = false;
      this.autoplayBlocked = true;
      this._emitState();
      return Promise.resolve(false);
    }
  }

  unlock() {
    if (typeof window !== 'undefined' && !this.ctx && !this.muted) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.musicAudio && !this.musicMuted && this.musicAudio.paused) {
      return this._tryPlayAudio(this.musicAudio);
    }
    if (this.isMusicPlaying()) {
      this.unlocked = true;
      this.autoplayBlocked = false;
      this._emitState();
      return Promise.resolve(true);
    }
    return Promise.resolve(false);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  setMusicMuted(muted) {
    this.musicMuted = Boolean(muted);
    if (!this.musicAudio) {
      this._emitState();
      return;
    }
    if (this.musicMuted) {
      this.musicAudio.pause();
      this._emitState();
    } else {
      this._tryPlayAudio(this.musicAudio);
    }
  }

  setMusicVolume(vol) {
    this.musicVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this.musicAudio) this.musicAudio.volume = this.musicVolume;
  }

  playMusic(slot) {
    if (typeof Audio === 'undefined' || !MUSIC_SLOTS[slot]) return;
    if (this.currentSlot === slot && this.musicAudio) {
      // Never restart or duplicate the already-loaded track; only retry play if paused and unmuted.
      if (!this.musicMuted && this.musicAudio.paused) {
        this._tryPlayAudio(this.musicAudio);
      }
      return;
    }
    this.currentSlot = slot;
    this._playInFlight = false;
    if (this.musicAudio) {
      this.musicAudio.pause();
      this.musicAudio = null;
    }
    const audio = new Audio(MUSIC_SLOTS[slot]);
    audio.loop = slot !== 'victory';
    audio.volume = this.musicVolume;
    audio.preload = 'auto';
    audio.addEventListener('playing', () => {
      if (this.musicAudio !== audio) return;
      this.unlocked = true;
      this.autoplayBlocked = false;
      this._emitState();
    });
    audio.addEventListener('pause', () => {
      if (this.musicAudio !== audio) return;
      this._emitState();
    });
    audio.addEventListener('error', () => {
      if (this.musicAudio === audio) {
        this.musicAudio = null;
        this._emitState();
      }
    });
    this.musicAudio = audio;
    if (!this.musicMuted) {
      this._tryPlayAudio(audio);
    } else {
      this._emitState();
    }
  }

  tone(freq, dur = 0.09, type = 'square', endFreq = null, gainVal = 0.06) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
      }
      gain.gain.setValueAtTime(gainVal * this.sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur);
    } catch {
      // Ignore audio errors.
    }
  }

  jump() { this.tone(310, 0.11, 'square', 560, 0.05); }
  attack() { this.tone(240, 0.08, 'sawtooth', 110, 0.055); }
  hit() { this.tone(180, 0.09, 'square', 90, 0.065); }
  enemyDefeat() {
    this.tone(260, 0.08, 'square', 140, 0.06);
    setTimeout(() => this.tone(390, 0.11, 'triangle', 620, 0.05), 60);
  }
  pickup() { this.tone(520, 0.08, 'triangle', 780, 0.055); }
  chest() {
    [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.1, 'triangle', f * 1.04, 0.06), i * 65));
  }
  heal() {
    this.tone(440, 0.09, 'triangle', 660, 0.06);
    setTimeout(() => this.tone(660, 0.12, 'triangle', 880, 0.06), 75);
  }
  hurt() { this.tone(200, 0.18, 'sawtooth', 75, 0.065); }
  checkpoint() {
    this.tone(440, 0.09, 'square', 554, 0.05);
    setTimeout(() => this.tone(659, 0.16, 'square', 880, 0.05), 90);
  }
  dogBark() {
    this.tone(340, 0.06, 'sawtooth', 240, 0.05);
    setTimeout(() => this.tone(390, 0.08, 'sawtooth', 260, 0.05), 80);
  }
  catMeow() {
    this.tone(640, 0.16, 'triangle', 460, 0.045);
  }
  parrotChirp() {
    this.tone(920, 0.06, 'sine', 1240, 0.045);
    setTimeout(() => this.tone(1040, 0.07, 'sine', 1380, 0.045), 75);
  }
  diamond() {
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.14, 'triangle', f * 1.05, 0.065), i * 70);
    });
  }
  uiMove() { this.tone(420, 0.04, 'triangle', 480, 0.035); }
  uiSelect() { this.tone(560, 0.08, 'square', 740, 0.045); }
  victory() {
    [392, 523, 659, 784].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.18, 'triangle', f, 0.065), i * 110);
    });
  }
}
