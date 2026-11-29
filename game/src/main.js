// Skyline Salvage — boot and the one loop.
// Input is read every frame, the world advances in fixed 1/60 s steps, and
// the renderer paints what is there. The game moves between five screens:
// title, build, test, result and paused. A test run is judged when it ends;
// a collapse still pays salvage, and REBUILD replays the last blueprint so
// the player improves the design instead of starting over.
//
// ?seed=N fixes the decoration. ?shot=bridge|crane|catapult|collapse (with
// &seed=N) stages that scene instead of running the loop, paints it twice
// and sets window.__shotReady for a screenshot.
import { BLAST, FIELD, PARTS, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, stepWorld, wakeBody } from './physics.js';
import { solveJoint, postStepJoints, correctJointPositions } from './constraints.js';
import { createBuilder, updateGhost, placeGhost, placeJointSecond, finishRope, deleteAt, undo, rotateBuilder, clearPlayerParts, autoJoin } from './builder.js';
import { loadLevel, LEVEL_LIST, LEVEL_META, markTowerHomes } from './levels.js';
import { createScore, updateProgress, finishTest, testDuration, readBestStars, saveBestStars } from './scoring.js';
import { createEffects, burstSparks, puffDust, puffSmoke, explode as fxExplode, addShake, recordTrail, updateEffects } from './effects.js';
import { createAudio, unlockAudio, playThud, playCreak, playBlast, playChime, playSnap } from './audio.js';
import { createRenderer, drawScene, SHOT_FRAMES, SCREEN_TITLE, SCREEN_PLAY, SCREEN_TEST, SCREEN_RESULT } from './render.js';
import { createUI, refreshHUD, refreshToolbar, showResult, hideResult, showTitle, showToast } from './ui.js';
import { createInput, takeActions, ACTION_TEST, ACTION_PAUSE, ACTION_UNDO, ACTION_ROTATE, ACTION_SNAP, ACTION_MUTE, ACTION_DELETE, ACTION_CONFIRM } from './input.js';
import { stageShot } from './shots.js';
import { setCartDrive, updateCatapult, updateCraneMagnet, dropCraneLoad } from './vehicles.js';
import { spawnPartBody } from './parts.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld();
const fx = createEffects(seed);
const audio = createAudio();
const renderer = createRenderer(canvas);
const builder = createBuilder(world, null);
const input = createInput(canvas, renderer);

const game = {
  world,
  fx,
  audio,
  builder,
  screen: SCREEN_TITLE,
  slowMo: false,
  paused: false,
  levelState: null,
  score: null,
  bestStars: readBestStars(),
  clouds: [],
  backdropCranes: [],
  scrapPiles: [],
  blueprint: [],
  blueprintGhost: [],
  showBlueprint: false,
  dragHook: false,
  hooks: null,
  ui: null,
  seed,
};

function decorate(seedValue) {
  const random = createRandom(seedValue);
  game.clouds = [];
  for (let i = 0; i < 6; i += 1) {
    game.clouds.push({ x: random.range(0, FIELD.width), y: random.range(50, 220), w: random.range(60, 150) });
  }
  game.backdropCranes = [
    { x: 120, arm: 260 },
    { x: 620, arm: 200 },
    { x: 1120, arm: 180 },
  ];
  game.scrapPiles = [{ x: 90 }, { x: 1180 }];
}

function loadLevelIntoGame(levelId) {
  game.levelState = loadLevel(world, levelId);
  game.score = createScore(game.levelState);
  builder.history = [];
  builder.pendingJoint = null;
  builder.pendingRope = null;
  game.blueprint = [];
  game.blueprintGhost = [];
  game.showBlueprint = false;
  game.slowMo = false;
  decorate(seed + LEVEL_LIST.indexOf(levelId) * 7919);
  hideResult(game.ui);
  refreshHUD(game.ui, game);
}

const hooks = {
  selectPart(id) {
    builder.selected = id;
    builder.pendingJoint = null;
    builder.pendingRope = null;
    refreshToolbar(game.ui, game);
  },
  loadLevel(levelId) {
    loadLevelIntoGame(levelId);
    game.screen = SCREEN_PLAY;
    showTitle(game.ui, false);
    announce(`${LEVEL_META[levelId].name}. ${LEVEL_META[levelId].goal}`);
  },
  toggleTest() {
    if (game.screen === SCREEN_PLAY) startTest();
    else if (game.screen === SCREEN_TEST) stopTest('stopped');
  },
  toggleSlowMo() {
    game.slowMo = !game.slowMo;
  },
  demolish() {
    demolishAll();
  },
  toggleMute() {
    audio.muted = !audio.muted;
  },
  togglePause() {
    game.paused = !game.paused;
    announce(game.paused ? 'Paused.' : 'Playing.');
  },
  startGame() {
    game.screen = SCREEN_PLAY;
    showTitle(game.ui, false);
    announce('Build mode. Place parts, then press Space to test.');
  },
  rebuild() {
    rebuildFromBlueprint();
  },
  nextLevel() {
    const index = LEVEL_LIST.indexOf(game.levelState.meta.id);
    const next = LEVEL_LIST[(index + 1) % LEVEL_LIST.length];
    hooks.loadLevel(next);
  },
  retryTest() {
    rebuildFromBlueprint();
    startTest();
  },
};
game.hooks = hooks;

function announce(message) {
  status.textContent = message;
}

/** Snapshot the player's build so REBUILD can replay it after a collapse. */
function snapshotBlueprint() {
  game.blueprint = [];
  for (const action of builder.history) {
    if (action.type !== 'add' || !action.body) continue;
    const body = action.body;
    let partId = 'steelBeam';
    if (body.kind === 'wheel') partId = 'wheel';
    else if (body.kind === 'tnt') partId = 'tnt';
    else if (body.kind === 'plate') partId = 'plate';
    else if (body.material === 'wood') partId = 'woodBeam';
    game.blueprint.push({
      partId,
      x: body.x,
      y: body.y,
      angle: (body.angle * 180) / Math.PI,
      w: body.w || body.r * 2,
      h: body.h || body.r * 2,
    });
  }
}

function startTest() {
  snapshotBlueprint();
  game.score.testRunning = true;
  game.score.testElapsed = 0;
  game.score.result = null;
  game.levelState.structureStart = world.joints.length;
  game.levelState.jointsBroken = 0;
  markTowerHomes(game.levelState);
  if (game.levelState.cart) setCartDrive(game.levelState.cart, true);
  if (game.levelState.catapult) {
    game.levelState.catapult.fired = true;
    game.levelState.shotsFired += 1;
  }
  game.screen = SCREEN_TEST;
  hideResult(game.ui);
  announce('Test run! Watch it hold — or break.');
}

function stopTest(reason) {
  if (game.levelState.cart) setCartDrive(game.levelState.cart, false);
  game.score.testRunning = false;
  const result = finishTest(game.score, reason);
  game.screen = SCREEN_RESULT;
  saveBestStars(game.levelState.meta.id, result.stars);
  game.bestStars = readBestStars();
  playChime(audio, result.won);
  showResult(game.ui, result);
  refreshHUD(game.ui, game);
  announce(result.won ? `Challenge clear! ${result.stars} stars.` : 'It broke apart. Salvage paid — rebuild and try again.');
}

function rebuildFromBlueprint() {
  const blueprint = game.blueprint.slice();
  const levelId = game.levelState.meta.id;
  loadLevelIntoGame(levelId);
  // Replay the blueprint for free: the player already paid for this design.
  for (const spec of blueprint) {
    const body = spawnPartBody(spec.partId, spec.x, spec.y, (spec.angle * Math.PI) / 180);
    if (!body) continue;
    world.bodies.push(body);
    autoJoin(builder, body);
  }
  game.screen = SCREEN_PLAY;
  refreshHUD(game.ui, game);
  announce('Blueprint restored. Improve it, then test again.');
}

/** Blow up one TNT barrel: radial impulse, chain reaction, effects, sound. */
export function explodeTnt(tntBody) {
  const x = tntBody.x;
  const y = tntBody.y;
  const index = world.bodies.indexOf(tntBody);
  if (index !== -1) world.bodies.splice(index, 1);
  fxExplode(fx, x, y);
  playBlast(audio);
  const chain = [];
  for (const body of world.bodies) {
    if (body.isStatic) continue;
    const dx = body.x - x;
    const dy = body.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist > BLAST.radius) continue;
    if (body.kind === 'tnt' && body !== tntBody) chain.push(body);
    const push = (1 - dist / BLAST.radius) * BLAST.impulse;
    const nx = dist > 1 ? dx / dist : 0;
    const ny = dist > 1 ? dy / dist : -1;
    body.vx += nx * push * body.invMass * 12;
    body.vy += ny * push * body.invMass * 12 - 120;
    body.angVel += fx.random.range(-1, 1) * 4;
    wakeBody(body);
  }
  for (const other of chain) explodeTnt(other);
}

function demolishAll() {
  const barrels = world.bodies.filter((b) => b.kind === 'tnt');
  if (barrels.length === 0) {
    showToast(game.ui, 'No TNT in the yard — place a barrel first.');
    return;
  }
  for (const barrel of barrels.slice()) explodeTnt(barrel);
  showToast(game.ui, 'DEMOLISHED!');
}

/** One physics step, including joints, events and vehicle updates. */
game.stepPhysics = function stepPhysics(dt) {
  const moving = world.bodies.filter((b) => !b.isStatic && !b.asleep).length;
  const substeps = moving > 60 ? 2 : 1;
  const subDt = dt / substeps;
  for (let s = 0; s < substeps; s += 1) {
    stepWorld(world, subDt, (iter) => {
      for (const joint of world.joints) solveJoint(joint, subDt, iter);
    });
    correctJointPositions(world);
    const snapped = postStepJoints(world, subDt);
    for (const joint of snapped) {
      game.levelState.jointsBroken += 1;
      const midX = (joint.bodyA.x + joint.bodyB.x) / 2;
      const midY = (joint.bodyA.y + joint.bodyB.y) / 2;
      burstSparks(fx, midX, midY, 10, 160);
      playSnap(audio);
      addShake(fx, 3);
    }
    for (const event of world.events) {
      if (event.type === 'impact') {
        const strength = Math.min(1, event.force / 900);
        if (event.force > 500) {
          playThud(audio, strength);
          puffDust(fx, event.x, event.y, 4);
        }
        if (event.body && event.body.kind === 'tnt' && event.force > 380) {
          explodeTnt(event.body);
        }
      }
    }
    // Vehicle behaviour during a test.
    if (game.score && game.score.testRunning) {
      if (game.levelState.catapult) updateCatapult(game.levelState.catapult, subDt, world);
      if (game.levelState.crane) {
        if (updateCraneMagnet(game.levelState.crane, world)) {
          playSnap(audio);
          showToast(game.ui, 'Hook caught the engine!');
        }
        const stone = game.levelState.catapult ? game.levelState.catapult.stone : null;
        if (stone && game.levelState.catapult.released) recordTrail(fx, stone.x, stone.y);
      }
    }
  }
  // Body stress comes from the joints attached to it.
  for (const body of world.bodies) body.stress = 0;
  for (const joint of world.joints) {
    const stress = joint.stress || 0;
    if (stress > joint.bodyA.stress) joint.bodyA.stress = stress;
    if (stress > joint.bodyB.stress) joint.bodyB.stress = stress;
    if (stress > 0.75) playCreak(audio);
  }
  updateEffects(fx, dt);
  if (game.score) updateProgress(game.score);
};

/** Check whether the running test has reached its end. */
function checkTestEnd(dt) {
  if (!game.score || !game.score.testRunning) return;
  game.score.testElapsed += dt;
  const level = game.levelState;
  const elapsed = game.score.testElapsed;
  if (level.meta.id === 'bridge') {
    const cart = level.cart;
    if (cart.chassis.x > level.goalX) stopTest('delivered');
    else if (cart.chassis.y > 720) stopTest('collapse');
    else if (elapsed > testDuration('bridge')) stopTest('timeout');
  } else if (level.meta.id === 'crane') {
    const pad = level.pad;
    const engine = level.engine;
    const onPad = Math.abs(engine.x - pad.x) < pad.w / 2 && engine.y > pad.y - 60;
    if (onPad && Math.hypot(engine.vx, engine.vy) < 25) stopTest('delivered');
    else if (elapsed > testDuration('crane')) stopTest('timeout');
  } else if (level.meta.id === 'catapult') {
    const catapult = level.catapult;
    const stone = catapult.stone;
    const stoneDone = catapult.released && elapsed > 4
      && (stone.x > 1250 || stone.y > 700 || (stone.asleep && stone.x > 300) || elapsed > testDuration('catapult'));
    if (stoneDone) {
      stopTest('done');
    } else if (!catapult.released && elapsed > testDuration('catapult')) {
      stopTest('timeout');
    }
  }
}

function handleActions() {
  const actions = takeActions(input);
  if (actions & ACTION_CONFIRM && game.screen === SCREEN_TITLE) {
    hooks.startGame();
    return;
  }
  if (actions & ACTION_TEST && game.screen === SCREEN_TITLE) {
    hooks.startGame();
    return;
  }
  if (actions & ACTION_PAUSE) {
    if (game.screen === SCREEN_TEST || game.screen === SCREEN_PLAY) hooks.togglePause();
    else if (game.paused) hooks.togglePause();
  }
  if (actions & ACTION_ROTATE) rotateBuilder(builder);
  if (actions & ACTION_SNAP) {
    builder.snap = !builder.snap;
    showToast(game.ui, builder.snap ? 'Snap grid ON' : 'Snap grid OFF');
  }
  if (actions & ACTION_MUTE) {
    audio.muted = !audio.muted;
  }
  if (actions & ACTION_UNDO && game.screen === SCREEN_PLAY) undo(builder, game);
  if (actions & ACTION_TEST) {
    if (game.screen === SCREEN_PLAY) startTest();
    else if (game.screen === SCREEN_TEST) {
      if (game.levelState.crane) dropCraneLoad(game.levelState.crane, world);
      else stopTest('stopped');
    }
  }
  if (actions & ACTION_DELETE && game.screen === SCREEN_PLAY) {
    deleteAt(builder, game, input.mouseX, input.mouseY);
  }
  // Number keys pick a part.
  for (const key of input.keys) {
    if (/^[1-9]$/.test(key)) {
      const id = Object.keys(PARTS).find((pid) => PARTS[pid].key === key);
      if (id) hooks.selectPart(id);
    }
  }
}

/** A mouse click (not a drag): place, join, delete or grab the crane hook. */
function handleClick(x, y, button) {
  unlockAudio(audio);
  if (game.screen !== SCREEN_PLAY && game.screen !== SCREEN_TEST) return;
  if (button === 2 && game.screen === SCREEN_PLAY) {
    deleteAt(builder, game, x, y);
    return;
  }
  if (game.screen === SCREEN_TEST && game.levelState.crane) {
    const hook = game.levelState.crane.hook;
    if (Math.hypot(x - hook.x, y - hook.y) < 30) {
      dropCraneLoad(game.levelState.crane, world);
      return;
    }
    game.dragHook = true;
    return;
  }
  if (game.screen !== SCREEN_PLAY) return;
  if (builder.pendingJoint) {
    if (placeJointSecond(builder, game, x, y)) refreshHUD(game.ui, game);
    return;
  }
  if (builder.selected === 'rope') {
    if (!builder.pendingRope) {
      builder.pendingRope = { x, y };
    } else {
      if (finishRope(builder, game, x, y)) refreshHUD(game.ui, game);
    }
    return;
  }
  updateGhost(builder, x, y);
  if (placeGhost(builder, game)) refreshHUD(game.ui, game);
}

function runShot(name) {
  audio.muted = true;
  // Frame the camera on the action for this shot before staging.
  renderer.shotFrame = SHOT_FRAMES[name] || null;
  renderer.resize();
  game.ui = createUI(game, hooks);
  stageShot(name, game);
  refreshHUD(game.ui, game);
  showTitle(game.ui, false);
  let painted = 0;
  function paint() {
    drawScene(renderer, game);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  game.ui = createUI(game, hooks);
  loadLevelIntoGame('bridge');
  let accumulator = 0;
  let last = performance.now();
  let mouseDownPos = null;

  canvas.addEventListener('mousedown', (event) => {
    mouseDownPos = { x: input.mouseX, y: input.mouseY, button: event.button };
  });
  canvas.addEventListener('mouseup', () => {
    if (!mouseDownPos) return;
    const moved = Math.hypot(input.mouseX - mouseDownPos.x, input.mouseY - mouseDownPos.y);
    if (moved < 6) handleClick(mouseDownPos.x, mouseDownPos.y, mouseDownPos.button);
    mouseDownPos = null;
    game.dragHook = false;
  });

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    // Dragging the crane hook during a test pulls it toward the mouse.
    if (game.dragHook && game.screen === SCREEN_TEST && game.levelState.crane) {
      const hook = game.levelState.crane.hook;
      hook.vx += (input.mouseX - hook.x) * 2.2 * STEP;
      hook.vy += (input.mouseY - hook.y) * 2.2 * STEP;
    }
    if (!game.paused) {
      if (game.screen === SCREEN_PLAY) updateGhost(builder, input.mouseX, input.mouseY);
      const timeScale = game.slowMo && game.screen === SCREEN_TEST ? 0.35 : 1;
      while (accumulator >= STEP) {
        if (game.screen === SCREEN_TEST || game.screen === SCREEN_PLAY) {
          game.stepPhysics(STEP * timeScale);
          if (game.screen === SCREEN_TEST) checkTestEnd(STEP * timeScale);
        }
        accumulator -= STEP;
      }
      if (game.screen === SCREEN_PLAY || game.screen === SCREEN_TEST) refreshHUD(game.ui, game);
    } else {
      accumulator = 0;
    }
    drawScene(renderer, game);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.screen === SCREEN_TEST) game.paused = true;
  });

  announce('Skyline Salvage. Press Space or click Start to build.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();

// Debug handle: lets a play-test read the world (body count, positions).
window.__skylineGame = game;
