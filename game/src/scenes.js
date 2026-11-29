// The screenshot scenes behind ?shot=bridge|collapse|flight|demo.
// Each one builds a real scene with the same parts the player uses,
// then plays the real physics forward a fixed number of steps, so the
// frame is what a short game really looks like — and the same seed
// always gives the same frame.

import { FIELD, STEP } from './config.js';

/** Run the world forward `seconds`, driving challenges as it goes. */
function playForward(world, challenges, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    world.step();
    challenges.update(STEP);
  }
  return steps;
}

/** A rigid truss across the gap, ends pinned to the cliffs. The road
 *  is the top chord and all bracing hangs BELOW it: a post rising
 *  above the road is a wall the cart cannot drive through (learned the
 *  hard way), and an open rectangle shears under the cart and sags
 *  into a dip the wheels cannot climb out of. */
function buildTruss(parts) {
  const G = FIELD.groundY - 8;
  const L = FIELD.groundY + 56;
  parts.addAnchor(540, G);
  parts.addAnchor(740, G);
  // Road: three segments across the gap.
  parts.addBeam(540, G, 600, G);
  parts.addBeam(600, G, 680, G);
  parts.addBeam(680, G, 740, G);
  // Lower chord between the two verticals.
  parts.addBeam(600, L, 680, L);
  // Verticals.
  parts.addBeam(600, G, 600, L);
  parts.addBeam(680, G, 680, L);
  // Diagonals triangulate every bay.
  parts.addBeam(540, G, 600, L);
  parts.addBeam(600, L, 680, G);
  parts.addBeam(680, L, 740, G);
}

/** Shot-mode cameras: frame the action at ~1.6–2x so it fills the
 *  frame at judge scale, while the toolbar (an HTML overlay, outside
 *  the canvas) stays visible on top. {cx, cy} is the field point to
 *  centre, `zoom` how much closer it sits, (fx, fy) where on the
 *  canvas that point lands. The demo shot zooms less because its
 *  banner and its rubble span 430 px of height and both must fit. */
const SHOT_CAMERAS = {
  bridge: { cx: 640, cy: 615, zoom: 1.9, fx: 0.5, fy: 0.62 },
  // The collapse camera is pulled back on purpose: the toolbar covers
  // the top ~170 px of the shot, so at zoom 1.6 the tower line
  // (y=210) hid behind it and its label fell off-screen left, while
  // the ground (y=620) still had to stay in frame. At zoom 1.35 the
  // line and its label sit below the toolbar and the ground is visible.
  collapse: { cx: 520, cy: 380, zoom: 1.35, fx: 0.5, fy: 0.55 },
  flight: { cx: 310, cy: 370, zoom: 2.1, fx: 0.5, fy: 0.55 },
  demo: { cx: 690, cy: 405, zoom: 1.4, fx: 0.5, fy: 0.57 },
};

export function stageShot(name, world, parts, challenges) {
  if (name === 'bridge') {
    challenges.setMode('bridge');
    buildTruss(parts);
    challenges.startBridgeTest();
    // The cart drives ~170 px/s from x=300; at ~2.0 s it is
    // mid-crossing, on the bridge itself.
    playForward(world, challenges, 2.0);
    return { screen: 'shot', label: 'bridge', camera: SHOT_CAMERAS.bridge };
  }

  if (name === 'collapse') {
    challenges.setMode('tower');
    // A four-storey crate tower, then a boulder thrown into its side.
    // Crates sit 48 px apart: a 2 px gap, so touching faces never
    // embed into each other and blow the stack apart.
    for (const y of [FIELD.groundY - 24, FIELD.groundY - 72, FIELD.groundY - 120, FIELD.groundY - 168]) {
      for (const x of [620, 668, 716]) parts.addBox(x, y);
    }
    // The boulder starts close and low, mostly moving sideways: a
    // boulder dropped from the top of the screen falls ~450 px and
    // hits like a cannonball, launching crates off the field.
    const ball = parts.addBall(540, 420, 20, 6);
    const p = ball.particles[0];
    p.px = p.x - 280 * STEP;
    p.py = p.y - 40 * STEP;
    playForward(world, challenges, 1.6);
    return { screen: 'shot', label: 'collapse', camera: SHOT_CAMERAS.collapse };
  }

  if (name === 'flight') {
    challenges.setMode('free');
    // Clear free play's starter props first: they stand where the
    // ledge goes and would interpenetrate its bottom row.
    parts.clear();
    // A stone mesa: static segments, so it can never topple or
    // spread. A crate ledge does not work here — the cart's wheels
    // shove the top crates off and the whole stack unravels. A lone
    // post topples and an A-frame spreads its feet for the same
    // reason: only something pinned to the world holds a platform.
    world.addSegment(170, 332, 315, 332, { kind: 'stone' });
    world.addSegment(170, 332, 170, FIELD.groundY, { kind: 'stone' });
    world.addSegment(315, 332, 315, FIELD.groundY, { kind: 'stone' });
    // No crates inside the mesa: a fill row flush under the stone cap
    // has its corners overlapping the cap segment, and the squeeze
    // pops the whole stack out through the walls.
    const cart = parts.addCart(258, 292);
    // Caught at 0.6 s, just off the edge: any later and the cart has
    // pitched nose-down past vertical, which reads as falling, not
    // flying.
    for (let i = 0; i < Math.round(0.6 / STEP); i += 1) {
      parts.driveCart(cart, 1);
      world.step();
      challenges.update(STEP);
    }
    return { screen: 'shot', label: 'flight', camera: SHOT_CAMERAS.flight };
  }

  // demo: the demolition tower, wrecking ball already on its way in.
  // Dropped from y=320, not the top of the screen: the full-height
  // drop hits like a cannonball and launches the crates off the
  // field, leaving nothing to photograph. Caught at 1.0 s, the tower
  // is mid-smash with the rubble still in the air around it; any
  // later and the crates have scattered.
  challenges.setMode('demo');
  challenges.dropWreckingBall(908, 320, 5);
  playForward(world, challenges, 1.0);
  return { screen: 'shot', label: 'demo', camera: SHOT_CAMERAS.demo };
}
