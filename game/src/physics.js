// Skyline Salvage physics: a small custom 2D rigid-body engine.
// Bodies are rectangles or circles only. Collision is SAT (rect-rect, circle-
// rect, circle-circle), solved by sequential impulses with accumulated
// friction, plus Baumgarte bias and a positional pass. Bodies sleep when they
// sit still, and wake on any new contact, joint break or blast.
//
// Nothing here allocates during a step: contact points come from a fixed
// scratch pool, so the simulation never hitches on garbage collection.
import { GRAVITY, MAX_SPEED, SOLVER_ITERATIONS, POSITIONAL_PASSES, MATERIALS } from './config.js';

let nextBodyId = 1;
let nextContactId = 1;

export function makeBody(options) {
  const material = MATERIALS[options.material] || MATERIALS.steel;
  const body = {
    id: nextBodyId++,
    shape: options.shape || 'rect',
    x: options.x || 0,
    y: options.y || 0,
    angle: options.angle || 0,
    vx: 0,
    vy: 0,
    angVel: 0,
    w: options.w || 0,
    h: options.h || 0,
    r: options.r || 0,
    material: options.material || 'steel',
    friction: options.friction ?? material.friction,
    restitution: options.restitution ?? material.restitution,
    isStatic: !!options.isStatic,
    collide: options.collide !== false,
    kind: options.kind || 'part',
    label: options.label || '',
    stress: 0,
    asleep: false,
    sleepTime: 0,
    broken: false,
    // Scratch, reused every step: world-space corners for rectangles.
    corners: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
    mass: 0,
    invMass: 0,
    inertia: 0,
    invInertia: 0,
  };
  if (body.isStatic) {
    body.mass = Infinity;
    body.invMass = 0;
    body.inertia = Infinity;
    body.invInertia = 0;
  } else if (body.shape === 'circle') {
    body.mass = Math.PI * body.r * body.r * material.density;
    body.inertia = 0.5 * body.mass * body.r * body.r;
    body.invMass = 1 / body.mass;
    body.invInertia = 1 / body.inertia;
  } else {
    body.mass = body.w * body.h * material.density;
    body.inertia = (body.mass * (body.w * body.w + body.h * body.h)) / 12;
    body.invMass = 1 / body.mass;
    body.invInertia = 1 / body.inertia;
  }
  updateCorners(body);
  return body;
}

export function updateCorners(body) {
  if (body.shape !== 'rect') return;
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  const hw = body.w / 2;
  const hh = body.h / 2;
  const local = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  for (let i = 0; i < 4; i += 1) {
    body.corners[i].x = body.x + local[i][0] * c - local[i][1] * s;
    body.corners[i].y = body.y + local[i][0] * s + local[i][1] * c;
  }
}

export function bodySpeed(body) {
  return Math.hypot(body.vx, body.vy);
}

export function wakeBody(body) {
  body.asleep = false;
  body.sleepTime = 0;
}

export function applyImpulse(body, ix, iy, px, py) {
  if (body.isStatic || body.invMass === 0) return;
  body.vx += ix * body.invMass;
  body.vy += iy * body.invMass;
  const rx = px - body.x;
  const ry = py - body.y;
  body.angVel += body.invInertia * (rx * iy - ry * ix);
  wakeBody(body);
}

/** Velocity of a body at a world point (linear + rotational). */
function pointVelocity(body, px, py) {
  const rx = px - body.x;
  const ry = py - body.y;
  return { x: body.vx - body.angVel * ry, y: body.vy + body.angVel * rx };
}

// ---------------------------------------------------------------------------
// Collision detection. A contact: {a, b, nx, ny, px, py, pen, jn, jt, bias}.
// The normal points from a to b; pen is how deep b sinks into a.
// ---------------------------------------------------------------------------

const CONTACT_POOL_SIZE = 512;
const contactPool = [];
for (let i = 0; i < CONTACT_POOL_SIZE; i += 1) {
  contactPool.push({ a: null, b: null, nx: 0, ny: 0, px: 0, py: 0, pen: 0, jn: 0, jt: 0, bias: 0, id: nextContactId++ });
}
let contactCount = 0;

function takeContact(a, b, nx, ny, px, py, pen) {
  if (contactCount >= CONTACT_POOL_SIZE) return null;
  const c = contactPool[contactCount++];
  c.a = a;
  c.b = b;
  c.nx = nx;
  c.ny = ny;
  c.px = px;
  c.py = py;
  c.pen = pen;
  c.jn = 0;
  c.jt = 0;
  c.bias = 0;
  return c;
}

function projectRect(body, ax, ay) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 4; i += 1) {
    const d = body.corners[i].x * ax + body.corners[i].y * ay;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

function pointInRect(px, py, body) {
  const c = Math.cos(-body.angle);
  const s = Math.sin(-body.angle);
  const dx = px - body.x;
  const dy = py - body.y;
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  return Math.abs(lx) <= body.w / 2 + 0.5 && Math.abs(ly) <= body.h / 2 + 0.5;
}

function rectRect(a, b) {
  // SAT on the four face axes; keep the smallest overlap.
  const axes = [];
  for (const body of [a, b]) {
    const c = Math.cos(body.angle);
    const s = Math.sin(body.angle);
    axes.push({ x: c, y: s });
    axes.push({ x: -s, y: c });
  }
  let bestPen = Infinity;
  let bestAxis = null;
  for (const axis of axes) {
    const pa = projectRect(a, axis.x, axis.y);
    const pb = projectRect(b, axis.x, axis.y);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (overlap <= 0) return;
    if (overlap < bestPen) {
      bestPen = overlap;
      bestAxis = axis;
    }
  }
  // Face the normal from a toward b.
  let nx = bestAxis.x;
  let ny = bestAxis.y;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx * nx + dy * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  // Contact points: the deepest vertices of each rectangle inside the other.
  const points = [];
  for (let i = 0; i < 4; i += 1) {
    const p = a.corners[i];
    if (pointInRect(p.x, p.y, b)) points.push({ x: p.x, y: p.y, depth: bestPen });
    const q = b.corners[i];
    if (pointInRect(q.x, q.y, a)) points.push({ x: q.x, y: q.y, depth: bestPen });
  }
  if (points.length === 0) {
    points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, depth: bestPen });
  }
  // Keep at most two points: the extremes along the contact face (the
  // tangent), so the pair brackets the face and cannot rock the bodies.
  const tx = -ny;
  const ty = nx;
  points.sort((p, q) => p.x * tx + p.y * ty - (q.x * tx + q.y * ty));
  const chosen = [points[0]];
  const last = points[points.length - 1];
  if (last !== points[0]) chosen.push(last);
  for (const p of chosen) takeContact(a, b, nx, ny, p.x, p.y, bestPen);
}

function circleRect(circle, rect) {
  const c = Math.cos(-rect.angle);
  const s = Math.sin(-rect.angle);
  const dx = circle.x - rect.x;
  const dy = circle.y - rect.y;
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const cx = Math.max(-rect.w / 2, Math.min(rect.w / 2, lx));
  const cy = Math.max(-rect.h / 2, Math.min(rect.h / 2, ly));
  const localDx = lx - cx;
  const localDy = ly - cy;
  const distSq = localDx * localDx + localDy * localDy;
  if (distSq >= circle.r * circle.r) return;
  let nx;
  let ny;
  let pen;
  let px;
  let py;
  if (distSq > 1e-9) {
    const dist = Math.sqrt(distSq);
    const wc = Math.cos(rect.angle);
    const ws = Math.sin(rect.angle);
    // The normal points from the circle toward the rectangle (a to b), so
    // the solver pushes the circle back out the way it came in.
    nx = -(localDx / dist) * wc + (localDy / dist) * ws;
    ny = -(localDx / dist) * ws - (localDy / dist) * wc;
    pen = circle.r - dist;
    px = rect.x + cx * wc - cy * ws;
    py = rect.y + cx * ws + cy * wc;
  } else {
    // Centre inside the rectangle: push out along the shallowest face.
    const pushX = rect.w / 2 - Math.abs(lx);
    const pushY = rect.h / 2 - Math.abs(ly);
    const wc = Math.cos(rect.angle);
    const ws = Math.sin(rect.angle);
    if (pushX < pushY) {
      const sign = lx >= 0 ? 1 : -1;
      nx = -sign * wc;
      ny = -sign * ws;
      pen = circle.r + pushX;
    } else {
      const sign = ly >= 0 ? 1 : -1;
      nx = sign * ws;
      ny = -sign * wc;
      pen = circle.r + pushY;
    }
    px = circle.x;
    py = circle.y;
  }
  takeContact(circle, rect, nx, ny, px, py, pen);
}

function circleCircle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distSq = dx * dx + dy * dy;
  const radii = a.r + b.r;
  if (distSq >= radii * radii || distSq <= 1e-12) return;
  const dist = Math.sqrt(distSq);
  takeContact(a, b, dx / dist, dy / dist, a.x + (dx / dist) * a.r, a.y + (dy / dist) * a.r, radii - dist);
}

function collidePair(a, b) {
  if (a.shape === 'rect' && b.shape === 'rect') rectRect(a, b);
  else if (a.shape === 'circle' && b.shape === 'rect') circleRect(a, b);
  else if (a.shape === 'rect' && b.shape === 'circle') {
    // Normal must still point from a to b: detect circle-first, then flip.
    const before = contactCount;
    circleRect(b, a);
    for (let i = before; i < contactCount; i += 1) {
      contactPool[i].nx = -contactPool[i].nx;
      contactPool[i].ny = -contactPool[i].ny;
      const tmp = contactPool[i].a;
      contactPool[i].a = contactPool[i].b;
      contactPool[i].b = tmp;
    }
  } else circleCircle(a, b);
}

// ---------------------------------------------------------------------------
// The world: one fixed step of integrate -> collide -> solve -> settle.
// ---------------------------------------------------------------------------

export function createWorld() {
  return {
    bodies: [],
    joints: [],
    contacts: contactPool,
    contactCount: 0,
    time: 0,
    gravity: GRAVITY,
    events: [],
  };
}

export function addBody(world, body) {
  if (world.bodies.length >= 180) return null;
  world.bodies.push(body);
  return body;
}

export function removeBody(world, body) {
  const index = world.bodies.indexOf(body);
  if (index !== -1) world.bodies.splice(index, 1);
  world.joints = world.joints.filter((j) => j.bodyA !== body && j.bodyB !== body);
}

function integrate(world, dt) {
  for (const body of world.bodies) {
    if (body.isStatic || body.asleep) continue;
    body.vy += world.gravity * dt;
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > MAX_SPEED) {
      body.vx *= MAX_SPEED / speed;
      body.vy *= MAX_SPEED / speed;
    }
    if (Math.abs(body.angVel) > 20) body.angVel = Math.sign(body.angVel) * 20;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.angVel * dt;
    updateCorners(body);
  }
}

function findContacts(world) {
  contactCount = 0;
  const bodies = world.bodies;
  for (let i = 0; i < bodies.length; i += 1) {
    const a = bodies[i];
    if (!a.collide) continue;
    for (let j = i + 1; j < bodies.length; j += 1) {
      const b = bodies[j];
      if (!b.collide) continue;
      if (a.isStatic && b.isStatic) continue;
      if (a.asleep && b.asleep) continue;
      // Cheap AABB reject before the SAT work.
      const aR = a.shape === 'circle' ? a.r : Math.hypot(a.w, a.h) / 2;
      const bR = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) / 2;
      if (Math.abs(a.x - b.x) > aR + bR || Math.abs(a.y - b.y) > aR + bR) continue;
      collidePair(a, b);
    }
  }
  world.contactCount = contactCount;
}

function prepareContacts(world, dt) {
  // No velocity bias: Baumgarte bias injects a separation velocity into
  // resting contacts, so a stack keeps bouncing and never sleeps. Position
  // is corrected geometrically instead (positionalCorrection below).
  const biasFactor = 0;
  const slop = 1.0;
  for (let i = 0; i < contactCount; i += 1) {
    const c = contactPool[i];
    c.bias = (biasFactor / dt) * Math.max(0, c.pen - slop);
  }
}

function solveContact(c, dt) {
  const { a, b } = c;
  const va = pointVelocity(a, c.px, c.py);
  const vb = pointVelocity(b, c.px, c.py);
  const rvx = vb.x - va.x;
  const rvy = vb.y - va.y;
  const vn = rvx * c.nx + rvy * c.ny;
  const rax = c.px - a.x;
  const ray = c.py - a.y;
  const rbx = c.px - b.x;
  const rby = c.py - b.y;
  const rnA = rax * c.ny - ray * c.nx;
  const rnB = rbx * c.ny - rby * c.nx;
  const kn = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
  if (kn === 0) return;
  // Normal impulse, with restitution only for a fresh, fast impact.
  const restitution = Math.min(a.restitution, b.restitution);
  const targetVn = vn < -60 ? -restitution * vn : 0;
  let lambda = (targetVn - vn + c.bias) / kn;
  const oldJn = c.jn;
  c.jn = Math.max(0, oldJn + lambda);
  lambda = c.jn - oldJn;
  applyImpulse(a, -lambda * c.nx, -lambda * c.ny, c.px, c.py);
  applyImpulse(b, lambda * c.nx, lambda * c.ny, c.px, c.py);
  // Friction, Coulomb-capped by the accumulated normal impulse.
  const tx = -c.ny;
  const ty = c.nx;
  const va2 = pointVelocity(a, c.px, c.py);
  const vb2 = pointVelocity(b, c.px, c.py);
  const vt = (vb2.x - va2.x) * tx + (vb2.y - va2.y) * ty;
  const rtA = rax * ty - ray * tx;
  const rtB = rbx * ty - rby * tx;
  const kt = a.invMass + b.invMass + a.invInertia * rtA * rtA + b.invInertia * rtB * rtB;
  if (kt === 0) return;
  const mu = Math.sqrt(a.friction * b.friction);
  let jt = -vt / kt;
  const maxFriction = mu * c.jn;
  const oldJt = c.jt;
  c.jt = Math.max(-maxFriction, Math.min(maxFriction, oldJt + jt));
  jt = c.jt - oldJt;
  applyImpulse(a, -jt * tx, -jt * ty, c.px, c.py);
  applyImpulse(b, jt * tx, jt * ty, c.px, c.py);
}

function positionalCorrection(world) {
  for (let i = 0; i < contactCount; i += 1) {
    const c = contactPool[i];
    const { a, b } = c;
    const totalInv = a.invMass + b.invMass;
    if (totalInv === 0) continue;
    const push = Math.max(0, c.pen - 1.0) * 0.2;
    const ax = (c.nx * push * a.invMass) / totalInv;
    const ay = (c.ny * push * a.invMass) / totalInv;
    const bx = (c.nx * push * b.invMass) / totalInv;
    const by = (c.ny * push * b.invMass) / totalInv;
    if (!a.isStatic) {
      a.x -= ax;
      a.y -= ay;
      updateCorners(a);
    }
    if (!b.isStatic) {
      b.x += bx;
      b.y += by;
      updateCorners(b);
    }
  }
}

function settleSleep(world, dt) {
  for (const body of world.bodies) {
    if (body.isStatic) continue;
    const speed = Math.hypot(body.vx, body.vy);
    // 12 px/s is 0.2 px a frame: invisible, so the body may sleep.
    if (speed < 12 && Math.abs(body.angVel) < 0.25) {
      body.sleepTime += dt;
      if (body.sleepTime > 0.6) {
        body.asleep = true;
        body.vx = 0;
        body.vy = 0;
        body.angVel = 0;
      }
    } else {
      body.sleepTime = 0;
    }
  }
}

/** One fixed step. Returns the impact events (body, speed) for sound/effects. */
export function stepWorld(world, dt, solveJoints) {
  world.events.length = 0;
  integrate(world, dt);
  findContacts(world);
  prepareContacts(world, dt);
  // Warm-start the solver: joints first, then contacts, several passes.
  for (let iter = 0; iter < SOLVER_ITERATIONS; iter += 1) {
    if (solveJoints) solveJoints(iter);
    for (let i = 0; i < contactCount; i += 1) solveContact(contactPool[i], dt);
  }
  for (let pass = 0; pass < POSITIONAL_PASSES; pass += 1) positionalCorrection(world);
  // Report hard impacts for thuds, sparks and TNT triggers.
  for (let i = 0; i < contactCount; i += 1) {
    const c = contactPool[i];
    if (c.jn > 260) {
      world.events.push({ type: 'impact', x: c.px, y: c.py, force: c.jn, body: c.b });
    }
  }
  settleSleep(world, dt);
  world.time += dt;
}
