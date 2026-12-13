/**
 * 黃金荒漠 RPG 反刷碎片與秘境撤離改造自動化測試
 * 涵蓋：地圖安全區、180px 追擊、單趟不重生、30% 寶箱怪、逃跑/戰敗懲罰、
 * 聖光水晶結算、每日 10/萬用 2 上限、防秒殺上限、年級鎖定題庫、iPad CSS 與 Apps Script 合併。
 *
 * node scripts/desert-rpg-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const rpgHtml = fs.readFileSync(path.join(root, 'rpg/index.html'), 'utf8');
const mainHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const gsCode = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');
const blacklistCode = fs.readFileSync(path.join(root, 'unsolvable-blacklist.js'), 'utf8');
const bankCode = fs.readFileSync(path.join(root, '數學試題庫.js'), 'utf8');
const wrongNoteCode = fs.readFileSync(path.join(root, 'wrong-note.js'), 'utf8');

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}

function makeEl(id) {
  const classes = new Set();
  const listeners = Object.create(null);
  const el = {
    id: id || '',
    hidden: false,
    textContent: '',
    innerText: '',
    value: '',
    disabled: false,
    className: '',
    style: {},
    dataset: {},
    children: [],
    attrs: {},
    onclick: null,
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') {
        classes.clear();
        String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        el.hidden = classes.has('hidden');
      }
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    paused: true,
    played: 0,
    loaded: 0,
    play() { this.played += 1; this.paused = false; return { catch() {} }; },
    pause() { this.paused = true; },
    load() { this.loaded += 1; },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    dispatch(type, ev) {
      (listeners[type] || []).forEach((fn) => fn(ev || { target: el, preventDefault() {} }));
    },
    scrollIntoView() {},
    focus() {},
    querySelector() { return makeEl(''); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 128, height: 128 }; },
    getContext() {
      if (!el._ctx) {
        const ctx = {
          fillStyle: '',
          strokeStyle: '',
          globalAlpha: 1,
          lineWidth: 1,
          lineCap: 'round',
          lineJoin: 'round',
          shadowColor: '',
          shadowBlur: 0,
          font: '',
          textAlign: 'center',
          drawnImages: [],
          drawnTexts: [],
          scales: [],
          save() {}, restore() {}, setTransform() {}, clearRect() {},
          translate() {}, rotate() {},
          scale(sx, sy) { ctx.scales.push({ sx, sy }); },
          beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, rect() {},
          quadraticCurveTo() {}, arc() {}, ellipse() {}, clip() {}, fill() {}, stroke() {},
          fillRect() {},
          measureText(txt) { return { width: String(txt || '').length * 10 }; },
          fillText(txt) { ctx.drawnTexts.push(String(txt)); },
          setLineDash() {},
          createRadialGradient() { return { addColorStop() {} }; },
          createLinearGradient() { return { addColorStop() {} }; },
          drawImage(img) { ctx.drawnImages.push(img); }
        };
        el._ctx = ctx;
      }
      return el._ctx;
    }
  };
  el.classList = {
    add() {
      Array.prototype.forEach.call(arguments, (c) => {
        classes.add(c);
        if (c === 'hidden') el.hidden = true;
      });
    },
    remove() {
      Array.prototype.forEach.call(arguments, (c) => {
        classes.delete(c);
        if (c === 'hidden') el.hidden = false;
      });
    },
    toggle(c, force) {
      const next = (force !== undefined) ? !!force : !classes.has(c);
      if (next) classes.add(c);
      else classes.delete(c);
      if (c === 'hidden') el.hidden = next;
      return next;
    },
    contains(c) { return classes.has(c); }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) {
      this._html = String(v || '');
      if (this._html === '') this.children = [];
    }
  });
  return el;
}

// =========================================================================
// 1. 靜態與 iPad Safari 合規檢查
// =========================================================================
const styleBlock = rpgHtml.slice(rpgHtml.indexOf('<style>'), rpgHtml.indexOf('</style>'));
assert(/@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{[\s\S]*?\.btn-hud:hover/.test(styleBlock), '.btn-hud:hover is wrapped in @media (hover: hover) and (pointer: fine)');
assert(/\.btn-hud\s*\{[^}]*min-height:\s*44px/.test(styleBlock), '.btn-hud has min-height: 44px');
assert(/\.btn-action\s*\{[^}]*min-height:\s*44px/.test(styleBlock), '.btn-action has min-height: 44px');
assert(!rpgHtml.includes('updateHUD('), 'no stale updateHUD( exists in rpg/index.html');

const initShardIdx = rpgHtml.indexOf("msg.type !== 'mmg_rpg_init_shards'");
const initShardSlice = rpgHtml.slice(initShardIdx, initShardIdx + 360);
assert(initShardIdx !== -1 && initShardSlice.includes('updateTopHUD()'), 'mmg_rpg_init_shards calls updateTopHUD() within 360 chars');

assert(mainHtml.includes("onclick=\"switchView('desert')\"") && mainHtml.includes('黃金荒漠'), 'main index.html keeps unlocked 黃金荒漠 hotspot');
const switchDesertIdx = mainHtml.indexOf("if (viewName === 'desert')");
const switchDesertSlice = mainHtml.slice(switchDesertIdx, switchDesertIdx + 600);
const onloadPos = switchDesertSlice.indexOf('desertFrame.onload');
const srcPos = switchDesertSlice.indexOf("desertFrame.src = 'rpg/index.html?v=4.5.1'");
assert(onloadPos !== -1 && srcPos !== -1 && onloadPos < srcPos, 'switchView desert sets onload before ?v=4.5.1 src');

// 1.5 輕量化 WebP 資源與 18 隻 Q 版像素怪獸檢查（含寶箱怪、聖光水晶與木土老師，無冰川）
const expectedMaps = ['world', 'castle', 'universe', 'lightning', 'forest', 'underwater', 'dock', 'cave', 'volcano'];
const expectedSprites = ['portal', 'chest', 'crystal', 'mutu_teacher'];
expectedMaps.forEach((m) => {
  assert(fs.existsSync(path.join(root, 'rpg/fixed_assets/maps', m + '.webp')), `map WebP exists: ${m}.webp`);
});
assert(!fs.existsSync(path.join(root, 'rpg/fixed_assets/maps/glacier.webp')), 'legacy glacier.webp removed cleanly');
expectedSprites.forEach((s) => {
  assert(fs.existsSync(path.join(root, 'rpg/fixed_assets/sprites', s + '.webp')), `sprite WebP exists: ${s}.webp`);
});
[
  'assets/bg/ui-battle-nameplate.png',
  'assets/bg/ui-battle-avatar-frame.png',
  'assets/bg/ui-battle-stage-bg-1920.jpg',
  'assets/bg/ui-battle-stage-bg-volcano-1920.webp',
  'assets/bg/ui-battle-stage-bg-forest-1920.webp',
  'assets/bg/ui-battle-stage-bg-water-1920.jpg',
  'assets/bg/ui-battle-stage-bg-thunder-1920.webp',
  'assets/bg/ui-battle-stage-bg-arena-1920.webp'
].forEach((rel) => {
  assert(fs.existsSync(path.join(root, rel)), `training-ground battle asset exists: ${rel}`);
});

function walkDirFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, { withFileTypes: true }).forEach((ent) => {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkDirFiles(full));
    else out.push(full);
  });
  return out;
}
const assetFiles = walkDirFiles(path.join(root, 'rpg/fixed_assets'));
assert(!assetFiles.some((f) => /^hero_/.test(path.basename(f))), 'legacy realistic hero_*.webp sprites removed cleanly');
assert(!assetFiles.some((f) => /^(boy|girl)_.*\.webp$/.test(path.basename(f))), 'legacy standalone boy_*/girl_*.webp sprites removed cleanly');
const legacyRaster = assetFiles.filter((f) => /\.(png|jpe?g)$/i.test(f));
assert(legacyRaster.length === 0, 'zero legacy .jpg/.png files remain under rpg/fixed_assets/');
const rpgTotalBytes = walkDirFiles(path.join(root, 'rpg')).reduce((s, f) => s + fs.statSync(f).size, 0);
assert(rpgTotalBytes > 100000 && rpgTotalBytes < 3 * 1024 * 1024, `total rpg/ size under 3.0 MB (${(rpgTotalBytes / 1024 / 1024).toFixed(2)} MB)`);
const monsterAssetFiles = walkDirFiles(path.join(root, 'rpg/fixed_assets/monsters')).filter((f) => /^mon_.*\.webp$/.test(path.basename(f)));
assert(monsterAssetFiles.length === 18 && monsterAssetFiles.some((f) => path.basename(f) === 'mon_mimic.webp'), `18 Q-version monster WebPs exist under rpg/fixed_assets/monsters/ including mon_mimic.webp (${monsterAssetFiles.length})`);
assert(rpgHtml.includes('images[m.imgKey]') && rpgHtml.includes('images[currentEnemy.imgKey]'), 'drawSceneMonster & drawBattleSprites use Q-version monster WebP sprites');
assert(rpgHtml.includes("imgKey: 'monMimic'") && rpgHtml.includes('eCtx.fillText((currentEnemy && currentEnemy.icon)'), 'Mimic uses Q-version monMimic sprite with Emoji fallback');
assert(
  rpgHtml.includes('DEFAULT_DEMO_TEAM') &&
  rpgHtml.includes('battle-team-strip') &&
  rpgHtml.includes('hud-team-pill') &&
  rpgHtml.includes('isFootprintWalkable') &&
  rpgHtml.includes('debugRoads') &&
  rpgHtml.includes('battle-stage') &&
  rpgHtml.includes('SCENE_BATTLE_BG_MAP') &&
  rpgHtml.includes('ui-battle-nameplate.png') &&
  rpgHtml.includes('ui-battle-avatar-frame.png') &&
  rpgHtml.includes('ranch-portal-overlay') &&
  rpgHtml.includes('mutu-overlay') &&
  rpgHtml.includes('MUTU_SPAWN_SPOTS'),
  'rpg/index.html contains v4.2 training battle stage, Ranch portal, Mutu Teacher NPC, 6-card relay UI, isFootprintWalkable & debugRoads'
);
[
  'assets/monsters/classic/火寶寶.png',
  'assets/monsters/classic/水滴龜.png',
  'assets/monsters/classic/萌芽獸.png',
  'assets/monsters/classic/雷電幼龍.jpeg',
  'assets/monsters/fight/fight_rookie.png',
  'assets/monsters/rock/rock_pebble.webp'
].forEach((rel) => {
  assert(fs.existsSync(path.join(root, rel)), `default demo team card asset exists: ${rel}`);
});

// =========================================================================
// 2. RPG 獨立沙盒運行測試
// =========================================================================
const rpgEls = Object.create(null);
const rpgPosted = [];
const rpgListeners = Object.create(null);
const rpgTimers = [];
let rpgTimerId = 1;

function getRpgEl(id) {
  if (!rpgEls[id]) rpgEls[id] = makeEl(id);
  return rpgEls[id];
}

const rpgSandbox = {
  console,
  Date, Math, JSON, Number, String, Boolean, Object, Array, Set, Map, RegExp, Error,
  parseInt, parseFloat, isFinite, isNaN, URLSearchParams,
  performance: { now: () => 1000 },
  Image: function () { return {}; },
  requestAnimationFrame() { return 0; },
  cancelAnimationFrame() {},
  setTimeout(fn, ms) {
    const id = rpgTimerId++;
    rpgTimers.push({ id, fn, ms });
    return id;
  },
  clearTimeout() {},
  document: {
    hidden: false,
    body: makeEl('body'),
    getElementById: getRpgEl,
    querySelector() { return null; },
    addEventListener(t, fn) {
      if (!rpgListeners['doc:' + t]) rpgListeners['doc:' + t] = [];
      rpgListeners['doc:' + t].push(fn);
    }
  },
  window: null,
  navigator: { userAgent: 'node', platform: 'Linux', maxTouchPoints: 0 },
  location: { search: '?grade=6' }
};
rpgSandbox.window = rpgSandbox;
rpgSandbox.parent = {
  postMessage(payload) { rpgPosted.push(payload); }
};
rpgSandbox.addEventListener = function (t, fn) {
  if (!rpgListeners['win:' + t]) rpgListeners['win:' + t] = [];
  rpgListeners['win:' + t].push(fn);
};
rpgSandbox.matchMedia = function () { return { matches: false }; };

vm.createContext(rpgSandbox);
const rpgScript = rpgHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
vm.runInContext(rpgScript, rpgSandbox, { filename: 'rpg/index.html' });

const dbg = rpgSandbox.__rpgDebug;
assert(Boolean(dbg), '__rpgDebug hook is exposed');
assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_ready'), 'rpg sends mmg_rpg_ready handshake on load');
assert(dbg.getPlayerGrade() === 6, 'rpg reads ?grade=6 into playerGrade');

// 2.1 全 9 場景（大地圖 + 8 秘境，無冰川/無 ice）、12px BFS 全連通、Ranch 服飾檔案存在、寶箱 c1–c8 與 17 怪獸合法性
assert(Object.keys(dbg.SCENES).length === 9 && Boolean(dbg.SCENES.VOLCANO) && !dbg.SCENES.GLACIER, 'SCENES has 9 scenes including VOLCANO and NO GLACIER');
dbg.RANCH_OUTFITS.forEach((o) => {
  ['m', 'f'].forEach((gKey) => {
    ['img', 'w1', 'w2'].forEach((frameKey) => {
      const relPath = o.variants[gKey][frameKey];
      const absPath = path.resolve(root, 'rpg', relPath);
      assert(fs.existsSync(absPath), `Ranch avatar file exists: ${relPath}`);
    });
  });
});

assert(dbg.SCENES.WORLD.width === 2688 && dbg.SCENES.WORLD.height === 1512, 'WORLD map updated to 2688x1512 pixel edition');
assert(dbg.SCENES.WORLD.portals.length === 9 && dbg.SCENES.WORLD.portals.some((p) => p.target === 'RANCH'), 'WORLD has 9 portals including protagonist farm RANCH gate');
assert(dbg.isInsideWalkableRoads(1560, 885, dbg.SCENES.WORLD) && dbg.isFootprintWalkable(1560, 885, dbg.SCENES.WORLD, 8), 'WORLD spawn (1560, 885) is walkable');
assert(dbg.isInsideWalkableRoads(dbg.SAFE_CRYSTAL.x, dbg.SAFE_CRYSTAL.y, dbg.SCENES.CASTLE), 'SAFE_CRYSTAL is on walkable CASTLE road');
assert(dbg.isInCastleSafeZone(dbg.SAFE_CRYSTAL.x, dbg.SAFE_CRYSTAL.y, dbg.SCENES.CASTLE), 'SAFE_CRYSTAL is inside Castle safe zone');
assert(dbg.isInsideWalkableRoads(dbg.SUPPLY_SHOP.x, dbg.SUPPLY_SHOP.y, dbg.SCENES.CASTLE), 'SUPPLY_SHOP is on walkable CASTLE road');
assert(dbg.isInCastleSafeZone(dbg.SUPPLY_SHOP.x, dbg.SUPPLY_SHOP.y, dbg.SCENES.CASTLE), 'SUPPLY_SHOP is inside Castle safe zone');

assert(dbg.camera && dbg.camera.x === (1560 - 480) && dbg.camera.y === (885 - 300), 'initial WORLD camera centers on v4.2 spawn (1560, 885)');
assert(dbg.chests.length === 8 && !dbg.chests.some((c) => c.shardType === 'ice'), 'chests has 8 entries (c1-c8) and zero ice chests');
assert(dbg.chests.some((c) => c.id === 'c1' && c.sceneKey === 'VOLCANO' && c.shardType === 'fire' && c.expPacks === 1 && c.x === 405 && c.y === 205), 'VOLCANO chest c1 at (405, 205) drops fire shard + expPacks');
const c2Chest = dbg.chests.find((c) => c.id === 'c2');
assert(
  Boolean(c2Chest && c2Chest.sceneKey === 'CASTLE' && c2Chest.x === 585 && c2Chest.y === 340 && !dbg.isInCastleSafeZone(c2Chest.x, c2Chest.y, dbg.SCENES.CASTLE)) &&
  dbg.allMonsters.some((m) => m.sceneKey === 'CASTLE' && Math.hypot(m.x - c2Chest.x, m.y - c2Chest.y) < 180),
  'CASTLE chest c2 moved to (585, 340) outside safe carpet and guarded (< 180px) by Castle monsters'
);

assert(dbg.allMonsters.length === 17 && !dbg.allMonsters.some((m) => m.sceneKey === 'GLACIER' || m.shardType === 'ice'), 'allMonsters has 17 monsters with zero GLACIER or ice');
dbg.allMonsters.forEach((m) => {
  assert(Boolean(m.imgKey && dbg.images[m.imgKey]), `monster ${m.name} has valid imgKey (${m.imgKey})`);
  assert(m.expPacks >= 1, `monster ${m.name} rewards expPacks >= 1`);
});

const volcanoMonsters = dbg.allMonsters.filter((m) => m.sceneKey === 'VOLCANO');
assert(volcanoMonsters.length === 2 && volcanoMonsters.some((m) => m.name === '熾炎黑甲騎士') && volcanoMonsters.some((m) => m.name === '熔岩烈焰魔龍'), 'VOLCANO has expected 2 monsters');
assert(volcanoMonsters.every((m) => Math.hypot(m.x - 775, m.y - 595) > 180), 'VOLCANO monsters spawn > 180px from arrival (775, 595)');

// 12px 網格含人物腳底防夾 (pad=8) BFS 全連通檢查（所有傳送門、寶箱、怪獸、木土老師、聖光水晶、商店皆可從登場點走到）
assert(dbg.MUTU_SPAWN_SPOTS.length === 7, 'MUTU_SPAWN_SPOTS covers all 7 adventure realms');
(function assertAllScenesBfsConnected() {
  const STEP = 12;
  Object.entries(dbg.SCENES).forEach(([key, sc]) => {
    const cols = Math.ceil(sc.width / STEP);
    const rows = Math.ceil(sc.height / STEP);
    const walk = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (dbg.isFootprintWalkable(c * STEP + STEP / 2, r * STEP + STEP / 2, sc, 8)) {
          walk[r * cols + c] = 1;
        }
      }
    }
    const findCell = (px, py) => {
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor(px / STEP)));
      const r0 = Math.max(0, Math.min(rows - 1, Math.floor(py / STEP)));
      if (walk[r0 * cols + c0]) return [c0, r0];
      let best = null;
      let bestD = 1e9;
      for (let dr = -4; dr <= 4; dr++) {
        for (let dc = -4; dc <= 4; dc++) {
          const cc = c0 + dc;
          const rr = r0 + dr;
          if (cc >= 0 && cc < cols && rr >= 0 && rr < rows && walk[rr * cols + cc]) {
            const d = dc * dc + dr * dr;
            if (d < bestD) { bestD = d; best = [cc, rr]; }
          }
        }
      }
      return best;
    };
    const startPt = sc.spawn ? [sc.spawn.x, sc.spawn.y] : [sc.portals[0].x, sc.portals[0].y];
    const startCell = findCell(startPt[0], startPt[1]);
    assert(Boolean(startCell), `${key} arrival point is footprint-walkable on 12px grid`);
    const visited = new Uint8Array(cols * rows);
    const bfsDist = new Int32Array(cols * rows).fill(-1);
    let maxBfs = 0;
    if (startCell) {
      const q = [startCell[1] * cols + startCell[0]];
      visited[q[0]] = 1;
      bfsDist[q[0]] = 0;
      for (let head = 0; head < q.length; head++) {
        const idx = q[head];
        const cr = Math.floor(idx / cols);
        const cc = idx % cols;
        [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]].forEach(([dc, dr]) => {
          const nc = cc + dc;
          const nr = cr + dr;
          if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) {
            const nidx = nr * cols + nc;
            if (walk[nidx] && !visited[nidx]) {
              visited[nidx] = 1;
              bfsDist[nidx] = bfsDist[idx] + 1;
              if (bfsDist[nidx] > maxBfs) maxBfs = bfsDist[nidx];
              q.push(nidx);
            }
          }
        });
      }
    }
    const checkReachable = (label, x, y) => {
      assert(dbg.isFootprintWalkable(x, y, sc, 8), `${key} ${label} (${x},${y}) footprint-walkable (pad=8)`);
      const cell = findCell(x, y);
      assert(Boolean(cell && visited[cell[1] * cols + cell[0]]), `${key} ${label} (${x},${y}) reachable via pad=8 BFS`);
    };
    sc.portals.forEach((p) => {
      checkReachable(`portal->${p.target}`, p.x, p.y);
      const destScene = p.target === 'RANCH' ? dbg.SCENES.WORLD : dbg.SCENES[p.target];
      assert(Boolean(destScene) && dbg.isFootprintWalkable(p.destX, p.destY, destScene, 8), `${key}->${p.target} dest footprint-walkable (pad=8)`);
    });
    dbg.chests.filter((c) => c.sceneKey === key).forEach((c) => checkReachable(`chest ${c.id}`, c.x, c.y));
    dbg.allMonsters.filter((m) => m.sceneKey === key).forEach((m) => checkReachable(`monster ${m.name}`, m.x, m.y));
    dbg.MUTU_SPAWN_SPOTS.filter((sp) => sp.sceneKey === key).forEach((sp) => {
      checkReachable('MUTU_NPC', sp.x, sp.y);
      const wp = dbg.SCENES.WORLD.portals.find((p) => p.target === key);
      const dStart = wp ? Math.hypot(sp.x - wp.destX, sp.y - wp.destY) : 0;
      const mCell = findCell(sp.x, sp.y);
      const mDepth = mCell ? bfsDist[mCell[1] * cols + mCell[0]] : -1;
      const depthPct = maxBfs > 0 ? Math.round((mDepth / maxBfs) * 100) : 0;
      assert(dStart >= 260 && maxBfs > 0 && (mDepth / maxBfs) >= 0.50, `${key} Mutu spot (${sp.x},${sp.y}) is deep inside realm (dStart=${dStart.toFixed(0)}px >= 260, BFS=${mDepth}/${maxBfs} ${depthPct}% >= 50%)`);
      dbg.allMonsters.filter((m) => m.sceneKey === key).forEach((m) => {
        const dist = Math.hypot(m.x - sp.x, m.y - sp.y);
        assert(dist > 180, `${key} Mutu spot (${sp.x},${sp.y}) is > 180px from ${m.name} (${dist.toFixed(1)})`);
      });
      dbg.chests.filter((c) => c.sceneKey === key).forEach((ch) => {
        const distChest = Math.hypot(ch.x - sp.x, ch.y - sp.y);
        assert(distChest >= 65, `${key} Mutu spot (${sp.x},${sp.y}) clears chest ${ch.id} (${distChest.toFixed(1)}px >= 65)`);
      });
    });
    if (dbg.SAFE_CRYSTAL.sceneKey === key) checkReachable('SAFE_CRYSTAL', dbg.SAFE_CRYSTAL.x, dbg.SAFE_CRYSTAL.y);
    if (dbg.SUPPLY_SHOP.sceneKey === key) checkReachable('SUPPLY_SHOP', dbg.SUPPLY_SHOP.x, dbg.SUPPLY_SHOP.y);
  });
})();

assert(dbg.isFootprintWalkable(255, 380, dbg.SCENES.FOREST, 8), 'FOREST chest c5 clearing (255,380) is footprint-walkable (pad=8)');
[
  ['WORLD', 1315, 725, 'WORLD farmhouse interior'],
  ['VOLCANO', 528, 432, 'VOLCANO house'],
  ['VOLCANO', 340, 290, 'VOLCANO shop/inn roof'],
  ['UNIVERSE', 332, 280, 'UNIVERSE table'],
  ['UNIVERSE', 310, 515, 'UNIVERSE rack'],
  ['CAVE', 565, 392, 'CAVE pillar'],
  ['CASTLE', 505, 558, 'CASTLE pillar'],
  ['DOCK', 750, 340, 'DOCK octagonal wall']
].forEach(([sceneKey, x, y, desc]) => {
  const sc = dbg.SCENES[sceneKey];
  assert(!dbg.isInsideWalkableRoads(x, y, sc) && !dbg.isFootprintWalkable(x, y, sc, 8), `obstacle blocked: ${desc} (${sceneKey} ${x},${y})`);
});

dbg.allMonsters.forEach((m) => {
  assert(m.maxHp >= 60, `monster ${m.name} maxHp >= 60`);
  if (m.sceneKey === 'CASTLE') {
    const dist = Math.hypot(m.x - dbg.SAFE_CRYSTAL.x, m.y - dbg.SAFE_CRYSTAL.y);
    assert(dist > 180, `CASTLE monster ${m.name} spawns > 180px from Safe Crystal (${dist.toFixed(1)})`);
    assert(!dbg.isInCastleSafeZone(m.x, m.y, dbg.SCENES.CASTLE), `CASTLE monster ${m.name} spawns outside safe zone`);
  }
});

// 2.2 180px 追擊、移速 190 < 270、冷卻/安全區免疫、單趟不自動重生（以水華珊瑚宮測試）
dbg.switchScene('UNDERWATER', 520, 580, 'enter underwater');
dbg.player.portalCooldown = 0;
dbg.player.battleCooldown = 0;
const coralKnight = dbg.allMonsters.find((m) => m.sceneKey === 'UNDERWATER' && m.name.includes('珊瑚海騎士'));
assert(coralKnight && coralKnight.detectRadius === 180 && coralKnight.chaseSpeed === 190 && coralKnight.chaseSpeed < dbg.player.speed, 'monster chase config is 180px & 190 < 270');

// 遠離 180px 不追擊
dbg.player.x = 520;
dbg.player.y = 580;
dbg.stepMonsters(0.1);
assert(coralKnight.isChasing === false, 'monster does not chase outside 180px');

// 走入 150px 內觸發追擊
dbg.player.x = coralKnight.x + 120;
dbg.player.y = coralKnight.y;
const beforeChaseX = coralKnight.x;
dbg.stepMonsters(0.2);
assert(coralKnight.isChasing === true && coralKnight.x > beforeChaseX, 'monster activates aggro chase within 180px');

// 冷卻保護期間解除追擊
dbg.player.battleCooldown = 1.5;
dbg.stepMonsters(0.1);
assert(coralKnight.isChasing === false, 'monster stops chasing during battleCooldown');
dbg.player.battleCooldown = 0;

// 擊敗後 60 秒內不自動重生，直到呼叫 resetExpeditionWorld
coralKnight.die();
for (let s = 0; s < 60; s++) dbg.stepMonsters(1.0);
assert(coralKnight.isDead === true, 'dead monster does NOT auto-respawn within the same run');
dbg.resetExpeditionWorld();
assert(coralKnight.isDead === false && coralKnight.hp === coralKnight.maxHp, 'resetExpeditionWorld respawns defeated monster');

// 2.3 寶箱正常獎勵入背包 + 無獨立 LV + 30% 寶箱怪伏擊
const startBankedFire = dbg.player.shards.fire;
const startBankedGold = dbg.player.gold;
const startBankedExpPacks = dbg.player.expPacks;
const c1 = dbg.chests.find((c) => c.id === 'c1');
dbg.nextChestForceMimic = false;
const chestRes = dbg.openChest(c1);
assert(chestRes && chestRes.mimic === false && c1.opened === true, 'normal chest c1 opens cleanly');
assert(dbg.pendingBag.shards.fire === 1 && dbg.pendingBag.gold === 50 && dbg.pendingBag.expPacks === 1, 'chest loot (fire, gold, expPacks) enters pendingBag only');
assert(dbg.player.shards.fire === startBankedFire && dbg.player.gold === startBankedGold && dbg.player.expPacks === startBankedExpPacks, 'banked shards, gold & expPacks remain unchanged before Crystal banking');

assert(dbg.player.level === 1 && dbg.grantPlayerExp(999) === false && dbg.player.level === 1, 'standalone LV removed (level stays 1 and grantPlayerExp returns false)');

const c5 = dbg.chests.find((c) => c.id === 'c5');
dbg.switchScene('FOREST', 1095, 210, 'enter forest');
dbg.nextChestForceMimic = true;
const mimicRes = dbg.openChest(c5);
assert(mimicRes && mimicRes.mimic === true && mimicRes.enemy.isMimic === true && mimicRes.enemy.shardAmount === 2 && mimicRes.enemy.expPacks === 2, 'chest Mimic ambush spawns isMimic with x2 shards & expPacks=2');
assert(dbg.getBattleState().inBattle === true, 'Mimic ambush immediately starts battle');

// 2.4 防一刀秒殺上限（<= 50% / <= 40%）
dbg.player.atk = 300;
const normDmg = dbg.computePlayerAttackDamage({ maxHp: 60, defStat: 0, isMimic: false });
const mimicDmg = dbg.computePlayerAttackDamage({ maxHp: 120, defStat: 0, isMimic: true });
assert(normDmg.damage <= 30 && normDmg.capped === true, 'normal monster single-hit damage capped at <= 50% maxHp (30/60)');
assert(mimicDmg.damage <= 48 && mimicDmg.capped === true, 'Mimic/elite single-hit damage capped at <= 40% maxHp (48/120)');

// 2.5 逃跑扣除 50% 未存碎片、金幣與經驗包（保留已存）
dbg.pendingBag.shards.fire = 3;
dbg.pendingBag.shards.light = 1; // total 4
dbg.pendingBag.gold = 200;
dbg.pendingBag.expPacks = 4;
dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
assert(dbg.pendingBag.shards.fire + dbg.pendingBag.shards.light === 2, 'escape drops ceil(50%) unbanked shards (4 -> 2)');
assert(dbg.pendingBag.gold === 100 && dbg.pendingBag.expPacks === 2, 'escape drops ceil(50%) unbanked gold (200 -> 100) & expPacks (4 -> 2)');
assert(dbg.player.shards.fire === startBankedFire && dbg.player.gold === startBankedGold && dbg.player.expPacks === startBankedExpPacks, 'escape never deducts already banked shards, gold or expPacks');
// 推進計時器完成 endBattle(2.5)
while (rpgTimers.length > 0) {
  const t = rpgTimers.shift();
  t.fn();
}
assert(dbg.getBattleState().inBattle === false && dbg.player.battleCooldown === 2.5, 'escape finishes battle with 2.5s cooldown');

// 2.5b 城堡安全區免疫追擊與阻擋
dbg.switchScene('CASTLE', 600, 470, 'enter castle safe carpet');
assert(dbg.isInCastleSafeZone(600, 470, dbg.SCENES.CASTLE), 'castle carpet (600, 470) is inside Castle safe zone');
dbg.player.portalCooldown = 0;
dbg.player.battleCooldown = 0;
for (let k = 0; k < 15; k++) dbg.stepMonsters(0.2);
const castleMonsters = dbg.allMonsters.filter((m) => m.sceneKey === 'CASTLE');
assert(castleMonsters.every((m) => !m.isChasing && !dbg.isInCastleSafeZone(m.x, m.y, dbg.SCENES.CASTLE)), 'Castle monsters never chase inside safe zone or enter safe carpet');

// 2.5c 6 隻牌組倒下接力、手動換角、聖光水晶全隊補血與全滅清零撤回城堡
dbg.healFullTeam();
dbg.pendingBag.shards.rock = 3;
dbg.pendingBag.gold = 250;
dbg.pendingBag.expPacks = 3;
dbg.player.battleCooldown = 0;
const defeatMob = {
  sceneKey: 'CAVE', name: '岩洞試煉怪', desc: 'test', shardType: 'rock', shardLabel: '🪨',
  x: 260, y: 290, maxHp: 100, hp: 100, atk: 40, defStat: 0, expPacks: 1, gold: 10, isDead: false, isMimic: false
};
dbg.triggerBattle(defeatMob);
dbg.player.hp = 1;
dbg.player.def = 0;
dbg.player.mp = 0;
getRpgEl('act-math-atk').dispatch('click');
const curAns = String(dbg.getBattleState().currentCorrectAnswer).trim();
let wrongBtn = null;
for (let ci = 0; ci < 4; ci++) {
  const b = getRpgEl('choice-' + ci);
  if (b.style.display !== 'none' && String(b.innerText).trim() !== curAns) {
    wrongBtn = b;
    break;
  }
}
assert(Boolean(wrongBtn), 'found wrong answer choice button to simulate KO relay');
wrongBtn.onclick();
let guardTimers = 0;
while (rpgTimers.length > 0 && guardTimers < 20) {
  guardTimers++;
  const t = rpgTimers.shift();
  t.fn();
}
assert(dbg.getPlayerTeam()[0].hp === 0 && dbg.getActiveTeamIndex() === 1 && dbg.getBattleState().inBattle === true, 'card 0 KO relays automatically to card 1 while staying in battle');
assert(dbg.pendingBag.shards.rock === 3 && dbg.pendingBag.gold === 250 && dbg.pendingBag.expPacks === 3, 'mid-battle KO relay keeps unbanked pendingBag loot intact');

// 手動切換出戰夥伴：陣亡卡 0 拒絕、存活卡 2 成功
assert(dbg.switchActiveCard(0) === false, 'switchActiveCard rejects KO card 0');
assert(dbg.switchActiveCard(2) === true && dbg.getActiveTeamIndex() === 2, 'switchActiveCard switches to living card 2');

// 僅剩最後一張卡 2 時答錯戰敗 -> 100% 清零未存戰利品並回城堡全隊滿血復活
dbg.getPlayerTeam().forEach((c, idx) => {
  if (idx !== 2) c.hp = 0;
});
dbg.player.hp = 1;
dbg.player.def = 0;
dbg.player.mp = 0;
getRpgEl('act-math-atk').dispatch('click');
const curAns2 = String(dbg.getBattleState().currentCorrectAnswer).trim();
let wrongBtn2 = null;
for (let ci = 0; ci < 4; ci++) {
  const b = getRpgEl('choice-' + ci);
  if (b.style.display !== 'none' && String(b.innerText).trim() !== curAns2) {
    wrongBtn2 = b;
    break;
  }
}
assert(Boolean(wrongBtn2), 'found wrong answer choice button to simulate full-wipe defeat');
wrongBtn2.onclick();
let guardTimers2 = 0;
while (rpgTimers.length > 0 && guardTimers2 < 20) {
  guardTimers2++;
  const t = rpgTimers.shift();
  t.fn();
}
assert(dbg.pendingBag.shards.rock === 0 && dbg.pendingBag.gold === 0 && dbg.pendingBag.expPacks === 0, 'full-wipe defeat clears 100% of unbanked pendingBag shards, gold & expPacks');
assert(dbg.player.shards.fire === startBankedFire && dbg.player.gold === startBankedGold && dbg.player.expPacks === startBankedExpPacks, 'full-wipe defeat preserves already banked shards, gold & expPacks');
assert(dbg.getCurrentScene() === 'CASTLE' && dbg.getActiveTeamIndex() === 0 && dbg.getPlayerTeam().every((c) => c.hp === c.maxHp), 'full-wipe defeat returns team to CASTLE with all 6 cards healed');

// 探索途中返回聖光水晶呼叫 healFullTeam() 可救活倒下隊員並補滿全隊體力
dbg.getPlayerTeam()[0].hp = 0;
dbg.getPlayerTeam()[1].hp = 15;
dbg.switchActiveCard(1);
dbg.healFullTeam();
assert(dbg.getActiveTeamIndex() === 0 && dbg.getPlayerTeam().every((c) => c.hp === c.maxHp) && dbg.player.hp === dbg.player.maxHp, 'healFullTeam revives KO teammates and heals all 6 cards mid-expedition');
dbg.recalcDerivedStats({ fullHeal: true });

// 2.6 聖光水晶結算（碎片、金幣、經驗包入帳主站）
Object.keys(dbg.pendingBag.shards).forEach((k) => { dbg.pendingBag.shards[k] = 0; });
dbg.pendingBag.gold = 0;
dbg.pendingBag.expPacks = 0;
dbg.player.shards.fire = 0;
dbg.player.shards.lightning = 0;
const preBankGold = dbg.player.gold;
const preBankPacks = dbg.player.expPacks;
dbg.dailyQuota.usedTotal = 8;
dbg.dailyQuota.usedUniversal = 1;
dbg.pendingBag.shards.fire = 2;
dbg.pendingBag.shards.lightning = 2;
dbg.pendingBag.gold = 150;
dbg.pendingBag.expPacks = 3;
rpgPosted.length = 0;
const bankRes = dbg.bankExpeditionLoot();
assert(bankRes.grantedTotal === 2 && bankRes.cappedTotal === 2, 'Crystal banking respects remaining daily total cap (2 left out of 4)');
assert(dbg.player.shards.fire === 2, 'Crystal banking grants 2 fire shards');
assert(dbg.player.gold === preBankGold + 150 && dbg.player.expPacks === preBankPacks + 3, 'Crystal banking deposits pending gold & expPacks into permanent totals');
assert(dbg.pendingBag.gold === 0 && dbg.pendingBag.expPacks === 0 && dbg.pendingBag.shards.fire === 0 && dbg.pendingBag.shards.lightning === 0, 'Crystal banking clears pendingBag');
assert(c1.opened === false && c5.opened === false, 'Crystal banking resets all expedition chests');
assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_bank_loot' && m.gold === 150 && m.expPacks === 3), 'Crystal banking posts mmg_rpg_bank_loot with gold & expPacks to parent');

// 2.7 年級分級出題檢查（特別確認小六不出簡單整數四則題）
for (let g = 1; g <= 6; g++) {
  const runs = (g === 6) ? 200 : 30;
  for (let i = 0; i < runs; i++) {
    const q = dbg.generateGradeMathQuestion(g);
    assert(q && typeof q.question === 'string' && q.question.length > 0, `G${g} q#${i} non-empty`);
    assert(Array.isArray(q.options) && q.options.length === 4 && q.options.includes(String(q.answer).trim()), `G${g} q#${i} answer in 4 options`);
    assert(!/^-/.test(String(q.answer).trim()), `G${g} q#${i} answer is non-negative (${q.answer})`);
    if (g === 6) {
      const trivialArith = /^(加法|減法|乘法|除法)挑戰|^\s*\d{1,2}\s*[+\-×÷]\s*\d{1,2}\s*=\s*\?/.test(q.question);
      assert(!trivialArith, `G6 q#${i} is NOT trivial arithmetic: ${q.question}`);
    }
  }
}

// 2.8 存檔還原（無 LV）、小小休憩區造型連動與左右翻轉、商店主站扣金與戰利品結算流程
dbg.pendingBag.gold = 777;
dbg.pendingBag.shards.fire = 3;
assert(dbg.applySavedRpgState({ lv: 4, exp: 30, gold: 450, hp: 130, mp: 35, potHp: 2, potMp: 1, wpnLv: 2, armLv: 1, gender: 'girl' }), 'applySavedRpgState restores saved hero fields & gender without LV scaling');
assert(dbg.player.level === 1 && dbg.player.maxHp === 135 && dbg.player.hp === 130 && dbg.player.mp === 35 && dbg.player.gold === 450 && dbg.player.wpnLv === 2 && dbg.player.armLv === 1 && dbg.player.gender === 'girl', 'restored hero keeps lv=1, armLv maxHp=135, gold, potions & gender');
assert(dbg.buildCompactRpgState().gender === 'girl' && dbg.buildCompactRpgState().lv === 1 && dbg.buildCompactRpgState().pendingBag === undefined && dbg.pendingBag.gold === 777, 'compact rpgState keeps gender, lv=1, excludes pendingBag & leaves pendingBag untouched');

const gameCanvasCtx = getRpgEl('gameCanvas').getContext('2d');
dbg.selectRanchAvatar('boy', 0, true, { skipSync: true });
const boyFrames = dbg.getActiveAvatarFrames();
boyFrames.idle.loaded = true;
boyFrames.w1.loaded = true;
boyFrames.w2.loaded = true;
assert(dbg.player.gender === 'boy' && dbg.player.outfitId === 0 && dbg.player.name === '見習法袍（男）' && getRpgEl('btn-hero').innerText === '👦 見習法袍', 'selectRanchAvatar(boy, 0) updates player & #btn-hero');
gameCanvasCtx.drawnImages.length = 0;
dbg.player.facing = 'right';
dbg.player.isMoving = false;
dbg.drawPlayerSprite(100, 100);
dbg.player.isMoving = true;
dbg.player.animFrame = 0;
dbg.drawPlayerSprite(100, 100);
dbg.player.animFrame = 2;
dbg.drawPlayerSprite(100, 100);
assert(
  gameCanvasCtx.drawnImages[0] === boyFrames.idle.img &&
  gameCanvasCtx.drawnImages[1] === boyFrames.w1.img &&
  gameCanvasCtx.drawnImages[2] === boyFrames.w2.img,
  'Ranch boy summoner draws idle, w1, w2 sprites'
);

dbg.selectRanchAvatar('girl', 6, true, { skipSync: true });
const girlFrames = dbg.getActiveAvatarFrames();
girlFrames.idle.loaded = true;
girlFrames.w1.loaded = true;
girlFrames.w2.loaded = true;
assert(dbg.player.gender === 'girl' && dbg.player.outfitId === 6 && dbg.player.name === '聖光騎士（女）' && getRpgEl('btn-hero').innerText === '👧 聖光騎士', 'selectRanchAvatar(girl, 6) updates player & #btn-hero');
gameCanvasCtx.drawnImages.length = 0;
gameCanvasCtx.scales.length = 0;
dbg.player.facing = 'left';
dbg.player.isMoving = false;
dbg.drawPlayerSprite(100, 100);
dbg.player.isMoving = true;
dbg.player.animFrame = 0;
dbg.drawPlayerSprite(100, 100);
dbg.player.animFrame = 2;
dbg.drawPlayerSprite(100, 100);
assert(
  gameCanvasCtx.drawnImages[0] === girlFrames.idle.img &&
  gameCanvasCtx.drawnImages[1] === girlFrames.w1.img &&
  gameCanvasCtx.drawnImages[2] === girlFrames.w2.img,
  'Ranch girl聖光騎士 draws idle, w1, w2 sprites'
);
assert(gameCanvasCtx.scales.some((s) => s.sx < 0), 'facing=left flips Ranch summoner horizontally via negative ctx.scale sx');

// applyInitMeta 同步主站金幣、經驗包與休憩區已解鎖服飾清單
dbg.applyInitMeta({
  gold: 888,
  expPacks: 5,
  ranchAvatar: { gender: 'f', outfitId: 6, unlockedOutfits: [0, 6], isAdmin: false }
});
assert(dbg.player.gold === 888 && dbg.player.expPacks === 5 && dbg.player.gender === 'girl' && dbg.player.outfitId === 6, 'applyInitMeta syncs gold, expPacks & unlocked Ranch outfit');

dbg.selectRanchAvatar('boy', 4, true);
assert(dbg.player.outfitId === 0, 'locked outfit 4 falls back cleanly to outfit 0 after Ranch host sync');

rpgPosted.length = 0;
dbg.selectRanchAvatar('girl', 6, true);
assert(
  dbg.player.outfitId === 6 &&
  rpgPosted.some((m) => m && m.type === 'mmg_rpg_sync_avatar' && m.gender === 'f' && m.outfitId === 6),
  'unlocked outfit selection syncs back via mmg_rpg_sync_avatar'
);

// 商店：未存 pendingBag.gold 不可購買；已存金幣購買與上限 (5瓶 / 4級) + spend_gold / gold_ack 正確
dbg.player.gold = 20;
dbg.pendingBag.gold = 999;
dbg.player.potHp = 0;
dbg.player.potMp = 0;
dbg.player.wpnLv = 0;
dbg.player.armLv = 0;
dbg.recalcDerivedStats({ fullHeal: true });
assert(!dbg.buySupplyItem('potHp').ok, 'SUPPLY_SHOP rejects purchase when only pendingBag.gold has funds');

dbg.player.gold = 2500;
rpgPosted.length = 0;
for (let i = 0; i < 5; i++) assert(dbg.buySupplyItem('potHp').ok, `buySupplyItem potHp #${i + 1} succeeds`);
assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_spend_gold' && m.itemId === 'potHp' && m.cost === 40), 'buySupplyItem posts mmg_rpg_spend_gold to parent');
assert(!dbg.buySupplyItem('potHp').ok && dbg.player.potHp === 5, 'potHp caps cleanly at 5');
for (let i = 0; i < 5; i++) assert(dbg.buySupplyItem('potMp').ok, `buySupplyItem potMp #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('potMp').ok && dbg.player.potMp === 5, 'potMp caps cleanly at 5');
for (let i = 0; i < 4; i++) assert(dbg.buySupplyItem('wpn').ok, `buySupplyItem wpn #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('wpn').ok && dbg.player.wpnLv === 4, 'wpnLv caps cleanly at 4');
for (let i = 0; i < 4; i++) assert(dbg.buySupplyItem('arm').ok, `buySupplyItem arm #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('arm').ok && dbg.player.armLv === 4, 'armLv caps cleanly at 4');

dbg.applyGoldAck({ ok: true, gold: 1234, expPacks: 7 });
assert(dbg.player.gold === 1234 && dbg.player.expPacks === 7, 'applyGoldAck syncs authoritative main-site gold & expPacks');

// 滿級武器仍受 50% / 40% 防秒殺上限保護
dbg.recalcDerivedStats({ fullHeal: true });
assert(dbg.computePlayerAttackDamage({ maxHp: 60, defStat: 0, isMimic: false }).damage <= 30, 'wpnLv=4 damage on 60HP mob still capped <= 30 (50%)');
assert(dbg.computePlayerAttackDamage({ maxHp: 125, defStat: 0, isMimic: false }).damage <= 50, 'wpnLv=4 damage on 125HP boss still capped <= 50 (40%)');

// 戰鬥紅/藍藥水與答錯步驟/答對回報
dbg.switchScene('VOLCANO', 775, 595, 'enter volcano');
dbg.player.battleCooldown = 0;
const fireBoss = dbg.allMonsters.find((m) => m.sceneKey === 'VOLCANO' && m.maxHp >= 120);
fireBoss.respawn();
dbg.player.hp = Math.max(10, dbg.player.maxHp - 80);
dbg.getPlayerTeam()[dbg.getActiveTeamIndex()].hp = dbg.player.hp;
dbg.player.mp = 5;
const hpBeforePot = dbg.player.hp;
const mpBeforePot = dbg.player.mp;
dbg.triggerBattle(fireBoss);
getRpgEl('act-potion-hp').dispatch('click');
assert(dbg.player.potHp === 4 && dbg.player.hp === hpBeforePot + 70, 'act-potion-hp heals +70 HP and decrements potHp');
while (rpgTimers.length > 0) rpgTimers.shift().fn();
getRpgEl('act-potion-mp').dispatch('click');
assert(dbg.player.potMp === 4 && dbg.player.mp === mpBeforePot + 25, 'act-potion-mp restores +25 MP and decrements potMp');
while (rpgTimers.length > 0) rpgTimers.shift().fn();

const origRand = Math.random;
Math.random = () => 0.1;
try {
  dbg.setQuestionPool([{
    id: 'q_v3_step', grade: 6, topic: '分數運算', question: '1/2 + 1/3 = ?',
    options: ['5/6', '2/5', '1/6', '2/3'], answer: '5/6',
    steps: ['先通分為分母 6：3/6 + 2/6', '分子相加得 5/6']
  }]);
  rpgPosted.length = 0;
  getRpgEl('act-math-atk').dispatch('click');
  let qWrongBtn = null;
  let qRightBtn = null;
  for (let ci = 0; ci < 4; ci++) {
    const b = getRpgEl('choice-' + ci);
    if (b.style.display !== 'none') {
      if (String(b.innerText).trim() === '5/6') qRightBtn = b;
      else if (!qWrongBtn) qWrongBtn = b;
    }
  }
  qWrongBtn.onclick();
  assert(getRpgEl('battle-log').innerText.includes('先通分為分母 6'), 'wrong battle answer renders steps hint in #battle-log');
  assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_quiz_result' && m.correct === false && Array.isArray(m.steps) && m.steps.length === 2), 'wrong answer posts mmg_rpg_quiz_result with steps');
  while (rpgTimers.length > 0) rpgTimers.shift().fn();

  getRpgEl('act-math-atk').dispatch('click');
  qRightBtn.onclick();
  assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_quiz_result' && m.correct === true), 'correct answer posts mmg_rpg_quiz_result(correct: true)');
  while (rpgTimers.length > 0) rpgTimers.shift().fn();
} finally {
  Math.random = origRand;
  dbg.setQuestionPool([]);
}

// 2.9 v4.2 訓練場風格戰鬥背景、Q版寶箱怪、農莊傳送門與木土老師每日遭遇
assert(dbg.images.monMimic && dbg.images.mutuTeacher, 'images registry includes monMimic and mutuTeacher');
assert(mimicRes && mimicRes.enemy && mimicRes.enemy.imgKey === 'monMimic', 'Mimic ambush uses Q-version monMimic imgKey');

dbg.healFullTeam();
dbg.switchScene('VOLCANO', 775, 595, 'v42 stage volcano');
dbg.player.battleCooldown = 0;
fireBoss.respawn();
dbg.triggerBattle(fireBoss);
assert(
  String(getRpgEl('battle-stage').style.backgroundImage || '').includes('ui-battle-stage-bg-volcano-1920.webp'),
  'VOLCANO battle sets #battle-stage backgroundImage to training-ground volcano backdrop'
);
dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
while (rpgTimers.length > 0) rpgTimers.shift().fn();

const castleTestMob = dbg.allMonsters.find((m) => m.sceneKey === 'CASTLE');
assert(Boolean(castleTestMob), 'found CASTLE monster for #battle-stage swap test');
dbg.switchScene('CASTLE', 600, 470, 'v42 stage castle');
dbg.player.battleCooldown = 0;
castleTestMob.respawn();
dbg.triggerBattle(castleTestMob);
assert(
  String(getRpgEl('battle-stage').style.backgroundImage || '').includes('ui-battle-stage-bg-1920.jpg'),
  'CASTLE battle swaps #battle-stage backgroundImage to ui-battle-stage-bg-1920.jpg'
);
dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
while (rpgTimers.length > 0) rpgTimers.shift().fn();
assert(dbg.getBattleState().inBattle === false, 'cleanly exited battle before testing Ranch portal & Mutu NPC');

// 主角農莊 -> 小小休憩區傳送彈窗與未存戰利品警示
dbg.switchScene('WORLD', 1560, 885, 'back to world farm');
dbg.pendingBag.shards.fire = 2;
dbg.pendingBag.gold = 90;
dbg.openRanchPortalModal();
assert(getRpgEl('ranch-portal-overlay').classList.contains('is-open'), 'openRanchPortalModal opens #ranch-portal-overlay');
assert(getRpgEl('ranch-portal-warn').style.display === 'block' && getRpgEl('ranch-portal-warn').innerText.includes('未存戰利品'), 'Ranch portal warns player when pendingBag has unbanked loot');
rpgPosted.length = 0;
getRpgEl('btn-ranch-enter').dispatch('click');
assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_open_ranch'), '#btn-ranch-enter posts mmg_rpg_open_ranch to parent');
dbg.openRanchPortalModal();
dbg.closeRanchPortalModal(true);
assert(!getRpgEl('ranch-portal-overlay').classList.contains('is-open'), 'closeRanchPortalModal closes #ranch-portal-overlay');
Object.keys(dbg.pendingBag.shards).forEach((k) => { dbg.pendingBag.shards[k] = 0; });
dbg.pendingBag.gold = 0;
dbg.pendingBag.expPacks = 0;

// 木土老師：3 種粵語 RPG 輪替劇本、放大繪製 (dh=94)、同一HK日決定性落點、你一句我一句切換、跳過/拒絕不領獎、答錯 0 扣血、連對 2 題發送 claim 與 ack 同步
assert(
  dbg.MUTU_DIALOGUES &&
  ['hero', 'pun', 'warm'].every((k) => {
    const d = dbg.MUTU_DIALOGUES[k];
    return d && Array.isArray(d.introLines) && d.introLines.length >= 4 && Array.isArray(d.failLines) && Array.isArray(d.winLines) && Array.isArray(d.declineLines);
  }),
  'MUTU_DIALOGUES provides hero, pun & warm alternating intro/fail/win/decline script arrays'
);
assert(rpgHtml.includes('const dh = 94;') && rpgHtml.includes('.mutu-portrait {\n      width: 112px;'), 'Mutu NPC sprite enlarged to dh=94 on map and 112x136 in dialogue stage');

const spotA = dbg.pickDailyMutuSpot('2026-12-12');
const spotB = dbg.pickDailyMutuSpot('2026-12-12');
assert(spotA && spotB && spotA.sceneKey === spotB.sceneKey && spotA.x === spotB.x, 'pickDailyMutuSpot is deterministic for a given HK dateKey');

dbg.setMutuSceneForTest('VOLCANO', false);
dbg.switchScene('VOLCANO', 775, 595, 'draw mutu smoke');
dbg.drawMutuNpc(0, 0);
assert(
  getRpgEl('gameCanvas')._ctx.drawnTexts.some((t) => t.includes('木土老師（每日禮遇）')),
  'drawMutuNpc renders enlarged Mutu sprite & pill nameplate on map'
);

// v4.5 等距 3D 光柱傳送陣：取消 ctx.rotate 旋轉並保持正立繪製與膠囊標籤
const drawPortalStart = rpgHtml.indexOf('function drawPortalMarker(');
const drawPortalEnd = rpgHtml.indexOf('function drawChests(', drawPortalStart);
const drawPortalBlock = drawPortalStart !== -1 && drawPortalEnd !== -1 ? rpgHtml.slice(drawPortalStart, drawPortalEnd) : '';
assert(
  drawPortalBlock.length > 0 && !drawPortalBlock.includes('ctx.rotate('),
  'drawPortalMarker keeps isometric 3D portal sprite upright without ctx.rotate()'
);
dbg.drawPortalMarker(300, 300, '🏰 進入聖堂', '#ffd369', 74);
assert(
  getRpgEl('gameCanvas')._ctx.drawnTexts.includes('🏰 進入聖堂'),
  'drawPortalMarker renders upright portal marker & capsule label onto canvas'
);

assert(dbg.openMutuEncounter() === true && getRpgEl('mutu-overlay').classList.contains('is-open'), 'openMutuEncounter opens #mutu-overlay');
assert(
  dbg.getMutuSession().lineIndex === 0 &&
  dbg.getMutuSession().isTyping === true &&
  getRpgEl('mutu-actor-mutu').classList.contains('is-speaking') &&
  getRpgEl('mutu-actor-player').classList.contains('is-listening') &&
  getRpgEl('mutu-line-counter').innerText === '1 / 4' &&
  getRpgEl('btn-mutu-next').style.display === 'inline-flex' &&
  getRpgEl('btn-mutu-accept').style.display === 'none',
  'Mutu intro opens on turn 1/4 with Mutu spotlighted, typing active & Next/Skip controls shown'
);

// 第一次按「▶ 下一句」先完整展開打字機內容，第二次才換玩家接話（2 / 4）
getRpgEl('btn-mutu-next').dispatch('click');
assert(
  dbg.getMutuSession().isTyping === false &&
  dbg.getMutuSession().lineIndex === 0 &&
  Object.values(dbg.MUTU_DIALOGUES).some((d) => getRpgEl('mutu-dialogue-text').innerText === d.introLines[0].text),
  'first Next click reveals full line 1/4 immediately without skipping turn'
);

getRpgEl('btn-mutu-next').dispatch('click');
assert(
  dbg.getMutuSession().lineIndex === 1 &&
  getRpgEl('mutu-actor-player').classList.contains('is-speaking') &&
  getRpgEl('mutu-actor-mutu').classList.contains('is-listening') &&
  getRpgEl('mutu-speaker-tag').classList.contains('is-player') &&
  getRpgEl('mutu-dialogue-box').classList.contains('is-player-turn') &&
  getRpgEl('mutu-line-counter').innerText === '2 / 4',
  'second Next click swaps turn 2/4 to player speaker spotlight & sky-blue tag'
);

getRpgEl('btn-mutu-skip').dispatch('click');
assert(
  dbg.getMutuSession().lineIndex === 3 &&
  getRpgEl('mutu-line-counter').innerText === '4 / 4' &&
  getRpgEl('btn-mutu-accept').style.display === 'inline-flex' &&
  getRpgEl('btn-mutu-decline').style.display === 'inline-flex' &&
  getRpgEl('btn-mutu-next').style.display === 'none',
  'Skip dialogue jumps to final turn 4/4 and reveals Accept/Decline action buttons'
);

getRpgEl('btn-mutu-decline').dispatch('click');
assert(
  getRpgEl('mutu-overlay').classList.contains('is-open') &&
  dbg.getMutuSession().phase === 'decline' &&
  dbg.getMutuState().claimedToday === false,
  'first decline click enters multi-turn farewell dialogue without claiming'
);
dbg.skipMutuDialogue();
assert(getRpgEl('btn-mutu-decline').innerText.includes('繼續冒險'), 'final decline turn shows Continue Adventure button');
getRpgEl('btn-mutu-decline').dispatch('click');
assert(!getRpgEl('mutu-overlay').classList.contains('is-open') && dbg.getMutuState().claimedToday === false, 'confirming final decline button closes #mutu-overlay cleanly');

const randOrigMutu = Math.random;
Math.random = () => 0.1;
try {
  dbg.setQuestionPool([{
    id: 'q_mutu_test', grade: 6, topic: '分數挑戰', question: '1/2 + 1/4 = ?',
    options: ['3/4', '1/3', '2/6', '1/6'], answer: '3/4',
    steps: ['先通分為分母 4：2/4 + 1/4', '分子相加得 3/4']
  }]);
  dbg.setMutuSceneForTest('VOLCANO', false);
  dbg.openMutuEncounter();
  dbg.skipMutuDialogue();
  const teamHpBeforeWrong = dbg.getPlayerTeam().map((c) => c.hp);
  getRpgEl('btn-mutu-accept').dispatch('click');
  assert(getRpgEl('mutu-dialog-card').classList.contains('is-quiz-mode') && dbg.getMutuSession().phase === 'quiz', 'accepting Mutu challenge enters compact quiz mode');
  let mWrongBtn = null;
  let mRightBtn = null;
  for (let ci = 0; ci < 4; ci++) {
    const b = getRpgEl('mutu-choice-' + ci);
    if (b.style.display !== 'none') {
      if (String(b.innerText).trim() === '3/4') mRightBtn = b;
      else if (!mWrongBtn) mWrongBtn = b;
    }
  }
  assert(Boolean(mWrongBtn) && Boolean(mRightBtn), 'Mutu challenge rendered right and wrong option buttons');
  mWrongBtn.onclick();
  const teamHpAfterWrong = dbg.getPlayerTeam().map((c) => c.hp);
  assert(teamHpAfterWrong.every((hp, idx) => hp === teamHpBeforeWrong[idx]), 'Mutu wrong answer deals 0 HP damage to all 6 team cards');
  dbg.skipMutuDialogue();
  assert(
    dbg.getMutuState().claimedToday === false &&
    dbg.getMutuSession().phase === 'fail' &&
    getRpgEl('mutu-tip-banner').innerText.includes('💡') &&
    getRpgEl('btn-mutu-accept').innerText.includes('再接再厲') &&
    Object.values(dbg.MUTU_DIALOGUES).some((d) => getRpgEl('mutu-dialogue-text').innerText === d.failLines[d.failLines.length - 1].text),
    'Mutu wrong answer plays fail lines, displays hint banner & reveals Retry button'
  );

  rpgPosted.length = 0;
  getRpgEl('btn-mutu-accept').dispatch('click');
  mRightBtn.onclick();
  assert(dbg.getMutuState().claimedToday === false, 'Mutu question 1/2 right leaves claimedToday=false until 2nd question');
  let mRightBtn2 = null;
  for (let ci = 0; ci < 4; ci++) {
    const b = getRpgEl('mutu-choice-' + ci);
    if (b.style.display !== 'none' && String(b.innerText).trim() === '3/4') { mRightBtn2 = b; break; }
  }
  assert(Boolean(mRightBtn2), 'Mutu question 2/2 rendered right option');
  mRightBtn2.onclick();
  dbg.skipMutuDialogue();
  assert(dbg.getMutuState().claimedToday === true && dbg.getMutuSession().phase === 'win', '2 consecutive correct answers mark Mutu claimedToday=true and enter win dialogue');
  assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_mutu_claim'), 'Mutu completion posts mmg_rpg_mutu_claim to parent');
  assert(
    getRpgEl('mutu-tip-banner').innerText.includes('100') &&
    Object.values(dbg.MUTU_DIALOGUES).some((d) => getRpgEl('mutu-dialogue-text').innerText === d.winLines[d.winLines.length - 1].text),
    'Mutu completion shows win final turn & reward tip banner'
  );
  getRpgEl('btn-mutu-close-x').dispatch('click');

  dbg.applyMutuAck({
    claimed: true,
    gold: 1500,
    expPacks: 10,
    rpgShards: { lightning: 4 },
    dailyQuota: { date: '2026-12-12', usedTotal: 0, maxTotal: 10, usedUniversal: 0, maxUniversal: 2, mutuClaimed: true }
  });
  assert(
    dbg.player.gold === 1500 && dbg.player.expPacks === 10 && dbg.player.shards.lightning === 4 && dbg.getMutuState().claimedToday === true,
    'applyMutuAck syncs main-site gold, expPacks, universal shards & claimedToday'
  );
} finally {
  Math.random = randOrigMutu;
  dbg.setQuestionPool([]);
}

// 2.10 v4.3 聖堂水晶重設、雙擊鎖定、屬性相剋、防猜連錯暴擊、全隊血量持久與購買回滾
assert(Boolean(dbg.images.crystal && dbg.images.crystal.src.includes('crystal.webp')), 'images registry includes crystal.webp sprite');

// checkAnswer 連點防護鎖（busy 期間第二次點擊不重複扣血或上報答題）
rpgTimers.length = 0;
dbg.healFullTeam();
dbg.switchScene('CASTLE', 600, 470, 'v43 checkAnswer lock');
dbg.player.battleCooldown = 0;
const lockTestMob = dbg.allMonsters.find((m) => m.sceneKey === 'CASTLE');
lockTestMob.respawn();
lockTestMob.hp = lockTestMob.maxHp;
dbg.setQuestionPool([{
  id: 'q_210_lock', grade: 6, topic: '鎖定測試', question: '1/2 + 1/2 = ?',
  options: ['1', '2', '3', '4'], answer: '1', steps: ['通分得 2/2 = 1']
}]);
dbg.triggerBattle(lockTestMob);
getRpgEl('act-math-atk').dispatch('click');
const lockTargetAns = String(dbg.getBattleState().currentCorrectAnswer).trim();
let lockRightBtn = null;
for (let ci = 0; ci < 4; ci++) {
  const b = getRpgEl('choice-' + ci);
  if (b.style.display !== 'none' && String(b.innerText).trim() === lockTargetAns) { lockRightBtn = b; break; }
}
assert(Boolean(lockRightBtn), 'found right choice for checkAnswer lock test');
const eHpBeforeLock = lockTestMob.hp;
rpgPosted.length = 0;
lockRightBtn.onclick();
const eHpAfterFirstClick = lockTestMob.hp;
lockRightBtn.onclick(); // 連點第二次應被 battleTurn !== 'player' 擋下
assert(
  eHpAfterFirstClick < eHpBeforeLock &&
  lockTestMob.hp === eHpAfterFirstClick &&
  rpgPosted.filter((m) => m && m.type === 'mmg_rpg_quiz_result').length === 1,
  'checkAnswer ignores rapid second click during busy turn (single damage & single quiz report)'
);
while (rpgTimers.length > 0) rpgTimers.shift().fn();
dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
while (rpgTimers.length > 0) rpgTimers.shift().fn();

// 屬性相剋矩陣（水克火 +25%，火打水 -15%，光克超能 +25%）與場下克制標籤 ▲克制
assert(
  dbg.getElementMultiplier('water', 'fire').dmgMult === 1.25 &&
  dbg.getElementMultiplier('fire', 'water').dmgMult === 0.85 &&
  dbg.getElementMultiplier('light', 'psychic').dmgMult === 1.25,
  'TYPE_CHART enforces +25% advantage and -15% resisted dmgMult multipliers'
);
dbg.healFullTeam();
const teamCards = dbg.getPlayerTeam();
const fireIdx = teamCards.findIndex((c) => c.element === 'fire');
const waterIdx = teamCards.findIndex((c) => c.element === 'water');
assert(fireIdx !== -1 && waterIdx !== -1, 'playerTeam contains fire and water cards for affinity test');
dbg.switchActiveCard(fireIdx);
dbg.switchScene('VOLCANO', 775, 595, 'v43 affinity stage');
dbg.player.battleCooldown = 0;
fireBoss.respawn();
fireBoss.hp = fireBoss.maxHp;
dbg.triggerBattle(fireBoss);
assert(
  getRpgEl('battle-team-strip').innerHTML.includes('team-chip__adv') &&
  getRpgEl('battle-team-strip').innerHTML.includes('▲克制'),
  'bench team strip marks counter water card with ▲克制 badge against fire boss'
);
dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
while (rpgTimers.length > 0) rpgTimers.shift().fn();

// 切換水屬性水滴龜迎戰熔岩烈焰魔龍：驗證 +25% 徽章、單題上限保護與連對/連錯暴擊機制
dbg.switchActiveCard(waterIdx);
dbg.player.battleCooldown = 0;
fireBoss.respawn();
fireBoss.hp = fireBoss.maxHp;
dbg.triggerBattle(fireBoss);
dbg.player.def = 0;
dbg.player.hp = 999;
dbg.player.maxHp = 999;
assert(getRpgEl('battle-e-badges').innerHTML.includes('+25%'), '#battle-e-badges displays +25% elemental advantage for water vs fire');
const advDmgInfo = dbg.computePlayerAttackDamage(fireBoss, { streak: 1 });
assert(advDmgInfo.isAdvantage === true && advDmgInfo.damage <= Math.floor(fireBoss.maxHp * 0.40), 'elemental advantage attack still respects <= 40% boss anti-one-shot cap');

// 連對 2 題觸發連對會心、連錯 2 題保留 1800ms 解析並觸發 1.8x 敵人破綻暴擊
const randOrigStreak = Math.random;
Math.random = () => 0.1;
try {
  for (let k = 0; k < 2; k++) {
    getRpgEl('act-math-atk').dispatch('click');
    const ansR = String(dbg.getBattleState().currentCorrectAnswer).trim();
    let rb = null;
    for (let ci = 0; ci < 4; ci++) {
      const b = getRpgEl('choice-' + ci);
      if (b.style.display !== 'none' && String(b.innerText).trim() === ansR) { rb = b; break; }
    }
    rb.onclick();
    if (k === 1) {
      assert(dbg.getBattleStreaks().correct === 2 && getRpgEl('battle-log').innerText.includes('連對2題會心'), '2 consecutive right answers trigger streak crit');
    }
    while (rpgTimers.length > 0) rpgTimers.shift().fn();
    fireBoss.hp = fireBoss.maxHp;
    dbg.player.hp = 999;
  }

  for (let k = 0; k < 2; k++) {
    getRpgEl('act-math-atk').dispatch('click');
    const ansW = String(dbg.getBattleState().currentCorrectAnswer).trim();
    let wb = null;
    for (let ci = 0; ci < 4; ci++) {
      const b = getRpgEl('choice-' + ci);
      if (b.style.display !== 'none' && String(b.innerText).trim() !== ansW) { wb = b; break; }
    }
    wb.onclick();
    if (k === 0) {
      assert(rpgTimers.some((t) => t.ms === 1800), 'wrong answer with steps pauses 1800ms before enemy counterattack');
    }
    const hpBeforeEnemyTurn = dbg.player.hp;
    while (rpgTimers.length > 0) rpgTimers.shift().fn();
    const enemyDmgDealt = hpBeforeEnemyTurn - dbg.player.hp;
    if (k === 1) {
      const minCritExpected = Math.round(Math.max(3, fireBoss.atk) * 1.8);
      assert(
        dbg.getBattleStreaks().wrong === 2 &&
        getRpgEl('battle-log').innerText.includes('破綻暴擊') &&
        enemyDmgDealt >= minCritExpected,
        `2 consecutive wrong answers trigger 1.8x enemy crit (${enemyDmgDealt} >= ${minCritExpected})`
      );
    }
  }
} finally {
  Math.random = randOrigStreak;
  dbg.healFullTeam();
  dbg.nextRunForceSuccess = true;
  getRpgEl('act-run').dispatch('click');
  while (rpgTimers.length > 0) rpgTimers.shift().fn();
  dbg.setQuestionPool([]);
}

// 全隊 6 卡 HP 跨越進出牧場 / 重新載入持久保留（陣亡卡片不可免費復活）
dbg.healFullTeam();
dbg.getPlayerTeam()[0].hp = 0;
dbg.getPlayerTeam()[1].hp = 42;
dbg.switchActiveCard(1);
const teamSnap = dbg.buildCompactRpgState();
assert(
  teamSnap.teamHp &&
  teamSnap.teamHp[dbg.getPlayerTeam()[0].id] === 0 &&
  teamSnap.teamHp[dbg.getPlayerTeam()[1].id] === 42,
  'buildCompactRpgState serializes all 6 card HPs into teamHp'
);
dbg.applySavedRpgState(teamSnap);
dbg.applyBattleTeam(dbg.getPlayerTeam().map((c) => Object.assign({}, c, { hp: c.maxHp })));
assert(
  dbg.getPlayerTeam()[0].hp === 0 && dbg.getPlayerTeam()[1].hp === 42,
  'applySavedRpgState + applyBattleTeam preserves KO (0 HP) and wounded (42 HP) cards across reload'
);
dbg.healFullTeam();

// 沙漠 RPG 出戰大圓框動態影片：安全白名單、SSR 播片、換卡暫停與離戰關閉
const savedTeamBeforeVid = dbg.getPlayerTeam().map((c) => Object.assign({}, c));
dbg.applyBattleTeam([
  { id: 'sh15', name: '青龍EX', element: 'grass', color: '#22c55e', level: 1, maxHp: 170, atk: 55, def: 15, img: 'assets/monsters/ssr/sh15-qinglong-ex.jpg?v=92c50edc', video: 'assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b', poster: 'assets/monsters/ssr/sh15-qinglong-ex-poster.jpg?v=92c50edc' },
  { id: 'fire_bad', name: '火寶寶', element: 'fire', color: '#ef4444', level: 1, maxHp: 120, atk: 30, def: 10, img: 'assets/monsters/classic/火寶寶.png', video: 'https://evil.example/bad.mp4' }
]);
const vidTeam = dbg.getPlayerTeam();
assert(vidTeam[0].video === '../assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b', 'applyBattleTeam resolves safe RPG SSR battle video');
assert(vidTeam[1].video === '', 'applyBattleTeam rejects unsafe external battle video');

const rpgVidEl = getRpgEl('battlePlayerVideo');
dbg.switchActiveCard(0);
dbg.player.battleCooldown = 0;
fireBoss.respawn();
fireBoss.hp = fireBoss.maxHp;
dbg.triggerBattle(fireBoss);
assert(
  rpgVidEl.style.display === 'block' &&
  rpgVidEl.src === '../assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b' &&
  rpgVidEl.played >= 1 &&
  rpgVidEl.muted === true,
  'RPG drawBattleSprites shows and plays #battlePlayerVideo muted for SSR card'
);

dbg.switchActiveCard(1);
dbg.syncBattlePlayerVideo(dbg.getPlayerTeam()[1]);
assert(rpgVidEl.style.display === 'none' && rpgVidEl.paused === true, 'switching to static card hides and pauses #battlePlayerVideo');

dbg.switchActiveCard(0);
dbg.syncBattlePlayerVideo(dbg.getPlayerTeam()[0]);
assert(rpgVidEl.style.display === 'block' && rpgVidEl.paused === false, 'switching back to SSR card resumes #battlePlayerVideo');

dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
while (rpgTimers.length > 0) rpgTimers.shift().fn();
assert(rpgVidEl.style.display === 'none' && rpgVidEl.paused === true, 'endBattle hides and pauses #battlePlayerVideo');

dbg.applyBattleTeam(savedTeamBeforeVid);
dbg.healFullTeam();

// 木土老師同日確定性語氣風格 + 第 1 題答對不上報 mmg_rpg_quiz_result（僅第 2 題連對完賽才計入）
dbg.setMutuSceneForTest('VOLCANO', false);
const mutuStyle1 = dbg.getMutuState().styleKey;
dbg.setMutuSceneForTest('VOLCANO', false);
const mutuStyle2 = dbg.getMutuState().styleKey;
assert(mutuStyle1 === mutuStyle2 && Boolean(dbg.MUTU_DIALOGUES[mutuStyle1]), `Mutu dialogue style is deterministic on same HK date (${mutuStyle1})`);

const randOrigM210 = Math.random;
Math.random = () => 0.1;
try {
  dbg.setQuestionPool([{
    id: 'q_mutu_210', grade: 6, topic: '木土驗證', question: '1/2 + 1/4 = ?',
    options: ['3/4', '1/3', '2/6', '1/6'], answer: '3/4', steps: ['2/4 + 1/4 = 3/4']
  }]);
  dbg.openMutuEncounter();
  dbg.skipMutuDialogue();
  rpgPosted.length = 0;
  getRpgEl('btn-mutu-accept').dispatch('click');
  let m210Right1 = null;
  for (let ci = 0; ci < 4; ci++) {
    const b = getRpgEl('mutu-choice-' + ci);
    if (b.style.display !== 'none' && String(b.innerText).trim() === '3/4') { m210Right1 = b; break; }
  }
  m210Right1.onclick();
  assert(!rpgPosted.some((m) => m && m.type === 'mmg_rpg_quiz_result'), 'Mutu Q1 right does NOT emit mmg_rpg_quiz_result yet (prevents Q1 abandon farm)');
  let m210Right2 = null;
  for (let ci = 0; ci < 4; ci++) {
    const b = getRpgEl('mutu-choice-' + ci);
    if (b.style.display !== 'none' && String(b.innerText).trim() === '3/4') { m210Right2 = b; break; }
  }
  m210Right2.onclick();
  assert(
    rpgPosted.some((m) => m && m.type === 'mmg_rpg_quiz_result' && m.correct === true) &&
    rpgPosted.some((m) => m && m.type === 'mmg_rpg_mutu_claim'),
    'Mutu Q2 completion emits mmg_rpg_quiz_result(correct:true) and mmg_rpg_mutu_claim'
  );
  dbg.skipMutuDialogue();
  getRpgEl('btn-mutu-close-x').dispatch('click');
} finally {
  Math.random = randOrigM210;
  dbg.setQuestionPool([]);
}

// 本機每日結算金幣 (600) 與經驗包 (10) 上限夾限
dbg.dailyQuota.usedTotal = 0;
dbg.dailyQuota.usedUniversal = 0;
dbg.dailyQuota.usedGold = 550;
dbg.dailyQuota.usedExpPacks = 9;
dbg.pendingBag.gold = 100;
dbg.pendingBag.expPacks = 3;
const localCapBank = dbg.bankExpeditionLoot();
assert(
  localCapBank.bankedGold === 50 &&
  localCapBank.cappedGold === 50 &&
  localCapBank.bankedExpPacks === 1 &&
  localCapBank.cappedExpPacks === 2 &&
  dbg.dailyQuota.usedGold === 600 &&
  dbg.dailyQuota.usedExpPacks === 10,
  'bankExpeditionLoot clamps remaining local daily caps at 600 gold & 10 expPacks'
);
getRpgEl('btn-crystal-close').dispatch('click');
dbg.dailyQuota.usedGold = 0;
dbg.dailyQuota.usedExpPacks = 0;

// 購買失敗時 applyGoldAck 依主站權威 rpgState 回滾武器/防具等級
dbg.player.wpnLv = 3;
dbg.player.gold = 999;
dbg.applyGoldAck({
  ok: false,
  gold: 10,
  expPacks: 0,
  rpgState: { lv: 1, gold: 10, wpnLv: 0, armLv: 0, potHp: 0, potMp: 0 }
});
assert(dbg.player.wpnLv === 0 && dbg.player.gold === 10, 'applyGoldAck rolls back optimistic wpnLv/gold when parent returns ok=false');

// 聖堂水晶與離線羅盤繪製煙霧測試
dbg.switchScene('CASTLE', 770, 410, 'v43 crystal render smoke');
dbg.drawSafeCrystal(0, 0);
dbg.pendingBag.shards.fire = 2;
dbg.pendingBag.gold = 60;
dbg.switchScene('WORLD', 1560, 1280, 'v43 compass render smoke');
dbg.drawCastleCompass(dbg.camera.x, dbg.camera.y);
const canvasCtx = getRpgEl('gameCanvas')._ctx;
assert(
  canvasCtx && canvasCtx.drawnTexts.some((t) => t.includes('聖光儲存水晶')) && canvasCtx.drawnTexts.some((t) => t.includes('聖堂儲存水晶')),
  'drawSafeCrystal & drawCastleCompass render Holy Crystal & off-screen wayfinder pill cleanly'
);
Object.keys(dbg.pendingBag.shards).forEach((k) => { dbg.pendingBag.shards[k] = 0; });
dbg.pendingBag.gold = 0;

// =========================================================================
// 3. 主站 index.html 橋接、年級鎖定與每日上限測試
// =========================================================================
const mainEls = Object.create(null);
const mainStorage = Object.create(null);
const mainWinListeners = [];
const parentRecvFromMain = [];
const teacherReports = [];

function getMainEl(id) {
  if (!mainEls[id]) mainEls[id] = makeEl(id);
  return mainEls[id];
}

const mainFrameObj = getMainEl('rpg-desert-frame');
mainFrameObj.contentWindow = {
  focus() {},
  postMessage(payload) { parentRecvFromMain.push(payload); }
};
const mainRanchFrameObj = getMainEl('ranch-frame');
mainRanchFrameObj.contentWindow = {
  focus() {},
  postMessage() {}
};

const mainSandbox = {
  console,
  Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp, Set, Map,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  devicePixelRatio: 1,
  requestAnimationFrame() { return 0; },
  cancelAnimationFrame() {},
  alert() {},
  confirm() { return true; },
  setTimeout() { return 1; },
  clearTimeout() {},
  setInterval() { return 1; },
  clearInterval() {},
  fetch() { return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') }); },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(mainStorage, k) ? mainStorage[k] : null; },
    setItem(k, v) { mainStorage[k] = String(v); },
    removeItem(k) { delete mainStorage[k]; }
  },
  document: {
    hidden: false,
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById: getMainEl,
    querySelector() { return makeEl(''); },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {}
  },
  location: { search: '', href: 'https://example.test/' },
  navigator: { userAgent: 'node', platform: 'Linux', maxTouchPoints: 0 },
  Audio: function () { return { play: () => Promise.resolve(), pause() {} }; },
  AudioContext: null,
  webkitAudioContext: null,
  window: null
};
mainSandbox.window = mainSandbox;
mainSandbox.addEventListener = function (t, fn) {
  if (t === 'message') mainWinListeners.push(fn);
};

vm.createContext(mainSandbox);
vm.runInContext(blacklistCode, mainSandbox, { filename: 'unsolvable-blacklist.js' });
vm.runInContext(bankCode, mainSandbox, { filename: '數學試題庫.js' });
vm.runInContext(wrongNoteCode, mainSandbox, { filename: 'wrong-note.js' });
const logicStart = mainHtml.indexOf('<script>', mainHtml.indexOf('<!-- JAVASCRIPT GAME LOGIC -->')) + 8;
const logicEnd = mainHtml.lastIndexOf('</script>');
vm.runInContext(mainHtml.slice(logicStart, logicEnd), mainSandbox, { filename: 'index.html' });

// 攔截上報以驗證單筆彙整紀錄（留意 currentUser / selectedGrade 在 index.html 屬 lexical let）
mainSandbox.reportToTeacherSheet = function (payload) { teacherReports.push(payload); };
mainSandbox.saveCurrentUserData = function () {};
mainSandbox.renderGachaShardExchange = function () {};
mainSandbox.updateUserDashboardUI = function () {};

function setMainSelectedGrade(gStr) {
  vm.runInContext('selectedGrade = ' + JSON.stringify(gStr) + ';', mainSandbox);
}
function setMainCurrentUser(u) {
  mainSandbox.__tmpUser = u;
  vm.runInContext('currentUser = __tmpUser;', mainSandbox);
}
function getMainCurrentUser() {
  return vm.runInContext('currentUser', mainSandbox);
}

// 3.1 年級嚴格鎖定：普通小六學生即使 selectedGrade = 'G1' 仍鎖定小六
setMainSelectedGrade('G1');
const g6Student = { nickname: '小明', className: '6B', isAdmin: false, ssrShards: {} };
assert(mainSandbox.getDesertRpgUserGrade(g6Student) === 6, 'non-admin 6B student ignores selectedGrade=G1 and locks to grade 6');
const g2Student = { nickname: '小紅', className: '2A', isAdmin: false, ssrShards: {} };
assert(mainSandbox.getDesertRpgUserGrade(g2Student) === 2, 'non-admin 2A student locks to grade 2');
const adminTester = { nickname: 'Mr To', className: '6B', isAdmin: true, ssrShards: {} };
assert(mainSandbox.getDesertRpgUserGrade(adminTester) === 1, 'admin user respects selectedGrade=G1');

// 3.2 G6 純文字無圖片/無黑名單題庫過濾
const pool6 = mainSandbox.buildDesertRpgQuestionPool(6);
const blSet = mainSandbox.window.BATTLE_UNSOLVABLE_BLACKLIST_SET || {};
assert(pool6.length > 0 && pool6.length <= 60, 'buildDesertRpgQuestionPool(6) returns bounded pool (' + pool6.length + ')');
assert(pool6.every((q) => q.grade === 6 && !blSet[q.id] && Array.isArray(q.options) && q.options.includes(q.answer)), 'G6 question pool has zero blacklisted items and valid answers');

// 3.3 每日上限 10 片 / 萬用 2 片 + 金幣/經驗包/休憩區角色互通 + 6 卡牌組輸出 + 來源驗證 + 單筆彙整老師紀錄
setMainCurrentUser({
  nickname: '測試生',
  className: '6B',
  classNo: 12,
  isAdmin: false,
  gold: 500,
  expPacks: 2,
  ownedMonsters: [
    { id: 'fire_base', level: 5, exp: 0 },
    { id: 'water_base', level: 4, exp: 0 },
    { id: 'grass_base', level: 3, exp: 0 },
    { id: 'thunder_base', level: 2, exp: 0 },
    { id: 'fight_base', level: 2, exp: 0 },
    { id: 'rock_base', level: 1, exp: 0 },
    { id: 'holy_base', level: 1, exp: 0 }
  ],
  battleDeck: ['water_base', 'fire_base', 'thunder_base', 'grass_base', 'fight_base', 'rock_base'],
  ranchState: { gender: 'm', outfitId: 0, unlockedOutfits: [0, 6] },
  ssrShards: { fire: 0, water: 0, grass: 0, rock: 0, holy: 0, fight: 0, psy: 0, universal: 0 }
});

function dispatchMainMessage(data, source) {
  mainWinListeners.forEach((fn) => fn({ data, source: source || mainFrameObj.contentWindow }));
}

dispatchMainMessage({ type: 'mmg_rpg_ready' });
const initMsg = parentRecvFromMain.pop();
assert(initMsg && initMsg.type === 'mmg_rpg_init_shards' && initMsg.grade === 6 && initMsg.dailyQuota.maxTotal === 10 && initMsg.dailyQuota.maxUniversal === 2, 'mmg_rpg_ready triggers init with grade=6 and dailyQuota 10/2');
assert(initMsg.gold === 500 && initMsg.expPacks === 2 && initMsg.ranchAvatar && initMsg.ranchAvatar.gender === 'm' && initMsg.ranchAvatar.outfitId === 0 && initMsg.ranchAvatar.unlockedOutfits.includes(6), 'mmg_rpg_ready sends main gold, expPacks & ranchAvatar');
assert(Array.isArray(initMsg.battleTeam) && initMsg.battleTeam.length === 6 && initMsg.battleTeam[0].id === 'water_base', 'mmg_rpg_ready sends 6-card battleTeam respecting battleDeck lead');
initMsg.battleTeam.forEach((c) => {
  assert(c.maxHp >= 85 && c.maxHp <= 220 && c.atk >= 26 && c.atk <= 68 && c.def >= 8 && c.def <= 24, `battleTeam card ${c.id} has balanced Desert stats`);
  assert(typeof c.img === 'string' && c.img.length > 0 && fs.existsSync(path.join(root, c.img)), `battleTeam card ${c.id} img asset exists: ${c.img}`);
  assert(!c.video, `static R battleTeam card ${c.id} has no video`);
});
const ssrTeamOut = mainSandbox.buildDesertRpgBattleTeam({
  ownedMonsters: [
    { id: 'sh15', level: 2, exp: 0 },
    { id: 'season_aurelion', level: 1, exp: 0 },
    { id: 'fire_base', level: 1, exp: 0 }
  ],
  battleDeck: ['sh15', 'season_aurelion', 'fire_base']
});
assert(
  ssrTeamOut[0].video === 'assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b' &&
  ssrTeamOut[0].poster === 'assets/monsters/ssr/sh15-qinglong-ex-poster.jpg?v=92c50edc' &&
  fs.existsSync(path.join(root, ssrTeamOut[0].video.split('?')[0])),
  'buildDesertRpgBattleTeam includes verified video & poster for SSR sh15'
);
assert(
  ssrTeamOut[1].video === 'assets/monsters/season_aurelion.mp4?v=982656ff' &&
  fs.existsSync(path.join(root, ssrTeamOut[1].video.split('?')[0])),
  'buildDesertRpgBattleTeam includes verified video for season_aurelion'
);
assert(!ssrTeamOut[2].video, 'buildDesertRpgBattleTeam leaves non-motion card fire_base static');
assert(Array.isArray(initMsg.questionPool) && initMsg.questionPool.length > 0, 'init includes G6 questionPool');

// 偽造來源視窗不可寫入碎片
dispatchMainMessage({ type: 'mmg_rpg_bank_loot', shards: { rock: 5 } }, { spoofed: true });
assert(getMainCurrentUser().ssrShards.rock === 0, 'spoofed ev.source is rejected by main message listener');

// 嘗試結算 3 片雷電萬用碎片 + 120 金幣 + 3 經驗包 -> 碎片只能入帳 2 片，金幣與經驗包正常入帳
dispatchMainMessage({
  type: 'mmg_rpg_bank_loot',
  shards: { lightning: 3 },
  gold: 120,
  expPacks: 3,
  monstersDefeated: 3,
  mimicsDefeated: 0
});
const ack1 = parentRecvFromMain.pop();
assert(getMainCurrentUser().ssrShards.universal === 2, 'universal shards capped at 2/day');
assert(getMainCurrentUser().gold === 620 && getMainCurrentUser().expPacks === 5, 'mmg_rpg_bank_loot credits gold and expPacks to currentUser');
assert(ack1 && ack1.type === 'mmg_rpg_bank_ack' && ack1.grantedTotal === 2 && ack1.cappedTotal === 1 && ack1.gold === 620 && ack1.expPacks === 5 && ack1.grantedGold === 120 && ack1.grantedExpPacks === 3, 'bank ack reports shards, gold & expPacks balances');
assert(teacherReports.length === 1 && teacherReports[0].mode === '黃金荒漠RPG' && teacherReports[0].grade === 'G6', 'single consolidated teacher sheet log created on bank');

// 再嘗試結算 9 片水系碎片與過量金幣/經驗包 -> 總量剩 8 片空間，每日金幣限幅 600（本趟剩 480）、每日經驗包限幅 10（本趟剩 7）
dispatchMainMessage({
  type: 'mmg_rpg_bank_loot',
  shards: { water: 9 },
  gold: 9999,
  expPacks: 99,
  monstersDefeated: 5,
  mimicsDefeated: 2
});
const ack2 = parentRecvFromMain.pop();
assert(getMainCurrentUser().ssrShards.water === 8 && getMainCurrentUser().rpgDaily.total === 10, 'total daily shards capped at 10 (2 univ + 8 water)');
assert(
  ack2 &&
  ack2.grantedTotal === 8 &&
  ack2.cappedTotal === 1 &&
  ack2.grantedGold === 480 &&
  ack2.grantedExpPacks === 7 &&
  ack2.cappedGold === 20 &&
  ack2.cappedExpPacks === 3 &&
  getMainCurrentUser().gold === 1100 &&
  getMainCurrentUser().expPacks === 12,
  'second bank ack enforces 600g / 10 expPacks daily cap (grants remaining 480g & 7 expPacks)'
);
assert(teacherReports.length === 2, 'second bank writes 1 consolidated teacher report (not per-monster spam)');

// 第 3 次結算金幣與經驗包 -> 已達今日 600g / 10 包上限，全數攔截為 0
dispatchMainMessage({
  type: 'mmg_rpg_bank_loot',
  shards: {},
  gold: 100,
  expPacks: 2,
  monstersDefeated: 1,
  mimicsDefeated: 0
});
const ack3 = parentRecvFromMain.pop();
assert(
  ack3 &&
  ack3.grantedGold === 0 &&
  ack3.grantedExpPacks === 0 &&
  ack3.cappedGold === 100 &&
  ack3.cappedExpPacks === 2 &&
  getMainCurrentUser().gold === 1100 &&
  getMainCurrentUser().expPacks === 12,
  'third bank ack blocks gold & expPacks beyond 600/day & 10/day cap'
);

// 主站金幣消費扣除 (mmg_rpg_spend_gold) 採用權威定價（忽略偽造 cost:1）與不足額回滾
dispatchMainMessage({ type: 'mmg_rpg_spend_gold', cost: 1, itemId: 'wpn', rpgState: { lv: 1, gold: 1099, wpnLv: 1 } });
const spendAckOk = parentRecvFromMain.pop();
assert(
  spendAckOk &&
  spendAckOk.type === 'mmg_rpg_gold_ack' &&
  spendAckOk.ok === true &&
  spendAckOk.gold === 1020 &&
  spendAckOk.rpgState &&
  spendAckOk.rpgState.wpnLv === 1 &&
  getMainCurrentUser().gold === 1020,
  'mmg_rpg_spend_gold enforces authoritative RPG_SHOP_PRICES.wpn[0]=80 instead of spoofed cost=1'
);

getMainCurrentUser().gold = 30;
dispatchMainMessage({ type: 'mmg_rpg_spend_gold', cost: 1, itemId: 'wpn' });
const spendAckFail = parentRecvFromMain.pop();
assert(
  spendAckFail &&
  spendAckFail.type === 'mmg_rpg_gold_ack' &&
  spendAckFail.ok === false &&
  spendAckFail.gold === 30 &&
  spendAckFail.rpgState &&
  spendAckFail.rpgState.wpnLv === 1 &&
  getMainCurrentUser().gold === 30,
  'mmg_rpg_spend_gold rejects insufficient main gold and returns authoritative rpgState'
);

// 小小休憩區造型互通 (mmg_rpg_sync_avatar) 並阻擋未解鎖造型
dispatchMainMessage({ type: 'mmg_rpg_sync_avatar', gender: 'f', outfitId: 6 });
assert(getMainCurrentUser().ranchState.gender === 'f' && getMainCurrentUser().ranchState.outfitId === 6, 'mmg_rpg_sync_avatar updates unlocked Ranch outfitId & gender');
dispatchMainMessage({ type: 'mmg_rpg_sync_avatar', gender: 'm', outfitId: 4 });
assert(getMainCurrentUser().ranchState.gender === 'm' && getMainCurrentUser().ranchState.outfitId === 6, 'mmg_rpg_sync_avatar rejects locked outfitId for non-admin and keeps current outfit');

// 嘗試舊訊息 mmg_rpg_shard_gain -> 亦受每日 10 片上限攔截
dispatchMainMessage({ type: 'mmg_rpg_shard_gain', shardType: 'rock', amount: 2, monsterName: '岩洞石怪' });
assert(getMainCurrentUser().ssrShards.rock === 0, 'legacy mmg_rpg_shard_gain cannot bypass 10/day cap');

// 3.4 mergeProgressProfiles 合併 rpgDaily（同日取 max 並限幅 10/2）
const todayStr = mainSandbox.getRpgTodayKey();
const mergedProfile = mainSandbox.mergeProgressProfiles(
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 200, rpgDaily: { date: todayStr, total: 7, universal: 1, gold: 300, expPacks: 4, mutuClaimed: true } },
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 100, rpgDaily: { date: todayStr, total: 9, universal: 2, gold: 450, expPacks: 6, mutuClaimed: false } }
);
assert(mergedProfile.rpgDaily && mergedProfile.rpgDaily.date === todayStr && mergedProfile.rpgDaily.total === 9 && mergedProfile.rpgDaily.universal === 2 && mergedProfile.rpgDaily.gold === 450 && mergedProfile.rpgDaily.expPacks === 6 && mergedProfile.rpgDaily.mutuClaimed === true, 'client mergeProgressProfiles keeps max rpgDaily shards/gold/expPacks and mutuClaimed=true on same HK date');

// 3.4b v4.5.1 主角農莊 <-> 小小休憩區雙向返回路由 & 神秘木土老師每日僅領 1 次獎勵
mainSandbox.switchView('desert');
assert(mainFrameObj.src === 'rpg/index.html?v=4.5.1' && mainFrameObj.getAttribute('data-loaded') === '1', 'switchView desert loads rpg/index.html?v=4.5.1');

dispatchMainMessage({ type: 'mmg_rpg_open_ranch', rpgState: { lv: 1, gold: 30, wpnLv: 0, armLv: 0, potHp: 1, potMp: 0, gender: 'm', uAt: 4000 } });
assert(mainRanchFrameObj.src === 'ranch/index.html?v=4.1' && mainFrameObj.src === 'about:blank', 'mmg_rpg_open_ranch switches to ranch view and unloads desert iframe');

dispatchMainMessage({ type: 'ranch:close' }, mainRanchFrameObj.contentWindow);
assert(mainFrameObj.src === 'rpg/index.html?v=4.5.1' && mainFrameObj.getAttribute('data-loaded') === '1' && mainRanchFrameObj.src === 'about:blank', 'ranch:close after farm portal returns seamlessly back to desert');

// 從主站大廳直接進入小小休憩區再關閉，仍應回到主站大廳 (home) 而非沙漠
mainSandbox.switchView('ranch');
assert(mainRanchFrameObj.src === 'ranch/index.html?v=4.1', 'direct switchView(ranch) loads ranch/index.html?v=4.1');
dispatchMainMessage({ type: 'ranch:close' }, mainRanchFrameObj.contentWindow);
assert(mainRanchFrameObj.src === 'about:blank' && mainFrameObj.src === 'about:blank', 'ranch:close after direct switchView(ranch) returns home cleanly (not desert)');

// 木土老師每日領獎 1 次（+100金 +3經驗包 +1萬用碎片 + 1筆教師報表），同日重複領取拒絕
const mutuGoldBefore = getMainCurrentUser().gold;
const mutuPacksBefore = getMainCurrentUser().expPacks;
const mutuUnivBefore = getMainCurrentUser().ssrShards.universal;
const mutuReportsBefore = teacherReports.length;

dispatchMainMessage({ type: 'mmg_rpg_mutu_claim', rpgState: { lv: 1, gold: mutuGoldBefore, gender: 'f', uAt: 5000 } });
const mutuAck1 = parentRecvFromMain.pop();
assert(
  mutuAck1 && mutuAck1.type === 'mmg_rpg_mutu_ack' && mutuAck1.claimed === true && mutuAck1.alreadyClaimed === false &&
  getMainCurrentUser().gold === mutuGoldBefore + 100 &&
  getMainCurrentUser().expPacks === mutuPacksBefore + 3 &&
  getMainCurrentUser().ssrShards.universal === mutuUnivBefore + 1 &&
  getMainCurrentUser().rpgDaily.mutuClaimed === true &&
  teacherReports.length === mutuReportsBefore + 1,
  'first daily mmg_rpg_mutu_claim grants +100 gold, +3 expPacks, +1 universal shard & logs teacher sheet'
);

dispatchMainMessage({ type: 'mmg_rpg_mutu_claim' });
const mutuAck2 = parentRecvFromMain.pop();
assert(
  mutuAck2 && mutuAck2.type === 'mmg_rpg_mutu_ack' && mutuAck2.claimed === false && mutuAck2.alreadyClaimed === true &&
  getMainCurrentUser().gold === mutuGoldBefore + 100 &&
  getMainCurrentUser().expPacks === mutuPacksBefore + 3 &&
  getMainCurrentUser().ssrShards.universal === mutuUnivBefore + 1 &&
  teacherReports.length === mutuReportsBefore + 1,
  'duplicate same-day mmg_rpg_mutu_claim is rejected with zero extra rewards or teacher logs'
);

// 3.5 熾炎碎片結算、rpgState 持久同步/還原、每日任務 & 錯題本聯動
setMainCurrentUser({
  nickname: '測試火系勇者',
  className: '6A',
  classNo: 5,
  isAdmin: false,
  ssrShards: { fire: 0, water: 0, grass: 0, rock: 0, holy: 0, fight: 0, psy: 0, universal: 0 },
  dailyMissions: { date: todayStr, progress: { login: 1, training: 0, correct: 0, tower: 0, ranked: 0, temple: 0 }, claimed: {}, paid: {} }
});

dispatchMainMessage({
  type: 'mmg_rpg_bank_loot',
  shards: { fire: 3 },
  monstersDefeated: 2,
  mimicsDefeated: 1,
  rpgState: { lv: 4, exp: 50, gold: 420, hp: 165, mp: 55, potHp: 3, potMp: 2, wpnLv: 2, armLv: 1, uAt: 5000 }
});
const fireAck = parentRecvFromMain.pop();
const fireUser = getMainCurrentUser();
assert(fireUser.ssrShards.fire === 3 && fireAck.rpgShards.fire === 3, 'fire shard bank credits ssrShards.fire and syncs rpgShards.fire');
assert(fireUser.rpgState && fireUser.rpgState.lv === 4 && fireUser.rpgState.wpnLv === 2 && fireUser.rpgState.gold === 420, 'bank persists sanitized rpgState onto currentUser');

dispatchMainMessage({
  type: 'mmg_rpg_sync_state',
  rpgState: { lv: 6, exp: 90, gold: 610, hp: 190, mp: 70, potHp: 5, potMp: 4, wpnLv: 3, armLv: 2, gender: 'girl', teamHp: { fire_base: 0, water_base: 55 }, pendingBag: { gold: 999 }, uAt: 9000 }
});
const syncedUser = getMainCurrentUser();
assert(syncedUser.rpgState.lv === 6 && syncedUser.rpgState.wpnLv === 3 && syncedUser.rpgState.gender === 'girl' && syncedUser.rpgState.teamHp && syncedUser.rpgState.teamHp.fire_base === 0 && syncedUser.rpgState.teamHp.water_base === 55 && syncedUser.rpgState.pendingBag === undefined, 'mmg_rpg_sync_state persists hero state, gender & teamHp and strips unbanked pendingBag');

dispatchMainMessage({ type: 'mmg_rpg_ready' });
const reloadInit = parentRecvFromMain.pop();
assert(reloadInit && reloadInit.rpgState && reloadInit.rpgState.lv === 6 && reloadInit.rpgState.gold === 610 && reloadInit.rpgState.gender === 'girl' && reloadInit.rpgState.teamHp && reloadInit.rpgState.teamHp.water_base === 55 && reloadInit.rpgShards.fire === 3, 'mmg_rpg_ready sends persisted rpgState, gender, teamHp & fire shard back to iframe');

const mergedRpgProf = mainSandbox.mergeProgressProfiles(
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 100, rpgState: { lv: 5, exp: 40, gold: 300, hp: 150, mp: 50, potHp: 1, potMp: 1, wpnLv: 2, armLv: 1, gender: 'boy', teamHp: { fire_base: 90 }, uAt: 1000 } },
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 200, rpgState: { lv: 4, exp: 10, gold: 480, hp: 140, mp: 45, potHp: 4, potMp: 2, wpnLv: 1, armLv: 3, gender: 'girl', teamHp: { fire_base: 0, water_base: 38 }, uAt: 2000 } }
);
assert(mergedRpgProf.rpgState.lv === 5 && mergedRpgProf.rpgState.wpnLv === 2 && mergedRpgProf.rpgState.armLv === 3 && mergedRpgProf.rpgState.gold === 480 && mergedRpgProf.rpgState.potHp === 4 && mergedRpgProf.rpgState.gender === 'girl' && mergedRpgProf.rpgState.teamHp && mergedRpgProf.rpgState.teamHp.fire_base === 0 && mergedRpgProf.rpgState.teamHp.water_base === 38, 'mergeProgressProfiles keeps non-regressing lv/gear & latest uAt wallet/potions/gender/teamHp');
assert(mainSandbox.profilesProgressDiffer(
  { gold: 100, expPacks: 0, ownedMonsters: [], rpgState: { lv: 4, gold: 100, wpnLv: 1, gender: 'boy', uAt: 1000 } },
  { gold: 100, expPacks: 0, ownedMonsters: [], rpgState: { lv: 4, gold: 100, wpnLv: 1, gender: 'girl', uAt: 2000 } }
), 'profilesProgressDiffer detects rpgState.gender change');
assert(Boolean(mainSandbox.profileForCloud(syncedUser).rpgState), 'profileForCloud serializes rpgState');

// 學習回饋：答對推進每日答題任務、答錯收入 WrongNote 錯題本
const prevCorrect = (getMainCurrentUser().dailyMissions.progress.correct || 0);
dispatchMainMessage({ type: 'mmg_rpg_quiz_result', correct: true, grade: 6, topic: '分數混合' });
assert(getMainCurrentUser().dailyMissions.progress.correct === prevCorrect + 1, 'mmg_rpg_quiz_result(correct: true) increments dailyMissions.progress.correct');

dispatchMainMessage({
  type: 'mmg_rpg_quiz_result',
  correct: false,
  grade: 6,
  prompt: '測試火怪分數題：1/2 + 1/3 = ?',
  userAnswer: '2/5',
  correctAnswer: '5/6',
  options: ['5/6', '2/5', '1/6', '2/3'],
  steps: ['通分分母 6', '3/6 + 2/6 = 5/6'],
  source: '黃金荒漠 RPG（熾炎火山）'
});
const notesAfterWrong = mainSandbox.window.WrongNote.loadNotebook('測試火系勇者');
assert(notesAfterWrong.length >= 1 && notesAfterWrong[0].prompt.includes('1/2 + 1/3') && notesAfterWrong[0].steps[0] === '通分分母 6', 'mmg_rpg_quiz_result(correct: false) records entry & steps into WrongNote');

// 課室 Demo 模式嚴格隔離：不修改 currentUser、錯題本、每日任務或老師報表，僅回傳 demo ack
vm.runInContext('isClassroomDemoMode = true;', mainSandbox);
try {
  const demoUser = getMainCurrentUser();
  demoUser.gold = 250;
  demoUser.expPacks = 4;
  const demoShardBefore = demoUser.ssrShards.rock || 0;
  const demoCorrectBefore = demoUser.dailyMissions.progress.correct || 0;
  const demoNotesBefore = mainSandbox.window.WrongNote.loadNotebook('測試火系勇者').length;
  const demoReportsBefore = teacherReports.length;

  dispatchMainMessage({ type: 'mmg_rpg_quiz_result', correct: true, grade: 6, topic: 'Demo分數' });
  dispatchMainMessage({ type: 'mmg_rpg_quiz_result', correct: false, grade: 6, prompt: 'Demo錯題', userAnswer: '1', correctAnswer: '2', options: ['1', '2'], steps: ['x'] });
  dispatchMainMessage({ type: 'mmg_rpg_bank_loot', shards: { rock: 3 }, gold: 200, expPacks: 4, rpgState: { lv: 9, gold: 999 } });
  const demoBankAck = parentRecvFromMain.pop();
  dispatchMainMessage({ type: 'mmg_rpg_spend_gold', cost: 80, itemId: 'wpn' });
  const demoGoldAck = parentRecvFromMain.pop();
  dispatchMainMessage({ type: 'mmg_rpg_mutu_claim' });
  const demoMutuAck = parentRecvFromMain.pop();

  assert(
    demoUser.gold === 250 &&
    demoUser.expPacks === 4 &&
    (demoUser.ssrShards.rock || 0) === demoShardBefore &&
    (demoUser.dailyMissions.progress.correct || 0) === demoCorrectBefore &&
    mainSandbox.window.WrongNote.loadNotebook('測試火系勇者').length === demoNotesBefore &&
    teacherReports.length === demoReportsBefore &&
    demoBankAck && demoBankAck.demo === true &&
    demoGoldAck && demoGoldAck.ok === false && demoGoldAck.gold === 250 &&
    demoMutuAck && demoMutuAck.demo === true,
    'isClassroomDemoMode blocks WrongNote, dailyMissions, user balances & teacher sheet mutations and returns demo acks'
  );
} finally {
  vm.runInContext('isClassroomDemoMode = false;', mainSandbox);
}

// =========================================================================
// 4. Apps Script 雲端合併 rpgDaily & rpgState 測試
// =========================================================================
const gsCtx = {
  console, Date, Math, JSON, Number, String, Boolean, Object, Array, isFinite, RegExp
};
vm.createContext(gsCtx);
vm.runInContext(gsCode, gsCtx, { filename: 'sheets-bridge-Code.gs' });

const day1 = new Date('2026-12-09T10:00:00Z'); // 18:00 HKT Dec 9
const day2 = new Date('2026-12-10T10:00:00Z'); // 18:00 HKT Dec 10
const sameDayMerge = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 100, expPacks: 0, rpgDaily: { date: '2026-12-09', total: 6, universal: 2, gold: 500, expPacks: 7, mutuClaimed: false } },
  { gold: 100, expPacks: 0, rpgDaily: { date: '2026-12-09', total: 9, universal: 5, gold: 999, expPacks: 99, mutuClaimed: true } },
  day1,
  'user_rpg1'
);
assert(
  sameDayMerge.profile.rpgDaily.date === '2026-12-09' &&
  sameDayMerge.profile.rpgDaily.total === 9 &&
  sameDayMerge.profile.rpgDaily.universal === 2 &&
  sameDayMerge.profile.rpgDaily.gold === 600 &&
  sameDayMerge.profile.rpgDaily.expPacks === 10 &&
  sameDayMerge.profile.rpgDaily.mutuClaimed === true,
  'server reconciles rpgDaily same-day max, clamps universal <= 2, gold <= 600, expPacks <= 10 & preserves mutuClaimed=true'
);

const nextDayMerge = gsCtx.reconcileSavedProfileDetailed_(
  sameDayMerge.profile,
  { gold: 100, expPacks: 0, rpgDaily: { date: '2026-12-09', total: 10, universal: 2, gold: 600, expPacks: 10, mutuClaimed: true } },
  day2,
  'user_rpg1'
);
assert(
  nextDayMerge.profile.rpgDaily.date === '2026-12-10' &&
  nextDayMerge.profile.rpgDaily.total === 0 &&
  nextDayMerge.profile.rpgDaily.universal === 0 &&
  nextDayMerge.profile.rpgDaily.gold === 0 &&
  nextDayMerge.profile.rpgDaily.expPacks === 0 &&
  nextDayMerge.profile.rpgDaily.mutuClaimed === false,
  'server resets rpgDaily shards, gold, expPacks and mutuClaimed on new HK date'
);

// 4.2 雲端合併 rpgState 限幅、teamHp 保留與防倒退測試
const rpgStateMerge = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 100, expPacks: 0, rpgState: { lv: 6, exp: 40, gold: 300, hp: 180, mp: 60, potHp: 2, potMp: 1, wpnLv: 3, armLv: 1, gender: 'boy', teamHp: { fire_base: 80, water_base: 60 }, uAt: 1000 } },
  { gold: 100, expPacks: 0, rpgState: { lv: 4, exp: 10, gold: 999999, hp: 200, mp: 80, potHp: 99, potMp: 2, wpnLv: 99, armLv: 2, gender: 'girl', teamHp: { fire_base: 0, water_base: 42, hack: 99999 }, uAt: 2000 } },
  day1,
  'user_rpg1'
);
assert(
  rpgStateMerge.profile.rpgState.lv === 6 &&
  rpgStateMerge.profile.rpgState.wpnLv === 4 &&
  rpgStateMerge.profile.rpgState.armLv === 2 &&
  rpgStateMerge.profile.rpgState.potHp === 5 &&
  rpgStateMerge.profile.rpgState.gender === 'girl' &&
  rpgStateMerge.profile.rpgState.teamHp &&
  rpgStateMerge.profile.rpgState.teamHp.fire_base === 0 &&
  rpgStateMerge.profile.rpgState.teamHp.water_base === 42 &&
  rpgStateMerge.profile.rpgState.teamHp.hack < 99999 &&
  rpgStateMerge.profile.rpgState.gold === 300 + gsCtx.MAX_SAVE_GOLD_DELTA_,
  'server reconciles rpgState without level regression, preserves latest gender & teamHp, clamps potHp <= 5, gear <= 4, gold delta <= 5000'
);

if (failed > 0) {
  console.error('desert-rpg-test failed:', failed);
  process.exit(1);
}
console.log('ALL desert-rpg-test assertions passed!');
