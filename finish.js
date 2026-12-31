/* LEVEL FINISHES — how the blocks leave the board when a level is won.
   Each one is sold in the shop (SKINS.win in index.html has the prices) and is
   drawn on the clear canvas (see clear.js), so no block needs a layer of its own.

   f(b, t) says where a block is after t seconds: x and y in cells from its place,
   r turn, s size, sx width, o opacity, w how white; plus a finish's own extras.
   len: seconds. pose: the moment that the shop's picture shows. */
const FINISHES = (() => {
  const cl = (v, a = 0, z = 1) => Math.max(a, Math.min(z, v)), out = k => 1 - (1 - k) ** 3;
  const io = k => k < .5 ? 4 * k * k * k : 1 - ((-2 * k + 2) ** 3) / 2, hump = k => Math.sin(Math.PI * cl(k));
  return {
    win_jump: { len: .75, stays: true, f(b, t) {
      const h = hump((t - Math.hypot(b.r - 3.5, b.c - 3.5) * .032) / .45);
      return { s: 1 + h * .18, y: -h * .12 };
    } },
    win_wave: { len: 1.35, pose: .42, stays: true, f(b, t) {
      const d = b.c * .055 + (7 - b.r) * .018, h = hump((t - d) / .42) * 1.15 + hump((t - d - .5) / .34) * .5;
      return { y: -h, s: 1 + h * .1, r: h * (b.a - .5) * .3 };
    } },
    win_domino: { len: 1.5, pose: .5, f(b, t) {
      const u = Math.max(0, t - b.c * .085 - (7 - b.r) * .022), k = cl(u / .22);
      return { x: k * .3 + u * .9, y: -hump(k) * .18 + (u > .16 ? 17 * (u - .16) ** 2 : 0), r: out(k) * .5 + u * 2.6 };
    } },
    win_bubble: { len: 1.4, pose: .5, f(b, t) {
      const d = b.a * .55 + b.c * .05, k = (t - d) / .17;
      return k < 0 ? { s: 1 + .03 * Math.sin(t * 22 + b.b * 9) } : k < 1 ? { s: 1 + out(k) * .42, w: k * .8 } : { o: 0, pop: cl((t - d - .17) / .36) };
    } },
    win_lantern: { len: 1.8, pose: .9, f(b, t) {
      const k = cl((t - b.a * .45) / 1.35);
      return { y: -(k ** 1.8) * 10, x: Math.sin(k * 7 + b.b * 6) * .35 * k, r: Math.sin(k * 8 + b.b * 5) * .22 * k, s: 1 - k * .25, o: 1 - cl((k - .7) / .3), glow: hump(k * 1.1) };
    } },
    win_crystal: { len: 1.75, pose: .42, f(b, t) {
      const k = cl((t - (b.r + b.c) * .045) / .36), z = cl((t - 1.1 - (b.r + b.c) * .018) / .38);
      return { sx: Math.abs(Math.cos(k * Math.PI)) || .02, y: -hump(k) * .25, tint: k > .5 ? 1 : 0, color: "#a9e6fb", s: 1 - out(z), r: z * 1.2, spark: z };
    } },
    win_bang: { len: 1.3, pose: .42, ring: .26, f(b, t) {
      const dx = b.c - 3.5, dy = b.r - 3.5;
      if (t < .26) { const k = out(t / .26); return { x: -dx * .22 * k, y: -dy * .22 * k, s: 1 - .1 * k, w: k * .6 }; }
      const u = t - .26, q = 5 + b.a * 6;
      return { x: dx * -.22 + dx * u * q * .62 + (b.b - .5) * 3 * u, y: dy * -.22 + dy * u * q * .55 - 3 * u + 13 * u * u, r: (b.a - .5) * 14 * u, s: .9, o: 1 - cl((u - .65) / .35) };
    } },
    win_whirl: { len: 1.45, pose: .6, ring: 1.08, f(b, t) {
      const dx = b.c - 3.5, dy = b.r - 3.5, R = Math.hypot(dx, dy), k = cl((t - (5 - R) * .03) / 1.05), q = 1 - k ** 2.2, a = Math.atan2(dy, dx) + k * k * 6.5;
      return { x: Math.cos(a) * R * q - dx, y: Math.sin(a) * R * q - dy, r: k * k * 7, s: .25 + .75 * q, o: k < 1 ? 1 : 0 };
    } },
    win_crown: { len: 1.9, pose: 1.15, ring: 1.25, f(b, t) {
      const k = io(cl((t - b.a * .12) / .55)), u = Math.max(0, t - 1.25), h = hump((t - .78) / .4), [y, x] = b.seat;
      return { x: (x - b.c) * k + (x - 3.5) * (h * .09 + u * 7), y: (y - b.r) * k + (y - 3.5) * (h * .09 + u * 7) + 5 * u * u,
        s: 1 + h * .09 - cl(u * 1.2, 0, .6), r: u * (b.a - .5) * 10, tint: cl((t - .68) / .18), color: "#ffd23f", o: 1 - cl((u - .35) / .3) };
    } },
  };
})();
const CROWN_SEATS = ["........", "#..##..#", "#..##..#", "##.##.##", "########", "########", "########", "........"]
  .flatMap((row, r) => [...row].flatMap((cell, c) => cell === "#" ? [[r, c]] : []));
const FINISH_MIN = 30;   // a nearly empty board gets this many blocks, or the finish would have little to show

/* blocks: {r, c, color, art}. Gives every block its luck and its seat in the crown, and adds
   blocks (they grow in) while there are too few. */
function finishBlocks(id, blocks, colors, luck = Math.random) {
  const all = blocks.map(b => ({ ...b })), used = new Set(all.map(b => b.r + "," + b.c)), free = [];
  const wanted = id === "win_jump" ? 0 : id === "win_crown" ? CROWN_SEATS.length : FINISH_MIN;
  for (let r = 7; r >= 0; r--) for (let c = 0; c < 8; c++) if (!used.has(r + "," + c)) free.push({ r, c, order: r * 2 + luck() * 6 });
  free.sort((a, b) => b.order - a.order);                  // more of them near the bottom
  while (all.length < wanted && free.length) { const { r, c } = free.shift(); all.push({ r, c, color: colors[Math.floor(luck() * colors.length)], grown: true }); }
  all.forEach((b, i) => { b.a = luck(); b.b = luck(); b.seat = CROWN_SEATS[i % CROWN_SEATS.length]; });
  return all;
}

let lanternGlow = null;
/* board: {blocks, x, y, size, pitch, ink}: x and y are the corner of the first cell, in the
   same pixels as size and pitch. scale: canvas pixels for each of those. */
function drawFinish(g, id, board, t, scale) {
  const finish = FINISHES[id], { size, pitch, ink } = board, half = size / 2;
  const box = (s, color) => { g.fillStyle = color; g.beginPath(); if (g.roundRect) g.roundRect(-s / 2, -s / 2, s, s, s * .22); else g.rect(-s / 2, -s / 2, s, s); g.fill(); };
  for (const b of board.blocks) {
    const p = finish.f(b, t), x = board.x + (b.c + (p.x || 0)) * pitch + half, y = board.y + (b.r + (p.y || 0)) * pitch + half;
    const at = (a = 1, c = 0, d = 0, e = 1) => g.setTransform(a * scale, c * scale, d * scale, e * scale, x * scale, y * scale);
    const bits = (n, k, spread, color, star) => {
      g.fillStyle = color; g.globalAlpha = 1 - k * k;
      for (let i = 0; i < n; i++) {
        const turn = i / n * 6.28 + b.a * 6, far = (1 - (1 - k) ** 3) * spread * pitch, s = size * .13 * (1 - k), q = star ? 2 : 1;
        at(); g.translate(Math.cos(turn) * far, Math.sin(turn) * far); g.beginPath();
        if (star) { g.moveTo(0, -s * q); g.lineTo(s * .5, -s * .5); g.lineTo(s * q, 0); g.lineTo(s * .5, s * .5); g.lineTo(0, s * q); g.lineTo(-s * .5, s * .5); g.lineTo(-s * q, 0); g.lineTo(-s * .5, -s * .5); }
        else g.arc(0, 0, s, 0, 6.3);
        g.fill();
      }
    };
    if (p.pop !== undefined && p.pop < 1) {
      bits(6, p.pop, .85, b.color); at();
      g.globalAlpha = 1 - p.pop; g.strokeStyle = ink ? b.color : "#fff"; g.lineWidth = size * .09 * (1 - p.pop);
      g.beginPath(); g.arc(0, 0, size * (.5 + .35 * p.pop), 0, 6.3); g.stroke();
    }
    if (p.spark > 0 && p.spark < 1) bits(4, p.spark, 1.1, ink ? b.color : "#e4faff", true);
    const o = p.o ?? 1, s = (p.s ?? 1) * (b.grown ? Math.min(1, t / .22) : 1);
    if (o <= 0 || s <= 0) continue;
    if (p.glow > 0 && !ink) {
      if (!lanternGlow) {
        lanternGlow = document.createElement("canvas"); lanternGlow.width = lanternGlow.height = 64;
        const l = lanternGlow.getContext("2d"), light = l.createRadialGradient(32, 32, 0, 32, 32, 32);
        light.addColorStop(0, "#ffe9a8"); light.addColorStop(1, "#ffe9a800"); l.fillStyle = light; l.fillRect(0, 0, 64, 64);
      }
      at(); g.globalAlpha = o * p.glow * .5; g.drawImage(lanternGlow, -size, -size, size * 2, size * 2);
    }
    const cos = Math.cos(p.r || 0) * s, sin = Math.sin(p.r || 0) * s, wide = p.sx ?? 1;
    at(cos * wide, sin * wide, -sin, cos);
    g.globalAlpha = o;
    if (!(p.tint >= 1)) g.drawImage(blockLook({ size, color: b.color, art: b.art }, ink, scale), -half, -half, size, size);
    if (p.tint > 0) { g.globalAlpha = o * p.tint; g.drawImage(blockLook({ size, color: p.color }, false, scale), -half, -half, size, size); }
    if (p.w && !ink) { g.globalAlpha = o * p.w; box(size, "#fff"); }
  }
  const ring = (t - finish.ring) / .5;
  if (ring > 0 && ring < 1) {
    g.setTransform(scale, 0, 0, scale, (board.x + pitch * 3.5 + half) * scale, (board.y + pitch * 3.5 + half) * scale);
    g.globalAlpha = 1 - ring; g.strokeStyle = ink ? board.blocks[0]?.color || "#222" : "#fff"; g.lineWidth = size * .4 * (1 - ring) + 1;
    g.beginPath(); g.arc(0, 0, pitch * 8 * (.05 + .6 * (1 - (1 - ring) ** 3)), 0, 6.3); g.stroke();
  }
  g.globalAlpha = 1;
}
/* On the board: over the whole screen, so blocks can fly out of it. Returns the seconds it takes, or 0 if it can't. */
function playFinish(layer, id, board) {
  if (!FINISHES[id] || !prepareBurst(layer, true)) return 0;
  burst.live.push({ finish: id, board, start: performance.now(), last: FINISHES[id].len });
  startBursts();
  return FINISHES[id].len;
}

/* The player went somewhere else while it was playing. */
function stopFinish() { burst.live = burst.live.filter(b => !b.finish); }

/* A small sample board that plays finishes, for the shop and the free choice. */
const SAMPLE_BOARD = ["...00...", "..1002..", ".11.22.3", "44.122.3", "455.1133", "4550.1.3", ".500022.", "33.04422"]
  .flatMap((row, r) => [...row].flatMap((n, c) => n === "." ? [] : [{ r, c, n: +n }]));
function sampleBoard(id, width, height, colors, ink) {
  let seed = 7; const luck = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const pitch = Math.min(width, height) * .86 / 8, size = pitch * .92;
  return { size, pitch, ink, x: (width - pitch * 8) / 2 + (pitch - size) / 2, y: (height - pitch * 8) / 2 + (pitch - size) / 2,
    blocks: finishBlocks(id, SAMPLE_BOARD.map(b => ({ r: b.r, c: b.c, color: colors[b.n % colors.length] })), colors, luck) };
}
function drawSample(canvas, id, t, colors, ink, well) {
  const scale = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height, g = canvas.getContext && canvas.getContext("2d");
  if (!g || !w) return;
  if (canvas.width !== Math.round(w * scale)) { canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); }
  const key = id + w + h + ink + colors;
  if (canvas.sampleKey !== key) { canvas.sampleKey = key; canvas.sample = sampleBoard(id, w, h, colors, ink); }
  const { x, y, size, pitch } = canvas.sample;
  g.setTransform(scale, 0, 0, scale, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, w, h);
  g.fillStyle = well; g.beginPath();
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (g.roundRect) g.roundRect(x + c * pitch, y + r * pitch, size, size, size * .18); else g.rect(x + c * pitch, y + r * pitch, size, size);
  g.fill();
  if (t === null) canvas.sample.blocks.forEach(b => g.drawImage(blockLook({ size, color: b.color }, ink, scale), x + b.c * pitch, y + b.r * pitch, size, size));
  else if (t <= FINISHES[id].len) drawFinish(g, id, canvas.sample, t, scale);
}
/* Plays it over and over until the canvas is gone, hidden or given another finish. */
function loopSample(canvas, id, colors, ink, well) {
  const run = canvas.run = {}, start = performance.now(), rest = .7, all = rest + FINISHES[id].len + .5;
  const step = now => {
    if (canvas.run !== run || !canvas.isConnected || (now - start > 300 && !canvas.offsetParent)) return;
    const t = (Math.max(0, now - start) / 1000) % all - rest;
    if (t >= 0 || canvas.shown !== "rest" + id) drawSample(canvas, id, t < 0 ? null : t, colors, ink, well);
    canvas.shown = t < 0 ? "rest" + id : "";
    requestAnimationFrame(step);
  };
  step(start);
}
