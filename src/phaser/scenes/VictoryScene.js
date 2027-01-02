import { formatTimeMMSS } from '../../domain/timer.js';

export class VictoryScene extends Phaser.Scene {
  constructor() {
    super({ key: 'VictoryScene' });
  }

  init(data) {
    this.info = data || {
      levelId: 1,
      levelName: '1. PUEBLO',
      elapsedMs: 0,
      assisted: false,
      isNewRecord: false,
      isFinal: false,
    };
  }

  create() {
    this.rq = this.game.registry.get('rq');
    this.rq.input.clearAll();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('rq-scene-change'));
    this.rq.input.update();
    this.awaitConfirmRelease = this.rq.input.down('a') || this.rq.input.down('b');
    this.transitioning = false;
    if (typeof document !== 'undefined') {
      const tc = document.getElementById('touch-controls');
      const pb = document.getElementById('pause-btn');
      if (tc) {
        tc.style.display = '';
        tc.classList.add('menu-controls');
      }
      if (pb) pb.style.display = 'none';
    }
    this.rq.sfx.playMusic('victory');
    this.cursor = 0;
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    this.add.image(w / 2, h / 2, this.info.isFinal ? 'bg_castle' : 'bg_village').setDisplaySize(w, h);
    this.add.rectangle(w / 2, h / 2, w, h, 0x0c0918, 0.2);
    this.add.rectangle(w / 2, h / 2, 360, 204, 0x1b142d, 0.94).setStrokeStyle(3, 0xf4c95d);

    this.add.text(
      w / 2,
      56,
      this.info.isFinal ? '¡BANQUETE RECUPERADO!' : '¡NIVEL COMPLETADO!',
      {
        fontFamily: '"Courier New", monospace',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffd166',
        stroke: '#1b1224',
        strokeThickness: 3,
      }
    ).setOrigin(0.5);

    this.add.text(w / 2, 80, this.info.levelName, {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: '#90f1ff',
    }).setOrigin(0.5);

    const modeTxt = this.info.assisted ? 'ASISTIDO' : 'NORMAL';
    const recTag = this.info.isNewRecord ? '  ¡NUEVO RÉCORD!' : '';
    const chTxt = `  •  COFRES ${this.info.chestsOpened ?? 0}/3`;
    this.add.text(
      w / 2,
      101,
      `TIEMPO ${formatTimeMMSS(this.info.elapsedMs)} (${modeTxt})${chTxt}${recTag}`,
      {
        fontFamily: '"Courier New", monospace',
        fontSize: '8px',
        fontStyle: 'bold',
        color: '#fff8e7',
      }
    ).setOrigin(0.5);

    this.add.text(w/2,124,'PUNTOS '+String(this.info.points||0).padStart(6,'0')+(this.info.isNewScore?' • ¡NUEVO RÉCORD!':''),{fontFamily:'Courier New',fontSize:'10px',fontStyle:'bold',color:'#ffd166'}).setOrigin(.5);
    this.labels = this.info.isFinal
      ? ['REPETIR FINAL', 'MENÚ PRINCIPAL']
      : ['SIGUIENTE NIVEL', 'REPETIR NIVEL', 'MENÚ PRINCIPAL'];

    this.optionBoxes = [];
    this.items = this.labels.map((lbl, i) => {
      const y = 151 + i * 25;
      const box = this.add.rectangle(w / 2, y, 244, 23, 0x271f42, 0.96)
        .setStrokeStyle(1.5, 0xf4c95d)
        .setInteractive({ useHandCursor: true });
      box.on('pointerover', () => {
        if (this.cursor !== i) {
          this.cursor = i;
          this.rq.sfx.uiMove();
          this.refresh();
        }
      }).on('pointerup', () => this.activateOption(i));
      this.optionBoxes.push(box);
      return this.add.text(w / 2, y, lbl, {
        fontFamily: '"Courier New", monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#fff8e7',
      }).setOrigin(0.5);
    });
    this.add.text(w / 2, 232, '↑ ↓  •  A: SELECCIONAR  •  TOCAR OPCIÓN', {
      fontFamily: '"Courier New", monospace', fontSize: '7px', color: '#b8e0ff',
    }).setOrigin(0.5);
    this.refresh();
  }

  refresh() {
    this.items.forEach((t, i) => {
      t.setText(i === this.cursor ? `► ${this.labels[i]}` : this.labels[i]);
      t.setColor(i === this.cursor ? '#ffffff' : '#fff8e7');
      this.optionBoxes[i].setFillStyle(i === this.cursor ? 0x1e9b90 : 0x271f42, 0.96)
        .setStrokeStyle(1.5, i === this.cursor ? 0x90f1ff : 0xf4c95d);
    });
  }

  update() {
    const input = this.rq.input;
    input.update();
    if (this.transitioning) return;
    if (this.awaitConfirmRelease) {
      if (!input.down('a') && !input.down('b')) this.awaitConfirmRelease = false;
    }
    if (input.pressed('up') || input.pressed('left')) {
      this.cursor = (this.cursor + this.labels.length - 1) % this.labels.length;
      this.rq.sfx.uiMove();
      this.refresh();
    } else if (input.pressed('down') || input.pressed('right')) {
      this.cursor = (this.cursor + 1) % this.labels.length;
      this.rq.sfx.uiMove();
      this.refresh();
    } else if (!this.awaitConfirmRelease && (input.pressed('a') || input.pressed('b'))) {
      this.activateOption(this.cursor);
    }
  }

  activateOption(index) {
    if (this.transitioning) return;
    this.transitioning = true;
    this.cursor = index;
    this.rq.sfx.unlock();
    this.rq.sfx.uiSelect();
    if (this.info.isFinal) {
      if (index === 0) this.scene.start('GameScene', { levelId: 6 });
      else this.scene.start('MenuScene');
    } else {
      if (index === 0) this.scene.start('GameScene', { levelId: this.info.levelId + 1, carry:this.info.carry });
      else if (index === 1) this.scene.start('GameScene', { levelId: this.info.levelId });
      else this.scene.start('MenuScene');
    }
  }
}
