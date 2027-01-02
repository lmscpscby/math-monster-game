/**
 * 2026 聖誕活動（艾爾德EX 登入 5 天領 SSR）全端純 Node 回歸測試
 * 涵蓋：資產與雜湊驗證、走馬燈 4 張次序、艾爾德EX 數值與全戰場動態影片、
 * 5 日簽到去重／領獎／防重複／Demo 隔離、前端與 Apps Script 雲端合併。
 *
 * node scripts/xmas-event-2026-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const gsSrc = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');

let passed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  passed += 1;
  console.log('ok:', msg);
}

function fileHash(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex').slice(0, 8);
}

// 1. 資產存在、雜湊一致、體積與 720×720 正方靜幀檢查
assert(fs.existsSync(path.join(root, 'assets/bg/ui-lobby-carousel-xmas-1920.jpg')), 'archived xmas banner stays on disk');
[
  'assets/monsters/ssr/xmas-elden-ex.jpg',
  'assets/monsters/ssr/xmas-elden-ex-poster.jpg',
  'assets/monsters/ssr/xmas-elden-ex.mp4'
].forEach((rel) => {
  const full = path.join(root, rel);
  assert(fs.existsSync(full), 'asset exists: ' + rel);
  const sz = fs.statSync(full).size;
  assert(sz > 0 && sz < 3 * 1024 * 1024, rel + ' size under 3 MB (' + (sz / 1024).toFixed(0) + ' KB)');
  const h = fileHash(rel);
  assert(html.includes(rel + '?v=' + h), rel + ' referenced with cache-bust ?v=' + h);
});

const stillBuf = fs.readFileSync(path.join(root, 'assets/monsters/ssr/xmas-elden-ex.jpg'));
const sofIdx = stillBuf.indexOf(Buffer.from([0xff, 0xc0]));
assert(sofIdx !== -1 && stillBuf.readUInt16BE(sofIdx + 5) === 720 && stillBuf.readUInt16BE(sofIdx + 7) === 720, 'xmas-elden-ex.jpg is 720x720 square');

// 2. 聖誕走馬燈已下架，活動彈窗與 艾爾德EX 卡片維持保留；現有走馬燈為 三國亂鬥場影片 -> S4 -> 小小休憩區
assert(html.includes('#xmas-event-modal.hidden'), '#xmas-event-modal.hidden covered in head CSS');
assert(html.includes('id="xmas-event-modal"'), '#xmas-event-modal markup exists');

const cStart = html.indexOf('id="lobby-carousel"');
const cEnd = html.indexOf('class="island-hub"');
const activeCarousel = html.slice(cStart, cEnd).replace(/<!--[\s\S]*?-->/g, '');
assert(!activeCarousel.includes('ui-lobby-carousel-xmas-1920.jpg'), 'Christmas slide is taken down from active carousel');
assert(!activeCarousel.includes('ui-lobby-carousel-s3-1920.jpg'), 'S3 slide is taken down from active carousel');
assert(!activeCarousel.includes('ui-lobby-carousel-ssr-1920.mp4'), 'SSR video slide is taken down from active carousel');
const posSanguo = activeCarousel.indexOf('ui-lobby-carousel-sanguo-1920.mp4');
const posS4 = activeCarousel.indexOf('ui-lobby-carousel-s4-1920.jpg');
const posRanch = activeCarousel.indexOf('ui-lobby-carousel-ranch-1920.jpg');
assert(posSanguo > 0 && posSanguo < posS4 && posS4 < posRanch, 'active carousel order is 1: Sanguo video -> 2: S4 -> 3: Ranch');
assert(!activeCarousel.includes('ui-lobby-carousel-ranked-enter-1920.jpg'), 'Training slide stays out of active carousel');

// 3. 前端 VM 測試：卡片數值、全戰場播片、5 日簽到與領獎防刷
function makeEl() {
  const classes = new Set();
  const el = {
    hidden: false,
    disabled: false,
    textContent: '',
    innerText: '',
    className: '',
    style: {},
    dataset: {},
    children: [],
    firstChild: null,
    classList: {
      add(c) { classes.add(c); if (c === 'hidden') el.hidden = true; },
      remove(c) { classes.delete(c); if (c === 'hidden') el.hidden = false; },
      toggle(c, f) { const n = (f !== undefined) ? !!f : !classes.has(c); if (n) classes.add(c); else classes.delete(c); return n; },
      contains(c) { return classes.has(c); }
    },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    appendChild(ch) { this.children.push(ch); this.firstChild = this.children[0] || null; return ch; },
    addEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    focus() {}
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) { this._html = String(v); this.children = []; this.firstChild = v ? { mock: true } : null; }
  });
  return el;
}

const els = Object.create(null);
const sandbox = {
  console, Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp, Set, Map,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent, URL, URLSearchParams,
  setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
  requestAnimationFrame() { return 0; }, cancelAnimationFrame() {},
  alert() {}, confirm() { return false; },
  fetch: async () => ({ ok: false, status: 0, text: async () => '{"ok":false}' }),
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  performance: { now() { return 0; } },
  navigator: { userAgent: 'node-xmas-test' },
  document: {
    hidden: false,
    getElementById(id) { if (!els[id]) els[id] = makeEl(); return els[id]; },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    createElement() { return makeEl(); },
    addEventListener() {},
    documentElement: makeEl(),
    body: makeEl()
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const logicAt = html.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
const scriptStart = html.indexOf('<script>', logicAt) + '<script>'.length;
const scriptEnd = html.lastIndexOf('</script>');
vm.runInContext(html.slice(scriptStart, scriptEnd) + `
  globalThis.__xmasTest = {
    setUser(u) { currentUser = u; },
    getUser() { return currentUser; },
    setDemo(v) { isClassroomDemoMode = !!v; },
    getMonsterRuntimeData,
    renderBattleMonsterElement,
    buildDesertRpgBattleTeam,
    recordXmasLoginToday,
    claimXmasLoginReward,
    openXmasEventModal,
    closeXmasEventModal,
    mergeProgressProfiles,
    profileForCloud,
    profilesProgressDiffer,
    gachaRateTable,
    EVENT_LIMITED_BEASTS,
    SEASON_LIMITED_BEASTS,
    MmgPvpRoster: window.MmgPvpRoster
  };
`, sandbox, { filename: 'index.html' });

const api = sandbox.__xmasTest;
const rt = api.getMonsterRuntimeData('xmas_elden_ex', 1);
assert(rt && rt.name === '艾爾德EX' && rt.rarity === 'SSR' && rt.element === 'holy' && (rt.hp + rt.atk + rt.def + rt.spd) === 624, 'xmas_elden_ex runtime SSR stats = 624 (holy)');
assert(!api.SEASON_LIMITED_BEASTS.some(b => b.id === 'xmas_elden_ex'), 'xmas_elden_ex is kept separate from SEASON_LIMITED_BEASTS');
['shanhaijing', 'star-trail'].forEach((s) => {
  const table = api.gachaRateTable(s);
  assert(!table.some(r => r.id === 'xmas_elden_ex'), 'xmas_elden_ex is NOT in ' + s + ' gacha pool');
});

const battleHtml = api.renderBattleMonsterElement('xmas_elden_ex', '艾爾德EX');
assert(battleHtml.includes('<video') && battleHtml.includes('xmas-elden-ex.mp4?v=') && battleHtml.includes('data-ssr-motion="battle"'), 'main battle circle plays xmas_elden_ex motion video');
const pvpMot = api.MmgPvpRoster.motionSrc('xmas_elden_ex');
assert(pvpMot && pvpMot.video.includes('xmas-elden-ex.mp4?v='), '1v1 PVP stage resolves xmas_elden_ex motion video');
const desertTeam = api.buildDesertRpgBattleTeam({ ownedMonsters: [{ id: 'xmas_elden_ex', level: 1, exp: 0 }], battleDeck: ['xmas_elden_ex'] });
assert(desertTeam.length === 1 && desertTeam[0].video && desertTeam[0].video.includes('xmas-elden-ex.mp4?v='), 'Desert RPG battleTeam carries xmas_elden_ex motion video');

// 5 天簽到流程
const stu = { nickname: '聖誕小將', gold: 100, expPacks: 0, ownedMonsters: [] };
api.setUser(stu);
assert(api.recordXmasLoginToday(stu, '2026-12-15').recorded === false, 'pre-event date 2026-12-15 is ignored');
assert(api.recordXmasLoginToday(stu, '2027-01-01').recorded === false, 'post-event date 2027-01-01 is ignored');
assert(api.recordXmasLoginToday(stu, '2026-12-16').recorded === true, 'Day 1 (2026-12-16) recorded');
assert(api.recordXmasLoginToday(stu, '2026-12-16').recorded === false && stu.xmasLogin2026.days.length === 1, 'same-day login does not duplicate');
['2026-12-17', '2026-12-18', '2026-12-20'].forEach(d => api.recordXmasLoginToday(stu, d));
assert(stu.xmasLogin2026.days.length === 4, 'cumulative non-consecutive 4 days tracked');
assert(api.claimXmasLoginReward() === false && !stu.ownedMonsters.length, 'claim blocked before 5 days');

// Demo 模式隔離
api.setDemo(true);
assert(api.recordXmasLoginToday(stu, '2026-12-21').demo === true && stu.xmasLogin2026.days.length === 4, 'demo mode blocks recording login');
api.setDemo(false);

// 滿 5 天領獎與防重複領
assert(api.recordXmasLoginToday(stu, '2026-12-22').recorded === true && stu.xmasLogin2026.days.length === 5, 'Day 5 (2026-12-22) completes check-in');
assert(api.claimXmasLoginReward('2026-12-22') === true, 'claim succeeds at 5 days');
assert(stu.ownedMonsters.some(m => m.id === 'xmas_elden_ex') && stu.xmasLogin2026.claimed === true, 'claim grants xmas_elden_ex and marks claimed=true');
assert(api.claimXmasLoginReward('2026-12-22') === false && stu.ownedMonsters.length === 1, 'second claim is rejected');

// 已擁有時改送 10 EXP 包
const dupStu = { nickname: '已擁有', gold: 0, expPacks: 2, ownedMonsters: [{ id: 'xmas_elden_ex', level: 5, exp: 0 }], xmasLogin2026: { days: ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'], claimed: false } };
api.setUser(dupStu);
assert(api.claimXmasLoginReward('2026-12-20') === true && dupStu.expPacks === 12 && dupStu.ownedMonsters.length === 1, 'already-owned claim grants +10 EXP packs without duplicate card');

// 前端跨裝置合併與雲端序列化（模擬香港日期 2026-12-20）
vm.runInContext("getRpgTodayKey = function () { return '2026-12-20'; };", sandbox);
const mergedClient = api.mergeProgressProfiles(
  { gold: 100, expPacks: 0, ownedMonsters: [], updatedAt: 200, xmasLogin2026: { days: ['2026-12-16', '2026-12-18'], claimed: false } },
  { gold: 100, expPacks: 0, ownedMonsters: [], updatedAt: 100, xmasLogin2026: { days: ['2026-12-17', '2026-12-18'], claimed: true } }
);
assert(
  mergedClient.xmasLogin2026 &&
  mergedClient.xmasLogin2026.days.join(',') === '2026-12-16,2026-12-17,2026-12-18' &&
  mergedClient.xmasLogin2026.claimed === true,
  'client mergeProgressProfiles unions xmasLogin2026 days & ORs claimed'
);
assert(api.profileForCloud(mergedClient).xmasLogin2026.days.length === 3, 'profileForCloud preserves xmasLogin2026');

// 4. Apps Script 雲端合併測試（含未來日期過濾）
const gsCtx = { console, Date, Math, JSON, Number, String, Boolean, Object, Array, isFinite, RegExp };
vm.createContext(gsCtx);
vm.runInContext(gsSrc, gsCtx, { filename: 'sheets-bridge-Code.gs' });
const hkDec20 = new Date('2026-12-20T10:00:00Z'); // 18:00 HKT Dec 20
const gsMerged = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 100, expPacks: 0, xmasLogin2026: { days: ['2026-12-16', '2026-12-17'], claimed: false } },
  { gold: 100, expPacks: 0, xmasLogin2026: { days: ['2026-12-17', '2026-12-20', '2026-12-25', '2026-12-01'], claimed: true } },
  hkDec20,
  'user_xmas1'
);
assert(
  gsMerged.profile.xmasLogin2026 &&
  gsMerged.profile.xmasLogin2026.days.join(',') === '2026-12-16,2026-12-17,2026-12-20' &&
  gsMerged.profile.xmasLogin2026.claimed === true,
  'Apps Script reconciles xmasLogin2026 days union, clamps future/out-of-window dates, and preserves claimed=true'
);

console.log('\nALL xmas-event-2026-test checks passed (' + passed + ')!');
