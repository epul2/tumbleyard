// Boot and the one loop: the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), the challenges watch
// every step, and the renderer paints what is there. Input reports
// actions; this file is the only place that answers them.
//
// ?shot=bridge|collapse|flight|demo (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.

import { FIELD, GRAVITY, STEP } from './config.js';
import { createWorld } from './physics.js';
import { createParts } from './parts.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { createChallenges } from './challenges.js';
import { createAudio } from './audio.js';
import { stageShot } from './scenes.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const modeTitle = document.getElementById('mode-title');
const modeHint = document.getElementById('mode-hint');
const modeStats = document.getElementById('mode-stats');
const testButton = document.getElementById('btn-test');
const pauseButton = document.getElementById('btn-pause');
const clearButton = document.getElementById('btn-clear');
const soundButton = document.getElementById('btn-sound');
const gravityInput = document.getElementById('gravity');
const windInput = document.getElementById('wind');

const world = createWorld();
const parts = createParts(world);
const challenges = createChallenges(world, parts);
const renderer = createRenderer(canvas);
const audio = createAudio();

let paused = false;
let lastCreak = 0;
let lastStats = '';

function announce(message) {
  status.textContent = message;
}

/** Refresh the mode line and the stats at the bottom of the screen. */
function refreshStatus() {
  const s = challenges.getState();
  modeTitle.textContent = s.title;
  modeHint.textContent = s.hint;
  const bits = [];
  if (s.timer !== null) bits.push(`Time ${Math.ceil(s.timer)}s`);
  if (s.ballsLeft !== null) bits.push(`Balls ${s.ballsLeft}`);
  if (s.mode === 'tower' && s.bestHeight > 0) bits.push(`Best ${Math.round(s.bestHeight)} px`);
  if (s.best.bridgeWins) bits.push(`Bridges held ${s.best.bridgeWins}`);
  if (s.best.demoWins) bits.push(`Towers felled ${s.best.demoWins}`);
  if (s.best.towerBest) bits.push(`Tower record ${s.best.towerBest} px`);
  const text = bits.join(' · ');
  if (text !== lastStats) {
    modeStats.textContent = text;
    lastStats = text;
  }
  testButton.disabled = s.mode !== 'bridge' || s.testActive || !!s.result;
}

function handleAction(action) {
  audio.unlock();
  if (action.type === 'tool') {
    audio.click();
    return;
  }
  if (action.type === 'beam') {
    parts.addBeam(action.x1, action.y1, action.x2, action.y2);
    audio.click();
  } else if (action.type === 'rope') {
    parts.addRope(action.x1, action.y1, action.x2, action.y2);
    audio.click();
  } else if (action.type === 'place') {
    if (action.kind === 'box') parts.addBox(action.x, action.y, 46, action.angle ?? 0);
    else if (action.kind === 'ball') parts.addBall(action.x, action.y);
    else if (action.kind === 'wheel') parts.addWheel(action.x, action.y);
    else if (action.kind === 'anchor') parts.addAnchor(action.x, action.y);
    audio.click();
  } else if (action.type === 'erase') {
    const part = parts.partNear(action.x, action.y);
    if (part) {
      parts.remove(part.id);
      audio.click();
    }
  } else if (action.type === 'wreck') {
    if (!challenges.dropWreckingBall(action.x)) {
      announce('Wrecking balls are for Demolition mode — and only three of them.');
    }
  } else if (action.type === 'pause') {
    setPaused(!paused);
  } else if (action.type === 'rotate') {
    announce(action.angle === 45 ? 'Crates will land tilted 45 degrees.' : 'Crates will land flat.');
  } else if (action.type === 'clear') {
    resetMode();
  }
}

function setPaused(next) {
  paused = next;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  announce(paused ? 'Paused.' : 'Playing.');
}

function resetMode() {
  const s = challenges.getState();
  challenges.setMode(s.mode);
  paused = false;
  pauseButton.textContent = 'Pause';
  refreshStatus();
}

function setMode(next) {
  challenges.setMode(next);
  paused = false;
  pauseButton.textContent = 'Pause';
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.classList.toggle('active', b.dataset.mode === next);
  }
  const s = challenges.getState();
  announce(`${s.title}. ${s.hint}`);
  refreshStatus();
}

for (const b of document.querySelectorAll('[data-mode]')) {
  b.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    setMode(b.dataset.mode);
  });
}

testButton.addEventListener('click', () => {
  audio.unlock();
  if (challenges.startBridgeTest()) {
    audio.click();
    announce('Cart rolling! Hold your breath.');
  }
});
pauseButton.addEventListener('click', () => {
  audio.unlock();
  setPaused(!paused);
});
clearButton.addEventListener('click', () => {
  audio.unlock();
  resetMode();
});
soundButton.addEventListener('click', () => {
  audio.unlock();
  audio.setMuted(!audio.isMuted());
  soundButton.textContent = audio.isMuted() ? 'Sound: Off' : 'Sound: On';
});
gravityInput.addEventListener('input', () => {
  world.gravity = GRAVITY * Number.parseFloat(gravityInput.value);
});
windInput.addEventListener('input', () => {
  world.wind = Number.parseFloat(windInput.value);
});

const input = createInput(canvas, handleAction);

/** Turn this step's physics events into sound and shake feedback. */
function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'break') {
      audio.snap();
    } else if (e.type === 'impact' && e.strength > 0.35) {
      audio.thud(e.strength);
    }
  }
  if (world.maxStrain > 0.05 && world.time - lastCreak > 0.6) {
    lastCreak = world.time;
    audio.creak();
  }
}

function runShot(name) {
  const staged = stageShot(name, world, parts, challenges);
  refreshStatus();
  // The staged mode sets its own state; the mode buttons still show
  // the default, so sync them to what the screenshot actually is.
  const stagedMode = challenges.getState().mode;
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.classList.toggle('active', b.dataset.mode === stagedMode);
  }
  const view = {
    world,
    parts: parts.parts,
    ghost: null,
    // The shot camera frames the action; normal play has none.
    camera: staged.camera ?? null,
    ...challenges.getState(),
  };
  // Paint on every frame, not just twice: a resize event resets the
  // canvas (clearing it), and a one-off paint never comes back from
  // that. The scene is static, so repainting it is cheap.
  renderer.draw(view);
  window.__shotReady = true;
  function paint() {
    renderer.draw(view);
    requestAnimationFrame(paint);
  }
  requestAnimationFrame(paint);
}

function runGame() {
  challenges.setMode('free');
  refreshStatus();
  announce('Tumbleyard. Build with the toolbar, or pick a challenge above.');
  let accumulator = 0;
  let last = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    if (!paused) {
      while (accumulator >= STEP) {
        const events = world.step();
        const outcome = challenges.update(STEP);
        handleEvents(events);
        if (outcome) {
          if (outcome.type === 'win') audio.win();
          else audio.fail();
          announce(outcome.type === 'win' ? 'Challenge complete!' : 'Challenge failed. Try again!');
        }
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    refreshStatus();
    renderer.draw({
      world,
      parts: parts.parts,
      ghost: input.getGhost(),
      ...challenges.getState(),
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !paused) setPaused(true);
  });

  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
