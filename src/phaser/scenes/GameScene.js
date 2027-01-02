import { safeRespawn, footOffset } from '../../domain/respawn.js';
import { GAME_CONSTANTS } from '../../domain/constants.js';
import { createScoreState, awardScore, finishScore, SCORE } from '../../domain/scoring.js';
import { getEnemyRule, createEnemyAction, tickEnemyAction, effectiveDamage, requiredAbility } from '../../domain/combatV21.js';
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
    this.carry = data?.carry || null;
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
    // Preserve actual carried provisions on next-level transitions; direct selection
    // starts with a small previous-level kit. Only earlier companions are available.
    const startCompanions = ['dog','cat','parrot'].slice(0, Math.max(0,this.levelId-2));
    this.companions = createCompanionState(startCompanions);
    if (this.levelId >= 2) {
      this.inv = addSticks(this.inv, this.carry?.sticks ?? 2).inv;
      if(this.carry?.stickDurability && this.inv.sticks) this.inv.stickDurability=this.carry.stickDurability;
      this.inv = addNuggets(this.inv, this.carry?.nuggets ?? 2).inv;
    }
    this.score=createScoreState();this.pickupSerial=0;this.parrotRecentMs=0;
    this.guardSummoned=false;this.attackSource='stick';this.hintMs=0;
    this.catFetchPending=false;this.lastGateX=null;
    this.konami = createKonamiState();
    this.timer = startTimer(createTimerState());
    this.bossState = L.isBossLevel ? createBossState() : null;

    this.checkpoint = { x: L.spawn.x, y: L.spawn.y, surfaceY:L.spawn.y+21, reached: false };this.respawnGraceMs=0;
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
    L.villagers.forEach((v,idx)=>{
      this.addGroundShadow(v.x,v.y,22,5);
      const anim=v.key==='villager'?(v.sad?vAnims[idx%3]:'villager-happy'):(v.key+(v.sad?'-sad':'-happy'));
      const sp=this.add.sprite(v.x,v.y,v.key).setOrigin(.5,1).setDepth(6).setFlipX(v.flip).play(anim);
      this.villagerSprites.push({sprite:sp,sad:v.sad,key:v.key,nextAt:0});
    });
    L.baskets.forEach(b=>{
      this.addGroundShadow(b.x,b.y,22,4);
      this.add.image(b.x,b.y+5,b.full?'basket_full':'basket_empty').setOrigin(.5,1).setDepth(6).setFlipX(b.flip);
    });

    this.dadSprite = null;
    if (L.dad) {
      const sy = L.dad.y;
      this.addGroundShadow(L.dad.x, sy, 26, 6);
      this.dadSprite = this.add.sprite(L.dad.x, sy + 5, 'dad').setOrigin(0.5, 1).setDepth(8).setFlipX(true).play(L.dad.celebration ? 'dad-idle' : 'dad-sack');
    }

    const cpY = L.checkpointY;
    this.addGroundShadow(L.checkpointX, cpY, 18, 4);
    this.checkpointSprite = this.add.image(L.checkpointX, cpY + 5, 'checkpoint_off').setOrigin(0.5, 1).setDepth(5);
    const goalY = L.goalY;
    this.goalSprite = this.add.image(L.goalX, goalY + 6, 'goal_gate').setOrigin(0.5, 1).setDepth(5);

    // Interactive groups
    this.chests = [];
    L.chests.forEach((c) => {
      const topY = c.y;
      this.addGroundShadow(c.x, topY - 1, 26, 5);
      const sprite = this.add.image(c.x, topY + 3, 'chest_closed').setOrigin(0.5, 1).setDepth(6).setFlipX(c.flip);
      this.chests.push({ ...c, y: topY - 10, opened: false, sprite });
    });

    this.crates = this.physics.add.staticGroup();
    L.crates.forEach((cr) => {
      const topY = cr.y;
      this.addGroundShadow(cr.x, topY - 1, 24, 5);
      const sp = this.crates.create(cr.x, topY + 3, 'crate').setOrigin(0.5, 1).setDepth(6);
      sp.setFlipX(cr.flip);
      sp.setData('drop', cr.drop).setData('amount',cr.amount).setData('id',cr.id).setData('requires',cr.requires);
      sp.setData('broken', false);
      sp.refreshBody();
    });

    this.pickups = this.physics.add.group({ allowGravity: true });
    L.nuggets.forEach(n=>this.spawnPickup(n.x,n.y-8,'nugget',true,{id:n.id,requires:n.requires,stationary:true}));

    // Companion pickup (level 2 dog, level 3 cat, level 4 parrot)
    this.companionPickupSprite = null;
    if (L.companionPickup) {
      const cp = L.companionPickup;
      const sy = cp.y;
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
    this.swordOverlay=this.add.image(this.player.x,this.player.y,'sword_idle').setDepth(12).setVisible(false);

    // Active follower companion sprites (NanoBanana3 high-res)
    this.dogSprite = this.add.sprite(L.spawn.x - 36, L.spawn.y + 4, 'dog').setDepth(9).setVisible(false).play('dog-idle');
    this.catSprite = this.add.sprite(L.spawn.x - 66, L.spawn.y + 8, 'cat').setDepth(9).setVisible(false).play('cat-idle');
    this.parrotSprite = this.add.sprite(L.spawn.x - 24, L.spawn.y - 32, 'parrot').setDepth(9).setVisible(false).play('parrot-fly');
    this.catActionMs = 0;
    this.catActionTarget = null;
    this.parrotPeckMs = 0;
    this.parrotGripLine = this.add.graphics().setDepth(10.5).setVisible(false);
    this.syncCompanionVisibility();

    this.enemies=[];
    L.enemies.filter(e=>!e.conditional).forEach(e=>this.spawnEnemy(e));
    this.bossSprite=null;
    this.bossProjectiles=this.physics.add.group({allowGravity:false});
    this.recoveredFood=null;
    if(L.boss){
      this.bossSprite=this.physics.add.sprite(L.boss.x,L.boss.y-68,'king').setDepth(8);
      this.bossSprite.body.setSize(116,106).setOffset(14,29);
      this.bossSprite.setCollideWorldBounds(true);
      this.bossSprite.play('boss-idle');
      this.physics.add.collider(this.bossSprite,this.platforms);
    }

    // Cat ranged claw projectiles
    this.catClaws = this.physics.add.group({ allowGravity: false });

    // Colliders
    this.physics.add.collider(this.player,this.platforms,null,(pl,platform)=>this.allows(platform.getData?.('requires')),this);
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
      points:this.score.points,
      enemyLive:this.enemies.filter(e=>e.alive).length,
      bossThresholds:this.bossState?.thresholds||[],
      guardSummoned:this.guardSummoned, parrotFlying:this.companions.parrotFlying, parrotStaminaMs:Math.round(this.companions.parrotStaminaMs),parrotExhausted:Boolean(this.companions.parrotExhausted),
    });

    // Opening scene: the monsters escape with the village's food before Roque volunteers.
    // Opening narrative now belongs to StorybookScene. No duplicate intro on level 1.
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
    const types = ['ogre_green', 'ogre_purple', 'ogre_red'];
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

  getSurfaceYAt(L,x,footY=null) {
    const candidates=L.platforms.filter(p=>x>=p.x&&x<=p.x+p.w&&p.tile===0);
    if(!candidates.length)return L.groundY;
    if(footY===null)return candidates.sort((a,b)=>a.y-b.y)[0].y;
    return candidates.sort((a,b)=>Math.abs(a.y-footY)-Math.abs(b.y-footY))[0].y;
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
    for(const d of L.decorations){
      let h=d.height;
      if(d.planId==='H02')h=121;
      if(d.planId==='H06')h=111;
      const deco=this.add.image(d.x,d.y+5,d.key).setOrigin(.5,1).setDepth(2).setFlipX(d.flip);
      deco.setScale(h/deco.height);
      this.groundedDecorations.push({key:d.key,center:d.x,surfY:d.y,halfWidth:deco.displayWidth/2,sprite:deco,id:d.id});
      if(d.roof){
        const roofY=d.planId==='H02'?200:d.planId==='H06'?210:d.y+5-h+3;
        const roof=this.add.rectangle(d.x,roofY+5,deco.displayWidth*.78,10,0,0);
        this.physics.add.existing(roof,true);roof.body.checkCollision.down=false;roof.body.checkCollision.left=false;roof.body.checkCollision.right=false;
        this.platforms.add(roof);
      }
      if(d.key==='log'){
        const roof=this.add.rectangle(d.x,d.y-27,deco.displayWidth*.70,9,0,0);
        this.physics.add.existing(roof,true);roof.body.checkCollision.down=false;roof.body.checkCollision.left=false;roof.body.checkCollision.right=false;
        this.platforms.add(roof);
      }
    }
  }

  buildTerrain(L){
    const key='tiles_'+L.theme;
    for(const hz of L.hazards){
      if(hz.kind==='spikes'){
        for(let x=hz.x;x<hz.x+hz.w;x+=12){
          this.add.triangle(x+6,hz.y-6,0,12,6,0,12,12,0xc9deed,1).setStrokeStyle(1,0x334761).setDepth(3);
        }
      }else{
        const h=L.worldHeight-hz.y+80;
        if(hz.kind==='lava'){
          // Volcanic pool recessed 18 world units below the stone floor.
          // Pixel-art procedural texture: separate from gameplay, no collider or floor.
          const gr=this.add.graphics().setDepth(3);
          gr.fillStyle(0x7c140e).fillRect(hz.x,hz.y,hz.w,h);
          gr.fillStyle(0xb72b17).fillRect(hz.x,hz.y+6,hz.w,Math.min(54,h));
          const palette=[0xe74b1c,0xc73113,0x9d2110,0xf97922,0xb82c18];
          for(let y=hz.y+8;y<hz.y+h;y+=8)for(let x=hz.x+((y-hz.y)%16);x<hz.x+hz.w;x+=20){
            const hash=(Math.imul(x+19,73856093)^Math.imul(y+11,19349663))>>>0;
            const k=hash%palette.length, yy=y+(hash%3)*2, ww=Math.min(7+((hash>>>5)%4)*4,hz.x+hz.w-x);
            gr.fillStyle(palette[k],y>hz.y+52?.62:.96).fillRect(x,yy,ww,3+((hash>>>8)%2)*2);
            if(k===3)gr.fillStyle(0xffb52b,.8).fillRect(x,yy,Math.min(5,hz.x+hz.w-x),2);
          }
          // Golden, irregular molten surface with darker edge; two rows of flowing pixels.
          for(let x=hz.x;x<hz.x+hz.w;x+=8){
            const n=(x*11)%3,w=Math.min(8,hz.x+hz.w-x);
            gr.fillStyle([0xffd65a,0xff9c25,0xffbc30][n]).fillRect(x,hz.y+n*2,w,3);
            gr.fillStyle(0xf26922).fillRect(x,hz.y+5,w,3);
          }
          // Recessed vertical pit walls only along exposed outer edges where stone meets pool.
          const leftAdjacent=L.hazards.some(q=>q!==hz&&q.kind==='lava'&&q.x+q.w===hz.x);
          const rightAdjacent=L.hazards.some(q=>q!==hz&&q.kind==='lava'&&hz.x+hz.w===q.x);
          for(const side of [-1,1]){
            if(side===-1?leftAdjacent:rightAdjacent)continue;
            const xx=side===-1?hz.x:hz.x+hz.w-9;
            gr.fillStyle(0x391b25).fillRect(xx,hz.y-18,9,18);
            gr.fillStyle(0x78504b).fillRect(side===-1?xx:xx+5,hz.y-18,4,16);
            gr.fillStyle(0x25141d,.8).fillRect(xx,hz.y-4,9,4);
          }
          for(let x=hz.x+14;x<hz.x+hz.w-6;x+=43){
            const glow=this.add.rectangle(x,hz.y+3,8,3,0xffd95c,.9).setOrigin(0).setDepth(4);
            this.tweens.add({targets:glow,x:x+4,y:hz.y+7,alpha:.18,duration:800+(x%190),yoyo:true,repeat:-1});
          }
        }else{
          this.add.rectangle(hz.x,hz.y,hz.w,h,0x22619b,.95).setOrigin(0).setDepth(3);
          for(let x=hz.x;x<hz.x+hz.w;x+=28){
            const wave=this.add.rectangle(x,hz.y+3,Math.min(24,hz.x+hz.w-x),4,0x65d1ef,.95).setOrigin(0).setDepth(4);
            this.tweens.add({targets:wave,y:hz.y+7,duration:600+(x%180),yoyo:true,repeat:-1});
          }
        }
      }
    }
    for(const p of L.platforms){
      if(p.bridge){
        const art=this.add.image(p.x+p.w/2,p.y-2,'bridge').setOrigin(.5,0).setDisplaySize(p.w,26).setDepth(5);
        const river=L.hazards.find(h=>h.kind==='river');
        if(river){for(const x of [p.x+12,p.x+p.w-12])for(const [dx,col,w] of [[0,0x56321d,10],[-2,0xa56a3a,3]])this.add.rectangle(x+dx,p.y+18,w,L.worldHeight+80-(p.y+18),col,.95).setOrigin(.5,0).setDepth(4);}
      }else{
        const deck=p.tile!==0;const cols=Math.ceil(p.w/32);const rows=deck?1:Math.ceil(p.h/32);
        for(let r=0;r<rows;r++){
          for(let c=0;c<cols;c++){
            const frame=deck?p.tile:r===0?0:1;
            const w=Math.min(32,p.w-c*32),h=Math.min(32,p.h-r*32);
            const t=this.add.image(p.x+c*32,p.y+r*32,key,frame).setOrigin(0);
            if(w<32||h<32)t.setCrop(0,0,w,h);
            if(!deck&&r>=2)t.setTint(0xa4a2b8);
            t.setDepth(1);
          }
        }
      }
      const zone=this.add.rectangle(p.x+p.w/2,p.y+p.h/2,p.w,p.h,0,0);
      this.physics.add.existing(zone,true);
      zone.setData('requires',p.requires||null);zone.setData('id',p.id);
      if(p.oneWay||p.tile!==0){zone.body.checkCollision.down=false;zone.body.checkCollision.left=false;zone.body.checkCollision.right=false;}
      this.platforms.add(zone);
      if(p.requires){
        const label=p.requires==='dog'?'🐕':p.requires==='cat'?'🐈':p.requires==='parrot'?'↟':'✦';
        const t=this.add.text(p.x+p.w/2,p.y+13,label,{fontFamily:'Courier New',fontSize:9,color:'#fff8e7',stroke:'#17152a',strokeThickness:2}).setOrigin(.5).setDepth(5);
      }
    }
    for(const o of L.obstructions||[]){
      const block=this.add.rectangle(o.x+o.w/2,o.y+o.h/2,o.w,o.h,0,0);
      this.physics.add.existing(block,true);block.setData('id',o.id);this.platforms.add(block);
      for(let y=o.y;y<o.y+o.h;y+=32)for(let x=o.x;x<o.x+o.w;x+=32){
        const t=this.add.image(x,y,key,1).setOrigin(0).setDepth(4).setTint(0x9f91a6);
        t.setCrop(0,0,Math.min(32,o.x+o.w-x),Math.min(32,o.y+o.h-y));
      }
      this.add.rectangle(o.x,o.y+o.h-4,o.w,4,0x65465a).setOrigin(0).setDepth(5);
    }
    this.lavaBalls=(L.lavaBalls||[]).map(spec=>{
      const glow=this.add.circle(spec.x,spec.y-3,8,0xffc24a).setDepth(6).setVisible(false);
      const ball=this.add.circle(spec.x,spec.y-5,10,0xe84419).setStrokeStyle(2,0xffab43).setDepth(8).setVisible(false);
      const core=this.add.circle(spec.x-2,spec.y-8,4,0xffe36e).setDepth(9).setVisible(false);
      const warn=this.add.text(spec.x,spec.y-27,'!',{fontFamily:'Courier New',fontSize:'16px',fontStyle:'bold',color:'#ffd166',stroke:'#321420',strokeThickness:2}).setOrigin(.5).setDepth(10).setVisible(false);
      return {...spec,glow,ball,core,warn,cycle:-1,hit:false};
    });
  }

  updateLavaBalls(){
    const t=this.timer.elapsedMs,p=this.player;
    for(const f of this.lavaBalls||[]){
      const k=Math.floor((t+f.offset)/f.period),phase=(t+f.offset)%f.period;
      if(k!==f.cycle){f.cycle=k;f.hit=false;}
      const warning=phase<850,active=phase>=850&&phase<2000;
      f.warn.setVisible(warning).setAlpha(.65+.35*Math.sin(phase*.02));
      f.glow.setVisible(warning);f.ball.setVisible(active);f.core.setVisible(active);
      if(active){const y=f.y-5-110*Math.sin(Math.PI*(phase-850)/1150);f.ball.setPosition(f.x,y);f.core.setPosition(f.x-2,y-3);
        if(!f.hit&&Phaser.Geom.Intersects.CircleToRectangle(new Phaser.Geom.Circle(f.x,y,10),new Phaser.Geom.Rectangle(p.body.x,p.body.y,p.body.width,p.body.height))){f.hit=true;this.hurtPlayer(1);}
      }
    }
  }

  spawnPickup(x,y,kind,countTowardCap=true,opts={}){
    if(kind==='nugget'&&countTowardCap){
      const limit=this.levelData.companionPickup&&!this.companionRecruited?19:20;
      if(this.inv.levelNuggetsSpawned>=limit)return null;
      const {inv,spawned}=recordLevelNuggetSpawn(this.inv,1);if(!spawned)return null;this.inv=inv;
    }
    const sp=this.pickups.create(x,y,kind==='nugget'?'nugget':'stick').setDepth(7);
    sp.setData('kind',kind).setData('id',opts.id||('drop-'+(++this.pickupSerial))).setData('requires',opts.requires||null);
    sp.setBounce(.2);
    if(opts.stationary){sp.body.allowGravity=false;sp.setVelocity(0,0);}
    else{sp.setVelocityY(-115);sp.body.setCollideWorldBounds(true);}
    return sp;
  }

  collectPickup(item,via='player'){
    if(!item||!item.active||!this.allows(item.getData('requires'),via))return;
    const kind=item.getData('kind'),id=item.getData('id');
    if(kind==='nugget'){
      if(this.inv.nuggets>=GAME_CONSTANTS.MAX_NUGGETS_INVENTORY)return;
      this.inv=addNuggets(this.inv,1).inv;this.award(id,SCORE.nugget);
      this.spawnFloatText(item.x,item.y-10,'+1 NUGGET','#ffd166');
    }else{
      if(this.inv.sticks>=GAME_CONSTANTS.MAX_STICKS)return;
      this.inv=addSticks(this.inv,1).inv;this.spawnFloatText(item.x,item.y-10,'+1 PALO','#c98a5b');
    }
    this.rq.sfx.pickup();item.destroy();
  }

  allows(req,via='player'){
    return requiredAbility(req,{...this.companions,parrotRecent:this.parrotRecentMs>0&&this.companions.selected==='parrot'},via);
  }

  award(id,amount){if(awardScore(this.score,id,amount))return amount;return 0;}

  grantNuggets(amount,x,y,id){
    const limit=this.levelData.companionPickup&&!this.companionRecruited?19:20;
    const r=recordLevelNuggetSpawn(this.inv,Math.min(amount,Math.max(0,limit-this.inv.levelNuggetsSpawned)));this.inv=r.inv;
    const add=addNuggets(this.inv,r.spawned);this.inv=add.inv;
    for(let i=0;i<add.added;i++)this.award(id+':n'+i,SCORE.nugget);
    for(let i=add.added;i<r.spawned;i++)this.spawnPickup(x+(i-add.added)*10,y-14,'nugget',false,{id:id+':n'+i});
    return r.spawned;
  }

  openChest(c,via='player'){
    if(c.opened||!this.allows(c.requires,via))return false;
    c.opened=true;c.sprite.setTexture('chest_open');this.award(c.id,SCORE.chest);
    const n=this.grantNuggets(c.nuggets,c.x,c.y,c.id);
    // The first village basket is deliberately non-combat before Dad.
    if(!(this.levelId===1&&c.planId==='C01'))this.inv=addSticks(this.inv,c.sticks).inv;
    this.rq.sfx.chest();this.spawnFloatText(c.x,c.y-18,n?('+'+n+' NUGGETS'):'¡COMIDA RESCATADA!','#ffd166');
    return true;
  }

  breakCrate(cr,via='player'){
    if(cr.getData('broken')||!this.allows(cr.getData('requires'),via))return false;
    cr.setData('broken',true);cr.setTexture('crate_broken');cr.disableBody(true,false);
    const id=cr.getData('id');this.award(id,SCORE.crate);this.rq.sfx.hit();
    const n=cr.getData('amount')||1;
    for(let i=0;i<n;i++)this.spawnPickup(cr.x+(i-(n-1)/2)*13,cr.y-12,cr.getData('drop'),true,{id:id+':drop'+i});
    this.effect('fx_crate',cr.x,cr.y-15,380);
    return true;
  }

  effect(key,x,y,ms=160,flip=false){
    const q=this.add.image(x,y,key).setDepth(40).setFlipX(flip);
    this.tweens.add({targets:q,alpha:0,duration:ms,onComplete:()=>q.destroy()});
    return q;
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
    this.hudScoreText=this.add.text(310,36,'PTS 000000',{fontFamily:'Courier New',fontSize:'9px',fontStyle:'bold',color:'#ffd166',stroke:'#17152a',strokeThickness:2});
    this.hud.add([objBg,this.hudObjText,this.hudCompText,this.hudStaminaBg,this.hudStaminaFill,this.hudScoreText]);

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
    const bg = this.add.rectangle(240, 0, 410, 64, 0x1b142d, 0.97).setStrokeStyle(2, 0xf4c95d);
    this.dlgSpeaker = this.add.text(45, -28, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#ffd166',
    });
    this.dlgText = this.add.text(45, -15, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: '#fff8e7',
      wordWrap: { width: 350 },
      lineSpacing: 1,
    });
    const prompt = this.add.text(436, 25, 'A ▶', {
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
      this.rq.platform?.applyUpdateAndReload?.('21');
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
    this.dialogueBox.y = screenY < 120 ? 236 : (this.bossState ? 91 : 72);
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
    this.respawnGraceMs=Math.max(0,this.respawnGraceMs-dt);this.parrotRecentMs=Math.max(0,this.parrotRecentMs-dt);this.hintMs=Math.max(0,this.hintMs-dt);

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
        this.syncCompanionVisibility();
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
    const wasFlying=this.companions.parrotFlying;
    this.companions = updateCompanionTimers(this.companions, dt, holdingParrotFly, onGround);
    if (this.companions.parrotFlying) {
      this.parrotRecentMs=1100;
      // Strong enough for the approved exclusive flight ledges in a shorter burst.
      this.player.setVelocityY(Math.max(this.player.body.velocity.y - 55, -180));
    } else if(wasFlying && this.companions.parrotExhausted){
      // Release the player immediately; gravity acts on a non-upward velocity.
      this.player.setVelocityY(Math.max(0,this.player.body.velocity.y));
      this.parrotGripLine?.setVisible(false);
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
    if (input.pressed('y') && !intent.sprinting && !this.companions.parrotFlying && this.attackCooldownMs <= 0) {
      this.performAttack(this.companions.dogMounted ? 'dog' : 'stick');
    }

    // Update sprite visuals & animations
    this.updatePlayerAnimation(onGround, intent.moveX !== 0);
    this.updateParallax();
    this.updateFollowers(dt);
    this.updateWorldInteractions();
    this.updateHazards();
    this.updateLavaBalls();
    this.updateEnemies(dt);
    this.updateBoss(dt);
    this.updateCatClaws();

    // Fall into pit -> respawn from checkpoint (timer keeps running!)
    if (this.respawnGraceMs<=0 && this.player.y > this.levelData.worldHeight + 48) {
      this.handleDeath();
    }

    this.updateHud();
  }

  handleCompanionAction(){
    const sel=this.companions.selected;if(!sel)return;
    if(sel==='dog'){
      this.companions=toggleDogMount(this.companions);this.syncCompanionVisibility();this.rq.sfx.dogBark();
      this.spawnFloatText(this.player.x,this.player.y-24,this.companions.dogMounted?'¡A CABALLO!':'PIE A TIERRA','#ffe082');return;
    }
    if(sel!=='cat'||this.companions.catCooldownMs>0)return;
    this.companions.catCooldownMs=450;this.rq.sfx.catMeow();
    const near=(x,y,r=245)=>Math.abs(x-this.player.x)<150&&Phaser.Math.Distance.Between(this.player.x,this.player.y,x,y)<r;
    const fetches=[];
    this.pickups.getChildren().forEach(item=>{
      if(item.active&&this.allows(item.getData('requires'),'cat')&&near(item.x,item.y,item.getData('requires')?245:165))fetches.push({x:item.x,y:item.y,fn:()=>this.collectPickup(item,'cat')});
    });
    this.chests.forEach(c=>{if(!c.opened&&c.requires?.includes('cat')&&near(c.x,c.y))fetches.push({x:c.x,y:c.y,fn:()=>this.openChest(c,'cat')});});
    this.crates.getChildren().forEach(cr=>{if(!cr.getData('broken')&&cr.getData('requires')?.includes('cat')&&near(cr.x,cr.y))fetches.push({x:cr.x,y:cr.y,fn:()=>this.breakCrate(cr,'cat')});});
    const bat=this.enemies.find(e=>e.alive&&e.family==='alasombra'&&near(e.sprite.x,e.sprite.y,150));
    if(fetches.length){
      const target=fetches[0];this.catActionMs=580;this.catActionTarget={x:target.x,y:target.y,mode:'fetch'};
      this.catSprite.setFlipX(target.x<this.catSprite.x);
      this.time.delayedCall(260,()=>{fetches.forEach(f=>f.fn());});
    }else if(bat){
      this.catActionMs=420;this.catActionTarget={x:bat.sprite.x,y:bat.sprite.y,mode:'scratch'};
      this.time.delayedCall(160,()=>{if(bat.alive)this.damageEnemy(bat,computePlayerAttackDamage(this.inv,'cat'),'cat');});
    }else{
      this.catActionMs=360;this.catActionTarget={x:this.player.x+this.facing*30,y:this.player.y+12,mode:'scratch'};
    }
    this.catSprite.play('cat-scratch',true);
    const claw=this.catClaws.create(this.player.x+this.facing*22,this.player.y-4,'fx_slash');
    claw.setTint(0xffb703).setDisplaySize(14,8).setVelocityX(this.facing*290);
    this.time.delayedCall(650,()=>{if(claw.active)claw.destroy();});
  }

  performAttack(source='stick'){
    if(source==='parrot')return false;
    let dmg=computePlayerAttackDamage(this.inv,source);
    if(source==='stick'){
      const res=useStickHit(this.inv);
      if(!res.used){this.attackCooldownMs=260;this.spawnFloatText(this.player.x,this.player.y-26,'SIN PALOS','#ffd166');return false;}
      this.inv=res.inv;dmg=res.damage;if(res.brokeStick)this.spawnFloatText(this.player.x,this.player.y-26,'PALO ROTO','#ff9f1c');
    }
    this.attackSource=source;this.attackCooldownMs=260;this.attackAnimMs=190;this.rq.sfx.attack();
    const reach=source==='dog'?43:this.inv.diamondActive?46:36;
    const hitX=this.player.x+this.facing*reach*.65,hitY=this.player.y;
    const hitBox=new Phaser.Geom.Rectangle(hitX-24,hitY-24,48,48);
    const intersects=body=>body&&Phaser.Geom.Intersects.RectangleToRectangle(hitBox,new Phaser.Geom.Rectangle(body.x,body.y,body.width,body.height));
    this.effect(this.inv.diamondActive?'fx_diamond':'fx_slash',hitX,hitY,170,this.facing<0);
    this.crates.getChildren().forEach(cr=>{if(intersects(cr.body)||Phaser.Geom.Rectangle.Contains(hitBox,cr.x,cr.y-12))this.breakCrate(cr);});
    this.enemies.forEach(e=>{if(e.alive&&intersects(e.sprite.body))this.damageEnemy(e,dmg,source);});
    if(this.bossSprite&&this.bossState&&!this.bossState.defeated&&intersects(this.bossSprite.body))this.hitBoss(dmg,source);
    return true;
  }

  damageEnemy(e,dmg,source='stick'){
    if(!e.alive||e.hurtMs>0)return;
    dmg=effectiveDamage(dmg,e.family,source);e.hp-=dmg;e.hurtMs=230;e.sprite.setTint(0xffffff);
    this.rq.sfx.hit();this.spawnFloatText(e.sprite.x,e.sprite.y-18,'-'+dmg,'#ffd166');this.effect('fx_hurt',e.sprite.x,e.sprite.y,180);
    if(e.hp<=0){
      e.alive=false;this.award(e.id,e.points);this.rq.sfx.enemyDefeat();
      if(e.sprite.body)e.sprite.body.enable=false;
      e.sprite.setVelocity(0,0);e.sprite.play(e.type+'-defeat',true);
      for(let i=0;i<e.nuggets;i++)this.spawnPickup(e.sprite.x+i*12,e.sprite.y-12,'nugget',true,{id:e.id+':n'+i});
      if(!e.nuggets)this.spawnPickup(e.sprite.x,e.sprite.y-8,'stick',true,{id:e.id+':stick'});
      this.spawnFloatText(e.sprite.x,e.sprite.y-30,'+'+e.points+' PTS','#90f1ff');
      this.time.delayedCall(390,()=>{if(e.sprite.active)e.sprite.destroy();});
    }else{e.sprite.play(e.type+'-hurt',true);e.sprite.setVelocityX(0);}
  }

  hitBoss(dmg,source='stick'){
    if(!this.bossState||this.bossState.defeated)return;
    // Open recovery windows let four ordinary sticks beat all 36 HP; no secret needed.
    if(source==='stick'&&!this.inv.diamondActive&&this.bossState.currentAction==='recover')dmg*=2;
    const res=damageBoss(this.bossState,dmg);this.bossState=res.boss;if(!res.hit)return;
    this.rq.sfx.hit();this.bossSprite.play('boss-hurt',true);
    this.spawnFloatText(this.bossSprite.x,this.bossSprite.y-42,'-'+dmg,'#ffd166');
    this.bossState.newThresholds.forEach(t=>{
      for(let i=0;i<3;i++)this.spawnPickup(4190+i*50,this.levelData.goalY-28,'nugget',true,{id:'boss-'+t+'-'+i,stationary:true});
      this.spawnFloatText(this.bossSprite.x,this.bossSprite.y-60,'¡3 NUGGETS!','#ffd166');
    });
    if(this.bossState.phaseChanged){this.spawnFloatText(this.bossSprite.x,this.bossSprite.y-58,'¡FASE '+this.bossState.phase+'!','#ff8fa3');this.cameras.main.shake(220,.01);}
    if(this.bossState.phase>=2&&!this.guardSummoned){
      this.guardSummoned=true;const guard=this.levelData.enemies.find(e=>e.conditional);
      if(guard){this.spawnFloatText(guard.x,guard.y-70,'¡GUARDIA!','#ffd166');this.time.delayedCall(850,()=>{if(!this.bossState.defeated)this.spawnEnemy(guard);});}
    }
    if(this.bossState.defeated){
      this.award('boss',1000);this.rq.sfx.victory();this.bossProjectiles.clear(true,true);
      this.bossSprite.body.enable=false;this.bossSprite.setVelocity(0,0).play('boss-defeat',true);
      this.enemies.filter(e=>e.conditional&&e.alive).forEach(e=>{e.alive=false;e.sprite.destroy();});
      const food=this.levelData.recoveredFood;
      if(food)this.recoveredFood=this.add.image(food.x,food.y,'basket_full').setOrigin(.5,1).setDepth(6);
      this.enqueueDialogue([{speaker:'PAPÁ',text:'¡Lo lograste, Roque! ¡Recuperamos toda la comida!'}]);
      // Finish at the actual marked gate, after collecting the banquet.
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
    if(this.respawnGraceMs>0)return;
    this.deathCount += 1;
    this.inv = resetAfterDeath(this.inv);this.konami={...this.konami,lockedOut:true};
    const mounted=Boolean(this.companions.dogMounted);
    this.companions={...this.companions,parrotFlying:false,parrotExhausted:false,parrotStaminaMs:GAME_CONSTANTS.PARROT_FLIGHT_MAX_MS};this.parrotRecentMs=0;
    // Update the actual texture/body before positioning. Bottom must be above support,
    // not below ground even when the taller mount sprite is currently selected.
    this._lastMountedState=null;this.syncPlayerMountBody();
    const dest=safeRespawn(this.levelData,this.checkpoint,mounted);
    this.player.setPosition(dest.x,dest.y);this.player.body.reset(dest.x,dest.y);this.player.setVelocity(0,0);
    this.player.body.prev.copy(this.player.body.position);
    this.coyoteMs=0;this.jumpBufferMs=0;this.respawnGraceMs=350;
    this.invulnMs = 1500;
    this.cameras.main.centerOn(dest.x,dest.y);
    this.spawnFloatText(this.player.x, this.player.y - 24, 'DESDE CHECKPOINT', '#ffd166');
  }

  updatePlayerAnimation(onGround, moving) {
    this.syncPlayerMountBody();
    const mounted = Boolean(this.companions.dogMounted);
    if (this.playerShadow) {
      const sy = this.getSurfaceYAt(this.levelData, this.player.x,this.player.body.bottom);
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
    if(this.swordOverlay){
      this.swordOverlay.setVisible(this.inv.diamondActive&&this.attackAnimMs>0&&this.attackSource==='stick');
      if(this.swordOverlay.visible)this.swordOverlay.setTexture(mounted?'sword_mount':onGround?'sword_attack':'sword_jump').setFlipX(this.facing<0).setPosition(this.player.x+this.facing*20,this.player.y-3);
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
      const dsy = this.getSurfaceYAt(this.levelData,this.dogSprite.x,this.player.body.bottom);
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
        const csy = this.getSurfaceYAt(this.levelData,this.catSprite.x,this.player.body.bottom);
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
      parrot: 'Mantén X: vuela por poco tiempo. Suelta X y aterriza para recargar.',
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

  updateWorldInteractions(){
    const L=this.levelData;
    if(!this.checkpoint.reached&&Math.abs(this.player.x-L.checkpointX)<34&&Math.abs(this.player.body.bottom-L.checkpointY)<55&&(!L.companionPickup||this.companionRecruited)&&(!L.hasDadHalfway||this.dadTalked)){
      this.checkpoint={x:L.checkpointX,y:L.checkpointY-21,surfaceY:L.checkpointY,reached:true};this.checkpointSprite.setTexture('checkpoint_on');
      this.rq.sfx.checkpoint();this.spawnFloatText(L.checkpointX,L.checkpointY-44,'CHECKPOINT','#ffd166');
    }
    if(L.hasDadHalfway&&!this.dadTalked&&this.dadSprite&&Math.abs(this.player.x-this.dadSprite.x)<48){
      this.dadTalked=true;this.grantNuggets(L.dad.nuggets,L.dad.x,L.dad.y,'dad');this.inv=addSticks(this.inv,L.dad.sticks).inv;this.rq.sfx.pickup();
      this.dadSprite.setFlipX(this.player.x<this.dadSprite.x).play('dad-sack',true);
      this.enqueueDialogue([{speaker:'PAPÁ',text:'Roque, guardé estos nuggets para que te den fuerza en tu camino. Además, toma estos palos para que te ayuden a pelear contra los monstruos.'},{speaker:'PAPÁ',text:'Y: Atacar  •  A: Curar con nugget'}]);return;
    }
    if(L.companionPickup&&!this.companionRecruited&&!this.recruitingType&&this.companionPickupSprite){
      const cp=L.companionPickup;
      if(Math.abs(this.player.x-cp.x)<42&&Math.abs(this.player.body.bottom-cp.y)<58){this.beginCompanionRecruitment(cp);if(this.recruitingType)return;}
    }
    this.villagerSprites.forEach((v,i)=>{
      if(Math.abs(v.sprite.x-this.player.x)<45&&this.time.now>v.nextAt){
        v.nextAt=this.time.now+2600;const msg=v.sad?['¡La comida!','¡Ayuda!','T_T'][i%3]:'¡Ánimo, Roque!';
        this.spawnFloatText(v.sprite.x,v.sprite.y-v.sprite.height-6,msg,'#fff8e7');
        if(v.key!=='villager')v.sprite.play(v.key+(v.sad?'-talk':'-happy'),true);
        this.time.delayedCall(700,()=>{if(v.sprite.active&&v.key!=='villager')v.sprite.play(v.key+(v.sad?'-sad':'-happy'),true);});
      }
    });
    this.chests.forEach(c=>{
      if(!c.opened&&Phaser.Math.Distance.Between(this.player.x,this.player.y,c.x,c.y)<42)this.openChest(c);
    });
    if(Math.abs(this.player.x-L.goalX)<34&&Math.abs(this.player.body.bottom-L.goalY)<75){
      if(L.hasDadHalfway&&!this.dadTalked){if(this.hintMs<=0){this.spawnFloatText(this.player.x,this.player.y-36,'¡BUSCA A PAPÁ!','#ffd166');this.hintMs=2200;}return;}
      if(L.companionPickup&&!this.companionRecruited){if(this.hintMs<=0){this.spawnFloatText(this.player.x,this.player.y-36,'¡BUSCA A TU AMIGO!','#ffd166');this.hintMs=2200;}return;}
      if(!L.isBossLevel||this.bossState?.defeated)this.completeLevel();
    }
  }

  updateHazards(){
    if(this.respawnGraceMs>0)return;
    const L=this.levelData,p=this.player;
    for(const h of L.hazards){
      if(p.x<h.x||p.x>h.x+h.w)continue;
      if(h.kind==='spikes'){if(p.body.bottom>=h.y-10&&p.body.bottom<h.y+14&&p.body.velocity.y>=0)this.hurtPlayer(1);}
      else if(p.body.bottom>h.y+5&&p.y>=h.y-10){this.handleDeath();return;}
    }
    const g=L.specialCrossing;
    if(g&&p.x>g.x+10&&p.x<g.x+g.w-10&&!this.allows(g.requires)){
      // Approved final gap has no lower net and requires mount or flight.
      if(this.hintMs<=0){this.spawnFloatText(p.x,p.y-30,'¡PERRO O PERICO!','#ffd166');this.hintMs=1700;}
      p.setVelocityX(0);p.setVelocityY(Math.max(120,p.body.velocity.y));
    }
  }

  spawnEnemy(e){
    const fly=e.family==='alasombra';const large=e.family==='iron';
    const sp=this.physics.add.sprite(e.x,e.y-(fly?0:large?24:e.family==='crocon'?20:e.family==='rojil'?18:22),e.type).setDepth(8);
    const dims={crocon:[34,25],alasombra:[28,22],rojil:[30,23],iron:[26,39]};
    const [w,h]=dims[e.family]||[24,34];
    sp.body.setSize(w,h).setOffset((sp.width-w)/2,sp.height-h-1);
    sp.setCollideWorldBounds(true);sp.body.allowGravity=!fly;
    sp.play(e.type+'-walk');
    if(!fly)this.physics.add.collider(sp,this.platforms);
    this.enemies.push({...e,sprite:sp,startX:e.x,startY:sp.y,dir:e.flip?-1:1,maxHp:e.hp,alive:true,hurtMs:0,action:createEnemyAction()});
    return sp;
  }

  updateEnemies(dt){
    this.enemies.forEach(e=>{
      if(!e.alive)return;
      if(e.hurtMs>0){e.hurtMs-=dt;if(e.hurtMs<=0){e.sprite.clearTint();e.action={phase:'recover',remaining:300,changed:true,hit:true};}else return;}
      const sp=e.sprite,rule=getEnemyRule(e),fly=e.family==='alasombra';
      const dx=this.player.x-sp.x,dy=this.player.y-sp.y;
      const near=Math.abs(dx)<rule.range&&Math.abs(dy)<(fly?133:65);
      e.action=tickEnemyAction(e.action,rule,dt,near);const a=e.action;
      const guardBlock=e.conditional&&this.bossState?.currentAction==='strike';
      if(a.phase==='patrol'){
        if(sp.x>= (e.patrolMax??e.startX+e.patrol))e.dir=-1;
        if(sp.x<= (e.patrolMin??e.startX-e.patrol))e.dir=1;
        sp.setVelocityX(rule.speed*e.dir);
        if(fly)sp.setVelocityY((e.startY+Math.sin(this.time.now*.004)*9-sp.y)*6);
        sp.play(e.type+'-walk',true);
      }else if(a.phase==='warn'){
        e.dir=dx>=0?1:-1;sp.setVelocity(0,fly?(e.startY-sp.y)*5:sp.body.velocity.y);
        sp.play(e.type+'-warn',true);if(a.changed)this.effect('fx_warn',sp.x,sp.y-sp.height/2,rule.warn);
      }else if(a.phase==='attack'){
        let speed=rule.speed*(e.family==='bravon'||e.family==='rojil'?2.0:1.1);
        if(e.family==='salton'&&a.changed&&sp.body.blocked.down)sp.setVelocityY(-240);
        if(fly){sp.setVelocityX(Phaser.Math.Clamp(dx*3,-140,140));sp.setVelocityY(Phaser.Math.Clamp(dy*4,-125,145));}
        else sp.setVelocityX(e.dir*speed);
        sp.play(e.type+'-attack',true);
        if(!a.hit&&!guardBlock&&Math.abs(dx)<(e.family==='rojil'?34:28)&&Math.abs(dy)<34){a.hit=true;this.hurtPlayer(1);}
      }else{
        sp.setVelocityX(0);if(fly)sp.setVelocityY((e.startY-sp.y)*6);
        sp.play(e.type+'-recover',true);
      }
      // Patrol bounds derived from the approved support; never run off a ledge.
      if(!fly&&e.patrolMin!==undefined&&e.patrolMax!==undefined){
        if(sp.x<e.patrolMin){sp.x=e.patrolMin;sp.setVelocityX(0);}
        if(sp.x>e.patrolMax){sp.x=e.patrolMax;sp.setVelocityX(0);}
      }else if(fly){sp.x=Phaser.Math.Clamp(sp.x,e.startX-90,e.startX+90);}
      sp.setFlipX(e.dir<0);
    });
  }

  updateBoss(dt){
    if(!this.bossSprite||!this.bossState||this.bossState.defeated)return;
    const arenaActive=this.player.x>=3790;this.hudBossGroup.setVisible(arenaActive);
    if(!arenaActive){this.bossSprite.setVelocityX(0);return;}
    if(this.rq.sfx.currentSlot!=='boss')this.rq.sfx.playMusic('boss');
    this.bossState=tickBossState(this.bossState,dt);const b=this.bossState,cfg=BOSS_PHASES[b.phase],sp=this.bossSprite;
    const dx=this.player.x-sp.x,dir=dx>=0?1:-1;
    sp.setFlipX(dir>0);
    const guardAttacking=this.enemies.some(e=>e.conditional&&e.alive&&e.action.phase==='attack');
    if(b.currentAction==='warn'){sp.setVelocityX(0);sp.play('boss-warn',true);if(b.actionChanged)this.effect('fx_warn',sp.x,sp.y-80,cfg.warn);}
    else if(b.currentAction==='strike'){
      if(b.attackKind==='charge'){sp.setVelocityX(guardAttacking?0:dir*cfg.speed*1.5);sp.play('boss-charge',true);}
      else if(b.attackKind==='slam'){
        sp.setVelocityX(0);if(b.actionChanged&&sp.body.blocked.down)sp.setVelocityY(cfg.jumpVel);sp.play('boss-slam',true);
      }else{
        sp.setVelocityX(0);sp.play('boss-wave',true);
        if(b.actionChanged&&!guardAttacking){for(const side of [-1,1]){
          const orb=this.bossProjectiles.create(sp.x,sp.y+32,'fx_wave').setDepth(9).setDisplaySize(45,18);
          orb.setVelocityX(side*(130+b.phase*20));this.time.delayedCall(1700,()=>{if(orb.active)orb.destroy();});
        }}
      }
      if(!guardAttacking&&Math.abs(dx)<46&&Math.abs(this.player.y-sp.y)<100)this.hurtPlayer(1);
    }else if(b.currentAction==='recover'){sp.setVelocityX(0);sp.play('boss-recover',true);}
    else{sp.setVelocityX(Math.abs(dx)>65?dir*cfg.speed*.45:0);sp.play('boss-idle',true);}
    sp.x=Phaser.Math.Clamp(sp.x,3850,4700);
    this.hudBossFill.width=Math.max(0,206*b.hp/b.maxHp);
    this.hudBossName.setText(cfg.name.toUpperCase()+' — FASE '+b.phase+' • '+b.hp+'/36');
  }

  updateCatClaws() {
    this.catClaws.getChildren().forEach((claw) => {
      this.enemies.forEach((e) => {
        if (!e.alive || !claw.active) return;
        if (Phaser.Math.Distance.Between(claw.x, claw.y, e.sprite.x, e.sprite.y) < 20) {
          this.damageEnemy(e, computePlayerAttackDamage(this.inv, 'cat'),'cat');
          claw.destroy();
        }
      });
      if (this.bossSprite && this.bossState && !this.bossState.defeated && claw.active) {
        if (Phaser.Math.Distance.Between(claw.x, claw.y, this.bossSprite.x, this.bossSprite.y) < 38) {
          this.hitBoss(computePlayerAttackDamage(this.inv, 'cat'),'cat');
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
    const points=finishScore(this.score,this.levelId,this.timer.elapsedMs);
    const res = recordLevelCompletion(
      this.rq.save,
      this.levelId,
      this.timer.elapsedMs,
      this.inv.assisted,
      this.levelData.companionUnlock,
      chestsOpened, points
    );
    this.rq.save = persistSaveData(this.rq.storage, res.save);
    const result = {
      levelId: this.levelId,
      levelName: this.levelData.name,
      elapsedMs: this.timer.elapsedMs,
      assisted: this.inv.assisted,
      isNewRecord: res.isNewRecord,
      chestsOpened, points, isNewScore:res.isNewScore, carry:{nuggets:this.inv.nuggets,sticks:this.inv.sticks,stickDurability:this.inv.stickDurability},
      isFinal: this.levelId === 6,
    };
    if(this.levelId===6)this.scene.start('StorybookScene',{kind:'end',nextData:result});else this.scene.start('VictoryScene',result);
  }

  updateHud() {
    if(this.hudScoreText)this.hudScoreText.setText('PTS '+String(this.score.points).padStart(6,'0'));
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
