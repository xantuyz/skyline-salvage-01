// Level definitions: three challenges plus free play. Each level builds its
// arena (ground slabs, gap, pit, pads, target tower), states its budget and
// its win condition, and names the stars a good run earns.
import { FIELD } from './config.js';
import { makeBody } from './physics.js';
import { spawnEngineBlock, spawnGroundSlab, spawnTowerBlock } from './parts.js';
import { buildCart, buildCatapult, buildCrane } from './vehicles.js';

export const LEVEL_LIST = ['bridge', 'crane', 'catapult', 'free'];

export const LEVEL_META = {
  bridge: {
    id: 'bridge',
    name: 'BRIDGE DELIVERY',
    subtitle: 'Jembatan Kargo',
    goal: 'Bangun jembatan, antar kargo ke seberang jurang.',
    budget: 800,
    stars: [
      'Kargo sampai di seberang',
      'Struktur utuh 80% saat sampai',
      'Pakai scrap 600 atau kurang',
    ],
  },
  crane: {
    id: 'crane',
    name: 'CRANE CATCH',
    subtitle: 'Derek Rongsokan',
    goal: 'Angkat blok mesin dari lubang ke pad hijau.',
    budget: 600,
    stars: [
      'Blok mesin mendarat di pad',
      'Mendarat dalam 60 detik',
      'Tanpa satu pun joint putus',
    ],
  },
  catapult: {
    id: 'catapult',
    name: 'CATAPULT STRIKE',
    subtitle: 'Ketapel Penghancur',
    goal: 'Runtuhkan menara target dengan batu ketapel.',
    budget: 500,
    stars: [
      'Hancurkan 50% menara',
      'Hancurkan 80% menara',
      'Satu tembakan saja',
    ],
  },
  free: {
    id: 'free',
    name: 'FREE PLAY',
    subtitle: 'Lapangan Bebas',
    goal: 'Tanpa budget, tanpa tujuan — bangun apa saja, ledakkan sesukamu.',
    budget: Infinity,
    stars: [],
  },
};

/** Build the arena for a level into a fresh world. Returns the level state. */
export function loadLevel(world, levelId) {
  const meta = LEVEL_META[levelId];
  world.bodies.length = 0;
  world.joints.length = 0;
  world.time = 0;
  const state = {
    meta,
    budget: meta.budget,
    cart: null,
    catapult: null,
    crane: null,
    engine: null,
    towerBlocks: [],
    towerTotal: 0,
    pad: null,
    goalX: 0,
    result: null,
    testTime: 0,
    jointsBroken: 0,
    shotsFired: 0,
    structureStart: 0,
  };
  const groundY = FIELD.groundY;
  if (levelId === 'bridge') {
    // A 480 px gap in the middle; the cart starts on the left bank.
    world.bodies.push(spawnGroundSlab(190, groundY + 28, 380, 56));
    world.bodies.push(spawnGroundSlab(1090, groundY + 28, 380, 56));
    state.cart = buildCart(world, 150, groundY);
    state.goalX = 1000;
    state.structureStart = 0;
  } else if (levelId === 'crane') {
    world.bodies.push(spawnGroundSlab(640, groundY + 28, 1280, 56));
    // The pit: a hole the engine block sits in, on the right — close
    // enough that the crane's rope (364 px from the jib tip) can reach it.
    const pit = makeBody({ shape: 'rect', x: 850, y: groundY + 90, w: 130, h: 90, material: 'concrete', kind: 'ground', isStatic: true });
    world.bodies.push(pit);
    state.engine = spawnEngineBlock(850, groundY - 10);
    world.bodies.push(state.engine);
    state.crane = buildCrane(world, 420, groundY);
    state.pad = { x: 640, y: groundY - 8, w: 150, h: 16 };
  } else if (levelId === 'catapult') {
    world.bodies.push(spawnGroundSlab(640, groundY + 28, 1280, 56));
    state.catapult = buildCatapult(world, 220, groundY);
    // The target tower: a wooden stack with a TNT barrel in the middle.
    const towerX = 1010;
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 3 - (row % 2); col += 1) {
        const block = spawnTowerBlock(towerX - 40 + col * 44, groundY - 18 - row * 36, 40, 32);
        world.bodies.push(block);
        state.towerBlocks.push(block);
      }
    }
    const tnt = makeBody({ shape: 'rect', x: towerX, y: groundY - 18 - 4 * 36, w: 30, h: 38, material: 'tnt', kind: 'tnt' });
    world.bodies.push(tnt);
    state.towerBlocks.push(tnt);
    state.towerTotal = state.towerBlocks.length;
  } else {
    // Free play: flat ground, a scrap pile to knock over, two TNT barrels.
    world.bodies.push(spawnGroundSlab(640, groundY + 28, 1280, 56));
    for (let i = 0; i < 5; i += 1) {
      const scrap = makeBody({ shape: 'rect', x: 1080 + (i % 2) * 30, y: groundY - 20 - Math.floor(i / 2) * 34, w: 28, h: 30, material: 'steel', kind: 'scrap' });
      world.bodies.push(scrap);
    }
    for (const x of [300, 340]) {
      const tnt = makeBody({ shape: 'rect', x, y: groundY - 19, w: 30, h: 38, material: 'tnt', kind: 'tnt' });
      world.bodies.push(tnt);
    }
  }
  return state;
}

/** How much of the tower has fallen apart (blocks moved far or tipped over). */
export function towerDestroyedPercent(state) {
  if (state.towerBlocks.length === 0) return 0;
  let destroyed = 0;
  for (const block of state.towerBlocks) {
    const moved = Math.hypot(block.x - block.startX, block.y - block.startY);
    const tipped = Math.abs(block.angle) > 0.6;
    if (moved > 60 || tipped) destroyed += 1;
  }
  return destroyed / state.towerBlocks.length;
}

/** Remember each tower block's home position before the test starts. */
export function markTowerHomes(state) {
  for (const block of state.towerBlocks) {
    block.startX = block.x;
    block.startY = block.y;
  }
}
