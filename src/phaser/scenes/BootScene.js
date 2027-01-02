export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload() {
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;
    this.cameras.main.setBackgroundColor('#161438');

    const barBg = this.add.rectangle(w / 2, h / 2 + 12, 200, 12, 0x2c2266).setStrokeStyle(2, 0xf4c95d);
    const barFill = this.add.rectangle(w / 2 - 96, h / 2 + 12, 0, 8, 0x3ee6ff).setOrigin(0, 0.5);
    this.add.text(w / 2, h / 2 - 14, "ROQUE'S QUEST", {
      fontFamily: '"Courier New", monospace',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffd166',
      stroke: '#1b1224',
      strokeThickness: 4,
    }).setOrigin(0.5);

    this.load.on('progress', (p) => {
      barFill.width = Math.max(2, 192 * p);
    });

    for(const [kind,n] of [['open',5],['end',4]])for(let i=1;i<=n;i++){this.load.image(kind+'-'+i,'./assets/story/'+kind+'-'+i+'.png');this.load.image(kind+'-'+i+'-paper','./assets/story/'+kind+'-'+i+'-paper.png');}
    // Spritesheets
    this.load.spritesheet('roque', './assets/sprites/roque.png', { frameWidth: 48, frameHeight: 48 });
    this.load.spritesheet('roque_diamond', './assets/sprites/roque_diamond.png', { frameWidth: 48, frameHeight: 48 });
    this.load.spritesheet('roque_dog', './assets/sprites/roque_dog.png', { frameWidth: 56, frameHeight: 64 });
    this.load.spritesheet('roque_diamond_dog', './assets/sprites/roque_diamond_dog.png', { frameWidth: 56, frameHeight: 64 });
    this.load.spritesheet('dad', './assets/sprites/dad.png', { frameWidth: 56, frameHeight: 56 });
    this.load.spritesheet('villager', './assets/sprites/villager.png', { frameWidth: 48, frameHeight: 48 });
    this.load.spritesheet('dog', './assets/sprites/dog.png', { frameWidth: 48, frameHeight: 40 });
    this.load.spritesheet('cat', './assets/sprites/cat.png', { frameWidth: 40, frameHeight: 36 });
    this.load.spritesheet('parrot', './assets/sprites/parrot.png', { frameWidth: 44, frameHeight: 40 });
    this.load.spritesheet('enemy_green', './assets/sprites/enemy_green.png', { frameWidth: 44, frameHeight: 44 });
    this.load.spritesheet('enemy_purple', './assets/sprites/enemy_purple.png', { frameWidth: 44, frameHeight: 44 });
    this.load.spritesheet('enemy_red', './assets/sprites/enemy_red.png', { frameWidth: 44, frameHeight: 44 });
    this.load.spritesheet('boss_king', './assets/sprites/boss_king.png', { frameWidth: 96, frameHeight: 92 });

    // Props
    [
      'crate', 'crate_broken', 'chest_closed', 'chest_open', 'nugget', 'stick',
      'checkpoint_off', 'checkpoint_on', 'goal_gate',
      'basket_empty', 'basket_full',
      'deco_house', 'deco_sakura', 'deco_pine', 'deco_crystal',
    ].forEach((name) => {
      this.load.image(name, `./assets/sprites/${name}.png`);
    });

    // UI Icons
    ['heart_full', 'heart_empty', 'heart_diamond'].forEach((name) => {
      this.load.image(name, `./assets/ui/${name}.png`);
    });

    // Tilesets & Parallax Backgrounds
    ['village', 'forest', 'mountain', 'canopy', 'cave', 'castle'].forEach((theme) => {
      this.load.spritesheet(`tiles_${theme}`, `./assets/v21/tiles_${theme}.png`, {
        frameWidth: 32,
        frameHeight: 32,
      });
      this.load.image(`bg_${theme}`, `./assets/bg/bg_${theme}.png`);
    });
    this.load.image('title_arcade_v3', './assets/v21/title_arcade_v21.png');
    const sheets={ogre_green:[44,44],ogre_purple:[44,44],ogre_red:[44,44],crocon_green:[48,40],crocon_purple:[48,40],crocon_red:[48,40],alasombra_green:[44,40],alasombra_purple:[44,40],alasombra_red:[44,40],rojil_green:[44,36],rojil_purple:[44,36],rojil_red:[44,36],iron:[48,48],king:[144,136]};
    ['npc_abuela','npc_abuelo_moreno','npc_mujer_morena','npc_hombre','npc_nina','npc_nino'].forEach(n=>sheets[n]=[48,48]);
    for(const [key,[frameWidth,frameHeight]] of Object.entries(sheets)){
      this.load.spritesheet(key,`./assets/v21/${key}.png`,{frameWidth,frameHeight});
    }
    ['sakura_joven','sakura_tall','sakura_grande','pine_tall','pine_short','pine_wide','tabachin','maple','bridge','sign','log','mount_rock','crystal','castle_wall','castle_balcony','canopy_branch','diamond_sword','sword_idle','sword_jump','sword_attack','sword_mount','fx_slash','fx_diamond','fx_crate','fx_crumb','fx_hurt','fx_warn','fx_dust','fx_wave'].forEach(key=>this.load.image(key,`./assets/v21/${key}.png`));
  }

  create() {
    this.createAnims();
    this.scene.start('MenuScene');
  }

  createAnims() {
    const mk = (key, tex, frames, frameRate, repeat = -1) => {
      if (this.anims.exists(key)) return;
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(tex, { frames }),
        frameRate,
        repeat,
      });
    };

    ['roque', 'roque_diamond'].forEach((tex) => {
      mk(`${tex}-idle`, tex, [0, 1], 3);
      mk(`${tex}-run`, tex, [2, 5, 4, 3], 11);
      mk(`${tex}-jump`, tex, [5], 6, 0);
      mk(`${tex}-attack`, tex, [6], 10, 0);
      mk(`${tex}-hurt`, tex, [7], 6, 0);
    });

    ['roque_dog', 'roque_diamond_dog'].forEach((tex) => {
      mk(`${tex}-idle`, tex, [0], 2);
      mk(`${tex}-run`, tex, [1, 2, 3], 11);
      mk(`${tex}-jump`, tex, [4], 6, 0);
      mk(`${tex}-attack`, tex, [5], 10, 0);
    });

    mk('dad-idle', 'dad', [0, 1], 2);
    mk('dad-sack', 'dad', [2, 3], 2);
    mk('villager-sad', 'villager', [0, 1], 1);
    mk('villager-elder', 'villager', [0], 1, 0);
    mk('villager-woman', 'villager', [1], 1, 0);
    mk('villager-kid', 'villager', [2], 1, 0);
    mk('villager-happy', 'villager', [3], 1, 0);

    mk('dog-idle', 'dog', [0], 2);
    mk('dog-run', 'dog', [1, 2], 9);
    mk('dog-bite', 'dog', [3], 8, 0);

    mk('cat-idle', 'cat', [0], 2);
    mk('cat-walk', 'cat', [1, 2], 8);
    mk('cat-scratch', 'cat', [3], 8, 0);

    mk('parrot-fly', 'parrot', [0, 1, 2], 10);
    mk('parrot-peck', 'parrot', [3], 8, 0);

    ['enemy_green', 'enemy_purple', 'enemy_red'].forEach((e) => {
      mk(`${e}-walk`, e, [0, 1, 2], 6);
      mk(`${e}-attack`, e, [3], 8, 0);
    });

    const types=['ogre_green','ogre_purple','ogre_red','crocon_green','crocon_purple','crocon_red','alasombra_green','alasombra_purple','alasombra_red','rojil_green','rojil_purple','rojil_red','iron'];
    for(const key of types){
      const lizard=key.startsWith('rojil');
      mk(key+'-walk',key,[0,1,2],8);
      mk(key+'-warn',key,[lizard?8:3],1,0);
      mk(key+'-attack',key,lizard?[9]:[4],8,0);
      mk(key+'-recover',key,[lizard?10:5],1,0);
      mk(key+'-hurt',key,[6],8,0);
      mk(key+'-defeat',key,[7],8,0);
    }
    ['npc_abuela','npc_abuelo_moreno','npc_mujer_morena','npc_hombre','npc_nina','npc_nino'].forEach(key=>{
      mk(key+'-sad',key,[0],1,0);mk(key+'-talk',key,[0,1],3);mk(key+'-happy',key,[2],1,0);
    });
    mk('boss-idle','king',[0,1,2],5);mk('boss-warn','king',[3],1,0);
    mk('boss-slam','king',[4,5,6],8,0);mk('boss-charge','king',[9],8,0);
    mk('boss-wave','king',[10],8,0);mk('boss-recover','king',[7],1,0);
    mk('boss-hurt','king',[8],8,0);mk('boss-defeat','king',[11],1,0);
  }
}
