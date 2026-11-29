// The renderer: one canvas, one fixed 1280x720 view, scaled to the window.
// It paints the sunset yard (gradient sky, sun, crane silhouettes, scrap
// piles), the arena (ground, gap, hazard edges, target pad), every body in
// its material with stress tinting, every joint and rope, the ghost preview
// while building, and the particle effects on top.
import { FIELD, PALETTE } from './config.js';
import { drawCircleBody, drawHazard, drawRectBody, stressColour } from './textures.js';
import { drawEffects, drawTrails } from './effects.js';
import { toWorld } from './constraints.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_TEST = 'test';
export const SCREEN_RESULT = 'result';

// The bottom toolbar (DOM) reserves this many CSS pixels at the foot of
// the screen; the field is scaled to cover the rest, bottom-aligned to the
// toolbar's top edge, so the ground and the machines are never hidden
// behind the toolbar. The top of the sky is cropped instead — empty
// gradient, nothing the player needs.
export const TOOLBAR_H = 120;

// Shot framing: in ?shot= mode the camera zooms into the action band
// (the machines live at the bottom of the field, under a lot of empty
// sky), so the built structure fills the frame instead of hiding behind
// the toolbar. Normal play keeps the fixed full-field view.
export const SHOT_FRAMES = {
  bridge: { cx: 640, cy: 600, zoom: 1.35 },
  crane: { cx: 660, cy: 540, zoom: 1.25 },
  catapult: { cx: 640, cy: 560, zoom: 1.2 },
  collapse: { cx: 640, cy: 600, zoom: 1.35 },
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, offsetX: 0, offsetY: 0 };
  const renderer = { ctx, view, canvas, resize, shotFrame: null };
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const viewH = rect.height - TOOLBAR_H;
    if (renderer.shotFrame) {
      // Zoomed view: field point (cx, cy) lands in the middle of the
      // visible area above the toolbar.
      const f = renderer.shotFrame;
      const scaleCss = f.zoom;
      view.scale = scaleCss * dpr;
      view.offsetX = (rect.width / 2 - f.cx * scaleCss) * dpr;
      view.offsetY = (viewH / 2 - f.cy * scaleCss) * dpr;
      return;
    }
    const scaleCss = Math.max(rect.width / FIELD.width, viewH / FIELD.height);
    view.scale = scaleCss * dpr;
    view.offsetX = ((rect.width - FIELD.width * scaleCss) / 2) * dpr;
    view.offsetY = (viewH - FIELD.height * scaleCss) * dpr;
  }
  window.addEventListener('resize', resize);
  resize();
  return renderer;
}

export function drawScene(renderer, game) {
  const { ctx, view } = renderer;
  const fx = game.fx;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#14101c';
  ctx.fillRect(0, 0, renderer.canvas.width, renderer.canvas.height);
  ctx.translate(view.offsetX + (fx.shakeX || 0) * view.scale, view.offsetY + (fx.shakeY || 0) * view.scale);
  ctx.scale(view.scale, view.scale);
  drawSky(ctx, game);
  drawBackdrop(ctx, game);
  drawArena(ctx, game);
  drawTrails(ctx, fx);
  drawBodies(ctx, game);
  drawJoints(ctx, game);
  drawEffects(ctx, fx);
  drawGhost(ctx, game);
  ctx.restore();
}

function drawSky(ctx, game) {
  const gradient = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  gradient.addColorStop(0, PALETTE.skyTop);
  gradient.addColorStop(0.55, PALETTE.skyMid);
  gradient.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Low sun, half behind the yard's silhouette.
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath();
  ctx.arc(1010, 470, 64, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 210, 122, 0.25)';
  ctx.beginPath();
  ctx.arc(1010, 470, 96, 0, Math.PI * 2);
  ctx.fill();
  // A few drifting clouds, fixed per level seed so shots are stable.
  ctx.fillStyle = 'rgba(244, 239, 230, 0.10)';
  for (const cloud of game.clouds) {
    ctx.beginPath();
    ctx.ellipse(cloud.x, cloud.y, cloud.w, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBackdrop(ctx, game) {
  // Distant crane silhouettes and the yard's scrap piles, all in dusk purple.
  ctx.fillStyle = 'rgba(43, 35, 80, 0.85)';
  for (const crane of game.backdropCranes) {
    ctx.fillRect(crane.x, 300, 10, 364);
    ctx.fillRect(crane.x, 300, crane.arm, 10);
    ctx.beginPath();
    ctx.moveTo(crane.x, 300);
    ctx.lineTo(crane.x + crane.arm, 310);
    ctx.lineTo(crane.x + crane.arm, 316);
    ctx.lineTo(crane.x, 310);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(crane.x + crane.arm - 14, 310, 26, 18);
  }
  ctx.fillStyle = 'rgba(30, 26, 52, 0.9)';
  for (const pile of game.scrapPiles) {
    ctx.beginPath();
    ctx.moveTo(pile.x - 70, FIELD.groundY);
    ctx.lineTo(pile.x - 20, FIELD.groundY - 46);
    ctx.lineTo(pile.x + 30, FIELD.groundY - 58);
    ctx.lineTo(pile.x + 70, FIELD.groundY);
    ctx.closePath();
    ctx.fill();
  }
}

function drawArena(ctx, game) {
  const level = game.levelState;
  const groundY = FIELD.groundY;
  // Ground slabs are bodies; paint the dirt strip under the whole field so
  // the gap still reads as a hole, not as the page background.
  ctx.fillStyle = PALETTE.ground;
  ctx.fillRect(0, groundY + 56, FIELD.width, FIELD.height - groundY - 56);
  ctx.fillStyle = PALETTE.groundTop;
  ctx.fillRect(0, groundY + 28, FIELD.width, 28);
  // The crane level's pit, the catapult level's target zone, the bridge gap.
  if (level.meta.id === 'bridge') {
    ctx.fillStyle = '#241a2e';
    ctx.fillRect(380, groundY, 480, 56);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(380, groundY, 480, 10);
    drawHazard(ctx, 372, groundY + 24, 16, 8);
    drawHazard(ctx, 852, groundY + 24, 16, 8);
  }
  if (level.meta.id === 'crane' && level.pad) {
    drawHazard(ctx, level.pad.x - level.pad.w / 2, level.pad.y - 4, level.pad.w, 12);
    ctx.fillStyle = '#58c96b';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DROP ZONE', level.pad.x, level.pad.y - 16);
  }
  if (level.meta.id === 'catapult') {
    ctx.fillStyle = 'rgba(229, 83, 75, 0.9)';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TARGET TOWER', 1010, groundY - 284);
  }
  // Ground slab bodies carry their own concrete paint; edge stripes mark
  // where the player may anchor.
  for (const body of game.world.bodies) {
    if (body.kind !== 'ground') continue;
    ctx.fillStyle = '#57503f';
    ctx.fillRect(body.x - body.w / 2, body.y - body.h / 2, body.w, body.h);
    ctx.fillStyle = '#3a3630';
    ctx.fillRect(body.x - body.w / 2, body.y + body.h / 2 - 10, body.w, 10);
    drawHazard(ctx, body.x - body.w / 2, body.y - body.h / 2, body.w, 8);
  }
}

function drawBodies(ctx, game) {
  for (const body of game.world.bodies) {
    if (body.kind === 'ground' || body.kind === 'rope') continue;
    if (body.shape === 'circle') drawCircleBody(ctx, body);
    else drawRectBody(ctx, body, game.fx.random);
    // Stress glow: a hot outline on the most loaded parts.
    const stress = body.stress || 0;
    if (stress > 0.55) {
      ctx.save();
      ctx.globalAlpha = (stress - 0.55) * 1.6;
      ctx.strokeStyle = stressColour(stress);
      ctx.lineWidth = 3;
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle);
      if (body.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, body.r + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(-body.w / 2 - 3, -body.h / 2 - 3, body.w + 6, body.h + 6);
      }
      ctx.restore();
    }
  }
  // Rope links are small dots along the line between their joints.
  ctx.fillStyle = '#8a6f4d';
  for (const body of game.world.bodies) {
    if (body.kind !== 'rope') continue;
    ctx.beginPath();
    ctx.arc(body.x, body.y, body.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawJoints(ctx, game) {
  for (const joint of game.world.joints) {
    const pa = toWorld(joint.bodyA, joint.localA);
    const pb = toWorld(joint.bodyB, joint.localB);
    const stress = joint.stress || 0;
    if (joint.type === 'revolute') {
      ctx.fillStyle = stress > 0.55 ? stressColour(stress) : '#c8ccd4';
      ctx.strokeStyle = 'rgba(20, 16, 12, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1c1a16';
      ctx.beginPath();
      ctx.arc((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (joint.type === 'distance') {
      ctx.strokeStyle = stress > 0.55 ? stressColour(stress) : 'rgba(200, 204, 212, 0.85)';
      ctx.lineWidth = stress > 0.55 ? 3.5 : 2;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    } else if (joint.type === 'spring') {
      ctx.strokeStyle = '#58c96b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      const segments = 6;
      for (let i = 0; i <= segments; i += 1) {
        const t = i / segments;
        const x = pa.x + (pb.x - pa.x) * t;
        const y = pa.y + (pb.y - pa.y) * t + (i % 2 === 0 ? 0 : 6);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
}

function drawGhost(ctx, game) {
  const builder = game.builder;
  // The ghost blueprint of the last design, shown after a collapse.
  if (game.showBlueprint && game.blueprintGhost.length > 0) {
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = '#60a5fa';
    ctx.strokeStyle = '#dbeafe';
    ctx.lineWidth = 1.5;
    for (const spec of game.blueprintGhost) {
      ctx.save();
      ctx.translate(spec.x, spec.y);
      ctx.rotate((spec.angle * Math.PI) / 180);
      ctx.fillRect(-spec.w / 2, -spec.h / 2, spec.w, spec.h);
      ctx.strokeRect(-spec.w / 2, -spec.h / 2, spec.w, spec.h);
      ctx.restore();
    }
    ctx.restore();
  }
  if (!builder || !builder.ghost || game.screen !== SCREEN_PLAY) return;
  const ghost = builder.ghost;
  ctx.save();
  ctx.globalAlpha = builder.ghostOk ? 0.65 : 0.3;
  ctx.translate(ghost.x, ghost.y);
  ctx.rotate(ghost.angle);
  ctx.fillStyle = builder.ghostOk ? '#60a5fa' : '#e5534b';
  ctx.strokeStyle = '#f4efe6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(-ghost.w / 2, -ghost.h / 2, ghost.w, ghost.h);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  if (builder.pendingJoint) {
    ctx.save();
    ctx.strokeStyle = '#f5c518';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(builder.pendingJoint.x, builder.pendingJoint.y);
    ctx.lineTo(ghost.x, ghost.y);
    ctx.stroke();
    ctx.restore();
  }
  if (builder.pendingRope) {
    ctx.save();
    ctx.strokeStyle = '#f5c518';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(builder.pendingRope.x, builder.pendingRope.y);
    ctx.lineTo(ghost.x, ghost.y);
    ctx.stroke();
    ctx.restore();
  }
}
