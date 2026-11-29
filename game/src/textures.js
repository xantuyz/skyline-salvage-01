// Procedural material drawing: every part is painted from code, so the yard
// looks built and heavy instead of flat. Steel gets rivets and weld seams,
// wood gets grain, concrete gets speckle, TNT gets its stencil label, cargo
// gets a stencil mark. Stress tints the whole part toward red as its joints
// approach their breaking point.
import { MATERIALS } from './config.js';

/** Stress colour: green -> yellow -> orange -> red as load grows. */
export function stressColour(stress) {
  if (stress < 0.35) return null; // Unstressed parts keep their material colour.
  if (stress < 0.55) return '#e8c832';
  if (stress < 0.75) return '#e88a2e';
  return '#e5483c';
}

/** Paint a rectangle body in its material, with a stress tint if loaded. */
export function drawRectBody(ctx, body, random) {
  const w = body.w;
  const h = body.h;
  ctx.save();
  ctx.translate(body.x, body.y);
  ctx.rotate(body.angle);
  const material = MATERIALS[body.material] || MATERIALS.steel;
  ctx.fillStyle = material.colour;
  ctx.strokeStyle = 'rgba(20, 16, 12, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.rect(-w / 2, -h / 2, w, h);
  ctx.fill();
  ctx.stroke();
  if (body.material === 'steel') drawSteelDetail(ctx, w, h);
  else if (body.material === 'wood') drawWoodDetail(ctx, w, h);
  else if (body.material === 'concrete') drawConcreteDetail(ctx, w, h, random);
  else if (body.material === 'tnt') drawTntDetail(ctx, w, h);
  else if (body.material === 'cargo') drawCargoDetail(ctx, w, h);
  const stress = body.stress || 0;
  const tint = stressColour(stress);
  if (tint) {
    ctx.globalAlpha = 0.25 + stress * 0.45;
    ctx.fillStyle = tint;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Paint a circle body (wheel, stone, hook) in its material. */
export function drawCircleBody(ctx, body) {
  ctx.save();
  ctx.translate(body.x, body.y);
  ctx.rotate(body.angle);
  if (body.kind === 'wheel') {
    ctx.fillStyle = '#26262b';
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, body.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8b93a3';
    ctx.beginPath();
    ctx.arc(0, 0, body.r * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4a4f5a';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * body.r * 0.92, Math.sin(a) * body.r * 0.92);
      ctx.stroke();
    }
  } else if (body.kind === 'hook') {
    ctx.fillStyle = '#c8ccd4';
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, body.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e5483c';
    ctx.beginPath();
    ctx.arc(0, 0, body.r * 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (body.kind === 'rope') {
    ctx.fillStyle = '#8a6f4d';
    ctx.beginPath();
    ctx.arc(0, 0, body.r, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Stone, engine block wheel and anything else round.
    ctx.fillStyle = (MATERIALS[body.material] || MATERIALS.concrete).colour;
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, body.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-body.r * 0.6, 0);
    ctx.lineTo(body.r * 0.6, 0);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSteelDetail(ctx, w, h) {
  // Weld seam down the middle, rivets near the ends.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 6, 0);
  ctx.lineTo(w / 2 - 6, 0);
  ctx.stroke();
  ctx.fillStyle = 'rgba(20, 20, 26, 0.55)';
  const rx = w / 2 - 10;
  ctx.beginPath();
  ctx.arc(-rx, 0, 2.5, 0, Math.PI * 2);
  ctx.arc(rx, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  // Rust freckles.
  ctx.fillStyle = 'rgba(120, 70, 30, 0.35)';
  ctx.fillRect(-w / 4, -h / 2 + 2, 8, 3);
  ctx.fillRect(w / 5, h / 2 - 5, 10, 3);
}

function drawWoodDetail(ctx, w, h) {
  ctx.strokeStyle = 'rgba(90, 55, 20, 0.55)';
  ctx.lineWidth = 1.5;
  for (const y of [-h / 4, 0, h / 4]) {
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 4, y);
    ctx.bezierCurveTo(-w / 6, y + 2, w / 6, y - 2, w / 2 - 4, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(60, 35, 12, 0.6)';
  ctx.fillRect(-w / 2 + 3, -h / 2 + 2, 3, h - 4);
  ctx.fillRect(w / 2 - 6, -h / 2 + 2, 3, h - 4);
}

function drawConcreteDetail(ctx, w, h, random) {
  ctx.fillStyle = 'rgba(40, 40, 36, 0.4)';
  const seed = Math.floor(w * 7 + h * 13);
  for (let i = 0; i < 8; i += 1) {
    const px = -w / 2 + ((seed * (i + 3) * 37) % Math.max(1, w - 8));
    const py = -h / 2 + ((seed * (i + 5) * 53) % Math.max(1, h - 6));
    ctx.fillRect(px, py, 2.5, 2.5);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 4, -h / 2 + 3);
  ctx.lineTo(w / 2 - 4, -h / 2 + 3);
  ctx.stroke();
}

function drawTntDetail(ctx, w, h) {
  ctx.fillStyle = '#f4efe6';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TNT', 0, 0);
  ctx.strokeStyle = 'rgba(244, 239, 230, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
}

function drawCargoDetail(ctx, w, h) {
  ctx.strokeStyle = 'rgba(60, 45, 10, 0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2, h / 2);
  ctx.moveTo(w / 2, -h / 2);
  ctx.lineTo(-w / 2, h / 2);
  ctx.stroke();
  ctx.fillStyle = '#3c2d0a';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CARGO', 0, 0);
}

/** A hazard stripe band, for ground edges and the target pad. */
export function drawHazard(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#f5c518';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#1c1a16';
  for (let i = -h; i < w + h; i += 24) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + h, y);
    ctx.lineTo(x + i + h + 12, y);
    ctx.lineTo(x + i + 12, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
