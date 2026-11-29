// Mouse, keyboard and the toolbar. The pointer is tracked in field
// coordinates (the 1280x720 yard), beam ends snap to the grid, and the
// ghost preview shows exactly what a click or drag would build.
// Nothing here touches the world: it only reports actions to main.js.

import { BEAM, FIELD, SNAP } from './config.js';

/** The tools on the toolbar, in keyboard order 1-7. */
export const TOOLS = ['beam', 'box', 'ball', 'wheel', 'rope', 'anchor', 'eraser'];

export const TOOL_LABEL = {
  beam: 'Beam',
  box: 'Crate',
  ball: 'Boulder',
  wheel: 'Wheel',
  rope: 'Rope',
  anchor: 'Anchor',
  eraser: 'Eraser',
};

export function createInput(canvas, onAction) {
  let tool = 'beam';
  let pointer = { x: FIELD.width / 2, y: 300, inside: false };
  let drag = null;
  let boxAngle = 0;

  const toolButtons = [...document.querySelectorAll('[data-tool]')];

  function setTool(next) {
    tool = next;
    for (const b of toolButtons) {
      b.classList.toggle('active', b.dataset.tool === next);
    }
  }

  for (const b of toolButtons) {
    b.addEventListener('click', () => {
      setTool(b.dataset.tool);
      onAction({ type: 'tool', tool: b.dataset.tool });
    });
  }
  setTool('beam');

  /** Convert a client point to yard coordinates (letterboxed canvas). */
  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / FIELD.width, rect.height / FIELD.height);
    const ox = (rect.width - FIELD.width * scale) / 2;
    const oy = (rect.height - FIELD.height * scale) / 2;
    return {
      x: (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
    };
  }

  function snap(v, step = SNAP) {
    return Math.round(v / step) * step;
  }

  function clampField(p) {
    return {
      x: Math.max(10, Math.min(FIELD.width - 10, p.x)),
      y: Math.max(10, Math.min(FIELD.groundY - 4, p.y)),
    };
  }

  canvas.addEventListener('pointermove', (e) => {
    pointer = { ...toField(e.clientX, e.clientY), inside: true };
    if (drag) {
      drag.now = clampField({ x: snap(pointer.x), y: snap(pointer.y) });
    }
  });

  canvas.addEventListener('pointerleave', () => {
    pointer.inside = false;
    drag = null;
  });

  canvas.addEventListener('pointerdown', (e) => {
    const p = clampField(toField(e.clientX, e.clientY));
    pointer = { ...p, inside: true };
    if (tool === 'beam' || tool === 'rope') {
      drag = { tool, x1: snap(p.x), y1: snap(p.y), now: { x: snap(p.x), y: snap(p.y) } };
    } else if (tool === 'eraser') {
      drag = { tool, now: p };
      onAction({ type: 'erase', x: p.x, y: p.y });
    } else if (tool === 'wreck') {
      onAction({ type: 'wreck', x: p.x, y: p.y });
    } else {
      onAction({ type: 'place', kind: tool, x: snap(p.x, 10), y: snap(p.y, 10), angle: boxAngle });
    }
  });

  canvas.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.tool === 'beam') {
      const len = Math.hypot(drag.now.x - drag.x1, drag.now.y - drag.y1);
      if (len >= BEAM.minLen && len <= BEAM.maxLen) {
        onAction({ type: 'beam', x1: drag.x1, y1: drag.y1, x2: drag.now.x, y2: drag.now.y });
      }
    } else if (drag.tool === 'rope') {
      const len = Math.hypot(drag.now.x - drag.x1, drag.now.y - drag.y1);
      if (len >= 30) {
        onAction({ type: 'rope', x1: drag.x1, y1: drag.y1, x2: drag.now.x, y2: drag.now.y });
      }
    }
    drag = null;
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const n = Number.parseInt(e.key, 10);
    if (n >= 1 && n <= TOOLS.length) {
      setTool(TOOLS[n - 1]);
      onAction({ type: 'tool', tool: TOOLS[n - 1] });
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      onAction({ type: 'pause' });
    } else if (e.key === 'r' || e.key === 'R') {
      boxAngle = boxAngle === 0 ? 45 : 0;
      onAction({ type: 'rotate', angle: boxAngle });
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      onAction({ type: 'erase', x: pointer.x, y: pointer.y });
    } else if (e.key === 'c' || e.key === 'C') {
      onAction({ type: 'clear' });
    }
  });

  /** The ghost preview for the current drag, or null. */
  function getGhost() {
    if (!pointer.inside) return null;
    if (drag && (drag.tool === 'beam' || drag.tool === 'rope')) {
      const len = Math.hypot(drag.now.x - drag.x1, drag.now.y - drag.y1);
      const ok = drag.tool === 'rope' ? len >= 30 : len >= BEAM.minLen && len <= BEAM.maxLen;
      return {
        kind: 'beam',
        x1: drag.x1,
        y1: drag.y1,
        x2: drag.now.x,
        y2: drag.now.y,
        ok,
        label: drag.tool === 'beam' ? `${Math.round(len)} px` : 'rope',
      };
    }
    if (drag && drag.tool === 'eraser') return null;
    if (tool === 'box') {
      return { kind: 'box', x: snap(pointer.x, 10), y: snap(pointer.y, 10), size: 46, ok: true };
    }
    if (tool === 'ball') {
      return { kind: 'box', x: snap(pointer.x, 10), y: snap(pointer.y, 10), size: 36, ok: true };
    }
    if (tool === 'wheel') {
      return { kind: 'box', x: snap(pointer.x, 10), y: snap(pointer.y, 10), size: 44, ok: true };
    }
    return null;
  }

  return {
    getTool: () => tool,
    setTool,
    getPointer: () => pointer,
    getGhost,
    isDragging: () => !!drag,
  };
}
