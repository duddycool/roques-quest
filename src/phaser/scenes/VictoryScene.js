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
    if (typeof document !== 'undefined') {
      const tc = document.getElementById('touch-controls');
      const pb = document.getElementById('pause-btn');
      if (tc) tc.style.display = 'none';
      if (pb) pb.style.display = 'none';
    }
    this.rq.sfx.playMusic('victory');
    this.cursor = 0;
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    this.add.image(w / 2, h / 2, this.info.isFinal ? 'bg_castle' : 'bg_village').setDisplaySize(w, h);
    this.add.rectangle(w / 2, h / 2, w, h, 0x0c0918, 0.2);
    this.add.rectangle(w / 2, h / 2, 340, 184, 0x1b142d, 0.94).setStrokeStyle(3, 0xf4c95d);

    this.add.text(
      w / 2,
      68,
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

    this.add.text(w / 2, 94, this.info.levelName, {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      color: '#90f1ff',
    }).setOrigin(0.5);

    const modeTxt = this.info.assisted ? 'ASISTIDO' : 'NORMAL';
    const recTag = this.info.isNewRecord ? '  ¡NUEVO RÉCORD!' : '';
    const chTxt = `  •  COFRES ${this.info.chestsOpened ?? 0}/3`;
    this.add.text(
      w / 2,
      118,
      `TIEMPO ${formatTimeMMSS(this.info.elapsedMs)} (${modeTxt})${chTxt}${recTag}`,
      {
        fontFamily: '"Courier New", monospace',
        fontSize: '9.5px',
        fontStyle: 'bold',
        color: '#fff8e7',
      }
    ).setOrigin(0.5);

    this.labels = this.info.isFinal
      ? ['REPETIR FINAL', 'MENÚ PRINCIPAL']
      : ['SIGUIENTE NIVEL', 'REPETIR NIVEL', 'MENÚ PRINCIPAL'];

    this.items = this.labels.map((lbl, i) =>
      this.add.text(w / 2, 150 + i * 22, lbl, {
        fontFamily: '"Courier New", monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#fff8e7',
      }).setOrigin(0.5)
    );
    this.refresh();
  }

  refresh() {
    this.items.forEach((t, i) => {
      t.setText(i === this.cursor ? `► ${this.labels[i]}` : this.labels[i]);
      t.setColor(i === this.cursor ? '#3ee6ff' : '#fff8e7');
    });
  }

  update() {
    const input = this.rq.input;
    input.update();
    if (input.pressed('up')) {
      this.cursor = (this.cursor + this.labels.length - 1) % this.labels.length;
      this.rq.sfx.uiMove();
      this.refresh();
    } else if (input.pressed('down')) {
      this.cursor = (this.cursor + 1) % this.labels.length;
      this.rq.sfx.uiMove();
      this.refresh();
    } else if (input.pressed('a') || input.pressed('b')) {
      this.rq.sfx.uiSelect();
      if (this.info.isFinal) {
        if (this.cursor === 0) this.scene.start('GameScene', { levelId: 6 });
        else this.scene.start('MenuScene');
      } else {
        if (this.cursor === 0) this.scene.start('GameScene', { levelId: this.info.levelId + 1 });
        else if (this.cursor === 1) this.scene.start('GameScene', { levelId: this.info.levelId });
        else this.scene.start('MenuScene');
      }
    }
  }
}
