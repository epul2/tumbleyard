// All canvas drawing: the workshop yard, the materials, the stress
// colours, the debris and the banners. Nothing here simulates; it
// only paints what the world and the parts already hold.
//
// The yard is a fixed 1280x720 logical field, scaled to the window
// with letterboxing, so a screenshot is the same picture at any size.

import { FIELD, FONT, PALETTE } from './config.js';
import { isStressed } from './physics.js';

const CLOUDS = [
  { x: 180, y: 90, s: 1.2 },
  { x: 620, y: 140, s: 0.9 },
  { x: 1020, y: 70, s: 1.4 },
];

/** Blend two hex colours by t (0 = a, 1 = b). */
function lerpColor(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) + (((pb >> 16) & 255) - ((pa >> 16) & 255)) * t);
  const g = Math.round(((pa >> 8) & 255) + (((pb >> 8) & 255) - ((pa >> 8) & 255)) * t);
  const bl = Math.round((pa & 255) + ((pb & 255) - (pa & 255)) * t);
  return `rgb(${r},${g},${bl})`;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
  }
  window.addEventListener('resize', resize);
  resize();

  // The yard is a fixed 1280x720 logical field, scaled to the window
  // with letterboxing. In shot mode a camera zooms the frame onto the
  // action: {cx, cy} is the field point to centre, `zoom` how much
  // closer it sits, and (fx, fy) where on the canvas (as fractions)
  // that point lands. Null camera = the whole field, as normal play.
  function frame(cam) {
    const base = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    if (!cam) {
      const ox = (canvas.width - FIELD.width * base) / 2;
      const oy = (canvas.height - FIELD.height * base) / 2;
      ctx.setTransform(base, 0, 0, base, ox, oy);
      return base;
    }
    const scale = base * cam.zoom;
    const tx = (cam.fx ?? 0.5) * canvas.width;
    const ty = (cam.fy ?? 0.55) * canvas.height;
    ctx.setTransform(scale, 0, 0, scale, tx - scale * cam.cx, ty - scale * cam.cy);
    return scale;
  }

  function drawBackground(time) {
    const sky = ctx.createLinearGradient(0, 0, 0, FIELD.height);
    sky.addColorStop(0, PALETTE.skyTop);
    sky.addColorStop(0.55, PALETTE.skyMid);
    sky.addColorStop(1, PALETTE.skyBottom);
    // The fills run well past the field's edges: a shot camera zooms
    // in, so the visible patch of sky and dirt is a smaller window
    // of the field and must still be painted to its corners.
    ctx.fillStyle = sky;
    ctx.fillRect(-300, -300, FIELD.width + 600, FIELD.height + 600);

    // Sun with a soft halo.
    ctx.fillStyle = PALETTE.sun;
    ctx.beginPath();
    ctx.arc(1120, 96, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,217,77,0.25)';
    ctx.beginPath();
    ctx.arc(1120, 96, 62, 0, Math.PI * 2);
    ctx.fill();

    // Drifting clouds (positions follow the world clock, so a staged
    // screenshot always shows the same sky).
    ctx.fillStyle = PALETTE.cloud;
    for (const c of CLOUDS) {
      const x = ((c.x + time * 14) % 1500) - 110;
      ctx.beginPath();
      ctx.ellipse(x, c.y, 62 * c.s, 20 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 34 * c.s, c.y + 6, 44 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(x - 36 * c.s, c.y + 8, 40 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant hills.
    ctx.fillStyle = '#9db98a';
    ctx.beginPath();
    ctx.moveTo(-40, FIELD.groundY);
    ctx.quadraticCurveTo(220, 520, 480, FIELD.groundY);
    ctx.quadraticCurveTo(760, 540, 1020, FIELD.groundY);
    ctx.quadraticCurveTo(1180, 560, 1320, FIELD.groundY);
    ctx.closePath();
    ctx.fill();
  }

  /** Deterministic 0..1 hash of an integer, for speckles and cracks
   *  that must look the same in every screenshot. */
  function hash(n) {
    let h = (n * 2654435761) | 0;
    h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
    h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  }

  /** A stone mesa — a horizontal cap with a leg down to the ground at
   *  each end — is a cliff, not a door frame: fill the body with
   *  rock (gradient, strata, speckles, sunlit top) before the
   *  segment strokes draw its edges. A lone stone edge, such as the
   *  bridge cliffs, has no matching cap and is left as a stroke. */
  function drawMesaBodies(world) {
    const stones = world.segments.filter((s) => s.kind === 'stone');
    for (const cap of stones) {
      if (cap.y1 !== cap.y2) continue;
      const x1 = Math.min(cap.x1, cap.x2);
      const x2 = Math.max(cap.x1, cap.x2);
      const legAt = (x) => stones.find((s) => s.x1 === x && s.x2 === x
        && Math.min(s.y1, s.y2) === cap.y1 && Math.max(s.y1, s.y2) >= FIELD.groundY - 1);
      if (!legAt(x1) || !legAt(x2)) continue;
      const y1 = cap.y1;
      const y2 = FIELD.groundY;
      const w = x2 - x1;
      const h = y2 - y1;
      // Rock body, darker toward the base.
      const g = ctx.createLinearGradient(x1, y1, x1, y2);
      g.addColorStop(0, '#a9a9b4');
      g.addColorStop(0.45, '#8d8d99');
      g.addColorStop(1, '#6d6d78');
      ctx.fillStyle = g;
      ctx.fillRect(x1, y1, w, h);
      // Sunlit top strip under the cap.
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(x1, y1, w, 7);
      // Shadowed right edge.
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x2 - 10, y1, 10, h);
      // Strata bands.
      ctx.strokeStyle = 'rgba(0,0,0,0.20)';
      ctx.lineWidth = 3;
      for (const t of [0.3, 0.55, 0.8]) {
        const y = y1 + h * t;
        ctx.beginPath();
        ctx.moveTo(x1 + 4, y);
        ctx.lineTo(x2 - 4, y + 3);
        ctx.stroke();
      }
      // Cracks running down from the cap.
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i += 1) {
        const cx = x1 + w * (0.18 + 0.22 * i) + (hash(i + 40) - 0.5) * 14;
        const len = h * (0.25 + hash(i + 80) * 0.35);
        ctx.beginPath();
        ctx.moveTo(cx, y1 + 8);
        ctx.lineTo(cx + (hash(i + 120) - 0.5) * 16, y1 + 8 + len);
        ctx.stroke();
      }
      // Speckles.
      for (let i = 0; i < 70; i += 1) {
        const px = x1 + 6 + hash(i) * (w - 12);
        const py = y1 + 10 + hash(i + 200) * (h - 20);
        ctx.fillStyle = hash(i + 400) > 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.13)';
        ctx.fillRect(px, py, 2.5, 2.5);
      }
    }
  }

  function drawGround(world) {
    // Dirt below the ground line, grass on top, tufts along the edge.
    ctx.fillStyle = PALETTE.ground;
    ctx.fillRect(-300, FIELD.groundY, FIELD.width + 600, 500);
    ctx.fillStyle = PALETTE.groundTop;
    ctx.fillRect(-300, FIELD.groundY, FIELD.width + 600, 10);
    ctx.fillStyle = PALETTE.grass;
    for (let x = 8; x < FIELD.width; x += 34) {
      const h = 8 + ((x * 37) % 13);
      ctx.beginPath();
      ctx.moveTo(x, FIELD.groundY + 2);
      ctx.lineTo(x + 4, FIELD.groundY - h);
      ctx.lineTo(x + 8, FIELD.groundY + 2);
      ctx.fill();
    }
    drawMesaBodies(world);
    // Every static segment is drawn as a plank or a stone edge.
    for (const s of world.segments) {
      if (s.kind === 'ground') continue;
      ctx.strokeStyle = s.kind === 'stone' ? '#8d8d96' : PALETTE.woodDark;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
  }

  function drawBeam(c) {
    const a = c.a;
    const b = c.b;
    const strain = Math.max(0, Math.min(1, c.strain / 0.09));
    const wood = lerpColor(PALETTE.wood, PALETTE.woodStress, strain);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 7;
    const ny = (dx / len) * 7;
    // Plank body.
    ctx.fillStyle = wood;
    ctx.beginPath();
    ctx.moveTo(a.x + nx, a.y + ny);
    ctx.lineTo(b.x + nx, b.y + ny);
    ctx.lineTo(b.x - nx, b.y - ny);
    ctx.lineTo(a.x - nx, a.y - ny);
    ctx.closePath();
    ctx.fill();
    // Grain lines along the plank.
    ctx.strokeStyle = 'rgba(125,85,39,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x + nx * 0.4, a.y + ny * 0.4);
    ctx.lineTo(b.x + nx * 0.4, b.y + ny * 0.4);
    ctx.moveTo(a.x - nx * 0.4, a.y - ny * 0.4);
    ctx.lineTo(b.x - nx * 0.4, b.y - ny * 0.4);
    ctx.stroke();
    // Bolts at both joints.
    for (const p of [a, b]) {
      ctx.fillStyle = PALETTE.metalLight;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.metal;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isStressed(c)) {
      ctx.fillStyle = 'rgba(217,43,31,0.9)';
      ctx.font = 'bold 13px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText('!', (a.x + b.x) / 2, (a.y + b.y) / 2 - 12);
    }
  }

  function drawRope(part) {
    ctx.strokeStyle = PALETTE.rope;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(part.particles[0].x, part.particles[0].y);
    for (let i = 1; i < part.particles.length; i += 1) {
      ctx.lineTo(part.particles[i].x, part.particles[i].y);
    }
    ctx.stroke();
    const last = part.particles[part.particles.length - 1];
    ctx.fillStyle = PALETTE.metal;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBox(part) {
    const [p0, p1, p2, p3] = part.particles;
    ctx.fillStyle = PALETTE.crate;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.crateDark;
    ctx.lineWidth = 3;
    ctx.stroke();
    // Cross planks.
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.stroke();
    // Nails at the corners.
    ctx.fillStyle = PALETTE.metal;
    for (const p of part.particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBall(part) {
    const p = part.particles[0];
    const g = ctx.createRadialGradient(p.x - 6, p.y - 7, 3, p.x, p.y, p.r + 2);
    g.addColorStop(0, '#9a9aa4');
    g.addColorStop(1, PALETTE.boulderDark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x - 9, p.y - 2);
    ctx.lineTo(p.x - 2, p.y + 5);
    ctx.lineTo(p.x + 6, p.y - 4);
    ctx.stroke();
  }

  function drawWheelShape(hub, rim, r) {
    ctx.fillStyle = PALETTE.wheel;
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.metalLight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, r - 3, 0, Math.PI * 2);
    ctx.stroke();
    // Spokes to every second rim particle.
    ctx.strokeStyle = 'rgba(159,176,192,0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < rim.length; i += 2) {
      ctx.moveTo(hub.x, hub.y);
      ctx.lineTo(rim[i].x, rim[i].y);
    }
    ctx.stroke();
    ctx.fillStyle = PALETTE.wheelHub;
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawWheel(part) {
    drawWheelShape(part.particles[0], part.particles.slice(1), part.r);
  }

  function drawCart(part) {
    const wheels = part.wheels;
    drawWheelShape(wheels[0].hub, wheels[0].rim, 16);
    drawWheelShape(wheels[1].hub, wheels[1].rim, 16);
    const [front, back, load] = part.particles;
    // Chassis bar.
    ctx.strokeStyle = PALETTE.metal;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(back.x, back.y);
    ctx.lineTo(front.x, front.y);
    ctx.stroke();
    // Load crate on top.
    ctx.fillStyle = PALETTE.crate;
    ctx.fillRect(load.x - 11, load.y - 11, 22, 22);
    ctx.strokeStyle = PALETTE.crateDark;
    ctx.lineWidth = 2;
    ctx.strokeRect(load.x - 11, load.y - 11, 22, 22);
  }

  function drawAnchor(part) {
    const p = part.particles[0];
    ctx.fillStyle = PALETTE.metal;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.metalLight;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawDebris(world) {
    for (const d of world.debris) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, d.life));
      ctx.fillStyle = d.color;
      ctx.fillRect(-d.size / 2, -d.size / 2, d.size, d.size * 0.7);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawGhost(ghost) {
    if (!ghost) return;
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = ghost.ok ? 'rgba(70,194,106,0.9)' : 'rgba(229,72,77,0.9)';
    ctx.fillStyle = ghost.ok ? 'rgba(70,194,106,0.18)' : 'rgba(229,72,77,0.18)';
    if (ghost.kind === 'beam') {
      ctx.beginPath();
      ctx.moveTo(ghost.x1, ghost.y1);
      ctx.lineTo(ghost.x2, ghost.y2);
      ctx.stroke();
      for (const [x, y] of [[ghost.x1, ghost.y1], [ghost.x2, ghost.y2]]) {
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      const h = (ghost.size ?? 46) / 2;
      ctx.strokeRect(ghost.x - h, ghost.y - h, h * 2, h * 2);
      ctx.fillRect(ghost.x - h, ghost.y - h, h * 2, h * 2);
    }
    if (ghost.label) {
      ctx.setLineDash([]);
      ctx.font = 'bold 14px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(44,36,23,0.85)';
      ctx.fillText(ghost.label, ghost.x2 ?? ghost.x, (ghost.y2 ?? ghost.y) - 16);
    }
    ctx.restore();
  }

  function drawOverlay(view) {
    const { world } = view;
    // Height line for the tower challenge.
    if (view.heightLineY) {
      ctx.save();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = 'rgba(229,72,77,0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(60, view.heightLineY);
      ctx.lineTo(FIELD.width - 60, view.heightLineY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 15px ' + FONT;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e5484d';
      ctx.fillText('▲ BUILD ABOVE THIS LINE', 70, view.heightLineY - 10);
      ctx.restore();
    }
    // Chasm warning, floating in the sky above the gap: down in the
    // dirt it sat on the truss's lower chord and the beams hid it.
    if (view.chasm) {
      ctx.font = 'bold 15px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e5484d';
      ctx.fillText('▼ GAP — BRIDGE IT ▼', (view.chasm.x1 + view.chasm.x2) / 2, FIELD.groundY - 100);
    }
    // Wind streaks.
    if (Math.abs(world.wind) > 30) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      const dir = Math.sign(world.wind);
      for (let i = 0; i < 5; i += 1) {
        const y = 120 + i * 90;
        const x = ((i * 260 + world.time * 160 * dir) % 1400 + 1400) % 1400 - 60;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 46 * dir, y);
        ctx.stroke();
      }
    }
    // Result banner.
    if (view.banner) {
      const b = view.banner;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 44px ' + FONT;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = b.good ? '#46c26a' : '#ffb03a';
      ctx.fillText(b.text, FIELD.width / 2, 230);
      // The shadow stays on for the sub-text too: clearing it before
      // this line leaves the sub-text flat against the sky.
      ctx.font = 'bold 20px ' + FONT;
      ctx.fillStyle = '#fff7e8';
      ctx.fillText(b.sub ?? '', FIELD.width / 2, 266);
      ctx.shadowBlur = 0;
      ctx.restore();
    }
  }

  /** Paint one frame. `view` carries the world, the parts and the UI state. */
  function draw(view) {
    const { world } = view;
    frame(view.camera ?? null);
    ctx.save();
    if (world.shake > 0.3) {
      ctx.translate((Math.random() - 0.5) * world.shake, (Math.random() - 0.5) * world.shake);
    }
    drawBackground(world.time);
    drawGround(world);
    // Constraints first (beams and ropes), then solid parts on top.
    for (const c of world.constraints) {
      if (c.kind === 'beam') drawBeam(c);
    }
    for (const part of view.parts.values()) {
      if (part.kind === 'rope') drawRope(part);
      else if (part.kind === 'box') drawBox(part);
      else if (part.kind === 'ball') drawBall(part);
      else if (part.kind === 'wheel') drawWheel(part);
      else if (part.kind === 'cart') drawCart(part);
      else if (part.kind === 'anchor') drawAnchor(part);
    }
    drawDebris(world);
    drawGhost(view.ghost);
    drawOverlay(view);
    ctx.restore();
  }

  return { draw, resize };
}
