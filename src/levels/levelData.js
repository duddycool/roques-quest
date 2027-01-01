import { LEVEL_METADATA } from '../domain/constants.js';

/**
 * Hand-crafted distinct level designs (6 unique playable identities, kid-friendly for age 6):
 *  - L1 Pueblo:   Safe village hops, empty baskets, Dad at midpoint -> immediate crate/stick/heal practice.
 *  - L2 Bosque:   Sprint lanes, optional long-jump islands & safe lower path -> Dog bite practice right after recruit.
 *  - L3 Montañas: Vertical stepped cliff stairs & high perches -> Cat magnet/ranged scratch practice right after recruit.
 *  - L4 Copas:    Branch-to-branch canopy hops with visible resting ledges & safe lower branch -> Parrot short flight arc.
 *  - L5 Cueva:    3 distinct puzzle/skill rooms alternating Dog -> Cat -> Parrot with crystal rewards.
 *  - L6 Castillo: Royal drawbridge & gallery approach -> checkpoint -> readable 3-phase King Monster boss (beatable without secret!).
 *
 * Strict invariants: <= 3 enemy types, exactly 3 optional chests, <= 20 spawnable nuggets, safe coyote/buffer jumps, no softlocks.
 */

function plat(x, y, w, h = 20, tile = 2) {
  return { x, y, w, h, tile };
}

function ground(x, y, w, worldH = 460) {
  return { x, y, w, h: Math.max(96, worldH - y + 40), tile: 0 };
}

function buildLevel1() {
  const gy = 340;
  return {
    ...LEVEL_METADATA[0],
    groundY: gy,
    spawn: { x: 90, y: gy - 48 },
    // First half (0..3300): strictly safe run/jump village exploration, sad villagers & empty baskets.
    // Second half (3300..6620): Dad gives nuggets & sticks; immediate crate + green oni practice + village exit.
    platforms: [
      ground(0, gy, 1180, 440),
      plat(320, gy - 58, 128, 20, 3), // gentle porch step
      plat(520, gy - 96, 160, 20, 2), // roof terrace
      plat(800, gy - 62, 192, 20, 3), // wooden bridge
      // Small playful hop over shallow village brook (gap 64px — super safe)
      ground(1244, gy - 12, 960, 440),
      plat(1420, gy - 72, 160, 20, 2),
      plat(1660, gy - 124, 160, 20, 2), // optional chest 1 roof
      // Flat scenic square leading to Papá & checkpoint
      ground(2268, gy, 1320, 440),
      plat(2560, gy - 66, 224, 20, 3),
      plat(2880, gy - 116, 192, 20, 2), // optional chest 2 overlook
      // Post-Dad practice zone: safe crate row + friendly green onis + clear stairs to chest 3!
      ground(3640, gy, 1280, 440),
      plat(3960, gy - 62, 192, 20, 3),
      plat(4200, gy - 62, 128, 20, 3), // easy stepping ledge for chest 3!
      plat(4340, gy - 112, 192, 20, 2), // optional chest 3 high deck (50px step!)
      // Village outskirts gentle climb to Torii goal
      ground(4980, gy - 18, 860, 440),
      plat(5220, gy - 82, 192, 20, 3),
      ground(5900, gy, 900, 440),
    ],
    gaps: [],
    villagers: [
      { x: 240, y: gy - 18, sad: true },
      { x: 1520, y: gy - 30, sad: true },
      { x: 3120, y: gy - 18, sad: true },
    ],
    baskets: [
      { x: 195, y: gy - 12, full: false },
      { x: 285, y: gy - 12, full: false },
      { x: 3060, y: gy - 12, full: false },
      { x: 3175, y: gy - 12, full: false },
    ],
    dad: { x: 3400, y: gy - 24 },
    companionPickup: null,
    chests: [
      { id: 'c1-1', x: 1740, y: gy - 138, nuggets: 2, sticks: 1 },
      { id: 'c1-2', x: 2976, y: gy - 130, nuggets: 2, sticks: 1 },
      { id: 'c1-3', x: 4436, y: gy - 130, nuggets: 2, sticks: 2 },
    ],
    crates: [
      // Immediate post-Dad crate practice!
      { x: 3740, y: gy - 13, drop: 'stick' },
      { x: 3784, y: gy - 13, drop: 'nugget' },
      { x: 3828, y: gy - 13, drop: 'nugget' },
      { x: 4680, y: gy - 13, drop: 'stick' },
      { x: 5460, y: gy - 31, drop: 'nugget' },
      { x: 6180, y: gy - 13, drop: 'stick' },
    ],
    nuggets: [
      { x: 384, y: gy - 88 },
      { x: 600, y: gy - 126 },
      { x: 896, y: gy - 92 },
      { x: 1500, y: gy - 102 },
      { x: 2672, y: gy - 96 },
      { x: 4056, y: gy - 98 },
      { x: 5316, y: gy - 112 },
    ],
    enemies: [
      // Zero enemies before Papá! Friendly spaced green onis after Dad's lesson.
      { type: 'enemy_green', x: 4160, y: gy - 18, patrol: 90, hp: 2 },
      { type: 'enemy_green', x: 4790, y: gy - 18, patrol: 100, hp: 2 },
      { type: 'enemy_green', x: 5560, y: gy - 36, patrol: 100, hp: 2 },
      { type: 'enemy_green', x: 6280, y: gy - 18, patrol: 100, hp: 2 },
    ],
  };
}

function buildLevel2() {
  const gy = 344;
  return {
    ...LEVEL_METADATA[1],
    groundY: gy,
    spawn: { x: 90, y: gy - 48 },
    // L2 Bosque: wide sprint lanes + optional high long-jump bonus islands + safe lower recovery path.
    // Right after Dog recruitment (x=3690): spaced green oni + long-jump nugget arc to practice Dog speed & bite!
    platforms: [
      // Zone 1: Sprint runway
      ground(0, gy, 1460, 440),
      plat(480, gy - 68, 224, 20, 3),
      plat(680, gy - 96, 192, 20, 3),
      plat(880, gy - 120, 192, 20, 2), // high chest 1 (easy steps!)
      // Zone 2: Shallow forest stream hops (safe lower stepping stones)
      ground(1524, gy, 620, 440),
      plat(1640, gy - 68, 160, 20, 3),
      plat(1900, gy - 102, 160, 20, 2),
      ground(2210, gy - 18, 1280, 440),
      plat(2520, gy - 84, 192, 20, 3),
      plat(2820, gy - 134, 192, 20, 2), // high chest 2
      // Zone 3: Checkpoint & Dog clearing
      ground(3550, gy, 1220, 440),
      // Zone 4: Immediate Dog sprint + long-jump bonus islands (safe floor right beneath!)
      plat(4040, gy - 76, 160, 20, 3),
      plat(4300, gy - 96, 160, 20, 2),
      plat(4560, gy - 116, 160, 20, 2),
      ground(4840, gy, 1180, 440),
      plat(5100, gy - 48, 192, 20, 3), // broad child-friendly step 1
      plat(5260, gy - 84, 224, 20, 3), // broad step 2
      plat(5500, gy - 118, 192, 20, 2), // high chest 3 (34px step!)
      // Zone 5: Fast forest sprint exit
      ground(6086, gy - 12, 1314, 440),
      plat(6420, gy - 76, 224, 20, 3),
    ],
    gaps: [],
    villagers: [],
    baskets: [],
    dad: null,
    companionPickup: { type: 'dog', x: 3690, y: gy - 20 },
    chests: [
      { id: 'c2-1', x: 976, y: gy - 134, nuggets: 2, sticks: 1 },
      { id: 'c2-2', x: 2916, y: gy - 148, nuggets: 2, sticks: 1 },
      { id: 'c2-3', x: 5596, y: gy - 132, nuggets: 2, sticks: 2 },
    ],
    crates: [
      { x: 360, y: gy - 13, drop: 'stick' },
      { x: 1180, y: gy - 13, drop: 'nugget' },
      { x: 2420, y: gy - 31, drop: 'stick' },
      { x: 3960, y: gy - 13, drop: 'nugget' },
      { x: 5040, y: gy - 13, drop: 'stick' },
      { x: 6680, y: gy - 25, drop: 'nugget' },
    ],
    nuggets: [
      { x: 592, y: gy - 102 },
      { x: 1720, y: gy - 98 },
      { x: 2616, y: gy - 114 },
      // Long-jump reward arc right after Dog recruitment
      { x: 4120, y: gy - 114 },
      { x: 4380, y: gy - 134 },
      { x: 4640, y: gy - 154 },
      { x: 6532, y: gy - 106 },
    ],
    enemies: [
      { type: 'enemy_green', x: 760, y: gy - 18, patrol: 100, hp: 2 },
      { type: 'enemy_green', x: 1860, y: gy - 18, patrol: 90, hp: 2 },
      { type: 'enemy_purple', x: 2740, y: gy - 36, patrol: 110, hp: 3 },
      // Immediate Dog bite practice enemies right after clearing
      { type: 'enemy_green', x: 4240, y: gy - 18, patrol: 110, hp: 2 },
      { type: 'enemy_purple', x: 5320, y: gy - 18, patrol: 110, hp: 3 },
      { type: 'enemy_green', x: 6780, y: gy - 30, patrol: 120, hp: 2 },
    ],
  };
}

function buildLevel3() {
  const gy = 360;
  return {
    ...LEVEL_METADATA[2],
    groundY: gy,
    spawn: { x: 90, y: gy - 48 },
    // L3 Montañas: vertical stepped cliff stairs & high nugget/chest perches.
    // Right after Cat recruitment (x=3785): elevated nugget shelf & purple oni ledge to practice X magnet + ranged scratch!
    platforms: [
      // Zone 1: Foothills & gentle cliff stairs (<=46px steps!)
      ground(0, gy, 1080, 460),
      plat(420, gy - 46, 192, 20, 3),
      plat(640, gy - 88, 192, 20, 3),
      plat(860, gy - 126, 192, 20, 2), // chest 1 overlook
      // Zone 2: Elevated ridge plateau + valley path
      ground(1150, gy - 36, 980, 460),
      plat(1420, gy - 98, 192, 20, 3),
      plat(1720, gy - 148, 160, 20, 2),
      // Zone 3: Switchback canyon steps (<=46px steps!)
      ground(2200, gy, 1260, 460),
      plat(2480, gy - 48, 192, 20, 3),
      plat(2700, gy - 90, 224, 20, 3),
      plat(2960, gy - 132, 192, 20, 2), // chest 2 summit
      // Zone 4: Checkpoint & Cat shrine
      ground(3520, gy, 1180, 460),
      // High nugget shelf right after Cat joins (use X to pull high nuggets!)
      plat(3940, gy - 118, 224, 20, 2),
      plat(4260, gy - 164, 160, 20, 2),
      // Zone 5: Upper mountain temple climb + safe floor below (<=46px steps!)
      ground(4770, gy - 26, 1340, 460),
      plat(5060, gy - 70, 224, 20, 3),
      plat(5380, gy - 108, 224, 20, 3),
      plat(5680, gy - 144, 192, 20, 2), // chest 3 peak
      // Zone 6: Descent to mountain pass Torii
      ground(6180, gy, 1420, 460),
      plat(6540, gy - 72, 224, 20, 3),
    ],
    gaps: [],
    villagers: [],
    baskets: [],
    dad: null,
    companionPickup: { type: 'cat', x: 3785, y: gy - 18 },
    chests: [
      { id: 'c3-1', x: 956, y: gy - 140, nuggets: 2, sticks: 1 },
      { id: 'c3-2', x: 3056, y: gy - 146, nuggets: 2, sticks: 1 },
      { id: 'c3-3', x: 5776, y: gy - 158, nuggets: 2, sticks: 2 },
    ],
    crates: [
      { x: 320, y: gy - 13, drop: 'stick' },
      { x: 1320, y: gy - 49, drop: 'nugget' },
      { x: 2380, y: gy - 13, drop: 'stick' },
      { x: 4160, y: gy - 13, drop: 'nugget' },
      { x: 4980, y: gy - 39, drop: 'stick' },
      { x: 6420, y: gy - 13, drop: 'nugget' },
    ],
    nuggets: [
      { x: 500, y: gy - 84 },
      { x: 720, y: gy - 138 },
      { x: 1516, y: gy - 128 },
      { x: 2796, y: gy - 152 },
      // High nugget shelf right after Cat joins (easy X magnet practice!)
      { x: 4000, y: gy - 150 },
      { x: 4090, y: gy - 150 },
      { x: 4340, y: gy - 196 },
      { x: 5476, y: gy - 176 },
    ],
    enemies: [
      { type: 'enemy_green', x: 1560, y: gy - 54, patrol: 100, hp: 2 },
      { type: 'enemy_purple', x: 2620, y: gy - 18, patrol: 110, hp: 3 },
      // Cat ranged scratch practice enemy
      { type: 'enemy_purple', x: 4290, y: gy - 18, patrol: 100, hp: 3 },
      { type: 'enemy_red', x: 5340, y: gy - 44, patrol: 110, hp: 4 },
      { type: 'enemy_purple', x: 6680, y: gy - 18, patrol: 120, hp: 3 },
    ],
  };
}

function buildLevel4() {
  const gy = 368;
  return {
    ...LEVEL_METADATA[3],
    groundY: gy,
    spawn: { x: 90, y: gy - 48 },
    // L4 Copas de Árboles: safe continuous lower forest floor + upper canopy branch trail with visible rest decks.
    // Right after Parrot recruitment (x=3890): glowing aerial nugget arc between resting branches!
    platforms: [
      // Safe continuous lower branch route across entire canopy (zero unfair instant deaths!)
      ground(0, gy, 3700, 480),
      ground(3700, gy, 4100, 480),
      // Upper canopy branch path — Zone 1 (clear <=42px steps!)
      plat(320, gy - 46, 224, 20, 3),
      plat(600, gy - 84, 224, 20, 3),
      plat(900, gy - 118, 192, 20, 2), // chest 1
      // Upper canopy resting decks — Zone 2
      plat(1360, gy - 68, 224, 20, 3),
      plat(1720, gy - 92, 224, 20, 2),
      plat(2100, gy - 112, 224, 20, 2),
      plat(2520, gy - 84, 288, 20, 3), // wider takeoff deck (72px gap to c4-2!)
      plat(2880, gy - 118, 192, 20, 2), // chest 2
      // Zone 3: Right after Parrot recruitment (x=3890): short-flight practice with visible resting platforms
      plat(4040, gy - 48, 192, 20, 3), // launch rest deck
      plat(4420, gy - 84, 192, 20, 2), // flight target deck 1
      plat(4800, gy - 102, 192, 20, 2), // flight target deck 2
      plat(4980, gy - 46, 200, 20, 3), // safe climb-back step from lower floor
      plat(5180, gy - 84, 224, 20, 3), // landing rest deck
      plat(5380, gy - 96, 200, 20, 3), // connecting rest branch (<=60px gap!)
      plat(5580, gy - 118, 192, 20, 2), // chest 3 aerial hut (22px step!)
      // Zone 4: Canopy descent toward cave entrance
      plat(6080, gy - 98, 224, 20, 3),
      plat(6500, gy - 128, 224, 20, 2),
      plat(6940, gy - 84, 224, 20, 3),
    ],
    gaps: [],
    villagers: [],
    baskets: [],
    dad: null,
    companionPickup: { type: 'parrot', x: 3890, y: gy - 26 },
    chests: [
      { id: 'c4-1', x: 996, y: gy - 132, nuggets: 2, sticks: 1 },
      { id: 'c4-2', x: 2976, y: gy - 132, nuggets: 2, sticks: 1 },
      { id: 'c4-3', x: 5676, y: gy - 132, nuggets: 2, sticks: 2 },
    ],
    crates: [
      { x: 420, y: gy - 13, drop: 'stick' },
      { x: 1520, y: gy - 13, drop: 'nugget' },
      { x: 2740, y: gy - 13, drop: 'stick' },
      { x: 4220, y: gy - 13, drop: 'nugget' },
      { x: 5400, y: gy - 13, drop: 'stick' },
      { x: 6720, y: gy - 13, drop: 'nugget' },
    ],
    nuggets: [
      { x: 696, y: gy - 148 },
      { x: 1832, y: gy - 146 },
      { x: 2632, y: gy - 132 },
      // Parrot short-flight aerial nugget arc between visible rest decks!
      { x: 4320, y: gy - 142 },
      { x: 4700, y: gy - 168 },
      { x: 5080, y: gy - 164 },
      { x: 6612, y: gy - 158 },
    ],
    enemies: [
      { type: 'enemy_green', x: 1180, y: gy - 18, patrol: 110, hp: 2 },
      { type: 'enemy_purple', x: 2260, y: gy - 18, patrol: 110, hp: 3 },
      { type: 'enemy_purple', x: 3280, y: gy - 18, patrol: 100, hp: 3 },
      { type: 'enemy_red', x: 4680, y: gy - 18, patrol: 110, hp: 4 },
      { type: 'enemy_purple', x: 6180, y: gy - 18, patrol: 110, hp: 3 },
      { type: 'enemy_red', x: 7060, y: gy - 18, patrol: 100, hp: 4 },
    ],
  };
}

function buildLevel5() {
  const gy = 356;
  return {
    ...LEVEL_METADATA[4],
    groundY: gy,
    spawn: { x: 90, y: gy - 48 },
    // L5 Cueva: 3 distinct skill rooms alternating Dog -> Cat -> Parrot with safe lower paths & crystal rewards.
    platforms: [
      // Room 1 (0..2500): Dog sprint & long-jump crystal bridges
      ground(0, gy, 2500, 460),
      plat(480, gy - 78, 192, 20, 3),
      plat(780, gy - 110, 192, 20, 2),
      plat(1080, gy - 134, 192, 20, 2),
      plat(1680, gy - 64, 224, 20, 3),
      plat(2040, gy - 106, 192, 20, 2), // chest 1 (42px step!)
      // Room 2 (2570..4800): Cat vertical crystal tower + checkpoint (<=44px steps!)
      ground(2570, gy - 18, 2230, 460),
      plat(2820, gy - 60, 192, 20, 3),
      plat(3040, gy - 98, 192, 20, 3),
      plat(3280, gy - 134, 192, 20, 2), // chest 2 (high perch for Cat!)
      plat(4240, gy - 92, 224, 20, 2),
      // Room 3 (4870..8200): Parrot wide crystal waterfall arc + finale sprint
      ground(4870, gy, 3330, 460),
      plat(5180, gy - 68, 192, 20, 3),
      plat(5580, gy - 98, 192, 20, 2),
      plat(5980, gy - 118, 192, 20, 2),
      plat(6180, gy - 48, 200, 20, 3), // safe climb-back step from lower floor
      plat(6400, gy - 68, 224, 20, 3), // reachable from ground (68px <= 77.6px!)
      plat(6640, gy - 98, 200, 20, 3), // connecting crystal step (30px step!)
      plat(6860, gy - 118, 192, 20, 2), // chest 3 (20px step!)
      plat(7360, gy - 86, 224, 20, 3),
    ],
    gaps: [],
    villagers: [],
    baskets: [],
    dad: null,
    companionPickup: null,
    chests: [
      { id: 'c5-1', x: 2136, y: gy - 120, nuggets: 2, sticks: 1 },
      { id: 'c5-2', x: 3376, y: gy - 148, nuggets: 2, sticks: 1 },
      { id: 'c5-3', x: 6956, y: gy - 132, nuggets: 2, sticks: 2 },
    ],
    crates: [
      { x: 360, y: gy - 13, drop: 'stick' },
      { x: 1460, y: gy - 13, drop: 'nugget' },
      { x: 2740, y: gy - 31, drop: 'stick' },
      { x: 4160, y: gy - 31, drop: 'nugget' },
      { x: 5420, y: gy - 13, drop: 'stick' },
      { x: 7180, y: gy - 13, drop: 'nugget' },
    ],
    nuggets: [
      { x: 876, y: gy - 140 },
      { x: 1176, y: gy - 164 },
      { x: 3120, y: gy - 166 },
      { x: 4352, y: gy - 138 },
      { x: 5480, y: gy - 158 },
      { x: 5880, y: gy - 178 },
      { x: 7472, y: gy - 116 },
    ],
    enemies: [
      { type: 'enemy_purple', x: 960, y: gy - 18, patrol: 110, hp: 3 },
      { type: 'enemy_red', x: 1840, y: gy - 18, patrol: 110, hp: 4 },
      { type: 'enemy_purple', x: 3060, y: gy - 36, patrol: 100, hp: 3 },
      { type: 'enemy_red', x: 4520, y: gy - 36, patrol: 110, hp: 4 },
      { type: 'enemy_purple', x: 5740, y: gy - 18, patrol: 110, hp: 3 },
      { type: 'enemy_red', x: 6680, y: gy - 18, patrol: 120, hp: 4 },
      { type: 'enemy_red', x: 7520, y: gy - 18, patrol: 100, hp: 4 },
    ],
  };
}

function buildLevel6() {
  const gy = 330;
  return {
    ...LEVEL_METADATA[5],
    groundY: gy,
    spawn: { x: 90, y: gy - 48 },
    // L6 Castillo: Royal drawbridge -> stepped gallery -> banquet checkpoint -> readable 3-phase boss arena -> Dad celebration!
    platforms: [
      // Drawbridge & outer courtyard (<=48px steps!)
      ground(0, gy, 1520, 420),
      plat(420, gy - 48, 224, 20, 3),
      plat(680, gy - 72, 192, 20, 3),
      plat(880, gy - 108, 192, 20, 2), // chest 1
      // Stepped royal gallery (<=44px steps!)
      ground(1590, gy - 16, 1660, 420),
      plat(1920, gy - 62, 224, 20, 3),
      plat(2160, gy - 84, 192, 20, 3),
      plat(2360, gy - 116, 192, 20, 2), // chest 2
      plat(2780, gy - 76, 192, 20, 3),
      // Checkpoint Banquet Hall + 3-Phase Boss Throne Room (3320..5200)
      ground(3320, gy, 1880, 420),
      // Boss dodge / counterattack side ledges (readable windows for non-secret victory!)
      plat(3940, gy - 84, 192, 20, 3),
      plat(4520, gy - 84, 192, 20, 3),
    ],
    gaps: [],
    villagers: [],
    baskets: [
      { x: 3680, y: gy - 12, full: true },
      { x: 4860, y: gy - 12, full: true },
      { x: 4910, y: gy - 12, full: true },
    ],
    dad: { x: 4990, y: gy - 24, celebration: true },
    companionPickup: null,
    boss: { x: 4320, y: gy - 46 },
    chests: [
      { id: 'c6-1', x: 976, y: gy - 122, nuggets: 2, sticks: 2 },
      { id: 'c6-2', x: 2456, y: gy - 130, nuggets: 2, sticks: 2 },
      { id: 'c6-3', x: 3620, y: gy - 13, nuggets: 2, sticks: 2 },
    ],
    crates: [
      { x: 320, y: gy - 13, drop: 'stick' },
      { x: 1240, y: gy - 13, drop: 'nugget' },
      { x: 1840, y: gy - 29, drop: 'stick' },
      { x: 2660, y: gy - 29, drop: 'nugget' },
      { x: 3560, y: gy - 13, drop: 'stick' },
      { x: 3596, y: gy - 13, drop: 'nugget' },
    ],
    nuggets: [
      { x: 532, y: gy - 102 },
      { x: 2032, y: gy - 112 },
      { x: 2876, y: gy - 106 },
      { x: 4036, y: gy - 114 },
      { x: 4616, y: gy - 114 },
    ],
    enemies: [
      { type: 'enemy_purple', x: 760, y: gy - 18, patrol: 100, hp: 3 },
      { type: 'enemy_red', x: 1760, y: gy - 34, patrol: 100, hp: 4 },
      { type: 'enemy_purple', x: 2600, y: gy - 34, patrol: 110, hp: 3 },
    ],
  };
}

export const ALL_LEVELS = Object.freeze([
  buildLevel1(),
  buildLevel2(),
  buildLevel3(),
  buildLevel4(),
  buildLevel5(),
  buildLevel6(),
]);

export function getLevelData(levelId) {
  return ALL_LEVELS.find((l) => l.id === Number(levelId)) || ALL_LEVELS[0];
}
