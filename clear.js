/* =====================================================================
   LINE CLEARS — the sound, and the burst of blocks.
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

function playClearSound(ctx, out, id, lines, combo) {
  const sound = CLEAR_SOUNDS[id], level = ctx.createGain();
  level.gain.value = sound.gain;
  level.connect(out);
  sound.play(ctx, level, Math.max(1, Math.min(lines || 1, 5)), combo || 1);
}

/* Blocks breaking apart. tiles: {x, y, size, color, delay ms} in the layer's
   own pixels; power 1 to 5 is how many lines went. Drawn on one canvas. */
function burstTiles(layer, tiles, power) {
  if (!tiles.length) return null;
  const pad = 90, size = tiles[0].size;
  const left = Math.min(...tiles.map(t => t.x)) - pad, top = Math.min(...tiles.map(t => t.y)) - pad;
  const w = Math.max(...tiles.map(t => t.x)) + size + pad - left, h = Math.max(...tiles.map(t => t.y)) + size + pad * 1.6 - top;
  const canvas = document.createElement("canvas"), g = canvas.getContext && canvas.getContext("2d");
  if (!g) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.className = "clear-burst";
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.cssText = "position:absolute;pointer-events:none;left:" + left + "px;top:" + top + "px;width:" + w + "px;height:" + h + "px";
  layer.appendChild(canvas);
  const each = Math.max(3, Math.min(6, Math.floor(130 / tiles.length))), bits = [];
  for (const t of tiles) for (let i = 0; i < each; i++) {
    const angle = Math.random() * Math.PI * 2, speed = (60 + Math.random() * 150) * (1 + power * .12);
    bits.push({ x: t.x - left + size * (.25 + Math.random() * .5), y: t.y - top + size * (.25 + Math.random() * .5),
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 90, spin: (Math.random() - .5) * 14, turn: Math.random() * 3,
      s: size * (.13 + Math.random() * .17), born: t.delay / 1000 + .07, life: .42 + Math.random() * .3, color: i === 0 ? "#fff" : t.color });
  }
  const last = Math.max(...bits.map(b => b.born + b.life)), start = performance.now();
  (function frame(now) {
    const t = Math.max(0, now - start) / 1000;
    if (t >= last || !canvas.isConnected) { canvas.remove(); return; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    for (const b of bits) {
      const a = t - b.born;
      if (a < 0 || a > b.life) continue;
      const k = a / b.life, slow = 1 - k * .35, s = b.s * (1 - k * k);
      g.save();
      g.globalAlpha = 1 - k * k * k;
      g.translate(b.x + b.vx * a * slow, b.y + b.vy * a * slow + 420 * a * a);
      g.rotate(b.turn + b.spin * a);
      g.fillStyle = b.color;
      g.fillRect(-s / 2, -s / 2, s, s);
      g.restore();
    }
    requestAnimationFrame(frame);
  })(start);
  return canvas;
}
