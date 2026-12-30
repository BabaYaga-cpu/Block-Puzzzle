// Vines, locks, fuses and the bosses, in the real game.
const test = require('node:test');
const assert = require('node:assert');
const { chromium } = require('playwright');
const { Server, phone } = require('./browser.js');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(() => browser.close());

const HELPERS = `
  var DOT = { name: 'dot', cells: [[0, 0]], w: 5 };
  var blank = () => { grid = Array.from({ length: 8 }, () => Array(8).fill(null)); iceHP = {}; gemCells = {}; crateCells = {}; specials = {}; targets = []; objectives.forEach(o => o.target = 99); };
  var give = () => { tray = [0, 1, 2].map(() => ({ id: ++pieceId, shape: DOT, color: '#35d5bf' })); render(); };
  var put = (key, k, n) => Tricks.put(trickBoard(), key, n ? { k, n, of: 9 } : { k });
  var row = (r, skip = 7) => { for (let c = 0; c < 8; c++) if (c !== skip && !grid[r][c]) grid[r][c] = '#fff'; };
  var drop = (r, c) => { busy = false; give(); placePiece(tray[0], r, c); finishClear(); };
  var goal = kind => objectives.find(o => o.kind === kind).progress;
  var begin = (n, difficulty = 'easy') => { startLevel(n, difficulty); busy = false; blank(); give(); };
`;
const play = (name, body) => test(name, { concurrency: true }, async () => {
  const server = new Server();
  server.bonusClaimed = true; server.save.currentLevel = 150;
  const device = await phone(browser, { server });
  const reopen = device.open;
  device.open = async () => { const page = await reopen(); await page.waitForFunction(`!document.elementFromPoint(20, 20)?.closest('#brand-splash')`); await page.evaluate(HELPERS); return page; };
  try { await body(await device.open(), device); assert.deepStrictEqual(device.errors, []); }
  finally { await device.close(); }
});

play('the first 26 levels and the Daily have nothing new, and later goals match their boards', async page => {
  const found = await page.evaluate(`(() => {
    const wrong = [], seen = new Set();
    for (let n = 1; n <= 200; n++) for (const difficulty of ['easy', 'hard']) {
      const spec = journeySpec(n, difficulty), goals = goalsOnBoard(spec, buildLevelBoard(spec)), count = kind => Tricks.all(trickBoard(), kind).length;
      if (n < 27 && (spec.special || spec.boss || Object.keys(specials).length)) wrong.push(n + ' is not as it was');
      if (n >= 40 && n % 20 === 0 && !spec.boss) wrong.push(n + ' has no boss');
      if (spec.boss) seen.add(spec.boss);
      if (spec.special) seen.add(spec.special.kind);
      for (const kind of ['vine', 'lock', 'fuse']) {
        const goal = goals.find(o => o.kind === kind + 's');
        if ((goal ? goal.target : 0) !== count(kind)) wrong.push(n + difficulty + ' ' + kind);
      }
      if (count('lock') !== count('key')) wrong.push(n + difficulty + ' keys');
      if (spec.special && !count(spec.special.kind)) wrong.push(n + difficulty + ' has no room for its ' + spec.special.kind);
      for (const key in specials) if (!grid[key[0]][key[2]]) wrong.push(n + ' empty ' + key);
    }
    startDailyChallenge();
    if (level.special || level.boss || Object.keys(specials).length) wrong.push('daily');
    return { wrong, seen: [...seen].sort() };
  })()`);
  assert.deepStrictEqual(found.wrong, []);
  assert.deepStrictEqual(found.seen, ['boulder', 'bramble', 'frost', 'fuse', 'lock', 'locksmith', 'slider', 'vine']);
});

play('vines spread when they are left alone, and a cut buys time', async page => {
  await page.evaluate(`begin(27); put('5,3', 'vine'); drop(0, 0); drop(0, 2); drop(0, 4)`);
  assert.strictEqual(await page.evaluate(`Object.keys(specials).length`), 1);
  await page.evaluate(`drop(0, 6)`);
  const vines = await page.evaluate(`Object.keys(specials)`);
  assert.strictEqual(vines.length, 2);
  assert.ok(vines.some(key => ['4,3', '6,3', '5,2', '5,4'].includes(key)), vines.join(' '));
  assert.deepStrictEqual(await page.evaluate(`begin(27); put('7,0', 'vine'); put('4,4', 'vine'); drop(0, 0); drop(0, 2); drop(0, 4); row(7); drop(7, 7);
    [Object.keys(specials), goal('vines'), vineRest, grid[7].some(Boolean)]`), [['4,4'], 1, 4, false]);
});

play('a lock stays until a key is cleared, then the nearest one opens', async page => {
  assert.deepStrictEqual(await page.evaluate(`begin(33); put('7,0', 'lock'); put('2,2', 'lock'); row(7); drop(7, 7); [Object.keys(specials).sort(), goal('locks'), grid[7].filter(Boolean).length]`), [['2,2', '7,0'], 0, 1]);
  assert.deepStrictEqual(await page.evaluate(`put('6,1', 'key'); row(6); drop(6, 7); [Object.keys(specials), goal('locks'), !!grid[7][0]]`), [['2,2'], 1, false]);
  // both in one line, and a boost on a lock
  assert.deepStrictEqual(await page.evaluate(`begin(33); put('7,0', 'lock'); put('7,1', 'key'); row(7); drop(7, 7); [Object.keys(specials), goal('locks'), grid[7].some(Boolean)]`), [[], 1, false]);
  assert.deepStrictEqual(await page.evaluate(`begin(33); put('4,4', 'lock'); destroyCells([[4, 4]]); finishClear(); [Object.keys(specials), goal('locks'), !!grid[4][4]]`), [[], 1, false]);
});

play('a fuse counts every move, throws stones at zero and starts again', async page => {
  assert.deepStrictEqual(await page.evaluate(`begin(42); put('4,4', 'fuse', 2); drop(0, 0); [specials['4,4'].n, cellAt(4, 4).className.includes('fuse1')]`), [1, true]);
  assert.deepStrictEqual(await page.evaluate(`drop(0, 2); [specials['4,4'].n, grid.flat().filter(c => c === STONE_COLOR).length, goal('fuses')]`), [9, 3, 0]);
  assert.deepStrictEqual(await page.evaluate(`begin(42); put('7,4', 'fuse', 1); row(7); drop(7, 7); [Object.keys(specials), grid.flat().filter(Boolean).length, goal('fuses')]`), [[], 0, 1]);
});

play('bosses show where they will strike one move ahead, and can miss', async page => {
  const wait = n => `for (let i = 0; i < ${n}; i++) drop(0, i * 2);`;
  assert.deepStrictEqual(await page.evaluate(`begin(40); ${wait(4)} [boss.left, boss.aim.cells.length, aimLayer.children.length, document.getElementById('boss-name').textContent]`), [1, 1, 1, 'Old Frost']);
  assert.deepStrictEqual(await page.evaluate(`var marked = boss.aim.cells[0]; drop(5, 5); [iceHP[marked], grid[marked[0]][marked[2]] === ICE_COLOR, boss.left, aimLayer.children.length]`), [2, true, 5, 0]);
  // Bramble: a piece on the marked cell keeps the vine out
  assert.deepStrictEqual(await page.evaluate(`begin(80); ${wait(4)} var [r, c] = boss.aim.cells[0].split(',').map(Number); drop(r, c); [Object.keys(specials).length, toastEl.textContent]`), [0, 'Bramble missed!']);
  // Slider: everything in the row moves with it
  assert.deepStrictEqual(await page.evaluate(`begin(100); grid[5][7] = ICE_COLOR; iceHP['5,7'] = 2; put('5,0', 'vine'); grid[5][3] = CRATE_COLOR; crateCells['5,3'] = true; vineRest = 99; boss = { left: 1, aim: { cells: [], art: 'aim-right', row: 5, by: 1 } }; drop(0, 0);
    [iceHP, crateCells, Object.keys(specials), grid[5].map(Boolean)]`), [{ '5,0': 2 }, { '5,4': true }, ['5,1'], [true, true, false, false, true, false, false, false]]);
  // Boulder, from Level 120
  assert.deepStrictEqual(await page.evaluate(`begin(120); ${wait(4)} var [r, c] = boss.aim.cells[0].split(',').map(Number); drop(r ? 0 : 7, 7); [level.boss, grid[r][c] === STONE_COLOR || r + ',' + c === (r ? '0,7' : '7,7')]`), ['boulder', true]);
});

play('a chained piece cannot be dragged until a line is cleared, and never ends a level', async page => {
  await page.evaluate(`begin(60); boss.left = 1; drop(0, 0)`);
  const slot = await page.evaluate(`tray.findIndex(p => p && p.id === chained)`);
  assert.ok(slot >= 0);
  const box = await page.locator('.tray-slot').nth(slot).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  assert.deepStrictEqual(await page.evaluate(`[drag, document.querySelectorAll('.tray-slot.chained').length]`), [null, 1]);
  await page.mouse.up();
  const free = await page.locator('.tray-slot').nth([1, 2].find(i => i !== slot)).boundingBox();     // the other one can
  await page.mouse.move(free.x + free.width / 2, free.y + free.height / 2);
  await page.mouse.down();
  assert.strictEqual(await page.evaluate('!!drag'), true);
  await page.mouse.up();
  assert.strictEqual(await page.evaluate(`row(7); drop(7, 7); chained`), 0);
  // the only piece left that fits
  assert.deepStrictEqual(await page.evaluate(`give(); tray[1] = tray[2] = null; chained = tray[0].id; afterTurn(false); [chained, levelDone]`), [0, false]);
});

play('a boss may strike while the next piece is already in the hand', async page => {
  const grab = async () => {
    const box = await page.locator('.tray-slot').nth(1).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    assert.strictEqual(await page.evaluate('!!drag && drag.piece === tray[1]'), true);
  };
  const over = async (r, c) => {                          // moves until the piece is over this cell
    const box = await page.locator('#board .cell').nth(r * 8 + c).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const off = await page.evaluate('[drag.originR, drag.originC]');
    await page.mouse.move(box.x + box.width / 2 + (c - off[1]) * box.width, box.y + box.height / 2 + (r - off[0]) * box.height);
  };
  // the Locksmith takes another piece, not the one being dragged
  await page.evaluate(`begin(60); boss.left = 1; row(7); placePiece(tray[0], 7, 7)`);
  await grab();
  assert.deepStrictEqual(await page.evaluate(`finishClear(); [chained === tray[2].id, chained === tray[1].id]`), [true, false]);
  await page.mouse.up();
  // Slider pushes the row under the piece: the drop follows the board as it is now
  await page.evaluate(`begin(100); boss = { left: 1, aim: { cells: [], art: 'aim-right', row: 3, by: 1 } }; grid[3][2] = '#f00'; row(7); placePiece(tray[0], 7, 7)`);
  await grab();
  await over(3, 2);
  assert.deepStrictEqual(await page.evaluate(`finishClear(); [!!grid[3][2], !!grid[3][3], canPlace(DOT, drag.originR, drag.originC), drag.originR, drag.originC]`), [false, true, true, 3, 2]);
  await page.mouse.up();
  assert.deepStrictEqual(await page.evaluate(`[grid[3][2], grid[3][3]]`), ['#35d5bf', '#f00']);
  // marks and pops land on their cells when the positions stored at the pick-up are used
  assert.ok(await page.evaluate(`(() => { const seen = [], real = burstTiles; window.burstTiles = (fx, tiles) => seen.push(tiles[0]); const box = (r, c) => cellAt(r, c).getBoundingClientRect(), a = box(0, 0);
    landed = { left: a.left, top: a.top, size: a.width, across: box(0, 1).left - a.left, down: box(1, 0).top - a.top }; popCells(['5,6'], 'lock', 'lock'); landed = null; popCells(['5,6'], 'lock', 'lock'); window.burstTiles = real;
    return Math.abs(seen[0].x - seen[1].x) < 1 && Math.abs(seen[0].y - seen[1].y) < 1; })()`));
});

play('the blocks and the boss never take the last move', async page => {
  assert.deepStrictEqual(await page.evaluate(`begin(80); const LINE = PIECES.find(p => p.name === 'd3h');
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) grid[r][c] = '#fff';
    grid[0][1] = null; tray = [{ id: ++pieceId, shape: LINE, color: '#fff' }, null, null];
    boss = { left: 1, aim: { cells: ['0,1'], art: 'aim-vine' } }; vineRest = 99; worldTurn();
    [Object.keys(specials), trayHasMove()]`), [[], true]);
});

for (const [n, name] of [[40, 'Old Frost'], [60, 'Locksmith'], [80, 'Bramble'], [100, 'Slider'], [120, 'Boulder']]) play('beating ' + name + ', from the intro to the next level', async (page, device) => {
  await page.waitForFunction('NET.online && !NET.booting && !NET.draining && !NET.queue.length');
  await page.evaluate(`P.currentLevel = ${n}; P.levelResults = {}; P.settings.finishAsked = true; showLevelIntro(${n})`);
  assert.ok((await page.textContent('#intro-tip-wrap')).startsWith(name + ': '));
  await page.click('#intro-play');
  // a dozen real moves on an open board, so the boss strikes or misses at least once
  const played = await page.evaluate(`(() => { busy = false; blank(); render(); let moves = 0, strikes = 0, real = toast; toast = m => { if (m === Tricks.BOSSES[level.boss].strikes || m.endsWith(' missed!')) strikes++; real(m); };
    while (moves < 12 && !levelDone) { let best = null;
      for (const piece of [...tray, held].filter(p => p && p.id !== chained)) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (canPlace(piece.shape, r, c)) {
        const score = Math.max(...piece.shape.cells.map(([y, x]) => Math.max(grid[r + y].filter(Boolean).length, grid.filter(row => row[c + x]).length))); if (!best || score > best.score) best = { score, piece, r, c }; }
      if (!best) { const k = tray.findIndex(p => p && p.id !== chained); if (held || k < 0) break; held = tray[k]; tray[k] = null; afterTurn(false); continue; }
      if (best.piece === held) held = null;
      placePiece(best.piece, best.r, best.c); finishClear(); moves++; }
    toast = real; return [levelDone, strikes]; })()`);
  assert.ok(!played[0] && played[1] > 0, 'ended ' + played[0] + ', strikes ' + played[1]);
  // the line that finishes the last goal, dropped like any other
  await page.evaluate(`document.getElementById('end-scrim').classList.remove('open'); 
    grid = grid.map(() => Array(8).fill(null)); iceHP = {}; gemCells = {}; crateCells = {}; specials = {}; targets = []; objectives.forEach(o => o.progress = o.target); objectives.find(o => o.kind === 'lines').progress--;
    row(7); give(); placePiece(tray[0], 7, 7)`);
  await page.waitForFunction(`document.getElementById('end-scrim').classList.contains('open')`);
  assert.strictEqual(await page.textContent('#end-title'), name + ' is beaten!');
  assert.deepStrictEqual(await page.evaluate(`[P.currentLevel, P.levelResults[${n}].stars > 0, aimLayer.children.length, P.session]`), [n + 1, true, 0, null]);
  await page.waitForFunction('!NET.queue.length');
  assert.ok(device.server.log.some(r => r.path === '/economy/level-complete' && r.body.level === n));
  await page.click('#end-buttons >> text=Next level');
  await page.evaluate(`startLevel(${n + 1})`);
  assert.strictEqual(await page.evaluate(`document.getElementById('boss-tag').classList.contains('show')`), false);
});

play('closing the app keeps the vines, the boss and the chain', async (page, device) => {
  await page.evaluate(`begin(60); put('5,3', 'fuse', 7); boss.left = 1; drop(0, 0)`);
  const state = `JSON.stringify([specials, boss, chained, vineRest])`, before = await page.evaluate(state);
  page = await device.open();
  await page.evaluate(`restoreSnapshot(P.session)`);
  assert.strictEqual(await page.evaluate(state), before);
  assert.strictEqual(await page.evaluate(`startClassic(); JSON.stringify([specials, boss, chained]) + document.getElementById('boss-tag').classList.contains('show')`), '[{},null,0]false');
});

play('the new blocks have their own pictures in both looks, and the header fits small phones', async page => {
  await page.waitForFunction('window.blockPicture("vine")');
  for (const ink of [false, true]) {
    const seen = await page.evaluate(`P.settings.minimalist = ${ink}; applyMinimalistStyle(); begin(27); put('0,0', 'vine'); put('0,1', 'lock'); put('0,2', 'key'); put('0,3', 'fuse', 5); put('0,4', 'fuse', 2); render();
      [0, 1, 2, 3, 4].map(c => getComputedStyle(cellAt(0, c)).backgroundImage)`);
    assert.ok(seen.every(x => /^url\("(data:image\/svg|blob:)/.test(x)));
    assert.strictEqual(new Set(seen).size, 5);
  }
  for (const width of [320, 340, 360, 412]) for (const n of [40, 60, 80, 100, 120]) {
    await page.setViewportSize({ width, height: 780 });
    const r = await page.evaluate(`startLevel(${n}); combo = 12; comboChances = 3; updateStreakBadge(); movesLeft = 166; updateHUD(); (() => { const b = q => document.querySelector(q).getBoundingClientRect(); return [Math.max(b('#boss-tag').right, ...[...document.querySelectorAll('#boss-tag *')].map(e => e.getBoundingClientRect().right), (() => { const q = document.createRange(); q.selectNodeContents(document.getElementById('boss-name')); return q.getBoundingClientRect().right; })()), b('#moves-pill').left, b('#focus-pause').right, innerWidth]; })()`);
    assert.ok(r[0] + 3 <= r[1] && r[2] <= r[3], n + ' at ' + width + ': ' + r);
  }
});

for (const part of [0, 1, 2, 3]) play(`new levels play to the end without a broken board (${part + 1})`, async page => {
  const result = await page.evaluate(`(async () => {
    const problems = new Set(), until = performance.now() + 9000;
    let ends = 0;
    for (let n = 27 + ${part}; performance.now() < until; n += n % 4 === ${part} ? 1 : 4) {
      startLevel(n, n % 2 ? 'easy' : 'hard'); busy = false;
      for (let i = 0; i < 300 && !levelDone; i++) {
        const spots = [];
        for (const piece of [...tray, held].filter(p => p && p.id !== chained)) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (canPlace(piece.shape, r, c)) {
          const rows = new Set(piece.shape.cells.map(([y]) => r + y)), cols = new Set(piece.shape.cells.map(([, x]) => c + x));
          spots.push({ piece, r, c, score: Math.random() + Math.max(...[...rows].map(y => grid[y].filter(Boolean).length), ...[...cols].map(x => grid.filter(row => row[x]).length)) });
        }
        if (spots.length) { const s = spots.sort((a, b) => b.score - a.score)[0]; if (s.piece === held) held = null; placePiece(s.piece, s.r, s.c); finishClear(); }
        else if (!held) { const k = tray.findIndex(p => p && p.id !== chained); held = tray[k]; tray[k] = null; afterTurn(false); }
        else break;                                       // only a rotate helps here
        for (const map of [specials, iceHP, crateCells, gemCells]) for (const key in map) if (!grid[key[0]][key[2]]) problems.add(n + ' nothing under ' + key);
        for (const key in specials) if (iceHP[key] || crateCells[key] || gemCells[key]) problems.add(n + ' two things in ' + key);
        if (chained && !tray.some(p => p && p.id === chained)) problems.add(n + ' chain on nothing');
        if (!levelDone && !trayHasMove() && !hasPlayableRecovery()) problems.add(n + ' no move and no end');
        if (objectives.some(o => o.kind === 'locks' && o.progress < o.target) && Tricks.all(trickBoard(), 'lock').length && !Tricks.all(trickBoard(), 'key').length) problems.add(n + ' lock without a key');
        if (i % 25 === 0) await new Promise(r => setTimeout(r));
      }
      ends++;
      document.getElementById('end-scrim').classList.remove('open');
    }
    return { problems: [...problems], ends };
  })()`);
  assert.deepStrictEqual(result.problems, []);
  assert.ok(result.ends > 5, result.ends + ' levels');
});
