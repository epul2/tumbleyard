// Part factories: every thing the player can build is assembled from the
// engine's particles and constraints. A part owns its particles and
// constraints, so the eraser can take it away again; beam joints snap
// onto nearby particles, so structures join into one build.
//
// Part ids are handed out here; the renderer, the challenges and the
// input all talk about parts by id, never by raw particle.

import { BEAM, CART, STEP, STRESS, SUBSTEPS } from './config.js';

let nextPartId = 1;

/** How close (px) a beam end must be to snap onto an existing joint. */
const SNAP_JOINT = 16;

export function createParts(world) {
  const parts = new Map();

  function register(kind, particles, constraints, extra = {}) {
    const part = { id: nextPartId, kind, particles, constraints, ...extra };
    nextPartId += 1;
    parts.set(part.id, part);
    return part;
  }

  /** The particle nearest (x, y) within `dist`, or null. Anchors count:
   *  they exist to be snapped onto. */
  function nearestParticle(x, y, dist) {
    let best = null;
    let bestD = dist;
    for (const p of world.particles) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** A joint particle at (x, y): snap onto a nearby one, or make a new one. */
  function joint(x, y, partId, kind = 'wood') {
    const near = nearestParticle(x, y, SNAP_JOINT);
    if (near) return world.shareParticle(near, partId);
    return world.addParticle(x, y, { r: 6, mass: 1, kind, part: partId });
  }

  /** A wooden beam between two points. Ends snap onto nearby joints. */
  function addBeam(x1, y1, x2, y2) {
    const id = nextPartId;
    const a = joint(x1, y1, id);
    const b = joint(x2, y2, id);
    const c = world.addConstraint(a, b, {
      stiffness: 1,
      breakStrain: STRESS.snap,
      kind: 'beam',
      part: id,
    });
    return register('beam', [a, b], [c], { x1, y1, x2, y2, len: Math.hypot(x2 - x1, y2 - y1) });
  }

  /** A wooden crate: four corners, four edges, two diagonals. Tough.
   *  `angle` rotates the crate (R toggles 0° / 45° while placing). */
  function addBox(x, y, size = 46, angle = 0) {
    const id = nextPartId;
    const h = size / 2;
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const corners = [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ].map(([cx, cy]) => world.addParticle(x + cx * cos - cy * sin, y + cx * sin + cy * cos, {
      r: 5,
      mass: 1,
      kind: 'wood',
      part: id,
    }));
    const cons = [];
    const link = (i, j, kind, breakStrain) => {
      cons.push(world.addConstraint(corners[i], corners[j], {
        stiffness: 1,
        breakStrain,
        kind,
        part: id,
      }));
    };
    link(0, 1, 'box-edge', 0.14);
    link(1, 2, 'box-edge', 0.14);
    link(2, 3, 'box-edge', 0.14);
    link(3, 0, 'box-edge', 0.14);
    link(0, 2, 'box-diag', 0.2);
    link(1, 3, 'box-diag', 0.2);
    return register('box', corners, cons, { x, y, size });
  }

  /** A heavy boulder: one big particle that loves to knock things over. */
  function addBall(x, y, r = 18, mass = 3.5) {
    const id = nextPartId;
    const p = world.addParticle(x, y, { r, mass, kind: 'boulder', part: id });
    return register('ball', [p], [], { x, y, r });
  }

  /** A wheel: hub plus a ring of rim particles, spokes and a rim band. */
  function addWheel(x, y, r = 22) {
    const id = nextPartId;
    const hub = world.addParticle(x, y, { r: 6, mass: 1.2, kind: 'wheel', part: id });
    const rim = [];
    const spokes = 8;
    for (let i = 0; i < spokes; i += 1) {
      const a = (i / spokes) * Math.PI * 2;
      rim.push(world.addParticle(x + Math.cos(a) * r, y + Math.sin(a) * r, {
        r: 5,
        mass: 0.4,
        kind: 'wheel',
        part: id,
      }));
    }
    const cons = [];
    for (let i = 0; i < spokes; i += 1) {
      cons.push(world.addConstraint(hub, rim[i], { stiffness: 1, breakStrain: 0.2, kind: 'spoke', part: id }));
      cons.push(world.addConstraint(rim[i], rim[(i + 1) % spokes], { stiffness: 1, breakStrain: 0.2, kind: 'wheel-rim', part: id }));
    }
    return register('wheel', [hub, ...rim], cons, { x, y, r });
  }

  /** A rope from an attach point to a free end: a chain of small links. */
  function addRope(ax, ay, bx, by) {
    const id = nextPartId;
    const dist = Math.hypot(bx - ax, by - ay);
    const links = Math.max(3, Math.min(12, Math.round(dist / 26)));
    const particles = [];
    const cons = [];
    let prev = null;
    for (let i = 0; i <= links; i += 1) {
      const t = i / links;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      let p;
      if (i === 0) {
        const near = nearestParticle(x, y, 20);
        p = near ? world.shareParticle(near, id)
          : world.addParticle(x, y, { r: 4, mass: 0.4, kind: 'rope', part: id, pinned: true });
      } else {
        p = world.addParticle(x, y, { r: 4, mass: 0.3, kind: 'rope', part: id });
      }
      particles.push(p);
      if (prev) {
        cons.push(world.addConstraint(prev, p, {
          stiffness: 0.9,
          breakStrain: 0.3,
          kind: 'rope',
          part: id,
        }));
      }
      prev = p;
    }
    return register('rope', particles, cons, { x1: ax, y1: ay, x2: bx, y2: by });
  }

  /** A fixed anchor pin: something to hang ropes and beams from. */
  function addAnchor(x, y) {
    const id = nextPartId;
    const p = world.addParticle(x, y, { r: 6, mass: 1, kind: 'anchor', part: id, pinned: true });
    return register('anchor', [p], [], { x, y });
  }

  /** A little cart: chassis bar on two wheels, with a motor. */
  function addCart(x, y) {
    const id = nextPartId;
    const front = world.addParticle(x + 26, y, { r: 6, mass: 1, kind: 'wood', part: id });
    const back = world.addParticle(x - 26, y, { r: 6, mass: 1, kind: 'wood', part: id });
    const cons = [world.addConstraint(back, front, { stiffness: 1, breakStrain: 0.15, kind: 'beam', part: id })];
    const wheels = [];
    for (const [wx, wy] of [[x - 26, y + 16], [x + 26, y + 16]]) {
      const hub = world.addParticle(wx, wy, { r: 6, mass: 1.2, kind: 'wheel', part: id });
      const rim = [];
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        rim.push(world.addParticle(wx + Math.cos(a) * CART.wheelRadius, wy + Math.sin(a) * CART.wheelRadius, {
          r: 5,
          mass: 0.4,
          kind: 'wheel',
          part: id,
        }));
      }
      for (let i = 0; i < 8; i += 1) {
        cons.push(world.addConstraint(hub, rim[i], { stiffness: 1, breakStrain: 0.2, kind: 'spoke', part: id }));
        cons.push(world.addConstraint(rim[i], rim[(i + 1) % 8], { stiffness: 1, breakStrain: 0.2, kind: 'wheel-rim', part: id }));
      }
      const chassis = wx < x ? back : front;
      cons.push(world.addConstraint(chassis, hub, { stiffness: 1, breakStrain: 0.15, kind: 'axle', part: id }));
      wheels.push({ hub, rim });
    }
    const load = world.addParticle(x, y - 16, { r: 10, mass: 1.5, kind: 'wood', part: id });
    cons.push(world.addConstraint(load, back, { stiffness: 1, breakStrain: 0.15, kind: 'beam', part: id }));
    cons.push(world.addConstraint(load, front, { stiffness: 1, breakStrain: 0.15, kind: 'beam', part: id }));
    return register('cart', [front, back, load, ...wheels.flatMap((w) => [w.hub, ...w.rim])], cons, {
      x,
      y,
      wheels,
      driving: 0,
    });
  }

  /** Push a cart along: injects velocity into its wheel hubs, like a
   *  motor. Only the hubs: driving the rim too would double the speed,
   *  because a rolling rim's bottom point is already being kicked.
   *  The injected step is one SUBSTEP long: the engine runs SUBSTEPS
   *  per fixed step, and a whole step's worth of velocity here would
   *  drive the cart three times too fast. */
  function driveCart(cart, dir) {
    const target = dir * CART.speed;
    const dt = STEP / SUBSTEPS;
    for (const w of cart.wheels) {
      const p = w.hub;
      const vx = (p.x - p.px) / dt;
      if ((dir > 0 && vx < target) || (dir < 0 && vx > target)) {
        p.px = p.x - target * dt;
      }
    }
  }

  /** Stop a cart dead: zero every particle's velocity. */
  function brakeCart(cart) {
    for (const p of cart.particles) {
      p.px = p.x;
      p.py = p.y;
    }
  }

  /** Take a part away: its constraints go, its particles go when no
   *  other part shares them. Returns true when something was removed. */
  function remove(id) {
    const part = parts.get(id);
    if (!part) return false;
    world.removePart(id);
    parts.delete(id);
    return true;
  }

  /** The part owning the particle nearest (x, y), within `dist`. */
  function partNear(x, y, dist = 24) {
    let best = null;
    let bestD = dist;
    for (const part of parts.values()) {
      for (const p of part.particles) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) {
          bestD = d;
          best = part;
        }
      }
    }
    return best;
  }

  function clear() {
    for (const id of [...parts.keys()]) remove(id);
  }

  return {
    parts,
    addBeam,
    addBox,
    addBall,
    addWheel,
    addRope,
    addAnchor,
    addCart,
    driveCart,
    brakeCart,
    remove,
    partNear,
    nearestParticle,
    clear,
  };
}
