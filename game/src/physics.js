// The verlet engine: particles pulled by gravity, held together by
// distance constraints. Beams, boxes, wheels, ropes and cloth are all
// the same two ingredients, so a bridge, a tower and a catapult all
// collapse the same honest way.
//
// A particle keeps its current and previous position; velocity is the
// difference between them, so nothing stores a velocity at all. A
// constraint pulls two particles back toward their rest length, and
// snaps when it is stretched past its breaking strain. Static segments
// (ground, platforms, walls) are lines particles bounce off.

import { DAMPING, GRAVITY, MAX_SPEED, STEP, STRESS, SUBSTEPS } from './config.js';

let nextParticleId = 1;
let nextConstraintId = 1;

/** How many times constraints are relaxed per substep (stiffer = more). */
const RELAX = 8;

/** Bounce kept after a particle hits something (0 = dead stop). */
const RESTITUTION = 0.18;

/** An impact slower than this (px/s) makes no sound and no shake. */
const IMPACT_FLOOR = 220;

export function createWorld(options = {}) {
  const world = {
    gravity: options.gravity ?? GRAVITY,
    wind: 0,
    particles: [],
    constraints: [],
    segments: [],
    debris: [],
    events: [],
    shake: 0,
    time: 0,
    /** The highest strain any live constraint is under right now. */
    maxStrain: 0,
  };

  /** Add a particle. `part` is the id of the part that owns it. */
  function addParticle(x, y, opts = {}) {
    const p = {
      id: nextParticleId,
      x,
      y,
      px: x - (opts.vx ?? 0) * STEP,
      py: y - (opts.vy ?? 0) * STEP,
      r: opts.r ?? 6,
      invMass: opts.pinned ? 0 : 1 / (opts.mass ?? 1),
      pinned: !!opts.pinned,
      kind: opts.kind ?? 'wood',
      part: opts.part ?? 0,
      /** Every part id sharing this particle (joints belong to many). */
      owners: [opts.part ?? 0],
      refs: 1,
    };
    world.particles.push(p);
    return p;
  }

  /** Add a distance constraint between two particles. */
  function addConstraint(a, b, opts = {}) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const c = {
      id: nextConstraintId,
      a,
      b,
      rest: opts.rest ?? Math.hypot(dx, dy),
      stiffness: opts.stiffness ?? 1,
      breakStrain: opts.breakStrain ?? 0,
      kind: opts.kind ?? 'beam',
      part: opts.part ?? 0,
      strain: 0,
      hot: 0,
      alive: true,
    };
    world.constraints.push(c);
    return c;
  }

  /** Add a static segment (ground, platform, wall) particles bounce off. */
  function addSegment(x1, y1, x2, y2, opts = {}) {
    const s = { x1, y1, x2, y2, kind: opts.kind ?? 'ground' };
    world.segments.push(s);
    return s;
  }

  function removeConstraint(c) {
    c.alive = false;
  }

  /** Remove every constraint owned by part `partId`, and every particle
   *  whose last owner it was (shared joint particles survive while
   *  another part still references them). Arrays are spliced in place. */
  function removePart(partId) {
    for (let i = world.constraints.length - 1; i >= 0; i -= 1) {
      if (world.constraints[i].part === partId) world.constraints.splice(i, 1);
    }
    for (let i = world.particles.length - 1; i >= 0; i -= 1) {
      const p = world.particles[i];
      const at = p.owners.indexOf(partId);
      if (at < 0) continue;
      p.owners.splice(at, 1);
      p.refs -= 1;
      if (p.refs <= 0 && !p.pinned) world.particles.splice(i, 1);
    }
  }

  /** Share an existing particle with another part (beam joints snap here). */
  function shareParticle(p, partId) {
    if (!p.owners.includes(partId)) {
      p.owners.push(partId);
      p.refs += 1;
    }
    return p;
  }

  /** Spawn a few tumbling chips at (x, y) when something breaks. */
  function spawnDebris(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      world.debris.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - speed * 0.5,
        life: 0.9 + Math.random() * 0.6,
        size: 2 + Math.random() * 4,
        color,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 12,
      });
    }
    if (world.debris.length > 400) world.debris.splice(0, world.debris.length - 400);
  }

  function integrate(dt) {
    const ax = world.wind;
    const ay = world.gravity;
    const dt2 = dt * dt;
    // The most a particle may move in this substep: the speed cap.
    const maxMove = MAX_SPEED * dt;
    for (const p of world.particles) {
      if (p.pinned) continue;
      let vx = (p.x - p.px) * DAMPING;
      let vy = (p.y - p.py) * DAMPING;
      const speed = Math.hypot(vx, vy);
      if (speed > maxMove) {
        vx = (vx / speed) * maxMove;
        vy = (vy / speed) * maxMove;
      }
      p.px = p.x;
      p.py = p.y;
      p.x += vx + ax * dt2;
      p.y += vy + ay * dt2;
    }
  }

  function solveConstraints() {
    for (let iter = 0; iter < RELAX; iter += 1) {
      for (const c of world.constraints) {
        if (!c.alive) continue;
        const dx = c.b.x - c.a.x;
        const dy = c.b.y - c.a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = ((d - c.rest) / d) * c.stiffness;
        const w = c.a.invMass + c.b.invMass;
        if (w === 0) continue;
        const fa = (c.a.invMass / w) * diff;
        const fb = (c.b.invMass / w) * diff;
        c.a.x += dx * fa;
        c.a.y += dy * fa;
        c.b.x -= dx * fb;
        c.b.y -= dy * fb;
      }
    }
    // Measure strain after relaxing, and snap over-stretched constraints.
    world.maxStrain = 0;
    for (const c of world.constraints) {
      if (!c.alive) continue;
      const d = Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y);
      c.strain = (d - c.rest) / c.rest;
      if (c.strain > world.maxStrain) world.maxStrain = c.strain;
      if (c.breakStrain > 0 && c.strain > c.breakStrain) {
        c.hot += 1;
        if (c.hot >= 3) {
          c.alive = false;
          const mx = (c.a.x + c.b.x) / 2;
          const my = (c.a.y + c.b.y) / 2;
          spawnDebris(mx, my, '#d9a55f', 8, 160);
          world.events.push({ type: 'break', x: mx, y: my, part: c.part, strain: c.strain });
          world.shake = Math.min(world.shake + 2, 8);
        }
      } else if (c.strain < c.breakStrain * 0.5) {
        c.hot = 0;
      }
    }
  // Drop snapped constraints in place (the arrays are shared by reference,
  // so never reassign them: callers hold the same array objects).
  for (let i = world.constraints.length - 1; i >= 0; i -= 1) {
    if (!world.constraints[i].alive) world.constraints.splice(i, 1);
  }
}

  function collideParticleSegment(p, s) {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len2 = dx * dx + dy * dy || 0.0001;
    let t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = s.x1 + dx * t;
    const cy = s.y1 + dy * t;
    let nx = p.x - cx;
    let ny = p.y - cy;
    let d = Math.hypot(nx, ny);
    if (d >= p.r) return;
    if (d < 0.0001) {
      nx = 0;
      ny = -1;
      d = 1;
    }
    nx /= d;
    ny /= d;
    const push = p.r - d;
    p.x += nx * push;
    p.y += ny * push;
    // Bounce: reflect the normal part of the velocity.
    const vx = p.x - p.px;
    const vy = p.y - p.py;
    const vn = vx * nx + vy * ny;
    if (vn < 0) {
      const speed = -vn / STEP;
      p.px = p.x - (vx - nx * vn * (1 + RESTITUTION));
      p.py = p.y - (vy - ny * vn * (1 + RESTITUTION));
      if (speed > IMPACT_FLOOR && world.events.length < 8) {
        world.events.push({ type: 'impact', x: p.x, y: p.y, strength: Math.min(speed / 900, 1) });
        world.shake = Math.min(world.shake + speed / 260, 9);
      }
    }
    // Rolling friction: a touching particle drags a little along the
    // surface, so wheels spin as they roll and towers settle instead
    // of sliding forever.
    const tx = -ny;
    const ty = nx;
    const wvx = p.x - p.px;
    const wvy = p.y - p.py;
    const vt = wvx * tx + wvy * ty;
    p.px = p.x - (wvx - tx * vt * 0.006);
    p.py = p.y - (wvy - ty * vt * 0.006);
  }

  function collide() {
    const ps = world.particles;
    for (let i = 0; i < ps.length; i += 1) {
      const a = ps[i];
      for (let j = i + 1; j < ps.length; j += 1) {
        const b = ps[j];
        if (a.part !== 0 && a.part === b.part) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 0.0001) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const push = (min - d) / 2;
        const w = a.invMass + b.invMass;
        if (w === 0) continue;
        a.x -= nx * push * (a.invMass / w) * 2;
        a.y -= ny * push * (a.invMass / w) * 2;
        b.x += nx * push * (b.invMass / w) * 2;
        b.y += ny * push * (b.invMass / w) * 2;
      }
    }
    for (const p of ps) {
      if (p.pinned) continue;
      for (const s of world.segments) collideParticleSegment(p, s);
    }
    // Structural lines are surfaces too: a wheel must be able to roll
    // along a beam, and a ball must not pass through a crate's face.
    // (Ropes stay ghost-like: things pass through them, as they should.)
    for (const c of world.constraints) {
      if (!c.alive) continue;
      if (c.kind !== 'beam' && c.kind !== 'box-edge' && c.kind !== 'axle' && c.kind !== 'wheel-rim') continue;
      for (const p of ps) {
        if (p.pinned || p === c.a || p === c.b) continue;
        // A part never collides with its own lines: a wheel's rim sits
        // on its own chassis beam by design, and that contact would
        // pump energy into the wheel until it explodes.
        if (p.owners.includes(c.part)) continue;
        collideParticleSegment(p, { x1: c.a.x, y1: c.a.y, x2: c.b.x, y2: c.b.y, kind: 'beam' });
      }
    }
  }

  function stepDebris(dt) {
    for (const d of world.debris) {
      d.vy += GRAVITY * 0.6 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vr * dt;
      d.life -= dt;
    }
    for (let i = world.debris.length - 1; i >= 0; i -= 1) {
      const d = world.debris[i];
      if (d.life <= 0 || d.y > 760) world.debris.splice(i, 1);
    }
  }

  /** Advance the world one fixed step (1/60 s). Returns this step's events. */
  function step() {
    world.events = [];
    const dt = STEP / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s += 1) {
      integrate(dt);
      solveConstraints();
      collide();
    }
    stepDebris(STEP);
    world.shake *= 0.86;
    if (world.shake < 0.15) world.shake = 0;
    world.time += STEP;
    return world.events;
  }

  // Attach the methods to the world itself (never spread it: the scalar
  // fields like shake and time change every step, and a spread copy
  // would freeze them at their creation values).
  world.addParticle = addParticle;
  world.addConstraint = addConstraint;
  world.addSegment = addSegment;
  world.removeConstraint = removeConstraint;
  world.removePart = removePart;
  world.shareParticle = shareParticle;
  world.spawnDebris = spawnDebris;
  world.step = step;
  return world;
}

/** How stretched a constraint is, as a fraction of its rest length. */
export function strainOf(c) {
  return c.strain ?? 0;
}

/** True when a constraint is glowing under load (for the renderer). */
export function isStressed(c) {
  return c.strain > STRESS.warn;
}
