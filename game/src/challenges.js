// The goals beyond free play: three challenges with visible results,
// plus the open yard. Each challenge sets the yard up (ground, chasm,
// pre-built tower), watches the build every step, and raises a banner
// when the player wins or loses.
//
// Modes: 'free' (open sandbox), 'bridge' (span the gap, drive the
// cart across), 'tower' (stack up to the line before the timer ends),
// 'demo' (knock the tower down with three wrecking balls).

import { CHALLENGE, FIELD } from './config.js';

const MODE_INFO = {
  free: {
    title: 'Free Play',
    hint: 'Build anything. Beams snap to joints — drag from one joint to the next.',
  },
  bridge: {
    title: 'Bridge the Gap',
    hint: 'Span the gap with beams, then press TEST CART. If it snaps, build it stronger.',
  },
  tower: {
    title: 'Tower High',
    hint: 'Stack parts above the red line before the timer ends — and hold them there.',
  },
  demo: {
    title: 'Demolition',
    hint: 'Click to drop a wrecking ball. Knock 70% of the tower down with 3 balls.',
  },
};

export function createChallenges(world, parts) {
  let mode = 'free';
  let banner = null;
  let bannerUntil = 0;
  let timer = 0;
  let testActive = false;
  let cart = null;
  let ballsLeft = 0;
  let lastDropAt = -100;
  let towerParticles = [];
  let towerHold = 0;
  let bestHeight = 0;
  let result = null;

  function readBest() {
    try {
      return JSON.parse(window.localStorage.getItem('tumbleyard.best') ?? '{}');
    } catch {
      return {};
    }
  }

  function saveBest(patch) {
    try {
      window.localStorage.setItem('tumbleyard.best', JSON.stringify({ ...readBest(), ...patch }));
    } catch {
      // Storage off: bests last this visit only.
    }
  }

  function ground(left = -40, right = FIELD.width + 40) {
    world.addSegment(left, FIELD.groundY, right, FIELD.groundY, { kind: 'ground' });
  }

  function setBanner(text, sub, good) {
    banner = { text, sub, good };
    bannerUntil = world.time + 4.5;
  }

  function setupFree() {
    ground();
    parts.addBox(240, FIELD.groundY - 24);
    parts.addBox(240, FIELD.groundY - 72);
    parts.addBox(288, FIELD.groundY - 24);
    parts.addBall(420, FIELD.groundY - 18);
    parts.addWheel(560, FIELD.groundY - 22);
    parts.addAnchor(820, 180);
    parts.addRope(820, 180, 860, 320);
  }

  function setupBridge() {
    // Two cliffs with a 160 px gap between them.
    world.addSegment(-40, FIELD.groundY, 560, FIELD.groundY, { kind: 'ground' });
    world.addSegment(720, FIELD.groundY, FIELD.width + 40, FIELD.groundY, { kind: 'ground' });
    world.addSegment(560, FIELD.groundY, 560, FIELD.groundY + 60, { kind: 'stone' });
    world.addSegment(720, FIELD.groundY, 720, FIELD.groundY + 60, { kind: 'stone' });
    testActive = false;
    cart = null;
  }

  function setupTower() {
    ground();
    timer = CHALLENGE.towerTime;
    towerHold = 0;
    bestHeight = 0;
  }

  function setupDemo() {
    ground();
    ballsLeft = CHALLENGE.demoBalls;
    towerParticles = [];
    // 2 px gaps between crates: touching faces must never embed.
    const xs = [860, 908, 956];
    const rows = [FIELD.groundY - 24, FIELD.groundY - 72, FIELD.groundY - 120];
    for (const y of rows) {
      for (const x of xs) {
        const box = parts.addBox(x, y);
        towerParticles.push(...box.particles);
      }
    }
    const beam = parts.addBeam(837, FIELD.groundY - 143, 979, FIELD.groundY - 143);
    towerParticles.push(...beam.particles);
    const ball = parts.addBall(908, FIELD.groundY - 159, 16);
    towerParticles.push(...ball.particles);
  }

  /** Switch mode: clear the yard and build the new challenge. */
  function setMode(next) {
    mode = next;
    result = null;
    banner = null;
    testActive = false;
    cart = null;
    parts.clear();
    world.segments.length = 0;
    world.debris.length = 0;
    if (next === 'bridge') setupBridge();
    else if (next === 'tower') setupTower();
    else if (next === 'demo') setupDemo();
    else setupFree();
    return MODE_INFO[next];
  }

  /** Spawn the cart and send it across the bridge. */
  function startBridgeTest() {
    if (mode !== 'bridge' || testActive || result) return false;
    cart = parts.addCart(300, FIELD.groundY - 38);
    testActive = true;
    return true;
  }

  /** Drop a wrecking ball at (x, y) in demolition mode. */
  /** Drop a wrecking ball over x. `fromY` is the drop height and
   *  `mass` the ball's weight: the default top-of-screen drop falls
   *  ~540 px and hits like a cannonball, scattering crates off the
   *  field; a lower, lighter drop still smashes the tower but leaves
   *  a rubble pile to look at. */
  function dropWreckingBall(x, fromY = 80, mass = 9) {
    if (mode !== 'demo' || result || ballsLeft <= 0) return false;
    ballsLeft -= 1;
    lastDropAt = world.time;
    parts.addBall(Math.max(60, Math.min(FIELD.width - 60, x)), fromY, 26, mass);
    return true;
  }

  function bridgeUpdate() {
    if (!testActive || !cart) return null;
    parts.driveCart(cart, 1);
    const front = cart.particles[0];
    const back = cart.particles[1];
    if (front.x > 780 && front.y < FIELD.groundY + 30) {
      testActive = false;
      result = 'win';
      parts.brakeCart(cart);
      const best = readBest();
      saveBest({ bridgeWins: (best.bridgeWins ?? 0) + 1 });
      setBanner('BRIDGE HELD!', 'The cart made it across. Beautiful engineering.', true);
      return { type: 'win', mode };
    }
    if (front.y > FIELD.groundY + 70 || back.y > FIELD.groundY + 70) {
      testActive = false;
      result = 'lose';
      setBanner('INTO THE GAP!', 'The bridge gave way. Brace it and try again.', false);
      return { type: 'lose', mode };
    }
    return null;
  }

  function towerUpdate(dt) {
    if (result) return null;
    timer -= dt;
    let top = FIELD.groundY;
    for (const p of world.particles) {
      if (p.pinned) continue;
      if (p.y < top) top = p.y;
    }
    const height = FIELD.groundY - top;
    if (height > bestHeight) {
      bestHeight = height;
      const best = readBest();
      if (bestHeight > (best.towerBest ?? 0)) saveBest({ towerBest: Math.round(bestHeight) });
    }
    if (top < CHALLENGE.towerLineY) {
      towerHold += dt;
      if (towerHold >= 2) {
        result = 'win';
        setBanner('TOWER HIGH!', `Held above the line — ${Math.round(height)} px tall.`, true);
        return { type: 'win', mode };
      }
    } else {
      towerHold = 0;
    }
    if (timer <= 0) {
      result = 'lose';
      setBanner("TIME'S UP!", `Best height ${Math.round(bestHeight)} px. Build faster!`, false);
      return { type: 'lose', mode };
    }
    return null;
  }

  function demoUpdate() {
    if (result) return null;
    const alive = towerParticles.filter((p) => world.particles.includes(p));
    if (alive.length === 0) return null;
    let fallen = 0;
    for (const p of alive) {
      if (p.y > FIELD.groundY - 60 || Math.abs(p.x - 908) > 180) fallen += 1;
    }
    if (fallen / alive.length >= 0.7) {
      result = 'win';
      const best = readBest();
      saveBest({ demoWins: (best.demoWins ?? 0) + 1 });
      setBanner('TOWER DOWN!', `${Math.round((fallen / alive.length) * 100)}% of the tower is rubble.`, true);
      return { type: 'win', mode };
    }
    if (ballsLeft === 0 && world.time - lastDropAt > 6) {
      result = 'lose';
      setBanner('OUT OF BALLS!', `${Math.round((fallen / alive.length) * 100)}% down — not enough.`, false);
      return { type: 'lose', mode };
    }
    return null;
  }

  /** Advance the active challenge one fixed step. Returns a win/lose event or null. */
  function update(dt) {
    if (mode === 'bridge') return bridgeUpdate();
    if (mode === 'tower') return towerUpdate(dt);
    if (mode === 'demo') return demoUpdate();
    return null;
  }

  function getState() {
    const best = readBest();
    return {
      mode,
      title: MODE_INFO[mode].title,
      hint: MODE_INFO[mode].hint,
      timer: mode === 'tower' ? Math.max(0, timer) : null,
      ballsLeft: mode === 'demo' ? ballsLeft : null,
      testActive,
      result,
      bestHeight,
      best,
      banner: banner && world.time < bannerUntil ? banner : null,
      chasm: mode === 'bridge' ? { x1: 560, x2: 720 } : null,
      heightLineY: mode === 'tower' ? CHALLENGE.towerLineY : null,
    };
  }

  return { setMode, startBridgeTest, dropWreckingBall, update, getState };
}
