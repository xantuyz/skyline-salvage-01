// Skyline Salvage — every tuning number, colour and part price in one place.
// The arena is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720, groundY: 664 };

/** The simulation's fixed step, in seconds: 60 updates a second. */
export const STEP = 1 / 60;
/** Gravity, px/s^2. */
export const GRAVITY = 1500;
/** Hard speed cap, px/s, so a chaotic scene can never explode numerically. */
export const MAX_SPEED = 1400;
/** Solver iterations per step (velocity), and positional correction passes. */
export const SOLVER_ITERATIONS = 12;
export const POSITIONAL_PASSES = 2;
/** How many bodies and joints the pools hold; the world never allocates mid-step. */
export const MAX_BODIES = 180;
export const MAX_JOINTS = 220;

export const GRID = 16;
export const SNAP_DEFAULT = true;

/** Materials: density (mass per px^2), friction, restitution, break force (N-ish). */
export const MATERIALS = {
  steel: { density: 0.0016, friction: 0.55, restitution: 0.08, breakForce: 30000, colour: '#7d8ea3' },
  wood: { density: 0.0009, friction: 0.7, restitution: 0.05, breakForce: 13000, colour: '#a4713b' },
  concrete: { density: 0.0032, friction: 0.9, restitution: 0.02, breakForce: 42000, colour: '#9a9a94' },
  rubber: { density: 0.0012, friction: 1.0, restitution: 0.25, breakForce: 20000, colour: '#2e2e33' },
  cargo: { density: 0.0011, friction: 0.6, restitution: 0.05, breakForce: 20000, colour: '#e8b93c' },
  tnt: { density: 0.001, friction: 0.6, restitution: 0.1, breakForce: 9000, colour: '#c23b2e' },
};

/** Part catalogue: the toolbar shows these, in this order. */
export const PARTS = {
  steelBeam: { key: '1', name: 'Steel Beam', kind: 'beam', material: 'steel', w: 96, h: 16, cost: 40, hint: 'Strong frame beam' },
  woodBeam: { key: '2', name: 'Wood Beam', kind: 'beam', material: 'wood', w: 96, h: 16, cost: 20, hint: 'Cheap, snaps first' },
  plate: { key: '3', name: 'Concrete Plate', kind: 'plate', material: 'concrete', w: 80, h: 32, cost: 60, hint: 'Heavy ballast' },
  wheel: { key: '4', name: 'Wheel', kind: 'wheel', material: 'rubber', r: 18, cost: 50, hint: 'Rolls when testing' },
  hinge: { key: '5', name: 'Hinge', kind: 'hinge', material: 'steel', r: 9, cost: 15, hint: 'Pin joint — click two parts' },
  rope: { key: '6', name: 'Rope', kind: 'rope', material: 'steel', cost: 10, hint: 'Drag from a beam to hang a line' },
  tnt: { key: '7', name: 'TNT Barrel', kind: 'tnt', material: 'tnt', w: 30, h: 38, cost: 30, hint: 'Boom on hard impact' },
  anchor: { key: '8', name: 'Anchor', kind: 'anchor', material: 'steel', r: 8, cost: 0, hint: 'Pins a part to the ground' },
  spring: { key: '9', name: 'Spring', kind: 'spring', material: 'steel', cost: 25, hint: 'Bouncy joint — click two parts' },
};

export const PART_ORDER = ['steelBeam', 'woodBeam', 'plate', 'wheel', 'hinge', 'rope', 'tnt', 'anchor', 'spring'];

/** Rope segments: each link is a short rigid rod, never a spring (springs wobble). */
export const ROPE = { links: 8, linkLength: 14, linkRadius: 4 };

/** Test-run motors. */
export const CART = { wheelSpeed: 4.5, maxTorque: 20000 };
export const CATAPULT = { armSpeed: 5.5, releaseAngle: 1.3 };

/** TNT blast. */
export const BLAST = { radius: 190, impulse: 620, debris: 26 };

export const PALETTE = {
  skyTop: '#2b2350',
  skyMid: '#8a4a6b',
  skyLow: '#e08a4e',
  sun: '#ffd27a',
  ground: '#3a3630',
  groundTop: '#57503f',
  hazard: '#f5c518',
  hazardDark: '#1c1a16',
  panel: 'rgba(18, 16, 22, 0.82)',
  panelEdge: '#f5c518',
  text: '#f4efe6',
  muted: '#b8ad97',
  accent: '#f5c518',
  green: '#58c96b',
  red: '#e5534b',
  ghost: 'rgba(96, 165, 250, 0.55)',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best stars per level are kept between visits (this browser only). */
export const BEST_KEY = 'skyline-salvage.stars';
