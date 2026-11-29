// Joints: the glue that makes bridges, cranes and catapults possible.
// A revolute joint pins two anchor points together; a distance joint holds
// two anchors a fixed length apart (a rigid rod); a rope is a chain of small
// point masses linked by distance joints — rigid rods, never springs, so it
// cannot oscillate itself apart. A motor spins a revolute joint at a target
// speed. Every joint reports the force it carries, which feeds the stress
// colouring, and snaps when overloaded for ten steps in a row.
import { applyImpulse, makeBody, updateCorners, wakeBody } from './physics.js';
import { MATERIALS } from './config.js';

let nextJointId = 1;

export function makeRevolute(bodyA, bodyB, ax, ay, options = {}) {
  const joint = {
    id: nextJointId++,
    type: 'revolute',
    bodyA,
    bodyB,
    // Anchor offsets in each body's local frame.
    localA: toLocal(bodyA, ax, ay),
    localB: toLocal(bodyB, ax, ay),
    breakForce: options.breakForce ?? 30000,
    motorSpeed: options.motorSpeed ?? 0,
    maxMotorTorque: options.maxMotorTorque ?? 0,
    material: options.material || 'steel',
    // A joint's stiffness is its bias factor: wood is softer than steel,
    // so it stretches further under the same load and snaps first.
    // Kept small: the positional correction below does the heavy lifting,
    // and a large velocity bias would pump energy into the structure.
    biasFactor: options.biasFactor ?? (options.material === 'wood' ? 0.2 : 0.5),
    breakGap: Math.max(8, Math.min(40, (options.breakForce ?? 30000) / 1200)),
    stress: 0,
    lastForce: 0,
    lastGap: 0,
    overloadSteps: 0,
    broken: false,
    impulseX: 0,
    impulseY: 0,
  };
  return joint;
}

export function makeDistance(bodyA, bodyB, ax, ay, bx, by, options = {}) {
  const joint = {
    id: nextJointId++,
    type: 'distance',
    bodyA,
    bodyB,
    localA: toLocal(bodyA, ax, ay),
    localB: toLocal(bodyB, bx, by),
    restLength: Math.hypot(bx - ax, by - ay),
    breakForce: options.breakForce ?? 30000,
    material: options.material || 'steel',
    biasFactor: options.biasFactor ?? (options.material === 'wood' ? 0.2 : 0.5),
    breakGap: Math.max(8, Math.min(40, (options.breakForce ?? 30000) / 1200)),
    // A beam-to-beam joint also resists the two beams folding at the node:
    // it remembers the angle they met at and springs back toward it, so a
    // truss holds its shape instead of sagging into a catenary. Rope links
    // are not rigid — they must stay floppy.
    rigid: options.rigid ?? false,
    restAngle: bodyB.angle - bodyA.angle,
    stress: 0,
    lastForce: 0,
    lastGap: 0,
    overloadSteps: 0,
    broken: false,
    impulse: 0,
  };
  return joint;
}

export function makeSpring(bodyA, bodyB, ax, ay, bx, by, options = {}) {
  const joint = makeDistance(bodyA, bodyB, ax, ay, bx, by, options);
  joint.type = 'spring';
  joint.stiffness = options.stiffness ?? 0.35;
  joint.restLength = options.restLength ?? joint.restLength;
  return joint;
}

export function toLocal(body, wx, wy) {
  const c = Math.cos(-body.angle);
  const s = Math.sin(-body.angle);
  const dx = wx - body.x;
  const dy = wy - body.y;
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

export function toWorld(body, local) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return { x: body.x + local.x * c - local.y * s, y: body.y + local.x * s + local.y * c };
}

function anchorVelocity(body, local) {
  const world = toWorld(body, local);
  const rx = world.x - body.x;
  const ry = world.y - body.y;
  return { x: body.vx - body.angVel * ry, y: body.vy + body.angVel * rx, wx: world.x, wy: world.y };
}

function solveRevolute(joint, dt, iter) {
  const { bodyA: a, bodyB: b } = joint;
  const pa = anchorVelocity(a, joint.localA);
  const pb = anchorVelocity(b, joint.localB);
  const rvx = pb.x - pa.x;
  const rvy = pb.y - pa.y;
  // 2x2 effective-mass matrix for the point-to-point constraint.
  const rax = pa.wx - a.x;
  const ray = pa.wy - a.y;
  const rbx = pb.wx - b.x;
  const rby = pb.wy - b.y;
  const k11 = a.invMass + b.invMass + a.invInertia * ray * ray + b.invInertia * rby * rby;
  const k12 = -a.invInertia * rax * ray - b.invInertia * rbx * rby;
  const k22 = a.invMass + b.invMass + a.invInertia * rax * rax + b.invInertia * rbx * rbx;
  const det = k11 * k22 - k12 * k12;
  if (Math.abs(det) < 1e-9) return;
  // Baumgarte bias pulls the anchors back together when they drift apart:
  // the constraint wants the gap to close, so the bias opposes the drift.
  const biasX = joint.biasFactor * (pb.wx - pa.wx) / dt;
  const biasY = joint.biasFactor * (pb.wy - pa.wy) / dt;
  const rhsX = -rvx - biasX;
  const rhsY = -rvy - biasY;
  const lambdaX = (k22 * rhsX - k12 * rhsY) / det;
  const lambdaY = (-k12 * rhsX + k11 * rhsY) / det;
  joint.impulseX += lambdaX;
  joint.impulseY += lambdaY;
  joint.lastForce = Math.hypot(joint.impulseX, joint.impulseY) / dt;
  applyImpulse(a, -lambdaX, -lambdaY, pa.wx, pa.wy);
  applyImpulse(b, lambdaX, lambdaY, pb.wx, pb.wy);
  // Motor: drive the relative spin toward the target speed, torque-capped.
  // Applied once per step (first pass only), never once per iteration.
  // This is a velocity constraint, not a spring: the impulse needed to
  // reach the target in one step is computed from the wheel's inertia and
  // capped by maxMotorTorque, so a heavy cart still gets up to speed
  // quickly instead of crawling. A fixed torque gain would be far too
  // weak for a wheel that has to push a loaded cart.
  // The impulse is applied to the driven body (the wheel / the arm) only:
  // the equal-and-opposite reaction on the chassis would pitch a light
  // cart backwards into a wheelie the moment the motor spins up, while
  // the ground contact already holds the chassis in place.
  if (iter === 0 && joint.maxMotorTorque > 0 && joint.motorSpeed !== 0) {
    const relAngVel = b.angVel - a.angVel;
    const want = joint.motorSpeed - relAngVel;
    if (b.invInertia > 0) {
      let impulse = want / b.invInertia;
      const maxImpulse = joint.maxMotorTorque * dt;
      impulse = Math.max(-maxImpulse, Math.min(maxImpulse, impulse));
      if (!b.isStatic) b.angVel += impulse * b.invInertia;
    }
  }
}

function solveDistance(joint, dt, springy, iter) {
  const { bodyA: a, bodyB: b } = joint;
  const pa = anchorVelocity(a, joint.localA);
  const pb = anchorVelocity(b, joint.localB);
  let dx = pb.wx - pa.wx;
  let dy = pb.wy - pa.wy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return;
  dx /= dist;
  dy /= dist;
  const rvx = pb.x - pa.x;
  const rvy = pb.y - pa.y;
  const vn = rvx * dx + rvy * dy;
  const rax = pa.wx - a.x;
  const ray = pa.wy - a.y;
  const rbx = pb.wx - b.x;
  const rby = pb.wy - b.y;
  const rnA = rax * dy - ray * dx;
  const rnB = rbx * dy - rby * dx;
  const k = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
  if (k === 0) return;
  const stretch = dist - joint.restLength;
  let lambda;
  if (springy) {
    // Soft spring: only a fraction of the correction each pass.
    lambda = (-vn - joint.stiffness * stretch * 60) / k * 0.5;
  } else {
    // Rigid rod: correct the velocity error and close the stretch.
    const bias = joint.biasFactor * stretch / dt;
    lambda = (-vn - bias) / k;
  }
  joint.impulse += lambda;
  joint.lastForce = Math.abs(joint.impulse) / dt;
  applyImpulse(a, -lambda * dx, -lambda * dy, pa.wx, pa.wy);
  applyImpulse(b, lambda * dx, lambda * dy, pb.wx, pb.wy);
  // Rigid beam joints also resist folding: a soft angular spring pulls the
  // two beams back toward the angle they met at. Without it a truss sags
  // into a catenary and a cart cannot drive over the tilted, stepped deck.
  // Applied once per step so the iteration count does not multiply it.
  if (joint.rigid && iter === 0) {
    let angleErr = (b.angle - a.angle) - joint.restAngle;
    while (angleErr > Math.PI) angleErr -= Math.PI * 2;
    while (angleErr < -Math.PI) angleErr += Math.PI * 2;
    const invI = a.invInertia + b.invInertia;
    if (invI > 0 && Math.abs(angleErr) > 1e-4) {
      // Stiffness in torque per radian; strong enough to hold a truss
      // shape, soft enough to let a beam flex and snap under overload.
      const torque = -angleErr * 90000;
      const impulse = torque * dt;
      const capped = Math.max(-4000, Math.min(4000, impulse));
      if (!a.isStatic) a.angVel -= capped * a.invInertia;
      if (!b.isStatic) b.angVel += capped * b.invInertia;
    }
  }
}

/** Solve one joint for one solver pass; called from the world's step loop. */
export function solveJoint(joint, dt, iter = 0) {
  if (joint.broken) return;
  if (joint.type === 'revolute') solveRevolute(joint, dt, iter);
  else if (joint.type === 'distance') solveDistance(joint, dt, false, iter);
  else if (joint.type === 'spring') solveDistance(joint, dt, true, iter);
}

/**
 * Positional correction for joints: after the velocity solve, pull the
 * anchors back together geometrically (25% of the gap per step, split by
 * inverse mass). This closes joint gaps without injecting velocity, so a
 * stiff structure cannot pump itself into a spin the way a large velocity
 * bias can. Call once per step, after stepWorld.
 */
export function correctJointPositions(world) {
  for (const joint of world.joints) {
    if (joint.broken) continue;
    const pa = toWorld(joint.bodyA, joint.localA);
    const pb = toWorld(joint.bodyB, joint.localB);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    let cx;
    let cy;
    if (joint.type === 'revolute') {
      cx = dx;
      cy = dy;
    } else {
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) continue;
      const stretch = dist - joint.restLength;
      cx = (dx / dist) * stretch;
      cy = (dy / dist) * stretch;
    }
    const totalInv = joint.bodyA.invMass + joint.bodyB.invMass;
    if (totalInv === 0) continue;
    const factor = 1.0;
    const aShare = (joint.bodyA.invMass / totalInv) * factor;
    const bShare = (joint.bodyB.invMass / totalInv) * factor;
    if (!joint.bodyA.isStatic) {
      joint.bodyA.x += cx * aShare;
      joint.bodyA.y += cy * aShare;
      updateCorners(joint.bodyA);
    }
    if (!joint.bodyB.isStatic) {
      joint.bodyB.x -= cx * bShare;
      joint.bodyB.y -= cy * bShare;
      updateCorners(joint.bodyB);
    }
  }
}

/**
 * After a full step, update stress and break overloaded joints.
 * Breaking is judged on the joint's stretch, not on its impulse: the
 * accumulated impulse overcounts on redundant trusses (the solver never
 * fully converges there), while a joint that is genuinely overloaded
 * stretches visibly and keeps stretching. Stress colouring reads the same
 * stretch, so a beam turns red before it snaps.
 * Returns the joints that snapped this step (for sparks and sound).
 */
export function postStepJoints(world, dt) {
  const snapped = [];
  for (const joint of world.joints) {
    if (joint.broken) continue;
    // How far the joint has stretched from its rest pose, in pixels.
    const pa = toWorld(joint.bodyA, joint.localA);
    const pb = toWorld(joint.bodyB, joint.localB);
    let gap;
    if (joint.type === 'revolute') {
      gap = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    } else {
      const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      gap = Math.abs(dist - joint.restLength);
    }
    joint.lastGap = gap;
    // A joint at its strength limit slips, so its gap grows; a joint well
    // within its strength holds a small gap. Stress colouring reads the
    // stretch, so a beam turns red before it snaps.
    joint.stress = Math.min(1, gap / joint.breakGap);
    if (gap > joint.breakGap) {
      joint.overloadSteps += 1;
      // Ten steps of sustained overload (about 1/6 s): a brief impact
      // spike must not snap a joint, but a structure that is genuinely
      // too weak snaps.
      if (joint.overloadSteps >= 10) {
        joint.broken = true;
        snapped.push(joint);
        wakeBody(joint.bodyA);
        wakeBody(joint.bodyB);
      }
    } else {
      joint.overloadSteps = 0;
    }
    // Reset the per-step accumulator: each step rebuilds its force from
    // scratch (no warm start — carrying the impulse across steps proved
    // unstable for rotating anchors in this solver).
    joint.impulseX = 0;
    joint.impulseY = 0;
    joint.impulse = 0;
    joint.lastForce = 0;
  }
  if (snapped.length > 0) {
    world.joints = world.joints.filter((j) => !j.broken);
  }
  return snapped;
}

/** A rope: `links` small masses hung from `anchorBody` at (ax, ay). */
export function makeRope(world, anchorBody, ax, ay, links, linkLength, place) {
  const segments = [];
  let previous = anchorBody;
  let prevX = ax;
  let prevY = ay;
  for (let i = 0; i < links; i += 1) {
    // By default the links hang straight down; `place` may drape them
    // along another path (the crane drapes its rope along the floor).
    const p = place ? place(i, ax, ay) : { x: ax, y: ay + (i + 1) * linkLength };
    const x = p.x;
    const y = p.y;
    const link = makeBody({
      shape: 'circle',
      x,
      y,
      r: 4,
      material: 'steel',
      kind: 'rope',
      collide: false,
    });
    // Rope links are light so they follow, not drag.
    link.mass = 0.35;
    link.invMass = 1 / 0.35;
    link.inertia = 0.5 * 0.35 * 16;
    link.invInertia = 1 / link.inertia;
    world.bodies.push(link);
    const joint = makeDistance(previous, link, prevX, prevY, x, y, {
      breakForce: MATERIALS.steel.breakForce,
      material: 'steel',
    });
    world.joints.push(joint);
    segments.push(link);
    previous = link;
    prevX = x;
    prevY = y;
  }
  return segments;
}
