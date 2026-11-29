// Part definitions: what each toolbar item becomes in the world.
// A part is a body (or a body plus a joint) plus the scrap it costs and the
// way it draws. Placement rules live in builder.js; vehicles.js assembles
// the preset machines from these same parts.
import { PARTS } from './config.js';
import { makeBody } from './physics.js';

export function partDef(id) {
  return PARTS[id];
}

export function partCost(id) {
  return PARTS[id] ? PARTS[id].cost : 0;
}

/** Create the body for a placeable part at (x, y, angle). Joints are added later. */
export function spawnPartBody(partId, x, y, angle) {
  const def = PARTS[partId];
  if (!def) return null;
  if (def.kind === 'beam' || def.kind === 'plate') {
    return makeBody({ shape: 'rect', x, y, angle, w: def.w, h: def.h, material: def.material, kind: def.kind });
  }
  if (def.kind === 'wheel') {
    return makeBody({ shape: 'circle', x, y, r: def.r, material: 'rubber', kind: 'wheel' });
  }
  if (def.kind === 'tnt') {
    return makeBody({ shape: 'rect', x, y, angle, w: def.w, h: def.h, material: 'tnt', kind: 'tnt' });
  }
  if (def.kind === 'hinge' || def.kind === 'anchor') {
    // Hinges and anchors are markers, not bodies; the builder turns them into joints.
    return makeBody({ shape: 'circle', x, y, r: def.r, material: 'steel', kind: def.kind, isStatic: def.kind === 'anchor', collide: false });
  }
  return null;
}

/** A cargo crate: the mission object, never bought from the toolbar. */
export function spawnCargo(x, y) {
  // A low flatbed load: the cart must fit under a bridge's top chord, so
  // the cargo rides low instead of towering over the chassis.
  return makeBody({ shape: 'rect', x, y, w: 44, h: 24, material: 'cargo', kind: 'cargo', label: 'CARGO' });
}

/** A stone for the catapult: heavy, round, built to fly. */
export function spawnStone(x, y) {
  return makeBody({ shape: 'circle', x, y, r: 14, material: 'concrete', kind: 'stone' });
}

/** The rusted engine block the crane has to lift. */
export function spawnEngineBlock(x, y) {
  return makeBody({ shape: 'rect', x, y, w: 64, h: 44, material: 'steel', kind: 'engine', label: 'ENGINE' });
}

/** A target-tower block for the catapult challenge. */
export function spawnTowerBlock(x, y, w, h) {
  return makeBody({ shape: 'rect', x, y, w, h, material: 'wood', kind: 'tower' });
}

/** A static ground slab for a level: part of the arena, not a player part. */
export function spawnGroundSlab(x, y, w, h) {
  return makeBody({ shape: 'rect', x, y, w, h, material: 'concrete', kind: 'ground', isStatic: true });
}
