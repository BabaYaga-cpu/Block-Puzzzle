/* The special blocks: ice, crates, stones, gems, vines, locks, keys, fuses and glowing tiles.
   Each one is a small picture made here once and used as a background, on the
   board and as its icon in the goal bar, so it costs no more to draw than a plain block. */
"use strict";
(() => {
  const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${body}</svg>`;
  const url = body => `url("data:image/svg+xml,${encodeURIComponent(svg(body)).replace(/'/g, "%27")}")`;
  const fade = (id, ...stops) => `<linearGradient id="${id}" x1=".2" y1="0" x2=".6" y2="1">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient>`;
  const p = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
  const line = (d, color, width) => p(d, "none", `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`);
  const BLOCK = "M10.5 0h27A10.5 10.5 0 0 1 48 10.5v27A10.5 10.5 0 0 1 37.5 48h-27A10.5 10.5 0 0 1 0 37.5v-27A10.5 10.5 0 0 1 10.5 0z";
  // the darker lower edge every block has
  const EDGE = "M0 33v4.5A10.5 10.5 0 0 0 10.5 48h27A10.5 10.5 0 0 0 48 37.5V33a10.5 10.5 0 0 1-10.5 10.5h-27A10.5 10.5 0 0 1 0 33z";

  // `ink` draws the flat version for the Paper & Ink look
  function ice(ink) {
    const cap = "M0 13v-2.5A10.5 10.5 0 0 1 10.5 0h27A10.5 10.5 0 0 1 48 10.5V14c0 4.5-5.5 4.5-6 .5-.7-3-4.5-3-5.5.5-.4 6-7 6-7.5 0-.6-3.5-5-3.5-6 0-.5 9.5-8 9.5-8.5.5-.6-4-5-4-6-.5C7.5 19.5 0 18.5 0 13z";
    const flake = line("M28 25.5v13M22.4 28.7l11.2 6.5M33.6 28.7l-11.2 6.5", "#fff", ink ? 2.4 : 2.6);
    if (ink) return p(BLOCK, "#8fc1dd") + p(cap, "#fff") + flake;
    return `<defs>${fade("a", "#d6f6ff", "#86d2f8", "#3d9fe6")}</defs>` + p(BLOCK, "url(#a)") + p(EDGE, "#1f74bd", 'opacity=".55"') +
      p("M5 40V27L27 5h12z", "#fff", 'opacity=".22"') + p("M43 22v12L33 43H22z", "#fff", 'opacity=".16"') +
      p(cap, "#3a8fd0", 'opacity=".35" transform="translate(0 2.2)"') + p(cap, "#fff") + p("M7 5.5C8 4 9.5 3.3 11.5 3.3H26", "none", 'stroke="#d3effc" stroke-width="2.2" stroke-linecap="round"') + flake;
  }
  function cracked(ink) {
    const broken = "M10.5 0H29l3.5 6.5 7.5 1.5L48 17v20.5A10.5 10.5 0 0 1 37.5 48H18l-4-6.5-8-1.5L0 31V10.5A10.5 10.5 0 0 1 10.5 0z";
    const cracks = "M23 21 12 3M23 21l17-13M23 21l25 7M23 21l5 27M23 21 6 40M31.5 14.9 36 24.6M26 36l12 6M14.5 30.5 1 25";
    if (ink) return p(broken, "#b9dbec") + line(cracks, "#3b5f73", 2.2);
    return `<defs>${fade("a", "#f0fcff", "#b5e5fb", "#74bfee")}</defs>` + p(broken, "url(#a)") + p("M0 28v3l6 9 8 1.5 4 6.5h19.5A10.5 10.5 0 0 0 48 37.5V33a10.5 10.5 0 0 1-10.5 10.5H20L16 37l-8-1.5z", "#2f83c4", 'opacity=".45"') +
      p("M23 21 12 3h17z", "#fff", 'opacity=".5"') + p("M23 21l25 7v9z", "#fff", 'opacity=".35"') + p("M23 21 6 40 1 25z", "#fff", 'opacity=".3"') +
      line(cracks, "#2a7cba", 3) + `<g transform="translate(-.8 -.9)">${line(cracks, "#fff", 1.4)}</g>`;
  }
  function crate(ink) {
    const frame = "M10.5 3.7h27a6.8 6.8 0 0 1 6.8 6.8v27a6.8 6.8 0 0 1-6.8 6.8h-27a6.8 6.8 0 0 1-6.8-6.8v-27a6.8 6.8 0 0 1 6.8-6.8z";
    const nails = color => [[5.7, 0], [42.3, 0], [5.7, 1], [42.3, 1]].map(([x, low]) => `<circle cx="${x}" cy="${low ? 40.6 : 7.4}" r="1.9" fill="${color}"/>`).join("");
    if (ink) return p(BLOCK, "#b98a5c") + line("M8 18.5h32M8 29.5h32", "#6b4726", 1.8) + line("M10 38 38 10", "#6b4726", 9) + line("M10 38 38 10", "#d9b083", 5.4) + line(frame, "#d9b083", 7) + nails("#6b4726");
    return `<defs>${fade("a", "#f6bd74", "#c97a35")}</defs>` + p(BLOCK, "#7d4418") + p("M7 7h34v10.5H7z", "#c67f3f") + p("M7 19h34v10H7z", "#b56c2e") + p("M7 30.5h34V41H7z", "#c27a3a") +
      line("M12 11.5h9M27 24h9M13 36h7", "#8f5220", 1.3) + line("M10 38 38 10", "#7d4418", 10) + line("M10 38 38 10", "#e9a659", 6.6) + line("M10.5 35.5l25-25", "#ffd397", 1.4) +
      line(frame, "url(#a)", 7.2) + line("M8.5 1.9h31", "#ffdca6", 1.9) + p(EDGE, "#5e300d", 'opacity=".45"') + nails("#6b3710") + nails("#ffe7bd").replace(/r="1.9"/g, 'r=".9"');
  }
  function stone(ink) {
    const rock = "M9 2 31 0l12 5 5 13-2 19-8 9-22 2-12-5-4-14 2-18z";
    const c = ink ? ["#a7aba6", "#b9bdb8", "#969a95", "#868a85", "#757974"] : ["#7f86a6", "#c0c6de", "#a0a7c4", "#6f7695", "#565c7a"];
    return p(rock, c[0]) + p("M9 2 31 0 23 16 7 21 2 11z", c[1]) + p("M31 0l12 5 5 13-6 5-19-7z", c[2]) + p("M23 16l19 7-1 14-15 0z", c[3]) + p("M26 37l15 0 5 0-8 9-22 2-12-5 4-4z", c[4]) +
      (ink ? "" : line("M10.5 4.5 28 2.7", "#eef1fb", 1.8) + line("M12 26l3 4-2 5M34 9l3 4", "#4b5170", 1.5));
  }
  const cut = (color, ink) => p("M14 14h20l8 9-18 19L6 23z", color) + p("M14 14h20l-5 9H19z", "#fff", 'opacity=".62"') + p("M14 14l5 9H6z", "#fff", 'opacity=".34"') + p("M34 14l8 9H29z", "#fff", 'opacity=".14"') +
    p("M19 23h10l-5 19z", "#fff", 'opacity=".24"') + p("M29 23h13L24 42z", "#000", 'opacity=".2"') + (ink ? "" : p("M37 5q.6 4.9 5.5 5.5-4.9.6-5.5 5.5-.6-4.9-5.5-5.5Q36.4 9.9 37 5z", "#fff"));
  const gem = (color, ink) => (ink ? p(BLOCK, "#3a3f3b") : `<defs>${fade("a", "#565e9c", "#2a2f5e")}</defs>` + p(BLOCK, "url(#a)") + p(EDGE, "#12152f", 'opacity=".6"') + line("M8 2.5h32", "#8f97d6", 2)) +
    `<rect x="5" y="5.5" width="38" height="37" rx="8" fill="${ink ? "#2a2e2b" : "#171a3a"}"/>` + `<rect x="5" y="5.5" width="38" height="37" rx="8" fill="${color}" opacity=".2"/>` + `<g transform="translate(24 25) scale(.94) translate(-24 -26)">${cut(color, ink)}</g>`;
  const glow = (ring, core, dark) => `<defs><radialGradient id="r"><stop stop-color="${core}" stop-opacity=".75"/><stop offset="1" stop-color="${ring}" stop-opacity=".14"/></radialGradient></defs>` +
    `<rect x="2.5" y="2.5" width="43" height="43" rx="9.5" fill="${dark ? "none" : "url(#r)"}" stroke="${ring}" stroke-width="4"/>` +
    p("M24 11.5q1.6 10.9 12.5 12.5Q25.6 25.6 24 36.5 22.4 25.6 11.5 24 22.4 22.4 24 11.5z", core, `stroke="${dark || ring}" stroke-width="2.2" stroke-linejoin="round" paint-order="stroke"`);
  const row = (a, b) => [0, 1, 2].map(i => `<rect x="${1 + i * 16}" y="17" width="14" height="14" rx="4" fill="${a}"/>`).join("") + line("M9 7.5h30M9 40.5h30", b, 3.4);

  // One leaf, with its stem at x, y and turned by `a` degrees
  const leaf = (x, y, a, k, fill, rib) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${k})">${p("M0 0C-7-3-8-11 0-17 8-11 7-3 0 0z", fill)}${line("M0-2V-11", rib, 1.4)}</g>`;
  function vine(ink) {
    const stem = "M4 40C14 44 20 36 17 28S20 12 30 14s10 14 2 16-10-8-3-9";
    const [light, mid, rib, bark] = ink ? ["#b5cf9b", "#8fb273", "#4d6a3a", "#4d6a3a"] : ["#a5ee62", "#5fcf4c", "#2c8a35", "#d0f58c"];
    const leaves = leaf(16, 31, -72, .95, mid, rib) + leaf(19, 20, -38, .95, light, rib) + leaf(37, 26, 68, .95, light, rib) + leaf(20, 38, 118, .9, light, rib) + leaf(33, 14, 34, .8, mid, rib) + leaf(31, 31, 160, .85, mid, rib);
    const flower = [0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-4.6" rx="3.2" ry="4.2" transform="rotate(${a})" fill="${ink ? "#fff" : "#ff8fc4"}"/>`).join("") + `<circle r="2.8" fill="${ink ? "#4d6a3a" : "#ffe27a"}"/>`;
    return (ink ? p(BLOCK, "#dfe8d3") : `<defs>${fade("a", "#1f7a4c", "#0f4a3a")}</defs>` + p(BLOCK, "url(#a)") + p(EDGE, "#06281f", 'opacity=".55"') + line("M8 2.5h32", "#4cb277", 2)) +
      line(stem, ink ? "#4d6a3a" : "#083527", 6) + line(stem, bark, 3) + leaves + `<g transform="translate(29.5 21.5)">${flower}</g>`;
  }
  const padlock = (body, dark, hole) => line("M16.5 23v-5.5a7.5 7.5 0 0 1 15 0V23", dark, 7.6) + line("M16.5 23v-5.5a7.5 7.5 0 0 1 15 0V23", "#eef0ff", 3.8) +
    `<rect x="11" y="21" width="26" height="19" rx="5" fill="${dark}"/><rect x="12.5" y="21" width="23" height="16.5" rx="4" fill="${body}"/>` + p("M24 25a3 3 0 0 1 1.7 5.5l.9 4h-5.2l.9-4A3 3 0 0 1 24 25z", hole);
  function lock(ink) {
    if (ink) return p(BLOCK, "#8d86a3") + padlock("#f4f1e8", "#3b3550", "#3b3550");
    return `<defs>${fade("a", "#a676ff", "#6236c9")}</defs>` + p(BLOCK, "url(#a)") + p(EDGE, "#2f1478", 'opacity=".55"') + line("M8 2.5h32", "#d3baff", 2) +
      `<g fill="#3d1d92">${[[7, 8], [41, 8], [7, 38], [41, 38]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join("")}</g>` + padlock("#ffd257", "#4a2208", "#6b3a08") + p("M15 23.5h9", "none", 'stroke="#fff3c4" stroke-width="2" stroke-linecap="round"');
  }
  function key(ink) {
    const shape = "M19.5 19.5 37 37M31 31l5.5-5.5M35.5 35.5l4-4", ring = c => `<circle cx="15.5" cy="15.5" r="6.5" fill="none" stroke="${c[0]}" stroke-width="${c[1]}"/>`;
    if (ink) return p(BLOCK, "#ece3c8") + line(shape, "#3b3550", 5) + ring(["#3b3550", 5]);
    return `<defs>${fade("a", "#ffe58a", "#ffb52e")}</defs>` + p(BLOCK, "url(#a)") + p(EDGE, "#b0640a", 'opacity=".5"') + line("M8 2.5h32", "#fff8d8", 2) +
      `<g transform="translate(0 1.5)" opacity=".35">${line(shape, "#7a3d00", 6)}${ring(["#7a3d00", 6])}</g>` + line(shape, "#6d3fd6", 5.6) + ring(["#6d3fd6", 5.6]) + line("M11.5 12.5q1.5-2.5 4-2.7", "#c9adff", 1.6);
  }
  // `n` is the number of moves left on it; without one it is the icon
  const fuse = n => ink => {
    const hot = n && n <= 3, ball = ink ? (hot ? "#b2452f" : "#3a3f3b") : "url(#b)";
    const spark = ink ? "#b2452f" : "#ffd84d", rays = "M38 2v3M38 13v3M31.5 9h2.5M42 9h3M33.5 4.5l1.5 1.5M41 12l1.5 1.5M42.5 4.5 41 6M35 12l-1.5 1.5";
    return (ink ? p(BLOCK, hot ? "#efc9b8" : "#e4dfd0") : `<defs>${fade("a", hot ? "#ffb199" : "#ff9a86", hot ? "#ff4326" : "#d9483f")}<radialGradient id="b" cx=".36" cy=".3" r=".8"><stop stop-color="${hot ? "#8a2130" : "#565d8f"}"/><stop offset="1" stop-color="${hot ? "#3d0714" : "#171a38"}"/></radialGradient></defs>` + p(BLOCK, "url(#a)") + p(EDGE, "#7a1420", 'opacity=".55"') + line("M8 2.5h32", "#ffd3c8", 2)) +
      line("M29 14q3-6 8-5", ink ? "#3a3f3b" : "#5b2a10", 3.6) + (ink ? "" : line("M29 14q3-6 8-5", "#ffe1ae", 1.5)) + `<circle cx="21.5" cy="27.5" r="15.5" fill="${ball}"/>` + (ink ? "" : p("M10.5 23a12 12 0 0 1 6.5-7.5", "none", 'stroke="#fff" stroke-opacity=".6" stroke-width="2.4" stroke-linecap="round"')) +
      line(rays, spark, 1.9) + `<circle cx="38" cy="9" r="2.8" fill="${ink ? "#b2452f" : "#fff"}"/>` +
      (n ? `<text x="21.5" y="35" text-anchor="middle" font-family="Inter,Roboto,system-ui,sans-serif" font-weight="800" font-size="21" fill="#fff">${n}</text>` : p("M21.5 19q1.100 7.4 8.5 8.5-7.4 1.100-8.5 8.5-1.100-7.4-8.5-8.5 7.4-1.100 8.5-8.5z", spark));
  };
  // where a boss is about to strike
  const aim = body => ink => `<rect x="2.5" y="2.5" width="43" height="43" rx="9.5" fill="${ink ? "none" : "#ff3d5a"}" fill-opacity=".22" stroke="${ink ? "#b2452f" : "#ff5470"}" stroke-width="4" stroke-dasharray="11 7" stroke-linecap="round"/>` +
    line(body, ink ? "#fff" : "#4d0716", 8) + line(body, ink ? "#b2452f" : "#fff", 3.6);

  const art = {
    ice, cracked, crate, stone, gem: ink => gem("#4fb4ff", ink), "gem-icon": ink => `<g transform="translate(24 24) scale(1.250) translate(-24 -26)">${cut("#4fb4ff", ink)}</g>`,
    glow: ink => ink ? glow("#c28a24", "#fff3d6") : glow("#5ff0cf", "#eafff9"), "glow-on": ink => glow("#fff", "#fff", ink ? "#5c4a22" : "#1d5f56"),
    lines: ink => ink ? row("#8f8a78", "#8f8a78") : row("#ffd166", "#ffe9b3"),
    score: ink => { const [disc, rim, star] = ink ? ["#e6c78d", "#7a5a24", "#5c4a22"] : ["#ffc933", "#e08a12", "#fff"]; return `<circle cx="24" cy="25.5" r="21" fill="${rim}"/><circle cx="24" cy="23" r="21" fill="${disc}"/>` + (ink ? "" : line("M10 16q4-8 12-9", "#fff1b8", 2.6)) + p("M24 10.5l3.9 8.2 9 1.2-6.6 6.2 1.7 8.9-8-4.4-8 4.4 1.7-8.9-6.6-6.2 9-1.2z", star, `stroke="${ink ? star : "#c06f06"}" stroke-width="1.6" stroke-linejoin="round" paint-order="stroke"`); },
    ...Object.fromEntries(["#5db8ff", "#ff5d6d", "#6de08a", "#c98bff", "#ffc45d"].map((color, i) => ["gem-icon" + i, () => `<g transform="translate(24 24) scale(1.25) translate(-24 -26)">${cut(color)}</g>`])),
    vine, lock, key, fuse: fuse(0), ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ["fuse" + n, fuse(n)])),
    "aim-ice": aim("M24 13v22M14.5 18.5l19 11M33.5 18.5l-19 11"), "aim-vine": aim("M24 35V20M24 26q-9 0-9-8 9 0 9 8M24 23q9 0 9-8-9 0-9 8"), "aim-stone": aim("M24 13v21M15 26l9 9 9-9"), "aim-left": aim("M34 24H14M22 15l-9 9 9 9"), "aim-right": aim("M14 24h20M26 15l9 9-9 9"),
  };
  const vars = ink => Object.entries(art).map(([name, draw]) => `--art-${name}:${url(draw(ink))}`).join(";");
  // (.cell twice, to win over the shading of plain blocks)
  const look = kind => `body .cell.cell.filled${kind}{background:var(--art-${kind === ".ice.cracked" ? "cracked" : kind.slice(1)}) center/100% 100% no-repeat!important;box-shadow:none}`;
  const style = document.createElement("style");
  style.id = "block-art";
  const rules = [".ice", ".ice.cracked", ".crate", ".stone", ".vine", ".lock", ".key", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ".fuse" + n)].map(look).join("") +
    "body .cell.cell.filled.gemblock{background:var(--gem-art,var(--art-gem)) center/100% 100% no-repeat!important;box-shadow:none}" +
    "body .target{border-radius:22%;background:var(--art-glow) center/100% 100% no-repeat;box-shadow:none}" +
    "body:not(.minimalist) .target:not(.on){box-shadow:0 0 14px rgba(95,240,207,.5)}body .target.on{background-image:var(--art-glow-on)}";
  style.textContent = `body{${vars(false)}}body.minimalist{${vars(true)}}` + rules;
  document.head.append(style);

  const gemIcon = color => `<g transform="translate(24 24) scale(1.25) translate(-24 -26)">${cut(color)}</g>`;
  const made = {}, pictures = {};
  /** A gem block with this colour of gem, as a CSS background. */
  window.gemBlockArt = (color, ink) => { const key = color + (ink ? " ink" : ""); return made[key] = made[key] || url(gem(color, ink)); };
  /** A block's picture for drawing on a canvas: a name from `art`, or a gem's colour. Undefined until it is ready. */
  window.blockPicture = (name, ink) => pictures[name + (ink ? " ink" : "")] || pictures[name];

  /* The drawings above are turned into plain pictures of exactly the size the board
     needs. A phone copies those much faster than it can redraw shapes and gradients. */
  let baked = 0;
  window.bakeBlockArt = async cell => {
    const size = Math.round(cell * Math.min(window.devicePixelRatio || 1, 3));
    if (size === baked || typeof Image === "undefined" || !URL.createObjectURL) return;
    baked = size;
    const bake = async (name, body) => {
      const image = new Image();
      image.width = image.height = size;
      image.src = url(body).slice(5, -2);
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      canvas.getContext("2d").drawImage(image, 0, 0, size, size);
      const blob = await new Promise(done => canvas.toBlob(done)), link = URL.createObjectURL(blob), ready = new Image();
      ready.src = link;
      await ready.decode();                                    // so the first use does not wait
      return { name, canvas, ready, css: `url("${link}")` };
    };
    try {
      const gems = typeof GEM_COLORS === "undefined" ? [] : GEM_COLORS, jobs = [];
      for (const ink of [false, true]) {
        const end = ink ? " ink" : "";
        for (const [name, draw] of Object.entries(art)) jobs.push(bake(name + end, draw(ink)));
        for (const color of gems) jobs.push(bake("block " + color + end, gem(color, ink)));
      }
      for (const color of gems) jobs.push(bake(color, gemIcon(color)));
      const all = await Promise.all(jobs);
      if (size !== baked) return;                              // the board changed size meanwhile
      const css = [[], []];
      for (const { name, canvas, ready, css: link } of all) {
        pictures[name] = canvas; pictures["css " + name] = ready;
        if (name.startsWith("block ")) made[name.slice(6)] = link;
        else if (name[0] !== "#") css[+name.endsWith(" ink")].push(`--art-${name.replace(" ink", "")}:${link}`);
      }
      style.textContent = `body{${css[0].join(";")}}body.minimalist{${css[1].join(";")}}` + rules;
      if (typeof render === "function" && Object.keys(gemCells).length) render();
    } catch { baked = 0; }                                     // the drawings still work
  };
  // The board got its size before this file was here. After that, sizeBoard() asks.
  setTimeout(() => bakeBlockArt(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cell-size")) || 40), 400);
})();
