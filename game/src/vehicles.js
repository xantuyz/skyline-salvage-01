// Vehicle presets: the machines the challenges run on, assembled from the
// same parts and joints the player builds with. A cart is a chassis on two
// motorised wheels; a catapult is a hinged arm with a counterweight; a crane
// is a tower, a jib and a rope with a magnetic hook.
import { CART, CATAPULT, ROPE } from './config.js';
import { makeBody } from './physics.js';
import { makeDistance, makeRevolute, makeRope } from './constraints.js';
import { spawnCargo, spawnStone } from './parts.js';

/** The cargo cart: chassis + two driven wheels + a crate on the back.
 * Big wheels on a wide base: they roll over the small valleys a loaded
 * beam deck sags into instead of dropping in and stalling the cart. */
export function buildCart(world, x, y) {
  // y is the ground line: wheels sit on it, chassis above them, crate on top.
  const chassis = makeBody({ shape: 'rect', x, y: y - 44, w: 86, h: 14, material: 'steel', kind: 'cart' });
  const wheelL = makeBody({ shape: 'circle', x: x - 34, y: y - 22, r: 22, material: 'rubber', kind: 'wheel' });
  const wheelR = makeBody({ shape: 'circle', x: x + 34, y: y - 22, r: 22, material: 'rubber', kind: 'wheel' });
  const crate = spawnCargo(x, y - 63);
  world.bodies.push(chassis, wheelL, wheelR, crate);
  const joints = [];
  for (const wheel of [wheelL, wheelR]) {
    const joint = makeRevolute(chassis, wheel, wheel.x, wheel.y, {
      breakForce: 40000,
      motorSpeed: 0,
      maxMotorTorque: CART.maxTorque,
      material: 'steel',
    });
    world.joints.push(joint);
    joints.push(joint);
  }
  // The crate rides in the bed: a light pin so it stays put on bumps.
  const crateJoint = makeRevolute(chassis, crate, crate.x, crate.y + 10, { breakForce: 9000, material: 'wood' });
  world.joints.push(crateJoint);
  joints.push(crateJoint);
  return { chassis, wheels: [wheelL, wheelR], crate, joints };
}

/** Switch the cart's wheel motors on or off (on during a test run). */
export function setCartDrive(cart, on) {
  for (const joint of cart.joints) {
    if (joint.type === 'revolute' && joint.bodyB.kind === 'wheel') {
      joint.motorSpeed = on ? CART.wheelSpeed : 0;
    }
  }
}

/** The catapult: a wheeled base, a long arm on a hinge, a counterweight, a stone. */
export function buildCatapult(world, x, y) {
  // y is the ground line. The arm starts tilted down-left (angle -0.55) and
  // swings up and over to the right when fired; the stone leaves at the top.
  const base = makeBody({ shape: 'rect', x, y: y - 40, w: 110, h: 16, material: 'steel', kind: 'catapult-base' });
  const wheelL = makeBody({ shape: 'circle', x: x - 36, y: y - 16, r: 16, material: 'rubber', kind: 'wheel' });
  const wheelR = makeBody({ shape: 'circle', x: x + 36, y: y - 16, r: 16, material: 'rubber', kind: 'wheel' });
  const hingeX = x + 18;
  const hingeY = y - 100;
  const arm = makeBody({ shape: 'rect', x: hingeX - 47, y: hingeY + 29, angle: -0.55, w: 170, h: 12, material: 'wood', kind: 'catapult-arm' });
  const weight = makeBody({ shape: 'rect', x: hingeX + 26, y: hingeY - 16, w: 52, h: 40, material: 'concrete', kind: 'counterweight' });
  const stone = spawnStone(hingeX - 119, hingeY + 73);
  world.bodies.push(base, wheelL, wheelR, arm, weight, stone);
  const joints = [];
  for (const wheel of [wheelL, wheelR]) {
    const joint = makeRevolute(base, wheel, wheel.x, wheel.y, { breakForce: 40000, material: 'steel' });
    world.joints.push(joint);
    joints.push(joint);
  }
  const hinge = makeRevolute(base, arm, hingeX, hingeY, {
    breakForce: 50000,
    motorSpeed: 0,
    maxMotorTorque: 300000,
    material: 'steel',
  });
  world.joints.push(hinge);
  joints.push(hinge);
  // The stone rides in the cup, pinned to the arm until release: a loose
  // stone slides off the arm mid-swing, falls at the catapult's feet and
  // gets kicked along the ground instead of flying at the tower.
  const stoneJoint = makeRevolute(arm, stone, stone.x, stone.y, { breakForce: 50000, material: 'steel' });
  world.joints.push(stoneJoint);
  joints.push(stoneJoint);
  // The counterweight hangs off the arm's short end.
  const weightJoint = makeRevolute(arm, weight, weight.x, weight.y - 18, { breakForce: 50000, material: 'steel' });
  world.joints.push(weightJoint);
  joints.push(weightJoint);
  return { base, arm, hinge, weight, stone, stoneJoint, joints, fired: false, released: false };
}

/**
 * Drive the catapult through its shot: the motor swings the arm up (the
 * counterweight's gravity helps), and once the arm passes the release
 * angle the stone is free to fly toward the tower.
 */
export function updateCatapult(catapult, dt, world) {
  if (!catapult.fired) return;
  if (!catapult.released) {
    catapult.hinge.motorSpeed = CATAPULT.armSpeed;
    if (catapult.arm.angle > CATAPULT.releaseAngle) {
      catapult.hinge.motorSpeed = 0;
      catapult.released = true;
      // Free the stone from the cup, then fling it: fast enough to reach
      // the tower's base from the arm tip, with an arc that peaks high.
      if (world && catapult.stoneJoint) {
        const index = world.joints.indexOf(catapult.stoneJoint);
        if (index !== -1) world.joints.splice(index, 1);
        catapult.stoneJoint = null;
      }
      catapult.stone.vx = 680;
      catapult.stone.vy = -720;
    }
  }
}

/** The crane: a tower, a jib on a hinge, and a rope with a magnetic hook. */
export function buildCrane(world, x, y) {
  // The tower is anchored to the ground (static): a free-standing mast
  // would tip over the moment the hook takes a load. Only the jib swings.
  const tower = makeBody({ shape: 'rect', x, y: y - 110, w: 22, h: 220, material: 'steel', kind: 'crane-tower', isStatic: true });
  const jib = makeBody({ shape: 'rect', x: x + 90, y: y - 208, w: 210, h: 14, material: 'steel', kind: 'crane-jib' });
  const counterJib = makeBody({ shape: 'rect', x: x - 50, y: y - 208, w: 120, h: 14, material: 'steel', kind: 'crane-jib' });
  const ballast = makeBody({ shape: 'rect', x: x - 110, y: y - 182, w: 64, h: 48, material: 'concrete', kind: 'counterweight' });
  world.bodies.push(tower, jib, counterJib, ballast);
  const joints = [];
  const top = makeRevolute(tower, jib, x, y - 208, { breakForce: 50000, material: 'steel' });
  world.joints.push(top);
  joints.push(top);
  const back = makeRevolute(tower, counterJib, x, y - 208, { breakForce: 50000, material: 'steel' });
  world.joints.push(back);
  joints.push(back);
  const ballastJoint = makeRevolute(counterJib, ballast, ballast.x, ballast.y - 16, { breakForce: 50000, material: 'steel' });
  world.joints.push(ballastJoint);
  joints.push(ballastJoint);
  // A brace locks the jib horizontal: a counterweight alone cannot hold
  // it — it over-balances when the hook is empty and under-balances under
  // load. The brace, the hinge and the tower form a rigid triangle.
  const brace = makeDistance(tower, jib, x, y - 150, x + 90, y - 208, { breakForce: 50000, material: 'steel', rigid: true });
  world.joints.push(brace);
  joints.push(brace);
  // The rope hangs from the jib tip; the hook is a small heavy circle.
  // Long enough to reach the engine block down in its pit: the jib tip
  // sits 200 px above the ground and the pit is ~310 px from the tip, so
  // the rope needs ~26 links (364 px) with slack to spare. A shorter rope
  // could never touch the engine at all. The rope is draped, not dropped
  // straight down: it falls to the floor, then lies along the ground
  // toward the pit, so the hook rests on the floor by the engine instead
  // of spawning buried inside the ground slab (a straight 364 px drop
  // would put the hook 180 px under the floor, where no drag can reach it).
  const tipX = x + 185;
  const tipY = y - 200;
  const ropeLinks = 26;
  const groundRestY = y - 12;
  const dropLinks = Math.max(1, Math.floor((groundRestY - tipY) / ROPE.linkLength));
  const segments = makeRope(world, jib, tipX, tipY, ropeLinks, ROPE.linkLength, (i) => {
    if (i < dropLinks) return { x: tipX, y: tipY + (i + 1) * ROPE.linkLength };
    return { x: tipX + (i - dropLinks + 1) * ROPE.linkLength, y: groundRestY };
  });
  // The crane's rope lies on the floor, so its links must rest on it:
  // non-colliding links would sag straight through the ground slab and
  // drag the hook back under the floor. (Player-built ropes keep the
  // default non-colliding links.)
  for (const seg of segments) seg.collide = true;
  const last = segments[segments.length - 1];
  const hook = makeBody({ shape: 'circle', x: last.x + ROPE.linkLength, y: groundRestY, r: 10, material: 'steel', kind: 'hook' });
  hook.mass = 2.5;
  hook.invMass = 1 / 2.5;
  world.bodies.push(hook);
  const hookJoint = makeDistance(last, hook, last.x, last.y, hook.x, hook.y, { breakForce: 40000, material: 'steel' });
  world.joints.push(hookJoint);
  joints.push(hookJoint);
  return { tower, jib, hook, segments, joints, attached: null };
}

/**
 * The hook's magnet: when it touches the engine block during a test, the
 * block pins to the hook until the player drops it over the pad.
 */
export function updateCraneMagnet(crane, world) {
  if (crane.attached) return;
  for (const body of world.bodies) {
    if (body.kind !== 'engine') continue;
    if (Math.hypot(body.x - crane.hook.x, body.y - crane.hook.y) < 34) {
      const joint = makeRevolute(crane.hook, body, crane.hook.x, crane.hook.y, { breakForce: 20000, material: 'steel' });
      world.joints.push(joint);
      crane.attached = { body, joint };
      return true;
    }
  }
  return false;
}

/** Drop whatever the hook is carrying. */
export function dropCraneLoad(crane, world) {
  if (!crane.attached) return false;
  const index = world.joints.indexOf(crane.attached.joint);
  if (index !== -1) world.joints.splice(index, 1);
  crane.attached = null;
  return true;
}
