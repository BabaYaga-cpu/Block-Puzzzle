/* =====================================================================
   LINE CLEARS AND RESULTS — the sounds, and the burst of blocks.
   ---------------------------------------------------------------------
   Every sound is computed here, so there are no audio files. `lines` is how
   many lines cleared at once; `combo` lifts the pitch one step per clear.
   ===================================================================== */
const CLEAR_SOUNDS = (() => {
  const SCALE = [0, 2, 4, 5, 7, 9, 11, 12];
  const CHORD = [0, 4, 7, 12, 16, 19, 24, 28];
  const note = (root, semis) => root * Math.pow(2, semis / 12);
  const lift = combo => SCALE[Math.min(Math.max(combo - 1, 0), 7)];
  let noiseBuffer = null;

  /* One decaying voice. o: at, dur, vol, type, to (glide), glide, attack, pan */
  function voice(ctx, out, freq, o) {
    const t = ctx.currentTime + .005 + (o.at || 0), osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || o.dur));
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || .003));
    g.gain.exponentialRampToValueAtTime(.0001, t + o.dur);
    osc.connect(g);
    let end = g;
    if (o.pan && ctx.createStereoPanner) { end = ctx.createStereoPanner(); end.pan.value = o.pan; g.connect(end); }
    end.connect(out);
    osc.start(t); osc.stop(t + o.dur + .02);
  }
  /* A puff of filtered noise. o: at, dur, vol, from, to, q, kind */
  function puff(ctx, out, o) {
    if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime + .005 + (o.at || 0), src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuffer;
    f.type = o.kind || "bandpass"; f.Q.value = o.q || 1;
    f.frequency.setValueAtTime(o.from, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || .002));
    g.gain.exponentialRampToValueAtTime(.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, Math.random() * .3); src.stop(t + o.dur + .02);
  }
  const thud = (ctx, out, vol, at) => voice(ctx, out, 150, { at, to: 48, glide: .09, dur: .2, vol });
  /* A little room: two quiet echoes behind the sound. */
  function room(ctx, out, wet) {
    const bus = ctx.createGain(), delay = ctx.createDelay(.5), back = ctx.createGain(), dull = ctx.createBiquadFilter(), send = ctx.createGain();
    delay.delayTime.value = .115; back.gain.value = .34; dull.type = "lowpass"; dull.frequency.value = 3200; send.gain.value = wet;
    bus.connect(out); bus.connect(send); send.connect(delay); delay.connect(dull); dull.connect(out); dull.connect(back); back.connect(delay);
    setTimeout(() => { try { back.disconnect(); dull.disconnect(); send.disconnect(); bus.disconnect(); } catch (e) {} }, 2600);
    return bus;
  }

  /* A held chord through a filter that opens and closes. o: at, dur, vol, type, from, peak */
  function swell(ctx, out, freqs, o) {
    const t = ctx.currentTime + .005 + (o.at || 0), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = "lowpass"; f.Q.value = 3;
    f.frequency.setValueAtTime(o.from, t);
    f.frequency.exponentialRampToValueAtTime(o.peak, t + o.dur * .25);
    f.frequency.exponentialRampToValueAtTime(o.from, t + o.dur);
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + .015);
    g.gain.exponentialRampToValueAtTime(.0001, t + o.dur);
    f.connect(g); g.connect(out);
    for (const freq of freqs) for (const off of [-7, 7]) {          // two slightly detuned voices each
      const osc = ctx.createOscillator();
      osc.type = o.type || "sawtooth"; osc.frequency.value = freq; osc.detune.value = off;
      osc.connect(f); osc.start(t); osc.stop(t + o.dur + .02);
    }
  }

  /* Overdrive: these play together with a clear sound, so they sit below and behind it. */
  window.OVERDRIVE_SOUNDS = {
    thunder: { gain: .75, name: "Thunder strike", about: "A crack, a deep boom and a long rumble", play(ctx, out) {
      const bus = room(ctx, out, .35);
      for (const [at, vol] of [[0, .5], [.035, .3], [.06, .42]]) puff(ctx, bus, { at, dur: .05, vol, from: 5200, to: 1300, q: .7 });
      voice(ctx, out, 130, { at: .05, to: 34, glide: .3, dur: .95, vol: .7 });
      puff(ctx, bus, { at: .05, dur: .95, vol: .5, from: 900, to: 90, kind: "lowpass", attack: .02 });
      swell(ctx, bus, [98, 146.83, 196], { at: .06, dur: .8, vol: .1, from: 200, peak: 1500 });
    } },
    power: { gain: .66, name: "Power chord", about: "A big warm synth hit that opens up", play(ctx, out) {
      const bus = room(ctx, out, .4);
      voice(ctx, out, 160, { to: 40, glide: .16, dur: .5, vol: .6 });
      swell(ctx, bus, [98, 146.83, 196, 246.94, 293.66], { dur: 1.05, vol: .16, from: 260, peak: 4200 });
      puff(ctx, bus, { dur: .5, vol: .12, from: 700, to: 9000, attack: .2 });
      [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => voice(ctx, bus, f, { at: .16 + i * .05, dur: .5, vol: .07 }));
    } },
    laser: { gain: 1, name: "Laser blast", about: "A falling zap, a hit and electric sparks", play(ctx, out) {
      const bus = room(ctx, out, .35);
      voice(ctx, bus, 2600, { to: 130, glide: .22, dur: .28, vol: .2, type: "triangle" });
      voice(ctx, bus, 1750, { to: 90, glide: .24, dur: .3, vol: .14, type: "triangle" });
      voice(ctx, out, 210, { at: .1, to: 38, glide: .16, dur: .55, vol: .62 });
      puff(ctx, bus, { at: .1, dur: .4, vol: .3, from: 3800, to: 300 });
      for (let i = 0; i < 9; i++) puff(ctx, bus, { at: .2 + i * .055 + Math.random() * .02, dur: .025, vol: .22 * (1 - i / 11), from: 3500 + Math.random() * 4500, q: 5 });
    } },
  };

  /* Finishing a level. play() starts with the board's celebration; star(i) lands with
     each star about a second later, climbing in the same key (C). */
  const STARS = [783.99, 1046.5, 1318.51];
  const bell = (ctx, out, f, at, vol, dur) => {
    voice(ctx, out, f, { at, dur, vol });
    voice(ctx, out, f * 2.76, { at, dur: dur * .4, vol: vol * .35 });
    voice(ctx, out, f * 5.4, { at, dur: dur * .14, vol: vol * .2 });
  };
  window.RESULT_SOUNDS = {
    fanfare: { gain: 1, name: "Fanfare", about: "Bright synth brass, up to a big chord", play(ctx, out) {
      const bus = room(ctx, out, .4);
      [[392, 0], [523.25, .12], [659.25, .24]].forEach(([f, at]) => swell(ctx, bus, [f, f / 2], { at, dur: .2, vol: .13, from: 500, peak: 3800 }));
      swell(ctx, bus, [261.63, 392, 523.25, 659.25, 783.99], { at: .37, dur: 1.15, vol: .13, from: 450, peak: 5200 });
      voice(ctx, out, 130.81, { at: .37, dur: .9, vol: .3 }); thud(ctx, out, .4, .37);
      puff(ctx, bus, { at: .37, dur: .7, vol: .07, from: 7000, kind: "highpass" });
    }, star(ctx, out, i) { bell(ctx, room(ctx, out, .4), STARS[i], 0, .24, .7); puff(ctx, out, { dur: .05, vol: .08, from: 6000 }); } },
    musicbox: { gain: 1.1, name: "Music box", about: "Tiny bells tumbling upwards", play(ctx, out) {
      const bus = room(ctx, out, .5);
      [523.25, 659.25, 783.99, 1046.5, 987.77, 1174.66, 1318.51, 1567.98].forEach((f, i) => bell(ctx, bus, f, i * .085, .2, .9));
      [261.63, 392].forEach(f => voice(ctx, bus, f, { at: .6, dur: 1, vol: .14, attack: .02 }));
    }, star(ctx, out, i) { const bus = room(ctx, out, .5); bell(ctx, bus, STARS[i] * 2, 0, .16, .8); bell(ctx, bus, STARS[i], .05, .14, .8); } },
    bloom: { gain: .85, name: "Warm bloom", about: "A soft chord that opens up, to go with the music", play(ctx, out) {
      const bus = room(ctx, out, .45);
      swell(ctx, bus, [130.81, 196, 329.63, 493.88, 587.33], { dur: 1.7, vol: .14, from: 220, peak: 2600, type: "triangle" });
      swell(ctx, bus, [261.63, 392], { at: .1, dur: 1.4, vol: .05, from: 250, peak: 1900 });
      [659.25, 783.99, 987.77, 1174.66].forEach((f, i) => voice(ctx, bus, f, { at: .22 + i * .1, dur: .9, vol: .1, attack: .01 }));
      voice(ctx, out, 65.41, { dur: 1.1, vol: .3, attack: .03 });
    }, star(ctx, out, i) { const bus = room(ctx, out, .45); voice(ctx, bus, STARS[i], { dur: .8, vol: .22, attack: .006 }); voice(ctx, bus, STARS[i] / 2, { dur: .6, vol: .14, attack: .006 }); voice(ctx, bus, STARS[i] * 7, { dur: .06, vol: .03 }); } },
    drums: { gain: 1, name: "Drum roll", about: "A quick roll, then a crash and a cheer of notes", play(ctx, out) {
      const bus = room(ctx, out, .35);
      for (let i = 0; i < 8; i++) { const at = i * .052, vol = .16 + i * .03; puff(ctx, out, { at, dur: .06, vol, from: 1700, q: .8 }); voice(ctx, out, 170 + i * 14, { at, to: 90 + i * 8, glide: .05, dur: .08, vol }); }
      thud(ctx, out, .6, .44);
      puff(ctx, bus, { at: .44, dur: 1.1, vol: .2, from: 5200, kind: "highpass" });
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { voice(ctx, bus, f, { at: .44 + i * .045, dur: .8, vol: .14, type: "triangle" }); voice(ctx, bus, f * 2, { at: .44 + i * .045, dur: .4, vol: .05 }); });
    }, star(ctx, out, i) { thud(ctx, out, .34); puff(ctx, out, { dur: .16, vol: .1, from: 6000, kind: "highpass" }); bell(ctx, out, STARS[i], .01, .2, .5); } },
    fail: { gain: 1.3, name: "Soft landing", about: "Three mellow notes stepping down", play(ctx, out) {
      const bus = room(ctx, out, .35);
      [329.63, 293.66, 220].forEach((f, i) => { const at = i * .17, dur = i === 2 ? 1 : .45; voice(ctx, bus, f, { at, dur, vol: .24, attack: .008 }); voice(ctx, bus, f * 2, { at, dur: dur * .5, vol: .06, attack: .008 }); });
      voice(ctx, out, 110, { at: .34, dur: .9, vol: .2, attack: .01 });
    } },
  };

  return {
    marimba: { gain: 0.68, name: "Marimba", about: "Warm wooden notes running up", play(ctx, out, lines, combo) {
      const bus = room(ctx, out, .22), root = note(261.63, lift(combo));
      thud(ctx, out, .3);
      for (let i = 0; i < 4 + lines; i++) {
        const f = note(root, CHORD[Math.min(i, 7)]), at = i * .052;
        voice(ctx, bus, f, { at, dur: .5, vol: .34 });
        voice(ctx, bus, f * 3.93, { at, dur: .1, vol: .12 });
        puff(ctx, bus, { at, dur: .02, vol: .12, from: 1900, q: 1.5 });
      }
    } },
    crystal: { gain: 1.3, name: "Crystal", about: "Glassy chimes with a long shimmer", play(ctx, out, lines, combo) {
      const bus = room(ctx, out, .45), root = note(523.25, lift(combo));
      for (let i = 0; i < 4 + lines; i++) {
        const f = note(root, CHORD[Math.min(i, 7)]), at = i * .045, pan = (i % 2 ? .4 : -.4);
        voice(ctx, bus, f, { at, dur: .9, vol: .16, pan });
        voice(ctx, bus, f * 2.76, { at, dur: .35, vol: .06, pan });
        voice(ctx, bus, f * 5.4, { at, dur: .12, vol: .035, pan });
      }
      puff(ctx, bus, { at: .05, dur: .5, vol: .05, from: 5000, to: 11000, attack: .12 });
      thud(ctx, out, .2);
    } },
    bubbles: { gain: 1.05, name: "Bubbles", about: "One quick pop for every block", play(ctx, out, lines, combo) {
      const root = note(330, lift(combo)), count = 8 + (lines - 1) * 3;
      for (let i = 0; i < count; i++) {
        const f = note(root, i * 1.6), at = i * .03;
        voice(ctx, out, f, { at, to: f * 2.1, glide: .05, dur: .085, vol: .36 });
        puff(ctx, out, { at, dur: .012, vol: .1, from: 3200 });
      }
      voice(ctx, out, note(root, 24), { at: count * .03, dur: .4, vol: .16 });
      thud(ctx, out, .26);
    } },
    impact: { gain: 1.1, name: "Boom and sparkle", about: "A deep hit, then a bright burst", play(ctx, out, lines, combo) {
      const bus = room(ctx, out, .3), root = note(392, lift(combo));
      voice(ctx, out, 190, { to: 42, glide: .13, dur: .34 + lines * .05, vol: .62 });
      puff(ctx, out, { dur: .06, vol: .26, from: 1400, to: 400, kind: "lowpass" });
      puff(ctx, bus, { at: .03, dur: .34, vol: .13, from: 1500, to: 9500, attack: .06 });
      [0, 7, 12, 16, 19, 24].slice(0, 3 + lines).forEach((s, i) => {
        voice(ctx, bus, note(root, s), { at: .07 + i * .028, dur: .42, vol: .13, type: "triangle" });
        voice(ctx, bus, note(root, s + 12), { at: .07 + i * .028, dur: .25, vol: .05 });
      });
    } },
    keys: { gain: 0.75, name: "Mellow keys", about: "A soft electric piano chord, to go with the music", play(ctx, out, lines, combo) {
      const bus = room(ctx, out, .3), root = note(261.63, lift(combo));
      [0, 7, 11, 14, 16, 19, 23].slice(0, 4 + lines).forEach((s, i) => {
        const f = note(root, s), at = i * .022;
        voice(ctx, bus, f, { at, dur: 1, vol: .2, attack: .006 });
        voice(ctx, bus, f * 2, { at, dur: .5, vol: .07, attack: .006 });
        voice(ctx, bus, f * 7, { at, dur: .07, vol: .03 });
      });
      thud(ctx, out, .32);
    } },
    tiles: { gain: 1.15, name: "Tile clack", about: "Crisp tiles tapping down the line", play(ctx, out, lines, combo) {
      const root = note(740, lift(combo)), count = 8 + (lines - 1) * 2;
      for (let i = 0; i < count; i++) {
        const at = i * .034, f = note(root, [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26][Math.min(i, 11)]);
        puff(ctx, out, { at, dur: .028, vol: .5, from: 2600 + i * 130, q: 2.5 });
        voice(ctx, out, f, { at, dur: .06, vol: .2, type: "triangle" });
        voice(ctx, out, f / 3, { at, dur: .045, vol: .24 });
      }
      thud(ctx, out, .5, count * .034);
      voice(ctx, out, note(root, 24), { at: count * .034, dur: .3, vol: .09 });
    } },
  };
})();

/* Plays any of the sounds above by its id. */
function playClearSound(ctx, out, id, lines, combo) {
  const sound = CLEAR_SOUNDS[id] || OVERDRIVE_SOUNDS[id] || RESULT_SOUNDS[id], level = ctx.createGain();
  level.gain.value = sound.gain;
  level.connect(out);
  sound.play(ctx, level, Math.max(1, Math.min(lines || 1, 5)), combo || 1);
}
/* Overdrive has the most to do at the drop, so its sound is made ahead of time and only has to be started. */
const recorded = {};
async function recordSound(ctx, id) {
  if (recorded[id] !== undefined || !window.OfflineAudioContext) return;
  recorded[id] = null;                                         // on its way
  try {
    const tape = new OfflineAudioContext(2, Math.ceil(ctx.sampleRate * 2.4), ctx.sampleRate);
    playClearSound(tape, tape.destination, id);
    recorded[id] = await tape.startRendering();
  } catch { /* it is built at the drop, as other sounds are */ }
}
function playRecorded(ctx, out, id) {
  if (!recorded[id]) return playClearSound(ctx, out, id);
  const tape = ctx.createBufferSource();
  tape.buffer = recorded[id]; tape.connect(out); tape.start();
}
/* the ping of star i, 0 to 2 */
function playStarSound(ctx, out, id, i) {
  const level = ctx.createGain();
  level.gain.value = RESULT_SOUNDS[id].gain;
  level.connect(out);
  RESULT_SOUNDS[id].star(ctx, level, i);
}

/* The burst: blocks flash, swell and break apart along a beam of light. All of
   it is drawn on one canvas that is made ahead of time, because giving each
   block its own animated layer made phones drop frames.
   tiles: {x, y, size, color, delay ms}; lines: {x, y, w, h}; both in the layer's
   own pixels. power 1 to 5 is how big the clear is. */
const burst = { canvas: null, g: null, live: [], running: false, due: false };
if (window.addEventListener) window.addEventListener("resize", () => { burst.screen = null; });
/* Clears are drawn at one pixel per layout pixel: on a phone 1.5 made most Overdrives stutter,
   and pieces this quick don't show it. A finish shows whole blocks at rest, so it is drawn sharper. */
const burstScale = sharp => Math.min(window.devicePixelRatio || 1, sharp ? 1.5 : 1);
function prepareBurst(layer, sharp = burst.live.some(b => b.finish)) {
  const dpr = burstScale(sharp), known = burst.screen === window.devicePixelRatio && burst.w && burst.canvas.parentElement === layer;
  if (known && burst.scale === dpr) return true;
  // Measuring takes a layout, and so does asking for innerWidth, so only when the screen changed.
  const w = known ? burst.w : layer.clientWidth, h = known ? burst.h : layer.clientHeight;
  if (!burst.canvas) {
    const canvas = document.createElement("canvas");
    burst.g = canvas.getContext && canvas.getContext("2d");
    if (!burst.g) return false;
    canvas.className = "clear-burst";
    canvas.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;will-change:transform";
    burst.canvas = canvas;
  }
  const c = burst.canvas;
  if (c.parentElement !== layer) layer.appendChild(c);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c.style.width = w + "px"; c.style.height = h + "px";
  }
  burst.scale = dpr; burst.w = w; burst.h = h; burst.screen = window.devicePixelRatio;
  return true;
}
// What the special blocks break into: colours, and a shape for the pieces.
const DEBRIS = { ice: ["#ffffff", "#c4ecfd", "#7ecbf6"], crate: ["#f0b56b", "#c67f3f", "#8a4d1d"], stone: ["#c0c6de", "#8990b0", "#5f6584"], gem: [],
  vine: ["#a5ee62", "#5fcf4c", "#ff8fc4"], lock: ["#ffd257", "#a676ff", "#6236c9"], key: ["#fff3c4", "#ffc84a", "#6d3fd6"], fuse: ["#ffd84d", "#ff7a5c", "#2a2f5e"] };
const SWELL = { ice: "#a9def9", crate: "#cf8f4b", stone: "#8b91b0", vine: "#5fcf4c", lock: "#8a5cf0", key: "#ffc84a", fuse: "#ff7a5c" };
function burstTiles(layer, tiles, power, more) {
  if (!tiles.length || !prepareBurst(layer)) return;
  const { lines = [], color = "#fff", ink = false } = more || {}, size = tiles[0].size;
  // When half the board goes at once, fewer pieces but bigger ones: as full, and much less to draw.
  const huge = tiles.length > 24, each = huge ? 2 : Math.max(3, Math.min(6, Math.floor(110 / tiles.length))), bits = [];
  for (const t of tiles) for (let i = 0, n = t.chips && !huge ? 3 : each; i < n; i++) {
    const angle = Math.random() * Math.PI * 2, speed = (60 + Math.random() * 150) * (1 + power * .12);
    bits.push({ x: t.x + size * (.25 + Math.random() * .5), y: t.y + size * (.25 + Math.random() * .5),
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 90, spin: (Math.random() - .5) * 14, turn: Math.random() * 3,
      s: size * (.13 + Math.random() * .17) * (huge ? 1.25 : 1), born: t.delay / 1000 + .07, life: .42 + Math.random() * .3, color: ink ? t.color : DEBRIS[t.kind]?.[i % 3] || (i === 0 ? "#fff" : t.color), kind: t.kind });
  }
  const first = tiles.reduce((a, b) => b.delay < a.delay ? b : a);
  const hits = tiles.filter(t => t.chips);
  const whole = tiles.filter(t => !t.chips).map(t => ({ ...t, look: blockLook(t, ink), color: !ink && SWELL[t.kind] || t.color }));
  whole.sort((a, b) => (a.art + a.color).localeCompare(b.art + b.color));   // the same picture in a row draws faster
  burst.live.push({ tiles: whole, hits, lines, bits, color, ink, power, size, x: first.x + size / 2, y: first.y + size / 2,
    start: performance.now(), last: Math.max(...bits.map(b => b.born + b.life)) });
  // The board hides these blocks now, so draw them in this very frame.
  startBursts();
}
/* A block as the board shows it, until its turn to break comes. */
const looks = {};
function blockLook(t, ink, scale = burst.scale) {
  const picture = t.art && window.blockPicture?.(t.art, ink);
  if (picture) return picture;
  const px = Math.round(t.size * scale), key = t.color + px + ink;
  if (looks[key]) return looks[key];
  const c = document.createElement("canvas"), g = c.getContext("2d"), r = ink ? 3 * scale : px * .22;
  c.width = c.height = px;
  const shape = (x, y) => g.roundRect ? g.roundRect(x, y, px, px, r) : g.rect(x, y, px, px);
  g.beginPath(); shape(0, 0); g.clip();
  g.fillStyle = t.color; g.fillRect(0, 0, px, px);
  // the shading of .cell.filled: each edge is the block without a shifted copy of itself
  if (!ink) for (const [x, y, shade] of [[0, -.1, "rgba(0,0,0,.22)"], [-.06, 0, "rgba(0,0,0,.1)"], [.06, 0, "rgba(255,255,255,.16)"], [0, .08, "rgba(255,255,255,.42)"]]) {
    g.beginPath(); g.rect(-px, -px, px * 3, px * 3); shape(x * px, y * px);
    g.fillStyle = shade; g.fill("evenodd");
  }
  return looks[key] = c;
}
/* A beam of light, drawn once per colour: a bright bar with a soft edge, 1.7 times as thick as a line. */
const beams = {};
function beamLook(color, ink) {
  if (beams[color + ink]) return beams[color + ink];
  const c = document.createElement("canvas"), g = c.getContext("2d"), w = c.width = 256, h = c.height = 80;
  const light = g.createLinearGradient(0, 0, w, 0);
  light.addColorStop(0, "rgba(255,255,255,0)"); light.addColorStop(.22, color); light.addColorStop(.5, ink ? color : "#fff"); light.addColorStop(.78, color); light.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = light;
  for (const [wide, alpha] of [[1.7, .16], [1.35, .22], [1, .9]]) { const tall = (h - 4) * wide / 1.7; g.globalAlpha = alpha; g.fillRect(0, (h - tall) / 2, w, tall); }
  return beams[color + ink] = c;
}
/* A colour on its way to white, in tenths: one fill, instead of the colour with white over it. */
const shades = {};
function shade(color, tenths) {
  if (!shades[color]) {
    const g = document.createElement("canvas").getContext("2d");
    g.fillStyle = color;                                       // the canvas turns any name into #rrggbb
    const rgb = /^#[0-9a-f]{6}$/i.test(g.fillStyle) ? [1, 3, 5].map(i => parseInt(g.fillStyle.slice(i, i + 2), 16)) : [255, 255, 255];
    shades[color] = Array.from({ length: 11 }, (_, n) => `rgb(${rgb.map(v => Math.round(v + (255 - v) * n / 10))})`);
  }
  return shades[color][tenths];
}
/* Makes the pictures before they are needed, so that no clear has to wait for them. */
function readyBurst(colors, size, ink) {
  if (burst.g) for (const color of colors) { blockLook({ size, color }, ink); blockLook({ size, color }, ink, burstScale(true)); beamLook(color, ink); shade(color, 0); }
}
/* Overdrive: a white flash over the whole screen that fades out. */
function flashScreen(layer) {
  if (!prepareBurst(layer)) return;
  burst.live.push({ flash: true, start: performance.now(), last: .3 });
  startBursts();
}
/* Collected goals fly to the goal bar. flights: {art, x, y, tx, ty, delay ms}; art is a name for blockPicture(). */
function flyTiles(layer, flights) {
  if (!prepareBurst(layer)) return;
  burst.live.push({ flights, ink: document.body.classList.contains("minimalist"), start: performance.now(), last: Math.max(...flights.map(f => f.delay)) / 1000 + .76 });
  startBursts();
}
function drawFlash(g, b, t) {
  g.globalAlpha = .4 * Math.pow(1 - Math.min(1, t / b.last), 2);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, burst.w, burst.h);
}
function drawFlights(g, b, t) {
  for (const f of b.flights) {
    const k = (t - f.delay / 1000) / .76, picture = window.blockPicture?.(f.art, b.ink);
    if (k < 0 || k >= 1 || !picture) continue;
    const ease = q => q < .5 ? 2 * q * q : 1 - Math.pow(2 - 2 * q, 2) / 2, up = ease(Math.min(1, k / .25)), on = ease(Math.max(0, (k - .25) / .75));
    const x0 = f.x + (f.tx - f.x) * .18, y0 = f.y - 32, size = 26 * (1 + .3 * up - .85 * on);
    const x = on ? x0 + (f.tx - x0) * on : f.x + (x0 - f.x) * up, y = on ? y0 + (f.ty - y0) * on : f.y + (y0 - f.y) * up;
    g.globalAlpha = 1 - .75 * on;
    g.drawImage(picture, x - size / 2, y - size / 2, size, size);
  }
}
/* Paints before the coming frame shows, once for everything that starts together, and then
   in every frame until nothing is left. */
function startBursts() {
  if (burst.due) return;
  burst.due = true;
  queueMicrotask(() => {
    burst.due = false;
    if (burst.running) paintBursts(performance.now()); else { burst.running = true; drawBursts(performance.now()); }
  });
}
function drawBursts(now) {
  paintBursts(now);
  if (burst.live.length) return requestAnimationFrame(drawBursts);
  burst.running = false;
  prepareBurst(burst.canvas.parentElement);   // after a finish: back to the lighter size, before the next clear
}
function paintBursts(now) {
  const g = burst.g;
  g.setTransform(burst.scale, 0, 0, burst.scale, 0, 0);
  g.globalAlpha = 1;
  g.clearRect(0, 0, burst.w, burst.h);
  burst.live = burst.live.filter(b => now - b.start < b.last * 1000);
  for (const b of burst.live) if (b.tiles) drawWaiting(g, b, now - b.start);
  for (const b of burst.live) {
    const t = Math.max(0, now - b.start) / 1000;
    if (b.finish) { drawFinish(g, b.finish, b.board, t, burst.scale); g.setTransform(burst.scale, 0, 0, burst.scale, 0, 0); }
    else (b.flights ? drawFlights : b.flash ? drawFlash : drawBurst)(g, b, t);
  }
  g.globalAlpha = 1;
}
/* the blocks whose turn has not come yet, under everything else */
function drawWaiting(g, b, ms) {
  for (const c of b.tiles) {
    if (ms >= c.delay) continue;
    const mark = c.mark && window.blockPicture?.(c.empty ? "glow" : "glow-on", b.ink);
    if (!c.empty) g.drawImage(c.look, c.x, c.y, b.size, b.size);
    if (mark) g.drawImage(mark, c.x, c.y, b.size, b.size);
  }
}
function drawBurst(g, b, t) {
  const out = k => 1 - Math.pow(1 - k, 3);
  const tile = (s, r, color) => { g.fillStyle = color; g.beginPath(); if (g.roundRect) g.roundRect(-s / 2, -s / 2, s, s, r); else g.rect(-s / 2, -s / 2, s, s); g.fill(); };
  // cheaper than save, translate, rotate and restore for each piece
  const place = (x, y, turn) => { const d = burst.scale, c = Math.cos(turn) * d, s = Math.sin(turn) * d; g.setTransform(c, s, -s, c, x * d, y * d); };
  // blocks: swell and turn white, then spin away to nothing
  g.globalAlpha = 1;
  for (const c of b.tiles) {
    const k = (t - c.delay / 1000) / .28;
    if (k < 0 || k >= 1) continue;
    const size = b.size * (k < .3 ? 1 + k / .3 * .2 : k < .55 ? 1.2 - (k - .3) / .25 * .1 : 1.1 * (1 - out((k - .55) / .45)));
    place(c.x + b.size / 2, c.y + b.size / 2, k > .55 ? (k - .55) * 2 : 0);
    tile(size, size * .2, b.ink ? c.color : shade(c.color, Math.round(Math.min(.9, k / .35) * 10)));
  }
  // ice that holds: a quick white flash
  for (const c of b.hits) {
    const k = (t - c.delay / 1000) / .3;
    if (k < 0 || k >= 1) continue;
    g.globalAlpha = .85 * (1 - k);
    place(c.x + b.size / 2, c.y + b.size / 2, 0);
    tile(b.size, b.size * .22, "#fff");
  }
  // beam: a bright bar with a soft edge that thins out
  const k = t / .46;
  if (k < 1) for (const l of b.lines) {
    const wide = l.w >= l.h, long = wide ? l.w : l.h, thick = wide ? l.h : l.w;
    const grow = k < .25 ? .1 + out(k / .25) * .94 : 1.04 + (k - .25) * .18, thin = k < .25 ? 1 : 1 - out((k - .25) / .75);
    place(l.x + l.w / 2, l.y + l.h / 2, wide ? 0 : Math.PI / 2);
    g.globalAlpha = (k < .25 ? k / .25 : 1 - (k - .25) / .75) * .85;
    const w = long * grow, h = Math.max(1, thick * 1.7 * thin);
    g.drawImage(beamLook(b.color, b.ink), 0, 2, 256, 76, -w / 2, -h / 2, w, h);
  }
  place(0, 0, 0);
  // ring, for the bigger clears
  const ring = t / .55;
  if (b.power >= 2 && ring < 1) {
    g.globalAlpha = (1 - ring) * .9;
    g.strokeStyle = b.color; g.lineWidth = b.ink ? 2 : 7 * (1 - ring) + 1;
    g.beginPath(); g.arc(b.x, b.y, 60 * (.2 + out(ring) * (1.6 + b.power * .5)), 0, Math.PI * 2); g.stroke();
  }
  for (const p of b.bits) {
    const a = t - p.born;
    if (a < 0 || a > p.life) continue;
    const q = a / p.life, slow = 1 - q * .35, s = p.s * (1 - q * q);
    g.globalAlpha = 1 - q * q * q;
    place(p.x + p.vx * a * slow, p.y + p.vy * a * slow + 420 * a * a, p.turn + p.spin * a);
    g.fillStyle = p.color;
    if (p.kind === "crate") g.fillRect(-s * 1.1, -s * .3, s * 2.2, s * .6);            // splinters
    else if (p.kind === "ice") { g.beginPath(); g.moveTo(-s * .7, s * .5); g.lineTo(s * .8, s * .2); g.lineTo(-s * .1, -s * .8); g.fill(); }
    else if (p.kind === "gem") {                                                      // sparkles
      const a = s * .95, b = s * .22;
      g.beginPath(); g.moveTo(0, -a); g.lineTo(b, -b); g.lineTo(a, 0); g.lineTo(b, b); g.lineTo(0, a); g.lineTo(-b, b); g.lineTo(-a, 0); g.lineTo(-b, -b); g.fill();
    } else g.fillRect(-s / 2, -s / 2, s, s);
  }
  place(0, 0, 0);
}
