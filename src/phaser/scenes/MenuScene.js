import { LEVEL_METADATA, GAME_CONSTANTS } from '../../domain/constants.js';
import { formatTimeMMSS } from '../../domain/timer.js';
import { getBestRecordMs, getBestScore } from '../../domain/save.js';
import { persistSaveData } from '../../adapters/storage.js';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MenuScene' });
    this.mode = 'title'; // 'title' | 'levels' | 'options'
    this.selectedIdx = 0;
  }

  setOverlayVisible(visible) {
    if (typeof document === 'undefined') return;
    const tc = document.getElementById('touch-controls');
    const pb = document.getElementById('pause-btn');
    if (tc) {
      tc.style.display = '';
      tc.classList.add('menu-controls');
    }
    if (pb) pb.style.display = visible ? '' : 'none';
  }

  create() {
    const ctx = this.game.registry.get('rq');
    this.rq = ctx;
    this.rq.input.clearAll();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rq-scene-change'));
    }
    this.setOverlayVisible(false);
    this.mode = 'title';
    this.selectedIdx = 0;
    this.soundBadgeGroup = null;
    if (this._unsubAudio) this._unsubAudio();
    this._unsubAudio = this.rq.sfx.onStateChange(() => this.syncSoundBadge());
    if (this._unsubUpdate) this._unsubUpdate();
    this._unsubUpdate = this.rq.platform.onUpdateReady(() => {
      if (this.mode === 'title' && this.scene?.isActive?.()) this.renderUi();
    });
    this.events.once('shutdown', () => {
      if (this._unsubAudio) {
        this._unsubAudio();
        this._unsubAudio = null;
      }
      if (this._unsubUpdate) {
        this._unsubUpdate();
        this._unsubUpdate = null;
      }
    });
    this.rq.sfx.playMusic('menu');
    this.renderUi();
  }

  syncSoundBadge() {
    if (this.soundBadgeGroup) {
      this.soundBadgeGroup.destroy(true);
      this.soundBadgeGroup = null;
    }
    if (this.mode !== 'title' || !this.scene?.isActive?.()) return;
    if (this.rq.sfx.musicMuted || this.rq.sfx.isMusicPlaying()) return;
    const g = this.add.group();
    const sh = this.add.rectangle(76, 24, 126, 20, 0x0b0816, 0.55);
    const outer = this.add.rectangle(74, 22, 126, 20, 0x0f1a33, 0.9).setStrokeStyle(2, 0x52efff);
    const label = this.add.text(74, 22, '🔊 Toca para sonido', {
      fontFamily: '"Courier New", monospace',
      fontSize: '8px',
      fontStyle: 'bold',
      color: '#e6f7ff',
      stroke: '#1b1224',
      strokeThickness: 2,
    }).setOrigin(0.5);
    outer.setInteractive({ useHandCursor: true }).on('pointerup', () => {
      this.rq.sfx.unlock();
      this.rq.sfx.playMusic('menu');
    });
    g.addMultiple([sh, outer, label]);
    this.soundBadgeGroup = g;
  }

  clearUi() {
    if (this.uiGroup) {
      this.uiGroup.destroy(true);
    }
    this.uiGroup = this.add.group();
  }

  makeBox(x, y, w, h, fill = 0x1b142d, stroke = 0xf4c95d, alpha = 0.92) {
    const sh = this.add.rectangle(x + 2, y + 2, w, h, 0x0b0816, 0.55);
    const outer = this.add.rectangle(x, y, w, h, fill, alpha).setStrokeStyle(2.5, stroke);
    const inner = this.add.rectangle(x, y, w - 4, h - 4, 0x000000, 0).setStrokeStyle(1, 0x3f2e63, 0.9);
    this.uiGroup.addMultiple([sh, outer, inner]);
    return outer;
  }

  makeText(x, y, txt, size = 12, color = '#fff8e7', originX = 0.5, originY = 0.5) {
    const t = this.add.text(x, y, txt, {
      fontFamily: '"Courier New", monospace',
      fontSize: `${size}px`,
      fontStyle: 'bold',
      color,
      stroke: '#1b1224',
      strokeThickness: 3,
      align: 'center',
    }).setOrigin(originX, originY);
    this.uiGroup.add(t);
    return t;
  }

  renderUi() {
    if (this.soundBadgeGroup) {
      this.soundBadgeGroup.destroy(true);
      this.soundBadgeGroup = null;
    }
    this.clearUi();
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    const bg = this.add.image(w / 2, h / 2, 'title_arcade_v3').setDisplaySize(w, h);
    this.uiGroup.add(bg);

    // Subtle arcade night sky animation (twinkling stars + soft logo sheen), honoring prefers-reduced-motion.
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reducedMotion && this.mode === 'title') {
      const starCoords = [
        [24, 22], [68, 40], [104, 16], [148, 32], [298, 24],
        [342, 46], [390, 20], [438, 36], [462, 68], [326, 82],
        [44, 78], [88, 66], [454, 110],
      ];
      starCoords.forEach(([sx, sy], idx) => {
        const st = this.add.rectangle(sx, sy, idx % 3 === 0 ? 2 : 1, idx % 3 === 0 ? 2 : 1, idx % 2 === 0 ? 0xd8f8ff : 0xffe8a3, 0.25);
        this.uiGroup.add(st);
        this.tweens.add({
          targets: st,
          alpha: { from: 0.15, to: 0.85 },
          duration: 1800 + (idx % 4) * 550,
          delay: (idx * 230) % 1400,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      });

      // Very subtle pulsing sheen over the existing centered ROQUE'S QUEST logo (no redraw/duplication!)
      const sheen = this.add.ellipse(240, 74, 210, 72, 0x70e8ff, 0.03);
      this.uiGroup.add(sheen);
      this.tweens.add({
        targets: sheen,
        alpha: { from: 0.02, to: 0.11 },
        duration: 1650,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    if (this.mode === 'title') {
      this.syncSoundBadge();
      // No duplicate logo! Clean arcade menu buttons in the open lower-right space, directly clickable/tappable.
      const btnX = 392;
      const hasContinue = this.rq.save.unlockedLevel > 1;
      const opts = [hasContinue ? 'CONTINUAR' : 'JUGAR', 'NIVELES', 'OPCIONES'];
      opts.forEach((label, i) => {
        const y = 152 + i * 30;
        const active = i === this.selectedIdx;
        const box = this.makeBox(btnX, y, 142, 23, active ? 0x1e9b90 : 0x0f1a33, active ? 0xffffff : 0x52efff, active ? 0.96 : 0.9);
        box.setInteractive({ useHandCursor: true }).on('pointerover', () => {
          if (this.selectedIdx !== i) {
            this.selectedIdx = i;
            this.rq.sfx.uiMove();
            this.renderUi();
          }
        }).on('pointerdown', () => {
          this.selectedIdx = i;
          this.activateTitleOption(i);
        });
        this.makeText(btnX, y, active ? `► ${label}` : label, 10, active ? '#ffffff' : '#e6f7ff');
      });

      this.makeText(btnX, 236, 'Click • D-Pad/A', 6.5, '#b8e0ff');
      // Discrete build version badge (shows the loaded version at a glance)
      this.makeText(115, 256, `${GAME_CONSTANTS.BUILD_VERSION} · @duddycool`, 7, '#a8c8f0', 0, 0.5);
      if (this.rq.platform?.isUpdateReady?.()) {
        const upBtn = this.makeBox(247, 256, 114, 18, 0x1a3f5c, 0x52efff, 0.94);
        upBtn.setInteractive({ useHandCursor: true }).on('pointerup', () => {
          this.rq.platform.applyUpdateAndReload('2.1');
        });
        this.makeText(247, 256, '↻ ACTUALIZAR', 7.5, '#ffffff');
      }
    } else if (this.mode === 'levels') {
      this.makeBox(w / 2, h / 2 - 4, 420, 214, 0x161229, 0xf4c95d, 0.94);
      this.makeText(w / 2, 38, 'SELECCIONAR NIVEL', 13, '#ffd166');

      const save = this.rq.save;
      LEVEL_METADATA.forEach((lvl, i) => {
        const col = i < 3 ? 0 : 1;
        const row = i % 3;
        const cx = 148 + col * 184;
        const cy = 78 + row * 48;
        const active = i === this.selectedIdx;
        const norm = getBestRecordMs(save, lvl.id, false);
        const asst = getBestRecordMs(save, lvl.id, true);
        const completed = save.completedLevels.includes(lvl.id);

        this.makeBox(cx, cy, 168, 40, active ? 0x1e9b90 : 0x271f42, active ? 0xffffff : (completed ? 0xffd166 : 0x6c5b8c), 0.95);
        this.makeText(cx, cy - 13, `${lvl.id}. ${lvl.slug.toUpperCase()}`, 10, active ? '#ffffff' : '#fff8e7');
        const recTxt = `N:${norm !== null ? formatTimeMMSS(norm) : '--:--'}  A:${asst !== null ? formatTimeMMSS(asst) : '--:--'}`;
        this.makeText(cx, cy, recTxt, 7.5, active ? '#e0ffff' : '#b8c0ff');
        this.makeText(cx,cy+11,'PTS '+getBestScore(save,lvl.id,false)+' / A '+getBestScore(save,lvl.id,true),7,'#ffd166');
      });

      const backActive = this.selectedIdx === 6;
      this.makeBox(w / 2, 216, 120, 22, backActive ? 0xe63946 : 0x271f42, 0xf4c95d, 0.95);
      this.makeText(w / 2, 216, backActive ? '► VOLVER' : 'VOLVER', 9, '#fff8e7');
    } else if (this.mode === 'options') {
      this.makeBox(w / 2, h / 2 - 4, 360, 186, 0x161229, 0xf4c95d, 0.94);
      this.makeText(w / 2, 54, 'OPCIONES Y CONTROLES', 13, '#ffd166');

      const mutedTxt = this.rq.save.muted ? 'SONIDO SFX: APAGADO' : 'SONIDO SFX: ENCENDIDO';
      const musicTxt = this.rq.save.musicMuted ? 'MÚSICA: APAGADA' : 'MÚSICA: ENCENDIDA';
      const opts = [mutedTxt, musicTxt, 'CONTROLES: D-PAD + XYAB SNES', 'VOLVER'];
      opts.forEach((txt, i) => {
        const y = 86 + i * 28;
        const active = i === this.selectedIdx;
        this.makeBox(w / 2, y, 276, 22, active ? 0x1e9b90 : 0x271f42, active ? 0xffffff : 0xf4c95d, 0.95);
        this.makeText(w / 2, y, active ? `► ${txt}` : txt, 9.5, active ? '#ffffff' : '#fff8e7');
      });
      this.makeText(w / 2, 200, 'Teclado: Flechas • B=Espacio/Z • Y=Shift/X • A=Enter/C • X=V/Q', 7.5, '#b8c0ff');
      this.makeText(w / 2, 212, 'Gamepad USB/BT SNES soportado sin L/R/Start/Select', 7.5, '#b8c0ff');
    }
  }

  activateTitleOption(idx) {
    this.rq.sfx.unlock();
    this.rq.sfx.uiSelect();
    if (idx === 0) {
      if(this.rq.save.unlockedLevel>1)this.scene.start('GameScene',{levelId:this.rq.save.unlockedLevel});else this.scene.start('StorybookScene',{kind:'open'});
    } else if (idx === 1) {
      this.mode = 'levels';
      this.selectedIdx = 0;
      this.renderUi();
    } else {
      this.mode = 'options';
      this.selectedIdx = 0;
      this.renderUi();
    }
  }

  update() {
    const input = this.rq.input;
    input.update();

    const up = input.pressed('up') || input.pressed('left');
    const down = input.pressed('down') || input.pressed('right');
    const confirm = input.pressed('a') || input.pressed('b');
    const back = input.pressed('x') || input.pressed('y');

    if (this.mode === 'title') {
      if (up) {
        this.selectedIdx = (this.selectedIdx + 2) % 3;
        this.rq.sfx.uiMove();
        this.renderUi();
      } else if (down) {
        this.selectedIdx = (this.selectedIdx + 1) % 3;
        this.rq.sfx.uiMove();
        this.renderUi();
      } else if (confirm) {
        this.activateTitleOption(this.selectedIdx);
      }
    } else if (this.mode === 'levels') {
      if (up) {
        this.selectedIdx = (this.selectedIdx + 6) % 7;
        this.rq.sfx.uiMove();
        this.renderUi();
      } else if (down) {
        this.selectedIdx = (this.selectedIdx + 1) % 7;
        this.rq.sfx.uiMove();
        this.renderUi();
      } else if (back) {
        this.mode = 'title';
        this.selectedIdx = 1;
        this.renderUi();
      } else if (confirm) {
        this.rq.sfx.unlock();
        this.rq.sfx.uiSelect();
        if (this.selectedIdx === 6) {
          this.mode = 'title';
          this.selectedIdx = 1;
          this.renderUi();
        } else {
          if(this.selectedIdx===0)this.scene.start('StorybookScene',{kind:'open'});else this.scene.start('GameScene',{levelId:this.selectedIdx+1});
        }
      }
    } else if (this.mode === 'options') {
      if (up) {
        this.selectedIdx = (this.selectedIdx + 3) % 4;
        this.rq.sfx.uiMove();
        this.renderUi();
      } else if (down) {
        this.selectedIdx = (this.selectedIdx + 1) % 4;
        this.rq.sfx.uiMove();
        this.renderUi();
      } else if (back) {
        this.mode = 'title';
        this.selectedIdx = 2;
        this.renderUi();
      } else if (confirm) {
        this.rq.sfx.unlock();
        if (this.selectedIdx === 0) {
          this.rq.save.muted = !this.rq.save.muted;
          this.rq.sfx.setMuted(this.rq.save.muted);
          persistSaveData(this.rq.storage, this.rq.save);
          this.rq.sfx.uiSelect();
          this.renderUi();
        } else if (this.selectedIdx === 1) {
          this.rq.save.musicMuted = !this.rq.save.musicMuted;
          this.rq.sfx.setMusicMuted(this.rq.save.musicMuted);
          persistSaveData(this.rq.storage, this.rq.save);
          this.rq.sfx.uiSelect();
          this.renderUi();
        } else if (this.selectedIdx === 3) {
          this.rq.sfx.uiSelect();
          this.mode = 'title';
          this.selectedIdx = 2;
          this.renderUi();
        }
      }
    }
  }
}
