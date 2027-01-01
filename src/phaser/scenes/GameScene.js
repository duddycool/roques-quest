import { GAME_CONSTANTS } from '../../domain/constants.js';
import {
  createKonamiState,
  feedKonamiInput,
  lockKonamiIfTravelled,
} from '../../domain/konami.js';
import {
  createInventoryState,
  resetLevelSpawns,
  addNuggets,
  addSticks,
  spendNugget,
  useStickHit,
  healWithNugget,
  activateDiamondGear,
  applyDamage,
  resetAfterDeath,
  ensureCompanionNuggetGuarantee,
  computePlayerAttackDamage,
  recordLevelNuggetSpawn,
} from '../../domain/inventory.js';
import {
  createTimerState,
  startTimer,
  setPauseUser,
  setPauseDialogue,
  tickTimer,
  formatTimeMMSS,
} from '../../domain/timer.js';
import {
  createCompanionState,
  unlockCompanion,
  cycleCompanion,
  toggleDogMount,
  updateCompanionTimers,
} from '../../domain/companions.js';
import { createBossState, damageBoss, tickBossState, BOSS_PHASES } from '../../domain/boss.js';
import { resolveMovementIntent } from '../../domain/controls.js';
import { getBestRecordMs, recordLevelCompletion } from '../../domain/save.js';
import { persistSaveData } from '../../adapters/storage.js';
import { getLevelData } from '../../levels/levelData.js';

export class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameScene' });
  }

  init(data) {
    this.levelId = Math.max(1, Math.min(6, Number(data?.levelId) || 1));
    this.levelData = getLevelData(this.levelId);
  }

  create() {
    this.rq = this.game.registry.get('rq');
    this.rq.input.clearAll();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rq-scene-change'));
    }
    if (typeof document !== 'undefined') {
      const tc = document.getElementById('touch-controls');
      const pb = document.getElementById('pause-btn');
      if (tc) {
        tc.style.display = '';
        tc.classList.remove('menu-controls');
      }
      if (pb) pb.style.display = '';
    }
    const L = this.levelData;
    this.rq.sfx.playMusic(L.theme);

    // Pure domain states
    this.inv = resetLevelSpawns(createInventoryState());
    // Seed unlocked companions persisted from previous levels
    const startCompanions = [...(this.rq.save.companionsUnlocked || [])];
    this.companions = createCompanionState(startCompanions);
    // For testing/progression fairness: if jumping straight to level 5 or 6, unlock previous companions automatically
    if (this.levelId >= 3) this.companions = unlockCompanion(this.companions, 'dog');
    if (this.levelId >= 4) this.companions = unlockCompanion(this.companions, 'cat');
    if (this.levelId >= 5) this.companions = unlockCompanion(this.companions, 'parrot');
    if (this.levelId >= 2) {
      // Starting kit after level 1 dad lesson
      this.inv = addSticks(this.inv, 2).inv;
      this.inv = addNuggets(this.inv, 2).inv;
    }

    this.konami = createKonamiState();
    this.timer = startTimer(createTimerState());
    this.bossState = L.isBossLevel ? createBossState() : null;

    this.checkpoint = { x: L.spawn.x, y: L.spawn.y, reached: false };
    this.dadTalked = false;
    this.companionRecruited = false;
    this.recruitingType = null;
    this.recruitAnimationPlaying = false;
    this.recruitGift = null;
    this.invulnMs = 0;
    this.coyoteMs = 0;
    this.jumpBufferMs = 0;
    this.attackCooldownMs = 0;
    this.attackAnimMs = 0;
    this.facing = 1;
    this.dialogueQueue = [];
    this.activeDialogue = null;
    this.introPlaying = false;
    this.introActors = [];
    this.groundedDecorations = [];
    this.pausedMenu = false;
    this.pauseCursor = 0;
    this.levelComplete = false;
    this.startX = L.spawn.x;
    this.lastRunAttackGuard = false;
    this.deathCount = 0;

    // Physics world
    this.physics.world.setBounds(0, 0, L.worldWidth, L.worldHeight + 80);
    this.cameras.main.setBounds(0, 0, L.worldWidth, L.worldHeight);
    this.cameras.main.setBackgroundColor('#161438');

    // Seamless mirrored parallax background (alternating flipX avoids wrap seams)
    const bgKey = `bg_${L.theme}`;
    this.bgWidth = GAME_CONSTANTS.INTERNAL_WIDTH;
    this.bgTiles = [
      this.add.image(0, 0, bgKey).setOrigin(0, 0).setScrollFactor(0).setDisplaySize(this.bgWidth, GAME_CONSTANTS.INTERNAL_HEIGHT),
      this.add.image(this.bgWidth, 0, bgKey).setOrigin(0, 0).setScrollFactor(0).setDisplaySize(this.bgWidth, GAME_CONSTANTS.INTERNAL_HEIGHT).setFlipX(true),
      this.add.image(this.bgWidth * 2, 0, bgKey).setOrigin(0, 0).setScrollFactor(0).setDisplaySize(this.bgWidth, GAME_CONSTANTS.INTERNAL_HEIGHT),
    ];
    // Soft readability veil so foreground sprites, items & HUD pop over rich final art
    this.add
      .rectangle(0, 0, GAME_CONSTANTS.INTERNAL_WIDTH, GAME_CONSTANTS.INTERNAL_HEIGHT, 0x0c0918, 0.14)
      .setOrigin(0, 0)
      .setScrollFactor(0);

    // Platforms group
    this.platforms = this.physics.add.staticGroup();
    this.buildTerrain(L);

    // Non-solid biome decorative props (behind player/enemies/items, never obstructing!)
    this.placeBiomeDecoratives(L);

    // Decorative props (baskets, villagers, dad, checkpoint, goal gate)
    this.villagerSprites = [];
    const vAnims = ['villager-elder', 'villager-woman', 'villager-kid', 'villager-happy'];
    L.villagers.forEach((v, idx) => {
      const sy = this.getSurfaceYAt(L, v.x);
      this.addGroundShadow(v.x, sy, 22, 5);
      const anim = v.sad ? vAnims[idx % 3] : 'villager-happy';
      const sp = this.add.sprite(v.x, sy + 5, 'villager').setOrigin(0.5, 1).setDepth(6).play(anim);
      this.villagerSprites.push(sp);
    });
    L.baskets.forEach((b) => {
      const sy = this.getSurfaceYAt(L, b.x);
      this.addGroundShadow(b.x, sy, 22, 4);
      this.add.image(b.x, sy + 5, b.full ? 'basket_full' : 'basket_empty').setOrigin(0.5, 1).setDepth(6);
    });

    this.dadSprite = null;
    if (L.dad) {
      const sy = this.getSurfaceYAt(L, L.dad.x);
      this.addGroundShadow(L.dad.x, sy, 26, 6);
      this.dadSprite = this.add.sprite(L.dad.x, sy + 5, 'dad').setOrigin(0.5, 1).setDepth(8).setFlipX(true).play(L.dad.celebration ? 'dad-idle' : 'dad-sack');
    }

    const cpY = this.getSurfaceYAt(L, L.checkpointX);
    this.addGroundShadow(L.checkpointX, cpY, 18, 4);
    this.checkpointSprite = this.add.image(L.checkpointX, cpY + 5, 'checkpoint_off').setOrigin(0.5, 1).setDepth(5);
    const goalY = this.getSurfaceYAt(L, L.goalX);
    this.goalSprite = this.add.image(L.goalX, goalY + 6, 'goal_gate').setOrigin(0.5, 1).setDepth(5);

    // Interactive groups
    this.chests = [];
    L.chests.forEach((c) => {
      const topY = this.getSupportTopYAt(L, c.x, c.y + 12);
      this.addGroundShadow(c.x, topY - 1, 26, 5);
      const sprite = this.add.image(c.x, topY + 3, 'chest_closed').setOrigin(0.5, 1).setDepth(6);
      this.chests.push({ ...c, y: topY - 10, opened: false, sprite });
    });

    this.crates = this.physics.add.staticGroup();
    L.crates.forEach((cr) => {
      const topY = this.getSupportTopYAt(L, cr.x, cr.y + 12);
      this.addGroundShadow(cr.x, topY - 1, 24, 5);
      const sp = this.crates.create(cr.x, topY + 3, 'crate').setOrigin(0.5, 1).setDepth(6);
      sp.setData('drop', cr.drop);
      sp.setData('broken', false);
      sp.refreshBody();
    });

    this.pickups = this.physics.add.group({ allowGravity: true });
    L.nuggets.forEach((n) => this.spawnPickup(n.x, n.y, 'nugget', false));

    // Companion pickup (level 2 dog, level 3 cat, level 4 parrot)
    this.companionPickupSprite = null;
    if (L.companionPickup) {
      const cp = L.companionPickup;
      const sy = this.getSurfaceYAt(L, cp.x);
      const isParrot = cp.type === 'parrot';
      this.companionPickupShadow = this.addGroundShadow(cp.x, sy, isParrot ? 18 : 26, 5);
      const py = isParrot ? sy - 20 : sy + 5;
      this.companionPickupSprite = this.add
        .sprite(cp.x, py, cp.type)
        .setOrigin(0.5, 1)
        .setDepth(8)
        .setFlipX(true)
        .play(isParrot ? 'parrot-fly' : `${cp.type}-idle`);
      this.companionPickupTag = this.add.text(cp.x, py - (isParrot ? 42 : 44), '1 NUGGET', {
        fontFamily: '"Courier New", monospace',
        fontSize: '7px',
        fontStyle: 'bold',
        color: '#ffd166',
        stroke: '#1b1224',
        strokeThickness: 2,
      }).setOrigin(0.5);
    }

    // Player + contact shadow (48x48 NanoBanana3 spritesheet)
    this.playerShadow = this.add.ellipse(L.spawn.x, L.spawn.y + 22, 22, 6, 0x0b0816, 0.45);
    this.player = this.physics.add.sprite(L.spawn.x, L.spawn.y, 'roque').setDepth(10);
    this.player.setCollideWorldBounds(true);
    this.player.body.setSize(22, 34).setOffset(13, 8);
    this._lastMountedState = false;
    this.player.play('roque-idle');

    // Active follower companion sprites (NanoBanana3 high-res)
    this.dogSprite = this.add.sprite(L.spawn.x - 36, L.spawn.y + 4, 'dog').setDepth(9).setVisible(false).play('dog-idle');
    this.catSprite = this.add.sprite(L.spawn.x - 66, L.spawn.y + 8, 'cat').setDepth(9).setVisible(false).play('cat-idle');
    this.parrotSprite = this.add.sprite(L.spawn.x - 24, L.spawn.y - 32, 'parrot').setDepth(9).setVisible(false).play('parrot-fly');
    this.catActionMs = 0;
    this.catActionTarget = null;
    this.parrotPeckMs = 0;
    this.parrotGripLine = this.add.graphics().setDepth(10.5).setVisible(false);
    this.syncCompanionVisibility();

    // Enemies (NanoBanana3 44x44)
    this.enemies = [];
    L.enemies.forEach((e) => {
      const sp = this.physics.add.sprite(e.x, e.y - 6, e.type).setDepth(8);
      sp.body.setSize(24, 33).setOffset(10, 9);
      sp.setCollideWorldBounds(true);
      sp.play(`${e.type}-walk`);
      this.physics.add.collider(sp, this.platforms);
      this.enemies.push({
        sprite: sp,
        type: e.type,
        startX: e.x,
        patrol: e.patrol,
        dir: 1,
        hp: e.hp,
        maxHp: e.hp,
        alive: true,
        hurtMs: 0,
      });
    });

    // Boss (Level 6 — NanoBanana3 96x92)
    this.bossSprite = null;
    this.bossProjectiles = this.physics.add.group({ allowGravity: false });
    if (L.boss) {
      this.bossSprite = this.physics.add.sprite(L.boss.x, L.boss.y - 6, 'boss_king').setDepth(8);
      this.bossSprite.body.setSize(58, 72).setOffset(19, 17);
      this.bossSprite.setCollideWorldBounds(true);
      this.bossSprite.play('boss-idle');
      this.physics.add.collider(this.bossSprite, this.platforms);
    }

    // Cat ranged claw projectiles
    this.catClaws = this.physics.add.group({ allowGravity: false });

    // Colliders
    this.physics.add.collider(this.player, this.platforms);
    this.physics.add.collider(this.pickups, this.platforms);
    this.physics.add.overlap(this.player, this.pickups, (pl, item) => this.collectPickup(item));
    this.physics.add.overlap(this.player, this.bossProjectiles, () => this.hurtPlayer(1));

    // Camera follow
    this.cameras.main.startFollow(this.player, true, 0.14, 0.14);

    // HUD & Overlays (fixed to camera)
    this.createHud();
    this.createDialogueUi();
    this.createPauseUi();

    // Pause button handler on HTML shell if present
    this._onExternalPause = () => {
      if (!this.introPlaying && !this.recruitAnimationPlaying && !this.activeDialogue && !this.levelComplete) {
        this.togglePauseMenu();
      }
    };
    window.addEventListener('rq-toggle-pause', this._onExternalPause);
    this.events.once('shutdown', () => {
      window.removeEventListener('rq-toggle-pause', this._onExternalPause);
    });

    // Expose safe state hook for automated browser inspection
    window.__RQ_STATE__ = () => ({
      levelId: this.levelId,
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      hearts: this.inv.hearts,
      sticks: this.inv.sticks,
      stickDurability: this.inv.stickDurability,
      nuggets: this.inv.nuggets,
      levelNuggetsSpawned: this.inv.levelNuggetsSpawned,
      diamondActive: this.inv.diamondActive,
      assisted: this.inv.assisted,
      timerMs: Math.round(this.timer.elapsedMs),
      timerFormatted: formatTimeMMSS(this.timer.elapsedMs),
      companions: { ...this.companions.unlocked, selected: this.companions.selected, dogMounted: this.companions.dogMounted },
      checkpointReached: this.checkpoint.reached,
      bossHp: this.bossState ? this.bossState.hp : null,
      bossPhase: this.bossState ? this.bossState.phase : null,
      bossX: this.bossSprite && this.bossSprite.active ? Math.round(this.bossSprite.x) : null,
      chestsOpened: this.chests.filter((c) => c.opened).length,
      objective: this.levelData.subtitle,
      dialogueOpen: Boolean(this.activeDialogue),
      introPlaying: this.introPlaying,
      recruitAnimationPlaying: this.recruitAnimationPlaying,
      recruitingType: this.recruitingType,
      paused: this.pausedMenu,
      deathCount: this.deathCount,
    });

    // Opening scene: the monsters escape with the village's food before Roque volunteers.
    if (L.hasDialogueIntro) this.playVillageIntro();
  }

  playVillageIntro() {
    this.introPlaying = true;
    this.timer = setPauseDialogue(this.timer, true);
    this.player.body.reset(this.player.x, this.levelData.groundY - 18);
    this.player.setVisible(false);
    this.playerShadow.setVisible(false);
    this.physics.world.pause();
    this.cameras.main.centerOn(this.player.x, this.player.y);
    const ground = this.levelData.groundY;
    const types = ['enemy_green', 'enemy_purple', 'enemy_red'];
    // Use the original animated monster sprites and full food baskets, never gameplay enemies.
    types.forEach((type, i) => {
      const start = 122 + i * 73;
      const actor = this.add.sprite(start, ground + 4, type)
        .setOrigin(0.5, 1).setDepth(12).play(type + '-walk');
      const food = this.add.image(start + 13, ground - 26, 'basket_full')
        .setOrigin(0.5, 1).setDepth(13);
      this.introActors.push(actor, food);
      this.tweens.add({
        targets: actor, x: 535 + i * 34, duration: 2400 - i * 120, ease: 'Linear',
        onUpdate: () => food.setPosition(actor.x + 13, ground - 26 + Math.sin(actor.x * 0.20) * 2),
      });
    });
    // The cinematic is short and noninteractive; it never consumes inventory or time.
    this.time.delayedCall(2550, () => {
      this.introActors.forEach(actor => actor.destroy());
      this.introActors = [];
      this.introPlaying = false;
      this.enqueueDialogue([
        { speaker: 'ALDEANOS', text: '¡Los monstruos se llevaron la comida! ¿Quién podrá ayudarnos?' },
        { speaker: 'ROQUE', text: '¡Yo lo haré!', revealRoque: true },
      ]);
    });
  }

  getSurfaceYAt(L, x) {
    let bestY = L.groundY;
    for (const pl of L.platforms) {
      if (pl.tile === 0 && x >= pl.x && x <= pl.x + pl.w) {
        bestY = pl.y;
        break;
      }
    }
    return bestY;
  }

  getSupportTopYAt(L, x, approxY) {
    let bestY = null;
    let bestDist = Infinity;
    for (const pl of L.platforms) {
      if (x >= pl.x - 8 && x <= pl.x + pl.w + 8) {
        const d = Math.abs(pl.y - approxY);
        if (pl.y >= approxY - 14 && d < bestDist) {
          bestDist = d;
          bestY = pl.y;
        }
      }
    }
    return bestY !== null ? bestY : this.getSurfaceYAt(L, x);
  }

  addGroundShadow(x, y, w = 22, h = 5) {
    return this.add.ellipse(x, y + 4, w, h, 0x0b0816, 0.46).setDepth(4);
  }

  placeBiomeDecoratives(L) {
    const theme = L.theme;
    const step = theme === 'village' ? 320 : (theme === 'cave' ? 360 : 380);
    for (let x = 220; x < L.worldWidth - 220; x += step) {
      // Avoid crowding halfway checkpoint, dad, or boss throne center
      if (Math.abs(x - L.checkpointX) < 110) continue;
      if (L.boss && Math.abs(x - L.boss.x) < 260) continue;
      let key = null;
      if (theme === 'village') key = (Math.floor(x / step) % 2 === 0) ? 'deco_sakura' : 'deco_house';
      else if (theme === 'forest' || theme === 'canopy') key = 'deco_pine';
      else if (theme === 'mountain') key = (Math.floor(x / step) % 3 === 0) ? 'deco_sakura' : 'deco_pine';
      else if (theme === 'cave') key = 'deco_crystal';
      else if (theme === 'castle' && x < 3400) key = 'deco_crystal';
      if (!key) continue;
      // The entire decoration footprint must be supported by one real ground segment.
      // A center-only check allowed houses to straddle or float over a pit.
      const halfWidth = this.textures.get(key).getSourceImage().width / 2;
      const margin = halfWidth + 8;
      const candidates = L.platforms.filter(p => p.tile === 0 && p.w >= margin * 2)
        .map(p => ({ p, center: Phaser.Math.Clamp(x, p.x + margin, p.x + p.w - margin) }))
        .sort((a, b) => Math.abs(a.center - x) - Math.abs(b.center - x));
      const grounded = candidates[0];
      if (!grounded || Math.abs(grounded.center - x) > 72) continue;
      const center = grounded.center;
      if (Math.abs(center - L.checkpointX) < 110 || (L.boss && Math.abs(center - L.boss.x) < 260)) continue;
      const surfY = grounded.p.y;
      const deco = this.add.image(center, surfY + 6, key).setOrigin(0.5, 1).setAlpha(0.94).setDepth(2);
      this.groundedDecorations.push({ key, center, surfY, halfWidth, sprite: deco });
      // Walkable one-way roof platform aligned to the opaque top edge of foreground deco_house!
      if (key === 'deco_house') {
        const roofW = 76;
        const roofTopY = surfY + 6 - 68;
        const roof = this.add.rectangle(center, roofTopY + 5, roofW, 10, 0x000000, 0);
        this.physics.add.existing(roof, true);
        roof.body.checkCollision.up = true;
        roof.body.checkCollision.down = false;
        roof.body.checkCollision.left = false;
        roof.body.checkCollision.right = false;
        this.platforms.add(roof);
      }
    }
  }

  buildTerrain(L) {
    const key = `tiles_${L.theme}`;
    L.platforms.forEach((p) => {
      const cols = Math.ceil(p.w / 32);
      const isDeck = p.tile === 2 || p.tile === 3;
      const rows = isDeck ? 1 : Math.ceil(p.h / 32);
      for (let r = 0; r < rows; r += 1) {
        const frame = isDeck ? p.tile : (r === 0 ? 0 : ((r % 2 === 1 && (p.x / 32) % 3 === 0) ? 3 : 1));
        for (let c = 0; c < cols; c += 1) {
          const tx = p.x + c * 32 + 16;
          const ty = p.y + r * 32 + 16;
          const tileImg = this.add.image(tx, ty, key, frame);
          // Depth shading on deeper underground rows + subtle horizontal variation
          if (!isDeck && r >= 2) {
            tileImg.setTint(0x9a90aa);
          } else if (!isDeck && r === 1 && (c + r) % 3 === 0) {
            tileImg.setTint(0xd8d2e6);
          }
          if (!isDeck && r >= 1 && (c * 7 + r) % 2 === 0) {
            tileImg.setFlipX(true);
          }
        }
      }
      const zone = this.add.rectangle(p.x + p.w / 2, p.y + p.h / 2, p.w, p.h, 0x000000, 0);
      this.physics.add.existing(zone, true);
      if (isDeck) {
        // Floating platforms & bridges are one-way (jump up through underside cleanly like SNES classics!)
        zone.body.checkCollision.up = true;
        zone.body.checkCollision.down = false;
        zone.body.checkCollision.left = false;
        zone.body.checkCollision.right = false;
      }
      this.platforms.add(zone);
    });
  }

  spawnPickup(x, y, kind, countTowardCap = true) {
    if (kind === 'nugget' && countTowardCap) {
      const { inv, spawned } = recordLevelNuggetSpawn(this.inv, 1);
      if (spawned <= 0) return null;
      this.inv = inv;
    }
    const sp = this.pickups.create(x, y, kind === 'nugget' ? 'nugget' : 'stick');
    sp.setData('kind', kind);
    sp.setBounce(0.25);
    sp.setVelocityY(-140);
    sp.body.setCollideWorldBounds(true);
    return sp;
  }

  collectPickup(item) {
    if (!item || !item.active) return;
    const kind = item.getData('kind');
    if (kind === 'nugget') {
      const res = addNuggets(this.inv, 1);
      this.inv = res.inv;
      this.spawnFloatText(item.x, item.y - 10, '+1 NUGGET', '#ffd166');
    } else {
      const res = addSticks(this.inv, 1);
      this.inv = res.inv;
      this.spawnFloatText(item.x, item.y - 10, '+1 PALO', '#c98a5b');
    }
    this.rq.sfx.pickup();
    item.destroy();
  }

  spawnFloatText(x, y, txt, color = '#ffffff') {
    const t = this.add.text(x, y, txt, {
      fontFamily: '"Courier New", monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color,
      stroke: '#1b1224',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(50);
    this.tweens.add({
      targets: t,
      y: y - 22,
      alpha: 0,
      duration: 750,
      onComplete: () => t.destroy(),
    });
  }

  createHud() {
    this.hud = this.add.container(0, 0).setScrollFactor(0).setDepth(100);

    // Level badge (left) — double bevel retro frame
    const bSh = this.add.rectangle(67, 18, 118, 22, 0x0b0816, 0.55);
    const badge = this.add.rectangle(65, 16, 118, 22, 0x1b142d, 0.94).setStrokeStyle(2.5, 0xf4c95d);
    const badgeIn = this.add.rectangle(65, 16, 114, 18, 0x000000, 0).setStrokeStyle(1, 0x4b3570, 0.9);
    const title = this.add.text(65, 16, this.levelData.name, {
      fontFamily: '"Courier New", monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#fff8e7',
      stroke: '#0b0816',
      strokeThickness: 2,
    }).setOrigin(0.5);
    const verTag = this.add.text(129, 16, GAME_CONSTANTS.BUILD_VERSION, {
      fontFamily: '"Courier New", monospace',
      fontSize: '6px',
      fontStyle: 'bold',
      color: '#a8c8f0',
      stroke: '#0b0816',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    this.hud.add([bSh, badge, badgeIn, title, verTag]);

    // Timer & record box (center)
    const tSh = this.add.rectangle(242, 19, 112, 28, 0x0b0816, 0.55);
    const tBox = this.add.rectangle(240, 17, 112, 28, 0x1b142d, 0.94).setStrokeStyle(2.5, 0xf4c95d);
    const tIn = this.add.rectangle(240, 17, 108, 24, 0x000000, 0).setStrokeStyle(1, 0x4b3570, 0.9);
    this.hudTimerText = this.add.text(240, 11, '00:00', {
      fontFamily: '"Courier New", monospace',
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: '#0b0816',
      strokeThickness: 2,
    }).setOrigin(0.5);
    this.hudRecordText = this.add.text(240, 23, 'RÉCORD --:--', {
      fontFamily: '"Courier New", monospace',
      fontSize: '6.5px',
      fontStyle: 'bold',
      color: '#ffd166',
    }).setOrigin(0.5);
    this.hudTimerBox = tBox;
    this.hud.add([tSh, tBox, tIn, this.hudTimerText, this.hudRecordText]);

    // Right status panel (hearts + weapon + nuggets)
    const rSh = this.add.rectangle(386, 18, 146, 22, 0x0b0816, 0.55);
    const rBox = this.add.rectangle(384, 16, 146, 22, 0x1b142d, 0.94).setStrokeStyle(2.5, 0xf4c95d);
    const rIn = this.add.rectangle(384, 16, 142, 18, 0x000000, 0).setStrokeStyle(1, 0x4b3570, 0.9);
    this.hudRightBox = rBox;
    this.hud.add([rSh, rBox, rIn]);
    this.heartIcons = [];
    for (let i = 0; i < 3; i += 1) {
      const h = this.add.image(325 + i * 16, 16, 'heart_full').setDisplaySize(14, 12);
      this.heartIcons.push(h);
      this.hud.add(h);
    }
    this.hudWeaponIcon = this.add.image(376, 16, 'stick').setDisplaySize(14, 14);
    this.hudStickText = this.add.text(386, 16, '×00', {
      fontFamily: '"Courier New", monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#fff8e7',
      stroke: '#0b0816',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    this.hudNuggetIcon = this.add.image(420, 16, 'nugget').setDisplaySize(15, 13);
    this.hudNuggetText = this.add.text(430, 16, '×00', {
      fontFamily: '"Courier New", monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#ffd166',
      stroke: '#0b0816',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    this.hud.add([this.hudWeaponIcon, this.hudStickText, this.hudNuggetIcon, this.hudNuggetText]);

    // Opaque high-contrast objective pill + optional chest counter
    const objBg = this.add.rectangle(10, 36, 178, 15, 0x161229, 0.92).setOrigin(0, 0.5).setStrokeStyle(1.5, 0xf4c95d);
    this.hudObjText = this.add.text(15, 36, `${this.levelData.subtitle} • COFRES 0/3`, {
      fontFamily: '"Courier New", monospace',
      fontSize: '7px',
      fontStyle: 'bold',
      color: '#ffe082',
    }).setOrigin(0, 0.5);
    this.hudCompText = this.add.text(10, 50, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '7.5px',
      fontStyle: 'bold',
      color: '#90f1ff',
      stroke: '#1b1224',
      strokeThickness: 2,
    });
    this.hudStaminaBg = this.add.rectangle(10, 62, 56, 5, 0x1b142d, 0.85).setOrigin(0, 0.5).setVisible(false);
    this.hudStaminaFill = this.add.rectangle(11, 62, 54, 3, 0x70e000, 1).setOrigin(0, 0.5).setVisible(false);
    this.hud.add([objBg, this.hudObjText, this.hudCompText, this.hudStaminaBg, this.hudStaminaFill]);

    // Boss HP bar (only level 6)
    this.hudBossGroup = this.add.container(0, 0).setScrollFactor(0).setDepth(100).setVisible(false);
    const bBg = this.add.rectangle(240, 52, 210, 10, 0x1b142d, 0.94).setStrokeStyle(2, 0xffd166);
    this.hudBossFill = this.add.rectangle(137, 52, 206, 6, 0xc77dff, 1).setOrigin(0, 0.5);
    this.hudBossName = this.add.text(240, 40, 'REY MONSTRUO', {
      fontFamily: '"Courier New", monospace',
      fontSize: '7px',
      fontStyle: 'bold',
      color: '#ffd166',
      stroke: '#1b1224',
      strokeThickness: 2,
    }).setOrigin(0.5);
    this.hudBossGroup.add([bBg, this.hudBossFill, this.hudBossName]);
  }

  createDialogueUi() {
    this.dialogueBox = this.add.container(0, 0).setScrollFactor(0).setDepth(200).setVisible(false);
    // Compact caption in the free top/bottom screen band rather than over the actors.
    const bg = this.add.rectangle(240, 0, 410, 48, 0x1b142d, 0.97).setStrokeStyle(2, 0xf4c95d);
    this.dlgSpeaker = this.add.text(45, -20, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#ffd166',
    });
    this.dlgText = this.add.text(45, -7, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: '#fff8e7',
      wordWrap: { width: 350 },
      lineSpacing: 1,
    });
    const prompt = this.add.text(436, 17, 'A ▶', {
      fontFamily: '"Courier New", monospace',
      fontSize: '8.5px',
      fontStyle: 'bold',
      color: '#90f1ff',
    }).setOrigin(1, 0.5);
    this.dialogueBox.add([bg, this.dlgSpeaker, this.dlgText, prompt]);
  }

  createPauseUi() {
    this.pauseContainer = this.add.container(0, 0).setScrollFactor(0).setDepth(220).setVisible(false);
    const dim = this.add.rectangle(240, 135, 480, 270, 0x0b0816, 0.65);
    const box = this.add.rectangle(240, 135, 220, 128, 0x1b142d, 0.96).setStrokeStyle(2.5, 0xf4c95d);
    const title = this.add.text(240, 88, 'PAUSA', {
      fontFamily: '"Courier New", monospace',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffd166',
    }).setOrigin(0.5);
    this.pauseItems = [];
    ['CONTINUAR', 'REINTENTAR', 'MENÚ'].forEach((label, i) => {
      const t = this.add.text(240, 118 + i * 24, label, {
        fontFamily: '"Courier New", monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#fff8e7',
      }).setOrigin(0.5);
      this.pauseItems.push(t);
    });
    const verText = this.add.text(240, 189, `ROQUE'S QUEST ${GAME_CONSTANTS.BUILD_VERSION}`, {
      fontFamily: '"Courier New", monospace',
      fontSize: '7px',
      color: '#a8c8f0',
    }).setOrigin(0.5);
    this.pauseUpdateBtn = this.add.text(240, 212, '↻ ACTUALIZAR VERSIÓN', {
      fontFamily: '"Courier New", monospace',
      fontSize: '8px',
      fontStyle: 'bold',
      color: '#52efff',
      stroke: '#0b0816',
      strokeThickness: 2,
    }).setOrigin(0.5).setVisible(Boolean(this.rq.platform?.isUpdateReady?.()));
    this.pauseUpdateBtn.setInteractive({ useHandCursor: true }).on('pointerup', () => {
      this.rq.platform?.applyUpdateAndReload?.('20');
    });
    this.pauseContainer.add([dim, box, title, ...this.pauseItems, verText, this.pauseUpdateBtn]);
  }

  enqueueDialogue(lines) {
    this.dialogueQueue.push(...lines);
    if (!this.activeDialogue) {
      this.showNextDialogue();
    }
  }

  showNextDialogue() {
    if (this.dialogueQueue.length === 0) {
      this.activeDialogue = null;
      this.dialogueBox.setVisible(false);
      this.timer = setPauseDialogue(this.timer, false);
      this.physics.world.resume();
      return;
    }
    const line = this.dialogueQueue.shift();
    if (line.action === 'feedCompanion') {
      this.activeDialogue = null;
      this.dialogueBox.setVisible(false);
      this.animateCompanionGift();
      return;
    }
    if (line.action === 'joinCompanion') {
      this.finishCompanionRecruitment();
      this.showNextDialogue();
      return;
    }
    this.activeDialogue = line;
    if (this.activeDialogue.revealRoque) {
      this.player.setVisible(true);
      this.playerShadow.setVisible(true);
      this.player.play('roque-idle', true);
    }
    const screenY = this.player.y - this.cameras.main.scrollY;
    // Level 1's characters are near ground. Other conversations choose the opposite band.
    this.dialogueBox.y = screenY < 120 ? 241 : (this.bossState ? 91 : 72);
    this.physics.world.pause();
    this.dlgSpeaker.setText(this.activeDialogue.speaker);
    this.dlgText.setText(this.activeDialogue.text);
    this.dialogueBox.setVisible(true);
    this.timer = setPauseDialogue(this.timer, true);
    this.player.setVelocityX(0);
  }

  togglePauseMenu() {
    this.pausedMenu = !this.pausedMenu;
    this.pauseCursor = 0;
    this.timer = setPauseUser(this.timer, this.pausedMenu);
    this.pauseContainer.setVisible(this.pausedMenu);
    if (this.pausedMenu) {
      this.physics.world.pause();
      if (this.pauseUpdateBtn) {
        this.pauseUpdateBtn.setVisible(Boolean(this.rq.platform?.isUpdateReady?.()));
      }
    } else {
      this.physics.world.resume();
    }
    this.refreshPauseLabels();
  }

  refreshPauseLabels() {
    const labels = ['CONTINUAR', 'REINTENTAR', 'MENÚ'];
    this.pauseItems.forEach((t, i) => {
      t.setText(i === this.pauseCursor ? `► ${labels[i]}` : labels[i]);
      t.setColor(i === this.pauseCursor ? '#3ee6ff' : '#fff8e7');
    });
  }

  syncCompanionVisibility() {
    this.dogSprite.setVisible(Boolean(this.companions.unlocked.dog && !this.companions.dogMounted));
    this.catSprite.setVisible(Boolean(this.companions.unlocked.cat));
    this.parrotSprite.setVisible(Boolean(this.companions.unlocked.parrot));
    this.syncPlayerMountBody();
  }

  syncPlayerMountBody() {
    if (!this.player || !this.player.body) return;
    const mounted = Boolean(this.companions.dogMounted);
    if (this._lastMountedState === mounted) return;
    this._lastMountedState = mounted;
    const prevBottom = this.player.body.bottom;
    const targetTex = mounted
      ? (this.inv.diamondActive ? 'roque_diamond_dog' : 'roque_dog')
      : (this.inv.diamondActive ? 'roque_diamond' : 'roque');
    if (this.player.texture.key !== targetTex) {
      this.player.setTexture(targetTex, 0);
    }
    const h = mounted ? 64 : 48;
    const offsetX = mounted ? 17 : 13;
    const offsetY = mounted ? 24 : 8;
    this.player.body.setSize(22, 34, false);
    this.player.body.setOffset(offsetX, offsetY);
    this.player.y = prevBottom - (offsetY + 34 - h * 0.5);
    this.player.body.y = prevBottom - 34;
    this.player.body.prev.y = this.player.body.y;
  }

  checkKonami(input) {
    this.konami = lockKonamiIfTravelled(this.konami, this.player.x - this.startX);
    if (this.konami.lockedOut || this.konami.activated) return;
    const dirs = ['up', 'down', 'left', 'right', 'b', 'a'];
    for (const btn of dirs) {
      if (input.pressed(btn)) {
        const res = feedKonamiInput(this.konami, btn);
        this.konami = res.state;
        if (res.triggered) {
          this.inv = activateDiamondGear(this.inv);
          this.rq.sfx.diamond();
          this.spawnFloatText(this.player.x, this.player.y - 32, '¡EQUIPO DIAMANTE x3!', '#6df2ff');
          this.cameras.main.flash(280, 110, 240, 255);
        }
        break;
      }
    }
  }

  update(_, delta) {
    const input = this.rq.input;
    input.update();

    if (this.levelComplete) return;
    if (this.introPlaying || this.recruitAnimationPlaying) {
      this.updateHud();
      return;
    }

    // Handle pause menu navigation
    if (this.pausedMenu) {
      if (input.pressed('up')) {
        this.pauseCursor = (this.pauseCursor + 2) % 3;
        this.rq.sfx.uiMove();
        this.refreshPauseLabels();
      } else if (input.pressed('down')) {
        this.pauseCursor = (this.pauseCursor + 1) % 3;
        this.rq.sfx.uiMove();
        this.refreshPauseLabels();
      } else if (input.pressed('a') || input.pressed('b')) {
        this.rq.sfx.uiSelect();
        if (this.pauseCursor === 0) {
          this.togglePauseMenu();
        } else if (this.pauseCursor === 1) {
          this.physics.world.resume();
          this.scene.restart({ levelId: this.levelId });
        } else {
          this.physics.world.resume();
          this.scene.start('MenuScene');
        }
      }
      return;
    }

    // Handle dialogue (pauses danger & timer; A advances WITHOUT spending nugget!)
    if (this.activeDialogue) {
      if (input.pressed('a') || input.pressed('b')) {
        this.rq.sfx.uiSelect();
        this.showNextDialogue();
      }
      this.updateHud();
      return;
    }

    const dt = Math.min(delta, 50);
    this.timer = tickTimer(this.timer, dt);
    this.invulnMs = Math.max(0, this.invulnMs - dt);
    this.attackCooldownMs = Math.max(0, this.attackCooldownMs - dt);
    this.attackAnimMs = Math.max(0, this.attackAnimMs - dt);

    // Check Konami strictly at start of level before travelling
    this.checkKonami(input);

    // Companion selection with Up / Down (only when Konami isn't still open & travelled, or always safe)
    if (this.konami.lockedOut || this.konami.activated) {
    if (input.pressed('up') || input.pressed('down')) {
      if (this.companions.unlocked.dog || this.companions.unlocked.cat || this.companions.unlocked.parrot) {
        this.catActionMs = 0;
        this.catActionTarget = null;
        this.parrotPeckMs = 0;
        this.companions = cycleCompanion(this.companions, input.pressed('up') ? -1 : 1);
      }
    }
    }

    // Movement & Sprint (holding Y+direction runs without repeating attacks or spending sticks)
    const intent = resolveMovementIntent(input.state);
    const speed = this.companions.dogMounted
      ? GAME_CONSTANTS.RUN_SPEED_DOG
      : (intent.sprinting ? GAME_CONSTANTS.RUN_SPEED_SPRINT : GAME_CONSTANTS.RUN_SPEED_BASE);

    if (intent.moveX !== 0) {
      this.facing = intent.moveX;
      this.player.setVelocityX(intent.moveX * speed);
      this.player.setFlipX(this.facing < 0);
    } else {
      this.player.setVelocityX(0);
    }

    const onGround = this.player.body.blocked.down;
    if (onGround) {
      this.coyoteMs = GAME_CONSTANTS.COYOTE_TIME_MS;
    } else {
      this.coyoteMs = Math.max(0, this.coyoteMs - dt);
    }

    if (input.pressed('b')) {
      this.jumpBufferMs = GAME_CONSTANTS.JUMP_BUFFER_MS;
    } else {
      this.jumpBufferMs = Math.max(0, this.jumpBufferMs - dt);
    }

    if (this.jumpBufferMs > 0 && this.coyoteMs > 0) {
      const jumpVel = this.companions.dogMounted
        ? GAME_CONSTANTS.JUMP_VELOCITY_DOG
        : (intent.sprinting ? GAME_CONSTANTS.JUMP_VELOCITY_SPRINT : GAME_CONSTANTS.JUMP_VELOCITY_BASE);
      this.player.setVelocityY(jumpVel);
      this.jumpBufferMs = 0;
      this.coyoteMs = 0;
      this.rq.sfx.jump();
    }

    // Companion abilities (X)
    const holdingParrotFly = input.down('x') && this.companions.selected === 'parrot' && this.companions.unlocked.parrot;
    this.companions = updateCompanionTimers(this.companions, dt, holdingParrotFly, onGround);
    if (this.companions.parrotFlying) {
      this.player.setVelocityY(Math.max(this.player.body.velocity.y - 45, -135));
      if (this.attackCooldownMs <= 0 && input.pressed('y')) {
        this.performAttack('parrot');
      }
    }

    if (input.pressed('x')) {
      this.handleCompanionAction();
    }

    // Heal with A (never spends nugget when full hearts or during dialogue)
    if (input.pressed('a') && !this.activeDialogue) {
      const heal = healWithNugget(this.inv);
      if (heal.healed) {
        this.inv = heal.inv;
        this.rq.sfx.heal();
        this.spawnFloatText(this.player.x, this.player.y - 24, '+1 ♥', '#ff8fa3');
      }
    }

    // Attack on Y tap ONLY when not just starting/holding sprint
    if (input.pressed('y') && !intent.sprinting && this.attackCooldownMs <= 0) {
      this.performAttack(this.companions.dogMounted ? 'dog' : 'stick');
    }

    // Update sprite visuals & animations
    this.updatePlayerAnimation(onGround, intent.moveX !== 0);
    this.updateParallax();
    this.updateFollowers(dt);
    this.updateWorldInteractions();
    this.updateEnemies(dt);
    this.updateBoss(dt);
    this.updateCatClaws();

    // Fall into pit -> respawn from checkpoint (timer keeps running!)
    if (this.player.y > this.levelData.worldHeight + 48) {
      this.handleDeath();
    }

    this.updateHud();
  }

  handleCompanionAction() {
    const sel = this.companions.selected;
    if (!sel) return;
    if (sel === 'dog') {
      this.companions = toggleDogMount(this.companions);
      this.syncCompanionVisibility();
      this.rq.sfx.dogBark();
      this.spawnFloatText(
        this.player.x,
        this.player.y - 24,
        this.companions.dogMounted ? '¡A CABALLO!' : 'PIE A TIERRA',
        '#ffe082'
      );
    } else if (sel === 'cat' && this.companions.catCooldownMs <= 0) {
      this.companions.catCooldownMs = 450;
      this.rq.sfx.catMeow();
      // Check for nearby/high pickup to visibly leap & retrieve
      let fetchItem = null;
      let bestDist = 165;
      this.pickups.getChildren().forEach((item) => {
        const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, item.x, item.y);
        if (d < bestDist) {
          bestDist = d;
          fetchItem = item;
        }
      });
      if (fetchItem) {
        this.catActionMs = 460;
        this.catActionTarget = { x: fetchItem.x, y: fetchItem.y + 8, mode: 'fetch' };
        this.catSprite.setFlipX(fetchItem.x < this.catSprite.x);
        this.pickups.getChildren().forEach((item) => {
          if (Phaser.Math.Distance.Between(this.player.x, this.player.y, item.x, item.y) < 165) {
            this.tweens.add({ targets: item, x: this.player.x, y: this.player.y, duration: 280, delay: 90 });
          }
        });
      } else {
        this.catActionMs = 360;
        this.catActionTarget = { x: this.player.x + this.facing * 28, y: this.player.y + 12, mode: 'scratch' };
        this.catSprite.setFlipX(this.facing < 0);
      }
      this.catSprite.play('cat-scratch', true);
      // Ranged scratch projectile from the cat's lunge side
      const claw = this.catClaws.create(this.player.x + this.facing * 22, this.player.y - 4, 'stick');
      claw.setTint(0xffb703);
      claw.setDisplaySize(14, 6);
      claw.setVelocityX(this.facing * 290);
      this.time.delayedCall(650, () => claw.destroy());
    }
  }

  performAttack(source = 'stick') {
    let dmg = computePlayerAttackDamage(this.inv, source);
    if (source === 'stick') {
      const res = useStickHit(this.inv);
      // With no sticks, do not animate, play attack audio, create a hitbox or damage anything.
      if (!res.used) {
        this.attackCooldownMs = 260;
        this.spawnFloatText(this.player.x, this.player.y - 26, 'SIN PALOS', '#ffd166');
        return false;
      }
      this.inv = res.inv;
      dmg = res.damage;
      if (res.brokeStick) {
        this.spawnFloatText(this.player.x, this.player.y - 26, 'PALO ROTO', '#ff9f1c');
      }
    }
    this.attackCooldownMs = 260;
    this.attackAnimMs = 190;
    this.rq.sfx.attack();
    if (source === 'parrot' && this.parrotSprite && this.parrotSprite.visible) {
      this.parrotPeckMs = 260;
      this.rq.sfx.parrotChirp();
      this.parrotSprite.play('parrot-peck', true);
    }

    const reachX = source === 'dog' ? 42 : (this.inv.diamondActive ? 46 : 36);
    const hitX = this.player.x + this.facing * reachX * 0.65;
    const hitY = this.player.y;
    const hitBox = new Phaser.Geom.Rectangle(hitX - 24, hitY - 22, 48, 44);

    // Visual slash flash
    const slashCol = this.inv.diamondActive ? 0x6df2ff : 0xfff3b0;
    const slash = this.add.ellipse(hitX, hitY, this.inv.diamondActive ? 34 : 24, 18, slashCol, 0.75);
    this.tweens.add({ targets: slash, alpha: 0, scaleX: 1.4, duration: 130, onComplete: () => slash.destroy() });

    // Break crates
    this.crates.getChildren().forEach((cr) => {
      if (cr.getData('broken')) return;
      if (Phaser.Geom.Rectangle.Contains(hitBox, cr.x, cr.y)) {
        cr.setData('broken', true);
        cr.setTexture('crate_broken');
        cr.disableBody(true, false);
        this.rq.sfx.hit();
        this.spawnPickup(cr.x, cr.y - 10, cr.getData('drop'), true);
      }
    });

    // Hit enemies
    this.enemies.forEach((e) => {
      if (!e.alive) return;
      if (Phaser.Geom.Rectangle.Contains(hitBox, e.sprite.x, e.sprite.y)) {
        this.damageEnemy(e, dmg);
      }
    });

    // Hit boss
    if (this.bossSprite && this.bossState && !this.bossState.defeated) {
      if (Phaser.Geom.Rectangle.Contains(hitBox, this.bossSprite.x, this.bossSprite.y)) {
        this.hitBoss(dmg);
      }
    }
  }

  damageEnemy(e, dmg) {
    e.hp -= dmg;
    e.hurtMs = 180;
    e.sprite.setTint(0xffffff);
    this.rq.sfx.hit();
    this.spawnFloatText(e.sprite.x, e.sprite.y - 18, `-${dmg}`, this.inv.diamondActive ? '#6df2ff' : '#ffd166');
    if (e.hp <= 0) {
      e.alive = false;
      this.rq.sfx.enemyDefeat();
      this.spawnPickup(e.sprite.x, e.sprite.y - 8, Math.random() < 0.65 ? 'nugget' : 'stick', true);
      this.tweens.add({
        targets: e.sprite,
        alpha: 0,
        scaleY: 0.2,
        duration: 200,
        onComplete: () => e.sprite.destroy(),
      });
    }
  }

  hitBoss(dmg) {
    const res = damageBoss(this.bossState, dmg);
    this.bossState = res.boss;
    if (!res.hit) return;
    this.rq.sfx.hit();
    this.bossSprite.play('boss-hurt', true);
    this.spawnFloatText(this.bossSprite.x, this.bossSprite.y - 42, `-${dmg}`, this.inv.diamondActive ? '#6df2ff' : '#ffd166');
    if (this.bossState.phaseChanged) {
      this.spawnFloatText(this.bossSprite.x, this.bossSprite.y - 58, `¡FASE ${this.bossState.phase}!`, '#ff8fa3');
      this.cameras.main.shake(220, 0.01);
    }
    if (this.bossState.defeated) {
      this.rq.sfx.victory();
      this.bossProjectiles.clear(true, true);
      this.tweens.add({
        targets: this.bossSprite,
        alpha: 0,
        y: this.bossSprite.y - 24,
        duration: 600,
        onComplete: () => this.bossSprite.destroy(),
      });
      this.enqueueDialogue([
        { speaker: 'PAPÁ', text: '¡Lo lograste, Roque! ¡Recuperamos toda la comida!' },
      ]);
      this.time.delayedCall(650, () => {
        if (!this.levelComplete) this.completeLevel();
      });
    }
  }

  hurtPlayer(rawDmg = 1) {
    if (this.invulnMs > 0 || this.activeDialogue || this.levelComplete) return;
    const res = applyDamage(this.inv, rawDmg);
    this.inv = res.inv;
    this.invulnMs = GAME_CONSTANTS.INVULN_MS;
    this.rq.sfx.hurt();
    this.cameras.main.shake(150, 0.008);
    if (res.heartLost > 0) {
      this.spawnFloatText(this.player.x, this.player.y - 22, `-${res.heartLost} ♥`, '#ff6b6b');
    } else if (this.inv.diamondActive) {
      this.spawnFloatText(this.player.x, this.player.y - 22, 'BLOQUEADO', '#6df2ff');
    }
    this.player.setVelocityY(-200);
    if (res.died) {
      this.handleDeath();
    }
  }

  handleDeath() {
    this.deathCount += 1;
    // Unlimited retry from checkpoint; timer continues! Diamond gear resets on death.
    this.inv = resetAfterDeath(this.inv);
    this.player.setPosition(this.checkpoint.x, this.checkpoint.y);
    this.player.setVelocity(0, 0);
    this.invulnMs = 1500;
    this.spawnFloatText(this.player.x, this.player.y - 24, 'DESDE CHECKPOINT', '#ffd166');
  }

  updatePlayerAnimation(onGround, moving) {
    this.syncPlayerMountBody();
    const mounted = Boolean(this.companions.dogMounted);
    if (this.playerShadow) {
      const sy = this.getSurfaceYAt(this.levelData, this.player.x);
      const footY = this.player.body.bottom;
      const lift = Math.max(0, sy - footY);
      this.playerShadow.setPosition(this.player.x, Math.min(sy + 4, footY + 4));
      const scale = Math.max(0.45, 1 - lift / 160);
      this.playerShadow.setScale(mounted ? scale * 1.4 : scale, 1);
    }
    const tex = mounted
      ? (this.inv.diamondActive ? 'roque_diamond_dog' : 'roque_dog')
      : (this.inv.diamondActive ? 'roque_diamond' : 'roque');
    if (this.invulnMs > 0 && Math.floor(this.invulnMs / 80) % 2 === 0) {
      this.player.setAlpha(0.55);
    } else {
      this.player.setAlpha(1);
    }
    if (this.attackAnimMs > 0) {
      this.player.play(`${tex}-attack`, true);
    } else if (!onGround) {
      this.player.play(`${tex}-jump`, true);
    } else if (moving) {
      this.player.play(`${tex}-run`, true);
    } else {
      this.player.play(`${tex}-idle`, true);
    }
  }

  updateParallax() {
    if (!this.bgTiles) return;
    const span = this.bgWidth * 2; // normal + mirrored = seamless loop
    const offset = ((this.cameras.main.scrollX * 0.25) % span + span) % span;
    this.bgTiles[0].x = Math.round(-offset);
    this.bgTiles[1].x = Math.round(this.bgWidth - offset);
    this.bgTiles[2].x = Math.round(span - offset);
  }

  updateFollowers(dt = 16) {
    const px = this.player.x;
    const py = this.player.y;
    if (this.catActionMs > 0) this.catActionMs = Math.max(0, this.catActionMs - dt);
    if (this.parrotPeckMs > 0) this.parrotPeckMs = Math.max(0, this.parrotPeckMs - dt);

    if (this.dogSprite.visible) {
      this.dogSprite.x = Phaser.Math.Linear(this.dogSprite.x, px - this.facing * 26, 0.12);
      const dsy = this.getSurfaceYAt(this.levelData, this.dogSprite.x);
      this.dogSprite.setOrigin(0.5, 1);
      this.dogSprite.y = Phaser.Math.Linear(this.dogSprite.y, dsy + 5, 0.22);
      this.dogSprite.setFlipX(this.facing < 0);
      this.dogSprite.play(Math.abs(this.player.body.velocity.x) > 10 ? 'dog-run' : 'dog-idle', true);
    }
    if (this.catSprite.visible) {
      this.catSprite.setOrigin(0.5, 1);
      if (this.catActionMs > 0 && this.catActionTarget) {
        // Visibly leap/climb to high item or lunge forward while preserving scratch animation!
        this.catSprite.x = Phaser.Math.Linear(this.catSprite.x, this.catActionTarget.x, 0.24);
        this.catSprite.y = Phaser.Math.Linear(this.catSprite.y, this.catActionTarget.y, 0.24);
        this.catSprite.play('cat-scratch', true);
      } else {
        this.catActionTarget = null;
        this.catSprite.x = Phaser.Math.Linear(this.catSprite.x, px - this.facing * 46, 0.1);
        const csy = this.getSurfaceYAt(this.levelData, this.catSprite.x);
        this.catSprite.y = Phaser.Math.Linear(this.catSprite.y, csy + 5, 0.22);
        this.catSprite.setFlipX(this.facing < 0);
        this.catSprite.play(Math.abs(this.player.body.velocity.x) > 10 ? 'cat-walk' : 'cat-idle', true);
      }
    }
    if (this.parrotSprite.visible) {
      const flying = Boolean(this.companions.parrotFlying);
      this.parrotSprite.setFlipX(this.facing < 0);
      if (flying) {
        // Visually attached right above Roque's shoulders, wings flapping fast while carrying him!
        const flapBob = Math.sin(this.time.now * 0.03) * 2;
        this.parrotSprite.setDepth(11);
        this.parrotSprite.x = px + this.facing * 2;
        this.parrotSprite.y = py - 24 + flapBob;
        this.parrotSprite.anims.timeScale = 2.0;
        if (this.parrotPeckMs > 0) {
          this.parrotSprite.play('parrot-peck', true);
        } else {
          this.parrotSprite.play('parrot-fly', true);
        }
        if (this.parrotGripLine) {
          this.parrotGripLine.clear();
          this.parrotGripLine.lineStyle(2, 0xffe082, 0.95);
          this.parrotGripLine.lineBetween(px - 3, py - 11, this.parrotSprite.x - 4, this.parrotSprite.y + 10);
          this.parrotGripLine.lineBetween(px + 3, py - 11, this.parrotSprite.x + 4, this.parrotSprite.y + 10);
          this.parrotGripLine.setVisible(true);
        }
      } else {
        if (this.parrotGripLine) this.parrotGripLine.setVisible(false);
        this.parrotSprite.setDepth(9);
        this.parrotSprite.anims.timeScale = 1.0;
        const targetY = py - 28 + Math.sin(this.time.now * 0.006) * 5;
        this.parrotSprite.x = Phaser.Math.Linear(this.parrotSprite.x, px - this.facing * 10, 0.14);
        this.parrotSprite.y = Phaser.Math.Linear(this.parrotSprite.y, targetY, 0.16);
        if (this.parrotPeckMs > 0) {
          this.parrotSprite.play('parrot-peck', true);
        } else {
          this.parrotSprite.play('parrot-fly', true);
        }
      }
    } else if (this.parrotGripLine) {
      this.parrotGripLine.setVisible(false);
    }
  }

  beginCompanionRecruitment(cp) {
    if (this.recruitingType || this.companionRecruited || !this.companionPickupSprite) return;
    const guarantee = ensureCompanionNuggetGuarantee(this.inv);
    this.inv = guarantee.inv;
    if (this.inv.nuggets < 1) return;

    const names = { dog: 'PERRO', cat: 'GATO', parrot: 'PERICO' };
    const tutorials = {
      dog: 'X: monta o baja. Y: mordida. B: salta más alto.',
      cat: 'X: rasguño a distancia y recoge objetos altos.',
      parrot: 'Mantén X: vuela por poco tiempo. Y: picotazo en vuelo.',
    };
    this.recruitingType = cp.type;
    this.companionPickupTag.setVisible(false);
    const animal = this.companionPickupSprite;
    const fromLeft = this.player.x <= animal.x;
    animal.setFlipX(fromLeft);
    this.facing = fromLeft ? 1 : -1;
    this.player.setFlipX(!fromLeft);
    this.player.setVelocity(0, 0);
    this.attackAnimMs = 0;
    const mounted = this.companions.dogMounted;
    const tex = mounted ? (this.inv.diamondActive ? 'roque_diamond_dog' : 'roque_dog')
      : (this.inv.diamondActive ? 'roque_diamond' : 'roque');
    this.player.play(tex + '-idle', true);
    const name = names[cp.type];

    this.enqueueDialogue([
      { speaker: name, text: 'Hola, Roque, ¿qué traes ahí?' },
      { speaker: 'ROQUE', text: 'Son unos nuggets, ¿quieres uno?' },
      { speaker: name, text: '¡Sí!' },
      { action: 'feedCompanion' },
      { speaker: name, text: '¡Voy a ayudarte a pelear contra los monstruos!' },
      { action: 'joinCompanion' },
      { speaker: 'COMPAÑERO', text: '¡El ' + name.toLowerCase() + ' se ha unido!' },
      { speaker: name, text: tutorials[cp.type] },
    ]);
  }

  animateCompanionGift() {
    const animal = this.companionPickupSprite;
    const type = this.recruitingType;
    // Reserve exactly one gift; no attack, healing or extra spending during animation.
    const paid = spendNugget(this.inv, 1);
    if (!animal || !type || !paid.ok) {
      this.dialogueQueue.length = 0;
      this.recruitingType = null;
      this.companionPickupTag?.setVisible(true);
      this.showNextDialogue();
      return;
    }
    this.inv = paid.inv;
    this.recruitAnimationPlaying = true;
    this.timer = setPauseDialogue(this.timer, true);
    this.physics.world.pause();

    const dx = this.player.x <= animal.x ? 1 : -1;
    const handX = this.player.x + dx * 12;
    const handY = this.player.y - 8;
    const mouthX = animal.x - dx * (type === 'parrot' ? 8 : 12);
    const mouthY = animal.y - (type === 'dog' ? 25 : type === 'cat' ? 24 : 26);
    const gift = this.add.image(handX, handY, 'nugget').setDepth(60).setDisplaySize(15, 13);
    this.recruitGift = gift;
    const arc = { progress: 0 };
    const originalAngle = animal.angle;
    const originalScaleX = animal.scaleX;
    const originalScaleY = animal.scaleY;
    this.tweens.add({
      targets: arc, progress: 1, delay: 190, duration: 630, ease: 'Sine.easeInOut',
      onUpdate: () => {
        const k = arc.progress;
        gift.setPosition(Phaser.Math.Linear(handX, mouthX, k),
          Phaser.Math.Linear(handY, mouthY, k) - Math.sin(k * Math.PI) * 14);
      },
      onComplete: () => {
        // Mouth/peck or nod plus crumbs and a shrinking nugget visibly communicate eating.
        if (type === 'dog') animal.play('dog-bite', true);
        else if (type === 'parrot') animal.play('parrot-peck', true);
        this.tweens.add({
          targets: animal, angle: originalAngle + dx * 4,
          duration: 95, yoyo: true, repeat: 2,
        });
        for (let i = 0; i < 4; i += 1) {
          const crumb = this.add.rectangle(mouthX, mouthY, 2, 2, i % 2 ? 0xffc35c : 0xe7a13e).setDepth(61);
          this.tweens.add({ targets: crumb, x: mouthX + dx * (4 + i * 2),
            y: mouthY - 11 + i * 5, alpha: 0, duration: 320, onComplete: () => crumb.destroy() });
        }
        this.tweens.add({ targets: gift, scaleX: 0, scaleY: 0, alpha: 0,
          duration: 320, onComplete: () => { gift.destroy(); this.recruitGift = null; } });
        this.rq.sfx.pickup();
        this.time.delayedCall(620, () => {
          animal.setAngle(originalAngle).setScale(originalScaleX, originalScaleY);
          animal.play(type === 'parrot' ? 'parrot-fly' : type + '-idle', true);
          this.recruitAnimationPlaying = false;
          this.showNextDialogue();
        });
      },
    });
  }

  finishCompanionRecruitment() {
    const type = this.recruitingType;
    const animal = this.companionPickupSprite;
    if (!type || !animal || this.companionRecruited) return;
    this.companionRecruited = true;
    this.companions = unlockCompanion(this.companions, type);
    const follower = type === 'dog' ? this.dogSprite : type === 'cat' ? this.catSprite : this.parrotSprite;
    // Ground companions use feet-as-origin; flying parrot retains its centered origin for grip alignment.
    follower.setPosition(animal.x, type === 'parrot' ? animal.y - animal.displayHeight / 2 : animal.y)
      .setOrigin(0.5, type === 'parrot' ? 0.5 : 1).setFlipX(animal.flipX);
    this.syncCompanionVisibility();
    animal.destroy();
    this.companionPickupSprite = null;
    this.companionPickupTag.destroy();
    if (this.companionPickupShadow) this.companionPickupShadow.destroy();
    this.recruitingType = null;
    this.rq.sfx.checkpoint();
  }

  updateWorldInteractions() {
    const L = this.levelData;

    // Checkpoint activation
    if (!this.checkpoint.reached && Math.abs(this.player.x - L.checkpointX) < 34) {
      this.checkpoint = { x: L.checkpointX, y: L.groundY - 44, reached: true };
      this.checkpointSprite.setTexture('checkpoint_on');
      this.rq.sfx.checkpoint();
      this.spawnFloatText(L.checkpointX, L.groundY - 44, 'CHECKPOINT', '#ffd166');
    }

    // Level 1 Dad halfway lesson
    if (L.hasDadHalfway && !this.dadTalked && this.dadSprite && Math.abs(this.player.x - this.dadSprite.x) < 48) {
      this.dadTalked = true;
      this.inv = addNuggets(this.inv, 4).inv;
      this.inv = addSticks(this.inv, 3).inv;
      this.rq.sfx.pickup();
      this.enqueueDialogue([
        { speaker: 'PAPÁ', text: 'Hola, Roque. Para pelear con los monstruos, toma estos nuggets y estos palos.' },
        { speaker: 'PAPÁ', text: 'Y: Atacar  •  A: Curar con nugget' },
      ]);
    }

    // Companion recruitment: a short conversation, a visible gift, then the lesson.
    if (L.companionPickup && !this.companionRecruited && !this.recruitingType && this.companionPickupSprite) {
      const cp = L.companionPickup;
      const ground = this.getSurfaceYAt(L, cp.x);
      if (Math.abs(this.player.x - cp.x) < 42 && Math.abs(this.player.body.bottom - ground) < 48) {
        this.beginCompanionRecruitment(cp);
        if (this.recruitingType) return;
      }
    }

    // Optional food chests (generous touch radius for child-friendly play)
    this.chests.forEach((c) => {
      if (c.opened) return;
      if (Phaser.Math.Distance.Between(this.player.x, this.player.y, c.x, c.y) < 42) {
        c.opened = true;
        c.sprite.setTexture('chest_open');
        this.inv = addNuggets(this.inv, c.nuggets).inv;
        this.inv = addSticks(this.inv, c.sticks).inv;
        this.rq.sfx.chest();
        this.spawnFloatText(c.x, c.y - 18, `+${c.nuggets} NUGGETS`, '#ffd166');
      }
    });

    // Goal gate (non-boss levels)
    if (!L.isBossLevel && Math.abs(this.player.x - L.goalX) < 34) {
      this.completeLevel();
    }
  }

  updateEnemies(dt) {
    this.enemies.forEach((e) => {
      if (!e.alive) return;
      if (e.hurtMs > 0) {
        e.hurtMs -= dt;
        if (e.hurtMs <= 0) e.sprite.clearTint();
      }
      e.sprite.setVelocityX(e.dir * 52);
      e.sprite.setFlipX(e.dir < 0);
      if (e.sprite.x > e.startX + e.patrol) e.dir = -1;
      if (e.sprite.x < e.startX - e.patrol) e.dir = 1;

      if (Phaser.Math.Distance.Between(this.player.x, this.player.y, e.sprite.x, e.sprite.y) < 24) {
        this.hurtPlayer(1);
      }
    });
  }

  updateBoss(dt) {
    if (!this.bossSprite || !this.bossState || this.bossState.defeated) return;
    const arenaActive = this.player.x > 3460;
    this.hudBossGroup.setVisible(arenaActive);
    if (!arenaActive) return;
    if (this.rq.sfx.currentSlot !== 'boss') {
      this.rq.sfx.playMusic('boss');
    }

    this.bossState = tickBossState(this.bossState, dt);
    const cfg = BOSS_PHASES[this.bossState.phase];
    const dx = this.player.x - this.bossSprite.x;
    const dir = dx >= 0 ? 1 : -1;
    this.bossSprite.setFlipX(dir > 0);
    this.bossSprite.setVelocityX(dir * cfg.speed * (this.bossState.currentAction === 'charge' ? 1.4 : 0.8));

    if ((this.bossState.currentAction === 'hop' || this.bossState.currentAction === 'slam') && this.bossSprite.body.blocked.down) {
      this.bossSprite.setVelocityY(cfg.jumpVel);
      this.bossSprite.play('boss-slam', true);
    }

    if (
      (this.bossState.currentAction === 'shockwave' || this.bossState.currentAction === 'barrage') &&
      Math.random() < 0.025
    ) {
      const orb = this.bossProjectiles.create(this.bossSprite.x, this.bossSprite.y + 8, 'nugget');
      orb.setTint(0xc77dff);
      orb.setVelocityX(dir * (160 + this.bossState.phase * 30));
      this.time.delayedCall(2200, () => orb.destroy());
    }

    if (Phaser.Math.Distance.Between(this.player.x, this.player.y, this.bossSprite.x, this.bossSprite.y) < 42) {
      this.hurtPlayer(1);
    }

    const ratio = this.bossState.hp / this.bossState.maxHp;
    this.hudBossFill.width = Math.max(0, 206 * ratio);
    this.hudBossName.setText(`${cfg.name.toUpperCase()} — FASE ${this.bossState.phase}`);
  }

  updateCatClaws() {
    this.catClaws.getChildren().forEach((claw) => {
      this.enemies.forEach((e) => {
        if (!e.alive || !claw.active) return;
        if (Phaser.Math.Distance.Between(claw.x, claw.y, e.sprite.x, e.sprite.y) < 20) {
          this.damageEnemy(e, computePlayerAttackDamage(this.inv, 'cat'));
          claw.destroy();
        }
      });
      if (this.bossSprite && this.bossState && !this.bossState.defeated && claw.active) {
        if (Phaser.Math.Distance.Between(claw.x, claw.y, this.bossSprite.x, this.bossSprite.y) < 38) {
          this.hitBoss(computePlayerAttackDamage(this.inv, 'cat'));
          claw.destroy();
        }
      }
    });
  }

  completeLevel() {
    if (this.levelComplete) return;
    this.levelComplete = true;
    this.rq.sfx.victory();
    const chestsOpened = this.chests.filter((c) => c.opened).length;
    const res = recordLevelCompletion(
      this.rq.save,
      this.levelId,
      this.timer.elapsedMs,
      this.inv.assisted,
      this.levelData.companionUnlock,
      chestsOpened
    );
    this.rq.save = persistSaveData(this.rq.storage, res.save);
    this.scene.start('VictoryScene', {
      levelId: this.levelId,
      levelName: this.levelData.name,
      elapsedMs: this.timer.elapsedMs,
      assisted: this.inv.assisted,
      isNewRecord: res.isNewRecord,
      chestsOpened,
      isFinal: this.levelId === 6,
    });
  }

  updateHud() {
    // Hearts (blue diamond crystal when diamond armor is active)
    for (let i = 0; i < 3; i += 1) {
      const filled = i < this.inv.hearts;
      const tex = filled ? (this.inv.diamondActive ? 'heart_diamond' : 'heart_full') : 'heart_empty';
      this.heartIcons[i].setTexture(tex);
    }
    this.hudWeaponIcon.setTexture(this.inv.diamondActive ? 'diamond_sword' : 'stick');
    this.hudStickText.setText(this.inv.diamondActive ? '∞' : `×${String(this.inv.sticks).padStart(2, '0')}`);
    this.hudNuggetText.setText(`×${String(this.inv.nuggets).padStart(2, '0')}`);
    if (this.hudRightBox) {
      const col = this.inv.diamondActive ? 0x52efff : 0xf4c95d;
      this.hudRightBox.setStrokeStyle(2.5, col);
      this.hudTimerBox.setStrokeStyle(2.5, col);
    }

    this.hudTimerText.setText(formatTimeMMSS(this.timer.elapsedMs));
    const best = getBestRecordMs(this.rq.save, this.levelId, this.inv.assisted);
    const label = this.inv.assisted ? 'RÉC(A)' : 'RÉCORD';
    this.hudRecordText.setText(`${label} ${best !== null ? formatTimeMMSS(best) : '--:--'}`);

    if (this.hudObjText) {
      const opened = this.chests.filter((c) => c.opened).length;
      this.hudObjText.setText(`${this.levelData.subtitle} • COFRES ${opened}/3`);
    }
    const names = { dog: 'PERRO', cat: 'GATO', parrot: 'PERICO' };
    if (this.companions.selected) {
      const tag = this.companions.dogMounted ? ' (MONTADO)' : '';
      this.hudCompText.setText(`X: ${names[this.companions.selected]}${tag}`);
    } else {
      this.hudCompText.setText('');
    }
    const showStam = this.companions.unlocked.parrot && this.companions.selected === 'parrot';
    this.hudStaminaBg.setVisible(showStam);
    this.hudStaminaFill.setVisible(showStam);
    if (showStam) {
      this.hudStaminaFill.width = 54 * (this.companions.parrotStaminaMs / GAME_CONSTANTS.PARROT_FLIGHT_MAX_MS);
    }
  }
}
