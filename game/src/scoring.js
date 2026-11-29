// Scoring: goals, progress, stars and scrap. A test run is judged when it
// ends (time out, cargo delivered, tower hit, or everything asleep); the
// result panel shows stars, scrap earned and a salvage refund for the parts
// that broke, so a collapse still pays for the next attempt.
import { FIELD } from './config.js';
import { towerDestroyedPercent } from './levels.js';

export function createScore(levelState) {
  return {
    level: levelState,
    scrap: levelState.budget,
    earned: 0,
    stars: 0,
    progress: 0,
    result: null,
    testRunning: false,
    testElapsed: 0,
  };
}

export function testDuration(levelId) {
  if (levelId === 'crane') return 75;
  if (levelId === 'catapult') return 20;
  return 30;
}

/** Live progress (0..1) while a test runs, for the objective card's bar. */
export function updateProgress(score) {
  const level = score.level;
  if (level.meta.id === 'bridge' && level.cart) {
    const start = 150;
    const end = level.goalX;
    score.progress = Math.max(0, Math.min(1, (level.cart.chassis.x - start) / (end - start)));
  } else if (level.meta.id === 'crane' && level.engine && level.pad) {
    const pad = level.pad;
    const inPad = Math.abs(level.engine.x - pad.x) < pad.w / 2 && level.engine.y > pad.y - 60;
    score.progress = inPad ? 1 : Math.max(0, 1 - Math.abs(level.engine.x - pad.x) / 500);
  } else if (level.meta.id === 'catapult') {
    score.progress = towerDestroyedPercent(level);
  } else {
    score.progress = 0;
  }
  return score.progress;
}

/** Decide the result when a test ends. Returns the result object. */
export function finishTest(score, reason) {
  const level = score.level;
  const meta = level.meta;
  let won = false;
  let stars = 0;
  let detail = '';
  const spent = meta.budget === Infinity ? 0 : meta.budget - score.scrap;
  if (meta.id === 'bridge') {
    const arrived = level.cart && level.cart.chassis.x > level.goalX;
    won = !!arrived;
    if (won) {
      stars = 1;
      const intact = structureIntactPercent(level);
      if (intact >= 0.8) stars = 2;
      if (spent <= 600) stars = 3;
      detail = arrived
        ? `Cargo delivered in ${score.testElapsed.toFixed(1)}s — structure ${Math.round(intact * 100)}% intact, ${spent} scrap spent.`
        : '';
    } else {
      detail = 'The cart never made it across. Salvage the wreck and rebuild stronger.';
    }
  } else if (meta.id === 'crane') {
    const pad = level.pad;
    const onPad = level.engine && Math.abs(level.engine.x - pad.x) < pad.w / 2 && level.engine.y > pad.y - 60;
    won = !!onPad;
    if (won) {
      stars = 1;
      if (score.testElapsed <= 60) stars = 2;
      if (level.jointsBroken === 0) stars = 3;
      detail = `Engine block on the pad in ${score.testElapsed.toFixed(1)}s.`;
    } else {
      detail = 'The engine never reached the pad. Rebuild the arm and try again.';
    }
  } else if (meta.id === 'catapult') {
    const destroyed = towerDestroyedPercent(level);
    won = destroyed >= 0.5;
    if (destroyed >= 0.5) stars = 1;
    if (destroyed >= 0.8) stars = 2;
    if (destroyed >= 0.5 && level.shotsFired <= 1) stars = 3;
    detail = `Tower ${Math.round(destroyed * 100)}% destroyed in ${level.shotsFired} shot${level.shotsFired === 1 ? '' : 's'}.`;
  } else {
    won = true;
    detail = 'Free play — no score, just the yard.';
  }
  const salvage = reason === 'collapse' ? 120 : won ? 150 : 60;
  const result = { won, stars, detail, salvage, reason, spent };
  score.result = result;
  score.stars = stars;
  score.earned = won ? 100 * stars : 0;
  if (meta.budget !== Infinity) score.scrap += salvage;
  return result;
}

/** Fraction of player-built joints still holding after a test. */
export function structureIntactPercent(level) {
  const total = level.structureStart || 1;
  const broken = level.jointsBroken || 0;
  return Math.max(0, 1 - broken / Math.max(1, total));
}

export function readBestStars() {
  try {
    return JSON.parse(window.localStorage.getItem('skyline-salvage.stars') || '{}');
  } catch {
    return {};
  }
}

export function saveBestStars(levelId, stars) {
  try {
    const best = readBestStars();
    if ((best[levelId] || 0) < stars) {
      best[levelId] = stars;
      window.localStorage.setItem('skyline-salvage.stars', JSON.stringify(best));
    }
  } catch {
    // Storage can be off: stars then last this visit only.
  }
}
