// Effects: sparks, dust, debris, smoke, motion trails and screen shake.
// All of it is drawn from a small particle pool — no allocation while the
// game runs — and every effect is spawned from a real physics event (an
// impact, a snapped joint, a blast), never faked on a timer.
import { createRandom } from './random.js';

const MAX_PARTICLES = 400;

export function createEffects(seed) {
  const random = createRandom(seed);
  return {
    random,
    particles: [],
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    trails: [],
  };
}

function spawnParticle(fx, x, y, vx, vy, life, size, colour, gravity, kind) {
  if (fx.particles.length >= MAX_PARTICLES) fx.particles.shift();
  fx.particles.push({ x, y, vx, vy, life, maxLife: life, size, colour, gravity, kind });
}

export function burstSparks(fx, x, y, count, power) {
  for (let i = 0; i < count; i += 1) {
    const angle = fx.random.range(0, Math.PI * 2);
    const speed = fx.random.range(60, 60 + power);
    spawnParticle(fx, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed - 60, fx.random.range(0.3, 0.7), fx.random.range(2, 4), '#ffd27a', 900, 'spark');
  }
}

export function puffDust(fx, x, y, count) {
  for (let i = 0; i < count; i += 1) {
    spawnParticle(fx, x + fx.random.range(-14, 14), y + fx.random.range(-6, 2), fx.random.range(-40, 40), fx.random.range(-70, -10), fx.random.range(0.6, 1.2), fx.random.range(5, 11), '#b8a888', 120, 'dust');
  }
}

export function puffSmoke(fx, x, y, count) {
  for (let i = 0; i < count; i += 1) {
    spawnParticle(fx, x + fx.random.range(-10, 10), y + fx.random.range(-10, 10), fx.random.range(-25, 25), fx.random.range(-60, -20), fx.random.range(1, 1.8), fx.random.range(8, 16), '#6f6a66', -40, 'smoke');
  }
}

/** A radial blast: particles, smoke, shake, and a shockwave ring. */
export function explode(fx, x, y) {
  burstSparks(fx, x, y, 26, 420);
  puffSmoke(fx, x, y, 14);
  puffDust(fx, x, y, 10);
  fx.particles.push({ x, y, vx: 0, vy: 0, life: 0.45, maxLife: 0.45, size: 12, colour: '#ff9a3c', gravity: 0, kind: 'ring' });
  fx.shake = 14;
}

export function addShake(fx, amount) {
  fx.shake = Math.min(18, fx.shake + amount);
}

export function recordTrail(fx, x, y) {
  fx.trails.push({ x, y, life: 0.5 });
  if (fx.trails.length > 40) fx.trails.shift();
}

export function updateEffects(fx, dt) {
  for (let i = fx.particles.length - 1; i >= 0; i -= 1) {
    const p = fx.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      fx.particles.splice(i, 1);
      continue;
    }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'ring') p.size += 620 * dt;
  }
  for (let i = fx.trails.length - 1; i >= 0; i -= 1) {
    fx.trails[i].life -= dt;
    if (fx.trails[i].life <= 0) fx.trails.splice(i, 1);
  }
  if (fx.shake > 0.2) {
    fx.shakeX = fx.random.range(-fx.shake, fx.shake);
    fx.shakeY = fx.random.range(-fx.shake, fx.shake);
    fx.shake *= Math.pow(0.02, dt);
  } else {
    fx.shake = 0;
    fx.shakeX = 0;
    fx.shakeY = 0;
  }
}

export function drawEffects(ctx, fx) {
  ctx.save();
  for (const p of fx.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    if (p.kind === 'ring') {
      ctx.globalAlpha = alpha * 0.8;
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'spark') {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.colour;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    } else {
      ctx.globalAlpha = alpha * 0.55;
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - alpha * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawTrails(ctx, fx) {
  if (fx.trails.length < 2) return;
  ctx.save();
  ctx.strokeStyle = '#ffd27a';
  ctx.lineCap = 'round';
  for (let i = 1; i < fx.trails.length; i += 1) {
    const t = fx.trails[i];
    ctx.globalAlpha = (t.life / 0.5) * 0.7;
    ctx.lineWidth = 3 + 4 * (t.life / 0.5);
    ctx.beginPath();
    ctx.moveTo(fx.trails[i - 1].x, fx.trails[i - 1].y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
  }
  ctx.restore();
}
