// Every tuning number and colour for Tumbleyard, in one place.
// The yard is a fixed 1280x720 logical field; the renderer scales it to
// the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720, groundY: 620 };

/** The simulation's fixed step, in seconds: 60 updates a second. */
export const STEP = 1 / 60;

/** Verlet substeps per fixed step: more substeps, stiffer structures. */
export const SUBSTEPS = 3;

/** Downward pull on every particle, in pixels per second squared. */
export const GRAVITY = 1500;

/** Air drag applied to velocity each step (1 = no drag). */
export const DAMPING = 0.999;

/** Fastest any particle may travel, in pixels per second. Verlet
 *  solvers create energy when a squeezed particle is pushed out of a
 *  deep overlap, and without a cap a wrecking-ball hit launches
 *  crates clean off the field. 900 px/s is well above anything the
 *  game itself throws (cart 170, boulder ~520, wrecking ball ~700),
 *  so it only ever bites on those solver explosions. */
export const MAX_SPEED = 900;

/** Grid snap for beam placement, in pixels. */
export const SNAP = 20;

/** Beam placement limits, in pixels. */
export const BEAM = { minLen: 40, maxLen: 340, halfThick: 7 };

/** How much a beam may stretch (as a fraction of its rest length) before
 *  it starts to glow red, and the strain at which it snaps. */
export const STRESS = { warn: 0.02, snap: 0.09 };

/** Cart that drives across the bridge in the bridge challenge. */
export const CART = { speed: 170, wheelRadius: 16 };

/** The three challenge timers and targets. */
export const CHALLENGE = {
  towerTime: 60,
  towerLineY: 210,
  demoBalls: 3,
  demoFallY: 500,
};

export const PALETTE = {
  skyTop: '#7ec8f2',
  skyMid: '#bfe6f7',
  skyBottom: '#f7e8c8',
  sun: '#ffd94d',
  cloud: 'rgba(255,255,255,0.85)',
  ground: '#8a6b46',
  groundTop: '#6fae4e',
  grass: '#5d9c42',
  wood: '#b07a3f',
  woodDark: '#7d5527',
  woodLight: '#d9a55f',
  woodStress: '#d92b1f',
  metal: '#5b6b7a',
  metalLight: '#9fb0c0',
  rope: '#c9a86a',
  crate: '#c98f4a',
  crateDark: '#96682c',
  boulder: '#6e6e78',
  boulderDark: '#4a4a52',
  wheel: '#3d4450',
  wheelHub: '#c9a86a',
  panel: '#2c2417',
  panelEdge: '#57452a',
  text: '#fff7e8',
  muted: '#d8c9a8',
  accent: '#ffb03a',
  danger: '#e5484d',
  good: '#46c26a',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best results are kept between visits (this browser only). */
export const BEST_KEY = 'tumbleyard.best';
