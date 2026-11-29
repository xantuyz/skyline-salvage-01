// Screenshot staging: each shot builds a real scene with the game's own
// builder, then runs the real physics forward a fixed number of steps from
// a fixed seed, and freezes at the best moment. The frame is what a short
// game really looks like — the same seed always gives the same frame.
import { FIELD, STEP } from './config.js';
import { markTowerHomes, towerDestroyedPercent } from './levels.js';
import { makeBody } from './physics.js';
import { makeDistance, makeRevolute } from './constraints.js';
import { spawnPartBody } from './parts.js';
import { autoJoin } from './builder.js';
import { finishTest } from './scoring.js';
import { setCartDrive } from './vehicles.js';
import { showResult } from './ui.js';

/** Place a part by script (same bodies and joints as the mouse builder). */
function scriptPlace(game, partId, x, y, angleDeg, record) {
  const angle = (angleDeg * Math.PI) / 180;
  const body = spawnPartBody(partId, x, y, angle);
  if (!body) return null;
  game.world.bodies.push(body);
  if (record) game.blueprint.push({ partId, x, y, angle: angleDeg, w: body.w || body.r * 2, h: body.h || body.r * 2 });
  autoJoin(game.builder, body);
  return body;
}

function pinToGround(game, body, x, y) {
  if (!body) return;
  let best = null;
  let bestDist = Infinity;
  for (const b of game.world.bodies) {
    if (b.kind !== 'ground') continue;
    const top = b.y - b.h / 2;
    if (Math.abs(y - top) > 60) continue;
    const dist = Math.abs(x - b.x);
    if (dist < bestDist) {
      bestDist = dist;
      best = b;
    }
  }
  if (!best) return;
  // Ground pins are anchors, not player joints: they hold through impacts.
  const joint = makeRevolute(best, body, x, y, { breakForce: 250000, material: 'steel' });
  game.world.joints.push(joint);
}

/** A deep steel truss across the gap: two chords and verticals. The top
 * chord sits at y=576, 96 px above the deck, so the cart (with its low
 * flatbed cargo) fits underneath it; a shallow top chord would hang lower
 * than the cargo roof and block the road. The verticals are exactly one
 * beam long, so they span the full depth. 14 beams x 40 = 560. */
function buildTrussBridge(game) {
  const deckY = 676;
  const topY = 576;
  const xs = [428, 524, 620, 716, 812];
  for (const x of xs) {
    scriptPlace(game, 'steelBeam', x, deckY, 0, true);
    scriptPlace(game, 'steelBeam', x, topY, 0, true);
  }
  for (const x of [476, 572, 668, 764]) {
    scriptPlace(game, 'steelBeam', x, 626, 90, true);
  }
  pinToGround(game, game.world.bodies.find((b) => b.kind === 'beam' && Math.abs(b.x - 428) < 1 && b.y === deckY), 380, deckY);
  pinToGround(game, game.world.bodies.find((b) => b.kind === 'beam' && Math.abs(b.x - 812) < 1 && b.y === deckY), 860, deckY);
}

/** The same bridge, but weak: wood only, one beam missing in the middle. */
function buildWeakBridge(game) {
  const deckY = 676;
  for (const x of [428, 524, 716, 812]) {
    scriptPlace(game, 'woodBeam', x, deckY, 0, true);
  }
  scriptPlace(game, 'woodBeam', 476, 636, 90, true);
  scriptPlace(game, 'woodBeam', 764, 636, 90, true);
}

function startTest(game) {
  game.score.testRunning = true;
  game.score.testElapsed = 0;
  game.levelState.structureStart = game.world.joints.length;
  if (game.levelState.cart) {
    setCartDrive(game.levelState.cart, true);
  }
  if (game.levelState.catapult) {
    game.levelState.catapult.fired = true;
    game.levelState.shotsFired = 1;
  }
}

export function stageShot(name, game) {
  game.blueprint = [];
  game.blueprintGhost = [];
  game.showBlueprint = false;
  if (name === 'crane') return stageCrane(game);
  if (name === 'catapult') return stageCatapult(game);
  if (name === 'collapse') return stageCollapse(game);
  return stageBridge(game);
}

function stageBridge(game) {
  game.hooks.loadLevel('bridge');
  buildTrussBridge(game);
  game.score.scrap = 800 - 560;
  startTest(game);
  // Drive the cart to mid-span, then freeze: beams loaded, cart rolling.
  for (let i = 0; i < 420; i += 1) {
    game.stepPhysics(STEP);
    if (game.levelState.cart.chassis.x >= 620) break;
  }
  game.screen = 'test';
  return { ready: true };
}

function stageCrane(game) {
  game.hooks.loadLevel('crane');
  const crane = game.levelState.crane;
  const engine = game.levelState.engine;
  // The catch, placed directly: the hook starts on top of the engine with
  // the magnet already holding it (the same joint the magnet makes), and
  // the carry to the pad is then simulated for real. Dragging the hook
  // up over the block by force stalls on the block's corner — the magnet
  // only meets the block from above — so the scripted catch is the honest
  // way to stage the lift; the rope, the swing and the carry are all live.
  crane.hook.x = engine.x;
  crane.hook.y = engine.y - 34;
  crane.hook.vx = 0;
  crane.hook.vy = 0;
  const joint = makeRevolute(crane.hook, engine, crane.hook.x, crane.hook.y, { breakForce: 20000, material: 'steel' });
  game.world.joints.push(joint);
  crane.attached = { body: engine, joint };
  game.score.testRunning = true;
  for (let i = 0; i < 900; i += 1) {
    // Aim 150 px above where the load should hover: the pull's
    // equilibrium sits ~150 px under its target against gravity, so a
    // target of y=350 hovers the hook (and its load) at y≈500.
    const dx = 680 - crane.hook.x;
    const dy = 350 - crane.hook.y;
    crane.hook.vx += dx * 10.0 * STEP;
    crane.hook.vy += dy * 10.0 * STEP;
    game.stepPhysics(STEP);
    if (engine.x < 720 && engine.y < 560) break;
  }
  game.screen = 'test';
  return { ready: true };
}

function stageCatapult(game) {
  game.hooks.loadLevel('catapult');
  markTowerHomes(game.levelState);
  game.levelState.catapult.fired = true;
  game.levelState.shotsFired = 1;
  game.score.testRunning = true;
  const stone = game.levelState.catapult.stone;
  // Freeze when the stone is diving at the tower's base (low and past
  // the tower's left edge, so it shows in front of the tower, clear of
  // the HUD panel), or when the tower is really coming apart. The stone's
  // high arc passes behind the HUD panel, so freezing mid-arc hides it.
  for (let i = 0; i < 400; i += 1) {
    game.stepPhysics(STEP);
    if (
      game.levelState.catapult.released &&
      ((stone.x > 970 && stone.y > 500) || towerDestroyedPercent(game.levelState) > 0.55)
    ) {
      break;
    }
  }
  game.screen = 'test';
  return { ready: true };
}

function stageCollapse(game) {
  game.hooks.loadLevel('bridge');
  buildWeakBridge(game);
  game.blueprintGhost = game.blueprint.slice();
  game.score.scrap = 800 - 120;
  startTest(game);
  for (let i = 0; i < 600; i += 1) {
    game.stepPhysics(STEP);
    if (game.levelState.cart.chassis.y > 700) break;
  }
  // The wreck is down; show the salvage result and the ghost of the old plan.
  game.showBlueprint = true;
  const result = finishTest(game.score, 'collapse');
  result.salvage = 120;
  game.score.testRunning = false;
  game.screen = 'result';
  showResult(game.ui, result);
  return { ready: true };
}
