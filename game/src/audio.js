// Sound effects, synthesized with WebAudio oscillators only: no audio
// files, no network. The context is created on the first user gesture,
// so the game stays silent until it is played.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /** One oscillator swept from `from` to `to` Hz over `dur` seconds. */
  function blip(type, from, to, dur, gain) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  return {
    /** Unlock audio (call from a click or key handler). */
    unlock() {
      ensure();
    },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.5;
    },
    isMuted() {
      return muted;
    },
    /** A low thud for impacts; `strength` is 0..1. */
    thud(strength) {
      blip('sine', 110, 38, 0.16, 0.15 + 0.5 * strength);
    },
    /** A wooden groan when a beam is under heavy strain. */
    creak() {
      blip('sawtooth', 170, 85, 0.28, 0.08);
    },
    /** The sharp crack of a snapping beam. */
    snap() {
      blip('square', 720, 180, 0.09, 0.16);
    },
    /** A small UI click. */
    click() {
      blip('triangle', 1250, 900, 0.035, 0.1);
    },
    /** A happy little arpeggio for a win. */
    win() {
      if (muted) return;
      const ac = ensure();
      if (!ac) return;
      [523, 659, 784, 1047].forEach((f, i) => {
        setTimeout(() => blip('triangle', f, f, 0.22, 0.16), i * 90);
      });
    },
    /** A low buzz for a fail. */
    fail() {
      blip('sawtooth', 220, 110, 0.4, 0.12);
    },
  };
}
