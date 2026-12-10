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
          save() {}, restore() {}, setTransform() {}, clearRect() {},
          translate() {}, rotate() {}, scale() {},
          beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
          quadraticCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
          fillRect() {},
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
const srcPos = switchDesertSlice.indexOf("desertFrame.src = 'rpg/index.html'");
assert(onloadPos !== -1 && srcPos !== -1 && onloadPos < srcPos, 'switchView desert sets onload before src');

// 1.5 輕量化 WebP 資源與「怪物維持 Emoji」檢查
const expectedMaps = ['world', 'glacier', 'castle', 'universe', 'lightning', 'forest', 'underwater', 'dock', 'cave', 'volcano'];
const expectedSprites = [
  'hero_front_idle', 'hero_front_walk1',
  'hero_left_idle', 'hero_left_walk1', 'hero_left_walk2',
  'hero_right_idle', 'hero_right_walk1', 'hero_right_walk2',
  'hero_back_idle', 'hero_back_walk1', 'hero_back_walk2',
  'portal', 'chest'
];
expectedMaps.forEach((m) => {
  assert(fs.existsSync(path.join(root, 'rpg/fixed_assets/maps', m + '.webp')), `map WebP exists: ${m}.webp`);
});
expectedSprites.forEach((s) => {
  assert(fs.existsSync(path.join(root, 'rpg/fixed_assets/sprites', s + '.webp')), `sprite WebP exists: ${s}.webp`);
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
const legacyRaster = assetFiles.filter((f) => /\.(png|jpe?g)$/i.test(f));
assert(legacyRaster.length === 0, 'zero legacy .jpg/.png files remain under rpg/fixed_assets/');
const rpgTotalBytes = walkDirFiles(path.join(root, 'rpg')).reduce((s, f) => s + fs.statSync(f).size, 0);
assert(rpgTotalBytes > 100000 && rpgTotalBytes < 3 * 1024 * 1024, `total rpg/ size under 3.0 MB (${(rpgTotalBytes / 1024 / 1024).toFixed(2)} MB)`);
assert(!assetFiles.some((f) => /monster/i.test(path.basename(f))), 'zero monster image files exist under rpg/fixed_assets/ (monsters stay Emoji)');
assert(rpgHtml.includes('eCtx.fillText(currentEnemy.icon') && rpgHtml.includes('ctx.fillText(m.icon'), 'drawBattleSprites & drawSceneMonster keep Emoji rendering');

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

// 2.1 全 10 場景（大地圖 + 9 秘境含熾炎火山）、傳送門、寶箱 c1–c9、怪獸、安全水晶與商店合法性
assert(Object.keys(dbg.SCENES).length === 10 && Boolean(dbg.SCENES.VOLCANO), 'SCENES has 10 scenes including VOLCANO');
assert(dbg.isInsideWalkableRoads(1728, 1170, dbg.SCENES.WORLD), 'WORLD start is walkable');
assert(dbg.isInsideWalkableRoads(dbg.SAFE_CRYSTAL.x, dbg.SAFE_CRYSTAL.y, dbg.SCENES.CASTLE), 'SAFE_CRYSTAL is on walkable CASTLE road');
assert(dbg.isInCastleSafeZone(dbg.SAFE_CRYSTAL.x, dbg.SAFE_CRYSTAL.y, dbg.SCENES.CASTLE), 'SAFE_CRYSTAL is inside Castle safe zone');
assert(dbg.isInsideWalkableRoads(dbg.SUPPLY_SHOP.x, dbg.SUPPLY_SHOP.y, dbg.SCENES.CASTLE), 'SUPPLY_SHOP is on walkable CASTLE road');
assert(dbg.isInCastleSafeZone(dbg.SUPPLY_SHOP.x, dbg.SUPPLY_SHOP.y, dbg.SCENES.CASTLE), 'SUPPLY_SHOP is inside Castle safe zone');
const volcanoMonsters = dbg.allMonsters.filter((m) => m.sceneKey === 'VOLCANO');
assert(volcanoMonsters.length === 2 && volcanoMonsters.every((m) => m.icon && !m.img), 'VOLCANO has 2 Emoji monsters');
assert(dbg.chests.some((c) => c.id === 'c9' && c.sceneKey === 'VOLCANO' && c.shardType === 'fire'), 'VOLCANO chest c9 drops fire shard');

Object.entries(dbg.SCENES).forEach(([key, sc]) => {
  sc.portals.forEach((p) => {
    assert(dbg.isInsideWalkableRoads(p.x, p.y, sc), `${key} portal (${p.x},${p.y}) walkable`);
    assert(dbg.isInsideWalkableRoads(p.destX, p.destY, dbg.SCENES[p.target]), `${key}->${p.target} dest walkable`);
  });
});
dbg.chests.forEach((c) => {
  assert(dbg.isInsideWalkableRoads(c.x, c.y, dbg.SCENES[c.sceneKey]), `chest ${c.id} in ${c.sceneKey} walkable`);
});
dbg.allMonsters.forEach((m) => {
  assert(dbg.isInsideWalkableRoads(m.x, m.y, dbg.SCENES[m.sceneKey]), `monster ${m.name} in ${m.sceneKey} walkable`);
  assert(m.maxHp >= 60, `monster ${m.name} maxHp >= 60`);
  if (m.sceneKey === 'CASTLE') {
    const dist = Math.hypot(m.x - dbg.SAFE_CRYSTAL.x, m.y - dbg.SAFE_CRYSTAL.y);
    assert(dist > 180, `CASTLE monster ${m.name} spawns > 180px from Safe Crystal (${dist.toFixed(1)})`);
    assert(!dbg.isInCastleSafeZone(m.x, m.y, dbg.SCENES.CASTLE), `CASTLE monster ${m.name} spawns outside safe zone`);
  }
});

// 2.2 180px 追擊、移速 190 < 270、冷卻/安全區免疫、單趟不自動重生
dbg.switchScene('GLACIER', 683, 650, 'enter glacier');
dbg.player.portalCooldown = 0;
dbg.player.battleCooldown = 0;
const glacierSlime = dbg.allMonsters.find((m) => m.sceneKey === 'GLACIER' && m.name.includes('史萊姆'));
assert(glacierSlime.detectRadius === 180 && glacierSlime.chaseSpeed === 190 && glacierSlime.chaseSpeed < dbg.player.speed, 'monster chase config is 180px & 190 < 270');

// 遠離 180px 不追擊
dbg.player.x = 683;
dbg.player.y = 650;
dbg.stepMonsters(0.1);
assert(glacierSlime.isChasing === false, 'monster does not chase outside 180px');

// 走入 150px 內觸發追擊
dbg.player.x = glacierSlime.x + 120;
dbg.player.y = glacierSlime.y;
const beforeChaseX = glacierSlime.x;
dbg.stepMonsters(0.2);
assert(glacierSlime.isChasing === true && glacierSlime.x > beforeChaseX, 'monster activates aggro chase within 180px');

// 冷卻保護期間解除追擊
dbg.player.battleCooldown = 1.5;
dbg.stepMonsters(0.1);
assert(glacierSlime.isChasing === false, 'monster stops chasing during battleCooldown');
dbg.player.battleCooldown = 0;

// 擊敗後 60 秒內不自動重生，直到呼叫 resetExpeditionWorld
glacierSlime.die();
for (let s = 0; s < 60; s++) dbg.stepMonsters(1.0);
assert(glacierSlime.isDead === true, 'dead monster does NOT auto-respawn within the same run');
dbg.resetExpeditionWorld();
assert(glacierSlime.isDead === false && glacierSlime.hp === glacierSlime.maxHp, 'resetExpeditionWorld respawns defeated monster');

// 2.3 寶箱正常獎勵入背包 + 升級判定 + 30% 寶箱怪伏擊
const startBankedIce = dbg.player.shards.ice;
const startBankedGold = dbg.player.gold;
const c1 = dbg.chests.find((c) => c.id === 'c1');
dbg.nextChestForceMimic = false;
const chestRes = dbg.openChest(c1);
assert(chestRes && chestRes.mimic === false && c1.opened === true, 'normal chest opens cleanly');
assert(dbg.pendingBag.shards.ice === 1 && dbg.pendingBag.gold === 100, 'chest loot enters pendingBag only');
assert(dbg.player.shards.ice === startBankedIce && dbg.player.gold === startBankedGold, 'banked shards & gold remain unchanged before Crystal banking');

const preLv = dbg.player.level;
dbg.grantPlayerExp(preLv * 60);
assert(dbg.player.level === preLv + 1, 'chest/grantPlayerExp properly triggers level-up');

const c5 = dbg.chests.find((c) => c.id === 'c5');
dbg.switchScene('FOREST', 1095, 210, 'enter forest');
dbg.nextChestForceMimic = true;
const mimicRes = dbg.openChest(c5);
assert(mimicRes && mimicRes.mimic === true && mimicRes.enemy.isMimic === true && mimicRes.enemy.shardAmount === 2, 'chest Mimic ambush spawns isMimic with x2 shards');
assert(dbg.getBattleState().inBattle === true, 'Mimic ambush immediately starts battle');

// 2.4 防一刀秒殺上限（<= 50% / <= 40%）
dbg.player.atk = 300;
const normDmg = dbg.computePlayerAttackDamage({ maxHp: 60, defStat: 0, isMimic: false });
const mimicDmg = dbg.computePlayerAttackDamage({ maxHp: 120, defStat: 0, isMimic: true });
assert(normDmg.damage <= 30 && normDmg.capped === true, 'normal monster single-hit damage capped at <= 50% maxHp (30/60)');
assert(mimicDmg.damage <= 48 && mimicDmg.capped === true, 'Mimic/elite single-hit damage capped at <= 40% maxHp (48/120)');

// 2.5 逃跑扣除 50% 未存碎片與金幣（保留已存）
dbg.pendingBag.shards.ice = 3;
dbg.pendingBag.shards.light = 1; // total 4
dbg.pendingBag.gold = 200;
dbg.nextRunForceSuccess = true;
getRpgEl('act-run').dispatch('click');
assert(dbg.pendingBag.shards.ice + dbg.pendingBag.shards.light === 2, 'escape drops ceil(50%) unbanked shards (4 -> 2)');
assert(dbg.pendingBag.gold === 100, 'escape drops ceil(50%) unbanked gold (200 -> 100)');
assert(dbg.player.shards.ice === startBankedIce && dbg.player.gold === startBankedGold, 'escape never deducts already banked shards/gold');
// 推進計時器完成 endBattle(2.5)
while (rpgTimers.length > 0) {
  const t = rpgTimers.shift();
  t.fn();
}
assert(dbg.getBattleState().inBattle === false && dbg.player.battleCooldown === 2.5, 'escape finishes battle with 2.5s cooldown');

// 2.5b 城堡安全區免疫追擊與阻擋
dbg.switchScene('CASTLE', 627, 360, 'enter castle safe carpet');
dbg.player.portalCooldown = 0;
dbg.player.battleCooldown = 0;
for (let k = 0; k < 15; k++) dbg.stepMonsters(0.2);
const castleMonsters = dbg.allMonsters.filter((m) => m.sceneKey === 'CASTLE');
assert(castleMonsters.every((m) => !m.isChasing && !dbg.isInCastleSafeZone(m.x, m.y, dbg.SCENES.CASTLE)), 'Castle monsters never chase inside safe zone or enter safe carpet');

// 2.5c 戰敗清零 100% 未存戰利品並回城堡滿血
dbg.pendingBag.shards.rock = 3;
dbg.pendingBag.gold = 250;
dbg.player.hp = 1;
dbg.player.def = 0;
dbg.player.battleCooldown = 0;
const defeatMob = {
  sceneKey: 'CAVE', name: '岩洞試煉怪', desc: 'test', shardType: 'rock', shardLabel: '🪨',
  x: 260, y: 290, maxHp: 100, hp: 100, atk: 40, defStat: 0, exp: 10, gold: 10, isDead: false, isMimic: false
};
dbg.triggerBattle(defeatMob);
dbg.player.hp = 1;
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
assert(Boolean(wrongBtn), 'found wrong answer choice button to simulate defeat');
wrongBtn.onclick();
// Drain battle timers (1200ms enemyTurn -> 1000ms strike -> 1600ms revive)
let guardTimers = 0;
while (rpgTimers.length > 0 && guardTimers < 20) {
  guardTimers++;
  const t = rpgTimers.shift();
  t.fn();
}
assert(dbg.pendingBag.shards.rock === 0 && dbg.pendingBag.gold === 0, 'defeat clears 100% of unbanked pendingBag shards and gold');
assert(dbg.player.shards.ice === startBankedIce && dbg.player.gold === startBankedGold, 'defeat preserves already banked shards and gold');
assert(dbg.getCurrentScene() === 'CASTLE' && dbg.player.hp === dbg.player.maxHp, 'defeat returns player to CASTLE with full HP');

// 2.6 聖光水晶結算與共用池同步
Object.keys(dbg.pendingBag.shards).forEach((k) => { dbg.pendingBag.shards[k] = 0; });
dbg.pendingBag.gold = 0;
dbg.player.shards.ice = 0;
dbg.player.shards.water = 0;
dbg.player.shards.lightning = 0;
dbg.dailyQuota.usedTotal = 8;
dbg.dailyQuota.usedUniversal = 1;
dbg.pendingBag.shards.ice = 2;
dbg.pendingBag.shards.lightning = 2;
dbg.pendingBag.gold = 150;
rpgPosted.length = 0;
const bankRes = dbg.bankExpeditionLoot();
assert(bankRes.grantedTotal === 2 && bankRes.cappedTotal === 2, 'Crystal banking respects remaining daily total cap (2 left out of 4)');
assert(dbg.player.shards.ice === 2 && dbg.player.shards.water === 2, 'Crystal banking syncs shared ice & water shard counters');
assert(dbg.player.gold === startBankedGold + 150, 'Crystal banking deposits pending gold into permanent gold');
assert(dbg.pendingBag.gold === 0 && dbg.pendingBag.shards.ice === 0 && dbg.pendingBag.shards.lightning === 0, 'Crystal banking clears pendingBag');
assert(c1.opened === false && c5.opened === false, 'Crystal banking resets all expedition chests');
assert(rpgPosted.some((m) => m && m.type === 'mmg_rpg_bank_loot'), 'Crystal banking posts mmg_rpg_bank_loot to parent');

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

// 2.8 Hero 背面精靈、城堡商店（僅限已存金幣 + 上限 + 戰鬥藥水 + 滿級不秒殺）、解題步驟與 RPG 存檔還原
dbg.images.pBackIdle.loaded = true;
dbg.images.pBack1.loaded = true;
dbg.images.pBack2.loaded = true;
const gameCanvasCtx = getRpgEl('gameCanvas').getContext('2d');
gameCanvasCtx.drawnImages.length = 0;
dbg.player.facing = 'up';
dbg.player.isMoving = false;
dbg.drawPlayerSprite(100, 100);
dbg.player.isMoving = true;
dbg.player.animFrame = 0;
dbg.drawPlayerSprite(100, 100);
dbg.player.animFrame = 2;
dbg.drawPlayerSprite(100, 100);
assert(
  gameCanvasCtx.drawnImages[0] === dbg.images.pBackIdle.img &&
  gameCanvasCtx.drawnImages[1] === dbg.images.pBack1.img &&
  gameCanvasCtx.drawnImages[2] === dbg.images.pBack2.img,
  'facing=up draws hero_back_idle, walk1, walk2 sprites'
);

// 商店：未存 pendingBag.gold 不可購買；已存金幣購買與上限 (5瓶 / 4級) 正確
dbg.player.gold = 20;
dbg.pendingBag.gold = 999;
dbg.player.potHp = 0;
dbg.player.potMp = 0;
dbg.player.wpnLv = 0;
dbg.player.armLv = 0;
dbg.recalcDerivedStats({ fullHeal: true });
assert(!dbg.buySupplyItem('potHp').ok, 'SUPPLY_SHOP rejects purchase when only pendingBag.gold has funds');

dbg.player.gold = 2500;
for (let i = 0; i < 5; i++) assert(dbg.buySupplyItem('potHp').ok, `buySupplyItem potHp #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('potHp').ok && dbg.player.potHp === 5, 'potHp caps cleanly at 5');
for (let i = 0; i < 5; i++) assert(dbg.buySupplyItem('potMp').ok, `buySupplyItem potMp #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('potMp').ok && dbg.player.potMp === 5, 'potMp caps cleanly at 5');
for (let i = 0; i < 4; i++) assert(dbg.buySupplyItem('wpn').ok, `buySupplyItem wpn #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('wpn').ok && dbg.player.wpnLv === 4, 'wpnLv caps cleanly at 4');
for (let i = 0; i < 4; i++) assert(dbg.buySupplyItem('arm').ok, `buySupplyItem arm #${i + 1} succeeds`);
assert(!dbg.buySupplyItem('arm').ok && dbg.player.armLv === 4, 'armLv caps cleanly at 4');

// 滿級武器 + 高等級仍受 50% / 40% 防秒殺上限保護
dbg.player.level = 10;
dbg.recalcDerivedStats({ fullHeal: true });
assert(dbg.computePlayerAttackDamage({ maxHp: 60, defStat: 0, isMimic: false }).damage <= 30, 'wpnLv=4 + lv=10 damage on 60HP mob still capped <= 30 (50%)');
assert(dbg.computePlayerAttackDamage({ maxHp: 125, defStat: 0, isMimic: false }).damage <= 50, 'wpnLv=4 + lv=10 damage on 125HP boss still capped <= 50 (40%)');

// 戰鬥紅/藍藥水與答錯步驟/答對回報
dbg.switchScene('VOLCANO', 683, 615, 'enter volcano');
dbg.player.battleCooldown = 0;
const fireBoss = dbg.allMonsters.find((m) => m.sceneKey === 'VOLCANO' && m.maxHp >= 120);
fireBoss.respawn();
dbg.player.hp = Math.max(10, dbg.player.maxHp - 80);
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

// 存檔狀態還原不得恢復未存背包
dbg.pendingBag.gold = 777;
dbg.pendingBag.shards.fire = 3;
assert(dbg.applySavedRpgState({ lv: 4, exp: 30, gold: 450, hp: 165, mp: 55, potHp: 2, potMp: 1, wpnLv: 2, armLv: 1 }), 'applySavedRpgState restores saved hero fields');
assert(dbg.player.level === 4 && dbg.player.gold === 450 && dbg.player.wpnLv === 2 && dbg.player.armLv === 1 && dbg.player.hp === 165, 'restored hero fields & max stats match saved values');
assert(dbg.buildCompactRpgState().pendingBag === undefined && dbg.pendingBag.gold === 777, 'compact rpgState excludes pendingBag & applySavedRpgState leaves pendingBag untouched');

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

// 3.3 每日上限 10 片 / 萬用 2 片 + 來源驗證 + 單筆彙整老師紀錄
setMainCurrentUser({
  nickname: '測試生',
  className: '6B',
  classNo: 12,
  isAdmin: false,
  ssrShards: { fire: 0, water: 0, grass: 0, rock: 0, holy: 0, fight: 0, psy: 0, universal: 0 }
});

function dispatchMainMessage(data, source) {
  mainWinListeners.forEach((fn) => fn({ data, source: source || mainFrameObj.contentWindow }));
}

dispatchMainMessage({ type: 'mmg_rpg_ready' });
const initMsg = parentRecvFromMain.pop();
assert(initMsg && initMsg.type === 'mmg_rpg_init_shards' && initMsg.grade === 6 && initMsg.dailyQuota.maxTotal === 10 && initMsg.dailyQuota.maxUniversal === 2, 'mmg_rpg_ready triggers init with grade=6 and dailyQuota 10/2');
assert(Array.isArray(initMsg.questionPool) && initMsg.questionPool.length > 0, 'init includes G6 questionPool');

// 偽造來源視窗不可寫入碎片
dispatchMainMessage({ type: 'mmg_rpg_bank_loot', shards: { rock: 5 } }, { spoofed: true });
assert(getMainCurrentUser().ssrShards.rock === 0, 'spoofed ev.source is rejected by main message listener');

// 嘗試結算 3 片雷電萬用碎片 -> 只能入帳 2 片
dispatchMainMessage({
  type: 'mmg_rpg_bank_loot',
  shards: { lightning: 3 },
  monstersDefeated: 3,
  mimicsDefeated: 0
});
const ack1 = parentRecvFromMain.pop();
assert(getMainCurrentUser().ssrShards.universal === 2, 'universal shards capped at 2/day');
assert(ack1 && ack1.type === 'mmg_rpg_bank_ack' && ack1.grantedTotal === 2 && ack1.cappedTotal === 1, 'bank ack reports granted=2, capped=1');
assert(teacherReports.length === 1 && teacherReports[0].mode === '黃金荒漠RPG' && teacherReports[0].grade === 'G6', 'single consolidated teacher sheet log created on bank');

// 再嘗試結算 9 片水系碎片 -> 總量剩 8 片空間，只能入帳 8 片（2+8=10）
dispatchMainMessage({
  type: 'mmg_rpg_bank_loot',
  shards: { water: 9 },
  monstersDefeated: 5,
  mimicsDefeated: 2
});
const ack2 = parentRecvFromMain.pop();
assert(getMainCurrentUser().ssrShards.water === 8 && getMainCurrentUser().rpgDaily.total === 10, 'total daily shards capped at 10 (2 univ + 8 water)');
assert(ack2 && ack2.grantedTotal === 8 && ack2.cappedTotal === 1, 'second bank ack reports granted=8, capped=1');
assert(teacherReports.length === 2, 'second bank writes 1 consolidated teacher report (not per-monster spam)');

// 嘗試舊訊息 mmg_rpg_shard_gain -> 亦受每日 10 片上限攔截
dispatchMainMessage({ type: 'mmg_rpg_shard_gain', shardType: 'rock', amount: 2, monsterName: '岩洞石怪' });
assert(getMainCurrentUser().ssrShards.rock === 0, 'legacy mmg_rpg_shard_gain cannot bypass 10/day cap');

// 3.4 mergeProgressProfiles 合併 rpgDaily（同日取 max 並限幅 10/2）
const todayStr = mainSandbox.getRpgTodayKey();
const mergedProfile = mainSandbox.mergeProgressProfiles(
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 200, rpgDaily: { date: todayStr, total: 7, universal: 1 } },
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 100, rpgDaily: { date: todayStr, total: 9, universal: 2 } }
);
assert(mergedProfile.rpgDaily && mergedProfile.rpgDaily.date === todayStr && mergedProfile.rpgDaily.total === 9 && mergedProfile.rpgDaily.universal === 2, 'client mergeProgressProfiles keeps max rpgDaily on same HK date');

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
  rpgState: { lv: 6, exp: 90, gold: 610, hp: 190, mp: 70, potHp: 5, potMp: 4, wpnLv: 3, armLv: 2, pendingBag: { gold: 999 }, uAt: 9000 }
});
const syncedUser = getMainCurrentUser();
assert(syncedUser.rpgState.lv === 6 && syncedUser.rpgState.wpnLv === 3 && syncedUser.rpgState.pendingBag === undefined, 'mmg_rpg_sync_state persists hero state and strips unbanked pendingBag');

dispatchMainMessage({ type: 'mmg_rpg_ready' });
const reloadInit = parentRecvFromMain.pop();
assert(reloadInit && reloadInit.rpgState && reloadInit.rpgState.lv === 6 && reloadInit.rpgState.gold === 610 && reloadInit.rpgShards.fire === 3, 'mmg_rpg_ready sends persisted rpgState & fire shard back to iframe');

const mergedRpgProf = mainSandbox.mergeProgressProfiles(
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 100, rpgState: { lv: 5, exp: 40, gold: 300, hp: 150, mp: 50, potHp: 1, potMp: 1, wpnLv: 2, armLv: 1, uAt: 1000 } },
  { gold: 100, expPacks: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }], updatedAt: 200, rpgState: { lv: 4, exp: 10, gold: 480, hp: 140, mp: 45, potHp: 4, potMp: 2, wpnLv: 1, armLv: 3, uAt: 2000 } }
);
assert(mergedRpgProf.rpgState.lv === 5 && mergedRpgProf.rpgState.wpnLv === 2 && mergedRpgProf.rpgState.armLv === 3 && mergedRpgProf.rpgState.gold === 480 && mergedRpgProf.rpgState.potHp === 4, 'mergeProgressProfiles keeps non-regressing lv/gear & latest uAt wallet/potions');
assert(mainSandbox.profilesProgressDiffer(
  { gold: 100, expPacks: 0, ownedMonsters: [], rpgState: { lv: 4, gold: 100, wpnLv: 1, uAt: 1000 } },
  { gold: 100, expPacks: 0, ownedMonsters: [], rpgState: { lv: 4, gold: 250, wpnLv: 1, uAt: 2000 } }
), 'profilesProgressDiffer detects rpgState change');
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
  { gold: 100, expPacks: 0, rpgDaily: { date: '2026-12-09', total: 6, universal: 2 } },
  { gold: 100, expPacks: 0, rpgDaily: { date: '2026-12-09', total: 9, universal: 5 } },
  day1,
  'user_rpg1'
);
assert(sameDayMerge.profile.rpgDaily.date === '2026-12-09' && sameDayMerge.profile.rpgDaily.total === 9 && sameDayMerge.profile.rpgDaily.universal === 2, 'server reconciles rpgDaily same-day max and clamps universal <= 2');

const nextDayMerge = gsCtx.reconcileSavedProfileDetailed_(
  sameDayMerge.profile,
  { gold: 100, expPacks: 0, rpgDaily: { date: '2026-12-09', total: 10, universal: 2 } },
  day2,
  'user_rpg1'
);
assert(nextDayMerge.profile.rpgDaily.date === '2026-12-10' && nextDayMerge.profile.rpgDaily.total === 0 && nextDayMerge.profile.rpgDaily.universal === 0, 'server resets rpgDaily on new HK date');

// 4.2 雲端合併 rpgState 限幅與防倒退測試
const rpgStateMerge = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 100, expPacks: 0, rpgState: { lv: 6, exp: 40, gold: 300, hp: 180, mp: 60, potHp: 2, potMp: 1, wpnLv: 3, armLv: 1, uAt: 1000 } },
  { gold: 100, expPacks: 0, rpgState: { lv: 4, exp: 10, gold: 999999, hp: 200, mp: 80, potHp: 99, potMp: 2, wpnLv: 99, armLv: 2, uAt: 2000 } },
  day1,
  'user_rpg1'
);
assert(
  rpgStateMerge.profile.rpgState.lv === 6 &&
  rpgStateMerge.profile.rpgState.wpnLv === 4 &&
  rpgStateMerge.profile.rpgState.armLv === 2 &&
  rpgStateMerge.profile.rpgState.potHp === 5 &&
  rpgStateMerge.profile.rpgState.gold === 300 + gsCtx.MAX_SAVE_GOLD_DELTA_,
  'server reconciles rpgState without level regression and clamps potHp <= 5, gear <= 4, gold delta <= 5000'
);

if (failed > 0) {
  console.error('desert-rpg-test failed:', failed);
  process.exit(1);
}
console.log('ALL desert-rpg-test assertions passed!');
