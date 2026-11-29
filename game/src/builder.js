// The builder: placing, rotating, joining and deleting parts with the mouse.
// Placement snaps to a 16 px grid (toggle G), rotates in 15-degree steps (R),
// and shows a ghost preview before the player commits. Two parts that touch
// end to end are joined automatically with a distance joint, so a bridge
// built beam by beam holds together; hinges and springs are placed by
// clicking two parts in turn. Every action is undoable (Ctrl+Z) and refunds
// its scrap.
import { GRID, PARTS } from './config.js';
import { makeBody, removeBody, wakeBody } from './physics.js';
import { makeDistance, makeRevolute, makeRope, makeSpring, toLocal } from './constraints.js';
import { partCost, spawnPartBody } from './parts.js';

export function createBuilder(world, onSpend) {
  const builder = {
    world,
    selected: 'steelBeam',
    rotation: 0,
    snap: true,
    ghost: null,
    ghostOk: false,
    pendingJoint: null, // { partId, body, x, y } while placing a hinge/spring
    pendingRope: null, // { x, y } while dragging a rope
    history: [],
    onSpend,
  };
  return builder;
}

export function snapValue(builder, value) {
  return builder.snap ? Math.round(value / GRID) * GRID : value;
}

export function rotateBuilder(builder) {
  builder.rotation = (builder.rotation + 15) % 360;
}

/** The body under a point, topmost first; rope links and markers are skipped. */
export function pickBody(world, x, y) {
  for (let i = world.bodies.length - 1; i >= 0; i -= 1) {
    const body = world.bodies[i];
    if (!body.collide || body.kind === 'ground') continue;
    if (body.shape === 'circle') {
      if (Math.hypot(x - body.x, y - body.y) <= body.r + 4) return body;
    } else {
      const c = Math.cos(-body.angle);
      const s = Math.sin(-body.angle);
      const dx = x - body.x;
      const dy = y - body.y;
      const lx = dx * c - dy * s;
      const ly = dx * s + dy * c;
      if (Math.abs(lx) <= body.w / 2 + 4 && Math.abs(ly) <= body.h / 2 + 4) return body;
    }
  }
  return null;
}

/** Where the ghost preview sits, and whether the spot can take a part. */
export function updateGhost(builder, x, y) {
  const def = PARTS[builder.selected];
  const gx = snapValue(builder, x);
  const gy = snapValue(builder, y);
  const angle = (builder.rotation * Math.PI) / 180;
  builder.ghost = { partId: builder.selected, x: gx, y: gy, angle, w: def.w || def.r * 2 || 24, h: def.h || def.r * 2 || 24 };
  builder.ghostOk = gx > 40 && gx < 1240 && gy > 40 && gy < 660;
  return builder.ghost;
}

/** Commit the ghost: pay scrap, create the body, auto-join touching ends. */
export function placeGhost(builder, game) {
  const ghost = builder.ghost;
  if (!ghost || !builder.ghostOk) return false;
  const cost = partCost(ghost.partId);
  if (game.scrap < cost && game.level.budget !== Infinity) return false;
  if (ghost.partId === 'hinge' || ghost.partId === 'spring') {
    // A hinge/spring starts a two-click placement: pick the first part now.
    const body = pickBody(builder.world, ghost.x, ghost.y);
    if (!body) return false;
    builder.pendingJoint = { partId: ghost.partId, body, x: ghost.x, y: ghost.y };
    return true;
  }
  if (ghost.partId === 'rope') {
    builder.pendingRope = { x: ghost.x, y: ghost.y };
    return true;
  }
  const body = spawnPartBody(ghost.partId, ghost.x, ghost.y, ghost.angle);
  if (!body) return false;
  builder.world.bodies.push(body);
  spendScrap(builder, game, cost);
  builder.history.push({ type: 'add', body, cost });
  autoJoin(builder, body);
  return true;
}

/** Finish a two-click hinge/spring: join the pending body to the one clicked. */
export function placeJointSecond(builder, game, x, y) {
  const pending = builder.pendingJoint;
  if (!pending) return false;
  const body = pickBody(builder.world, x, y);
  builder.pendingJoint = null;
  if (!body || body === pending.body) return false;
  const cost = partCost(pending.partId);
  if (game.scrap < cost && game.level.budget !== Infinity) return false;
  const def = PARTS[pending.partId];
  const breakForce = def.kind === 'hinge'
    ? 26000
    : 16000;
  const joint = pending.partId === 'spring'
    ? makeSpring(pending.body, body, pending.x, pending.y, x, y, { breakForce, stiffness: 0.4 })
    : makeRevolute(pending.body, body, pending.x, pending.y, { breakForce, material: 'steel' });
  builder.world.joints.push(joint);
  spendScrap(builder, game, cost);
  builder.history.push({ type: 'joint', joint, cost });
  return true;
}

/** Finish a rope drag: hang a line of links from the drag start to the point. */
export function finishRope(builder, game, x, y) {
  const start = builder.pendingRope;
  builder.pendingRope = null;
  if (!start) return false;
  const length = Math.hypot(x - start.x, y - start.y);
  const links = Math.max(2, Math.min(12, Math.round(length / 14)));
  const cost = links * partCost('rope');
  if (game.scrap < cost && game.level.budget !== Infinity) return false;
  // Find the beam the rope hangs from.
  const anchorBody = pickBody(builder.world, start.x, start.y);
  if (!anchorBody) return false;
  const segments = makeRope(builder.world, anchorBody, start.x, start.y, links, 14);
  spendScrap(builder, game, cost);
  builder.history.push({ type: 'rope', segments, cost });
  return segments.length > 0;
}

/** Join a fresh beam to every beam whose end it touches: a truss node ties
 * all the members that meet there together. Connecting only the first
 * match would leave a chain of single-point links that folds like a rope
 * instead of holding like a frame. */
export function autoJoin(builder, body) {
  if (body.shape !== 'rect' || body.kind === 'ground') return;
  const ends = beamEnds(body);
  for (const other of builder.world.bodies) {
    if (other === body || other.shape !== 'rect' || other.kind === 'ground') continue;
    const otherEnds = beamEnds(other);
    for (const end of ends) {
      for (const oEnd of otherEnds) {
        if (Math.hypot(end.x - oEnd.x, end.y - oEnd.y) < 22) {
          const joint = makeDistance(body, other, end.x, end.y, oEnd.x, oEnd.y, {
            breakForce: body.material === 'wood' || other.material === 'wood' ? 13000 : 30000,
            material: body.material,
            rigid: true,
          });
          builder.world.joints.push(joint);
          builder.history.push({ type: 'joint', joint, cost: 0 });
        }
      }
    }
  }
}

function beamEnds(body) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  const hw = body.w / 2;
  return [
    { x: body.x - hw * c, y: body.y - hw * s },
    { x: body.x + hw * c, y: body.y + hw * s },
  ];
}

/** Delete the part under the cursor (right-click / Delete key). */
export function deleteAt(builder, game, x, y) {
  const body = pickBody(builder.world, x, y);
  if (!body || body.kind === 'ground' || body.isStatic) return false;
  const cost = body.kind === 'beam' || body.kind === 'plate' || body.kind === 'wheel' || body.kind === 'tnt'
    ? partCostForBody(body)
    : 0;
  removeBody(builder.world, body);
  refundScrap(builder, game, cost);
  builder.history.push({ type: 'delete', body, cost });
  return true;
}

function partCostForBody(body) {
  if (body.kind === 'wheel') return PARTS.wheel.cost;
  if (body.kind === 'tnt') return PARTS.tnt.cost;
  if (body.kind === 'plate') return PARTS.plate.cost;
  return body.material === 'wood' ? PARTS.woodBeam.cost : PARTS.steelBeam.cost;
}

export function undo(builder, game) {
  const action = builder.history.pop();
  if (!action) return false;
  if (action.type === 'add') {
    removeBody(builder.world, action.body);
    refundScrap(builder, game, action.cost);
  } else if (action.type === 'joint') {
    const index = builder.world.joints.indexOf(action.joint);
    if (index !== -1) builder.world.joints.splice(index, 1);
    refundScrap(builder, game, action.cost);
  } else if (action.type === 'rope') {
    for (const link of action.segments) removeBody(builder.world, link);
    refundScrap(builder, game, action.cost);
  } else if (action.type === 'delete') {
    builder.world.bodies.push(action.body);
    spendScrap(builder, game, action.cost);
  }
  return true;
}

export function clearPlayerParts(builder, game) {
  // Keep the arena and the mission objects; remove everything the player built.
  const keep = [];
  for (const body of builder.world.bodies) {
    if (body.kind === 'ground' || body.kind === 'cargo' || body.kind === 'engine' || body.kind === 'tower' || body.kind === 'stone' || body.isStatic) {
      keep.push(body);
    } else {
      removeBody(builder.world, body);
    }
  }
  builder.world.bodies = keep;
  builder.world.joints = builder.world.joints.filter((j) => j.bodyA.isStatic || j.bodyB.isStatic);
  builder.history = [];
  game.scrap = game.level.budget === Infinity ? Infinity : game.level.budget;
}

function spendScrap(builder, game, cost) {
  if (game.level.budget !== Infinity) game.scrap -= cost;
  if (builder.onSpend) builder.onSpend(-cost);
}

function refundScrap(builder, game, cost) {
  if (game.level.budget !== Infinity) game.scrap += cost;
  if (builder.onSpend) builder.onSpend(cost);
}

export function bodyCenter(body) {
  return { x: body.x, y: body.y };
}

export { toLocal };
