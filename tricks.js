/* Vines, locks and fuses, and what the bosses do.
   Everything here works on a board `b` and changes it in place:
     grid      8 rows of colours or null
     specials  "r,c" -> { k: "vine" | "lock" | "key" | "fuse", n: moves left on a fuse, of: moves it starts with }
     ice, crates, gems   the same maps the game keeps
     targets   the glowing tiles
   It draws nothing and plays nothing, so the sample page and the tests can use it too. */
"use strict";
(() => {
  const SIZE = 8, at = key => key.split(",").map(Number), pick = list => list[Math.random() * list.length | 0];
  const cells = test => { const list = []; for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (test(r, c, r + "," + c)) list.push(r + "," + c); return list; };
  const empties = b => cells((r, c, key) => !b.grid[r][c] && !b.targets.includes(key));
  const beside = key => { const [r, c] = at(key); return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([y, x]) => y >= 0 && x >= 0 && y < SIZE && x < SIZE).map(p => p.join()); };
  const COLOR = { vine: "#3f9d4a", lock: "#8a5cf0", key: "#ffc84a", fuse: "#e8574a" };
  const ROOM = 14;                                             // with fewer empty cells than this, nothing new grows or lands
  const VINES_MOST = 12;

  const put = (b, key, special) => { const [r, c] = at(key); b.grid[r][c] = COLOR[special.k]; b.specials[key] = special; };
  const wipe = (b, key) => { const [r, c] = at(key); b.grid[r][c] = null; delete b.specials[key]; };
  const all = (b, kind) => Object.keys(b.specials).filter(key => b.specials[key].k === kind);

  /* The cells in `keys` are being cleared (or smashed by a boost, with `force`). Locks stay
     shut, and each key opens the nearest lock wherever it is. `opened` cells become empty. */
  function hit(b, keys, force) {
    const done = { vines: 0, locks: 0, fuses: 0, stays: new Set(), opened: [] };
    const hitKeys = [];
    for (const key of keys) {
      const special = b.specials[key];
      if (!special) continue;
      if (special.k === "lock" && !force) { done.stays.add(key); continue; }
      if (special.k === "key") hitKeys.push(key); else done[special.k + "s"]++;
      delete b.specials[key];
    }
    for (const key of hitKeys) {
      const [r, c] = at(key), far = other => { const [y, x] = at(other); return Math.hypot(y - r, x - c); };
      const lock = all(b, "lock").sort((one, two) => far(one) - far(two))[0];
      if (!lock) break;
      wipe(b, lock); done.stays.delete(lock); done.opened.push(lock); done.locks++;
    }
    return done;
  }
  /* One vine reaches into an empty cell beside it. Returns the cell. */
  function growVine(b) {
    const vines = all(b, "vine"), free = new Set(empties(b));
    if (!vines.length || vines.length >= VINES_MOST || free.size < ROOM) return null;
    const spots = [...new Set(vines.flatMap(beside))].filter(key => free.has(key));
    if (!spots.length) return null;
    const spot = pick(spots);
    put(b, spot, { k: "vine" });
    return spot;
  }
  /* A move has been made: every fuse burns down by one. At zero it throws stones beside
     itself and starts again, so its goal can always still be reached. */
  function burnFuses(b, stone) {
    const bangs = [];
    for (const key of all(b, "fuse")) {
      const fuse = b.specials[key];
      if (--fuse.n > 0) continue;
      fuse.n = fuse.of;
      const free = new Set(empties(b)), [r, c] = at(key), to = [];
      if (free.size >= ROOM) for (const spot of cells((y, x, k) => free.has(k) && Math.max(Math.abs(y - r), Math.abs(x - c)) === 1).sort(() => Math.random() - .5).slice(0, 3)) {
        const [y, x] = at(spot);
        b.grid[y][x] = stone; to.push(spot);
      }
      bangs.push({ from: key, to });
    }
    return bangs;
  }

  /* BOSSES. Each has one trick, and shows where it will land one move ahead: `aim` picks
     the cells, `strike` does it. `strike` returns the cells it changed; none is a miss. */
  const plain = b => cells((r, c, key) => b.grid[r][c] && !b.ice[key] && !b.crates[key] && !b.gems[key] && !b.specials[key]);
  const slide = (row, by) => row.map((_, c) => row[(c - by + SIZE) % SIZE]);
  const BOSSES = {
    boulder: { name: "Boulder", color: "#8f97b8", says: "Drops stones on the board", hint: "Fill the marked cell and the stone misses", strikes: "Boulder dropped a stone!",
      aim(b, hard) { const free = empties(b), marks = []; if (free.length < ROOM) return null; while (marks.length < (hard ? 2 : 1)) marks.push(free.splice(Math.random() * free.length | 0, 1)[0]); return { cells: marks, art: "aim-stone" }; },
      strike(b, aim, colors) { const free = empties(b), hit = aim.cells.filter(key => free.includes(key)); for (const key of hit) { const [r, c] = at(key); b.grid[r][c] = colors.stone; } return hit; } },
    frost: { name: "Old Frost", color: "#5db8f5", says: "Freezes the blocks it marks", hint: "Clear the marked blocks before he strikes", strikes: "Old Frost froze your blocks!",
      aim(b, hard) { const list = plain(b), marks = []; if (Object.keys(b.ice).length < 14) while (list.length && marks.length < (hard ? 2 : 1)) marks.push(list.splice(Math.random() * list.length | 0, 1)[0]); return marks.length ? { cells: marks, art: "aim-ice" } : null; },
      strike(b, aim, colors) { const still = plain(b), frozen = aim.cells.filter(key => still.includes(key)); for (const key of frozen) { const [r, c] = at(key); b.grid[r][c] = colors.ice; b.ice[key] = 2; } return frozen; } },
    locksmith: { name: "Locksmith", color: "#9a6bff", says: "Chains one of your pieces", hint: "Clear a line to break the chain", strikes: "Chained! Clear a line to free it", chains: true },
    bramble: { name: "Bramble", color: "#4fb84a", says: "Plants vines, and they spread", hint: "Fill the marked cell and nothing grows", strikes: "Bramble planted a vine!",
      aim(b) { const free = empties(b); return free.length < ROOM || all(b, "vine").length >= VINES_MOST ? null : { cells: [pick(free)], art: "aim-vine" }; },   // one is plenty: it spreads
      strike(b, aim) { const free = empties(b), grown = aim.cells.filter(key => free.includes(key)); grown.forEach(key => put(b, key, { k: "vine" })); return grown; } },
    slider: { name: "Slider", color: "#ff9a4d", says: "Pushes a whole row sideways", hint: "Watch the arrows: that row moves one step", strikes: "Slider pushed the row!",
      aim(b) { const rows = b.grid.map((row, r) => [r, row.filter(Boolean).length]).filter(([, n]) => n > 1 && n < SIZE); if (!rows.length) return null; const r = pick(rows)[0], by = pick([-1, 1]); return { cells: cells(y => y === r), art: by < 0 ? "aim-left" : "aim-right", row: r, by }; },
      strike(b, aim) {
        const { row: r } = aim, filled = b.grid[r].filter(Boolean).length;
        if (!filled || filled === SIZE) return [];
        // never fill a column by accident: go the other way, or not at all
        const fills = by => slide(b.grid[r], by).some((cell, c) => cell && b.grid.every((row, y) => y === r || row[c]));
        const by = [aim.by, -aim.by].find(way => !fills(way));
        if (!by) return [];
        b.grid[r] = slide(b.grid[r], by);
        for (const map of [b.ice, b.crates, b.gems, b.specials]) {
          const moved = Object.entries(map).filter(([key]) => at(key)[0] === r);
          for (const [key] of moved) delete map[key];
          for (const [key, value] of moved) map[r + "," + (at(key)[1] + by + SIZE) % SIZE] = value;
        }
        aim.by = by;
        return cells((y, c) => y === r && b.grid[r][c]);
      } },
  };
  const BOSS_ORDER = ["boulder", "frost", "locksmith", "bramble", "slider"];

  const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
  const eyes = (y, brow, look = 0) => [[23, 1], [41, -1]].map(([x, side]) => `<circle cx="${x}" cy="${y}" r="6" fill="#fff"/><circle cx="${x + look}" cy="${y + 1}" r="3" fill="#1a1433"/><path d="M${x - 7 * side} ${y - 9}l${14 * side} 5" stroke="${brow}" stroke-width="4.5" stroke-linecap="round"/>`).join("");
  const mouth = (y, fill = "#1a1433") => `<path d="M21 ${y}h22q-2 9-11 9t-11-9z" fill="${fill}"/><path d="M25 ${y}h5v3.5h-5zM35 ${y}h4v3h-4z" fill="#fff"/>`;
  const FACES = {
    boulder: `<path d="M12 10 34 4l18 8 8 20-5 20-17 8-22-3L4 43 5 24z" fill="#7f86a6"/><path d="M12 10 34 4 26 18 8 26z" fill="#c0c6de"/><path d="M34 4l18 8 8 20-10-4-24-10z" fill="#a0a7c4"/><path d="M55 52l-17 8-22-3L4 43l16 4z" fill="#565c7a"/>${eyes(31, "#3a3f5c")}${mouth(43)}`,
    frost: `<path d="M8 34Q4 8 32 6t24 28L50 58l-7-7-5 9-6-8-6 8-5-9-7 7z" fill="#e9f9ff"/><rect x="11" y="16" width="42" height="28" rx="12" fill="#6fc4f7"/><path d="M8 24Q8 5 32 5t24 19q-5 3-8-2-5 4-9-1-4 4-7 0-4 4-7 0-4 5-9 1-3 5-8 2z" fill="#fff"/>${eyes(31, "#4aa3dc")}<path d="M15 42q8-5 17 1 9-6 17-1-7 8-17 4-10 4-17-4z" fill="#fff"/><path d="M27 50h10q-1 5-5 5t-5-5z" fill="#1f5f96"/>`,
    locksmith: `<path d="M17 26V17a15 13 0 0 1 30 0v9" fill="none" stroke="#e6e0ff" stroke-width="7"/><rect x="7" y="22" width="50" height="38" rx="12" fill="#4a21a8"/><rect x="7" y="20" width="50" height="37" rx="12" fill="#9566ff"/><path d="M14 25h36" stroke="#cdb4ff" stroke-width="3" stroke-linecap="round"/>${eyes(36, "#3a1788")}<path d="M22 47h20q-1 8-10 8t-10-8z" fill="#1a1433"/><rect x="29" y="47" width="6" height="5" rx="1.5" fill="#ffd257"/>`,
    bramble: `<path d="M32 3l6 8 9-5 1 10 11 0-4 10 8 7-8 7 4 10-11 1-2 10-9-4-5 7-6-7-9 4-2-10-10-1 3-10-8-7 8-7-4-10 11 0 1-10 9 5z" fill="#2f8a3f"/><circle cx="32" cy="33" r="20" fill="#5cc64f"/><path d="M18 22q6-8 16-7" stroke="#b8f27e" stroke-width="3" fill="none" stroke-linecap="round"/>${eyes(32, "#1c5a2a")}${mouth(42)}<g transform="translate(49 13)">${[0, 72, 144, 216, 288].map(a => `<ellipse cy="-5" rx="3.5" ry="4.5" transform="rotate(${a})" fill="#ff8fc4"/>`).join("")}<circle r="3" fill="#ffe27a"/></g>`,
    slider: `<path d="M16 6h32a9 9 0 0 1 9 9v13H7V15a9 9 0 0 1 9-9z" fill="#ffb35c"/><path d="M1 29h50v20a9 9 0 0 1-9 9H10a9 9 0 0 1-9-9z" fill="#e8662f"/><path d="M1 47a9 9 0 0 0 9 7h32a9 9 0 0 0 9-7v2a9 9 0 0 1-9 9H10a9 9 0 0 1-9-9z" fill="#a53c14"/><path d="M16 10h30" stroke="#ffe0b0" stroke-width="3" stroke-linecap="round"/>${eyes(21, "#8a3a10", 2)}<path d="M13 37h26q-2 11-13 11T13 37z" fill="#1a1433"/><path d="M17 37h6v4h-6zM29 37h6v4h-6z" fill="#fff"/><path d="M55 36h7M54 43h9M55 50h6" stroke="#ffd9a8" stroke-width="3" stroke-linecap="round"/>`,
  };
  const face = id => svg(FACES[id]);

  window.Tricks = { COLOR, BOSSES, BOSS_ORDER, put, all, hit, growVine, burnFuses, face, faceUrl: id => `url("data:image/svg+xml,${encodeURIComponent(face(id)).replace(/'/g, "%27")}")` };
})();
