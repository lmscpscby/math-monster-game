/**
 * 第二步功能測試：首頁改版（登入前公開舞台＋身份確認）、歷屆榮譽榜（連霸 👑/💎 徽章）、
 * 新生 3 步導覽寶箱、老師課堂示範模式（純記憶體沙盒隔離）。
 * node scripts/step2-home-honor-demo-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'main.css'), 'utf8');
const gsSrc = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');
const combinedHtml = require('./read-site-source').readCombinedIndexHtml(root);

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log('ok:', msg);
}

// 1. 語法與結構靜態檢查
['honor-roll.js', 'achievements.js', 'study-tools.js', 'wrong-note.js'].forEach(function (file) {
  const res = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
  assert(res.status === 0, file + ' syntax ok');
});

const studyIdx = html.indexOf('<script src="study-tools.js"></script>');
const honorIdx = html.indexOf('<script src="honor-roll.js"></script>');
const logicIdx = html.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
assert(studyIdx !== -1 && honorIdx > studyIdx && logicIdx > honorIdx, 'honor-roll.js loads after study-tools.js and before inline game script');

const gameStart = html.indexOf('<script>', logicIdx) + '<script>'.length;
const gameEnd = html.lastIndexOf('</script>');
const gameScript = html.slice(gameStart, gameEnd);
new vm.Script(gameScript, { filename: 'index.html' });
console.log('ok: inline game script parses cleanly');

[
  '#honor-roll-modal.hidden',
  '#onboarding-guide-card.hidden',
  '#classroom-demo-banner.hidden',
  '#auth-identity-confirm.hidden',
  '#reg-identity-confirm.hidden',
  '#auth-teacher-hint.hidden',
  '#admin-demo-mode-card.hidden'
].forEach(function (sel) {
  assert(html.includes(sel), 'first-party-room-hide lists ' + sel);
});

assert(!/<dialog[\s>]/.test(html.replace(/\/\*[\s\S]*?\*\//g, '')), 'no <dialog> in index.html');
assert(!/e\.key === 'Escape'|e\.key === "Escape"|key === 'Esc'/.test(html), 'no Escape listener in index.html');
assert(!/\n\s*\.hidden\s*\{[^}]*display:\s*none/.test(combinedHtml), 'no global bare .hidden rule');
assert(
  (html.slice(html.indexOf('id="view-home"'), html.indexOf('id="view-pvp"')).match(/雲霄決鬥場/g) || []).length === 2,
  'view-home slice keeps exact 2 雲霄決鬥場 strings'
);
assert(
  html.includes('id="auth-landing-showcase"') &&
  html.includes('id="hk-school-presets"') &&
  html.includes('id="btn-auth-open-honor-roll"') &&
  html.includes('id="btn-ranked-honor-roll"') &&
  html.includes('id="honor-roll-modal"') &&
  html.includes('id="onboarding-guide-card"') &&
  html.includes('id="classroom-demo-banner"') &&
  html.includes('id="admin-demo-mode-card"') &&
  css.includes('.classroom-demo-banner') &&
  css.includes('.onboarding-card') &&
  css.includes('.honor-roll-panel'),
  'Step 2 markup and CSS rules are present'
);
assert(!/gradeBoards|staffLeaderboard/.test(gsSrc), 'sheets-bridge-Code.gs stays clean of forbidden identifiers');

// 2. honor-roll.js 單元測試
const hrCtx = {
  console, Math, Number, String, Boolean, Array, Object,
  localStorage: {
    _data: Object.create(null),
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._data, k) ? this._data[k] : null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; }
  }
};
hrCtx.window = hrCtx;
hrCtx.globalThis = hrCtx;
vm.createContext(hrCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'honor-roll.js'), 'utf8'), hrCtx, { filename: 'honor-roll.js' });

const streaksRes = hrCtx.HonorRoll.computeConsecutiveTop3Streaks([
  {
    epoch: 3,
    grades: {
      G6: [
        { rank: 1, nickname: '三連冠王', school: '測試小學', className: '6A', rankScore: 3000 },
        { rank: 2, nickname: '雙季王', school: '測試小學', className: '6A', rankScore: 2200 },
        { rank: 3, nickname: '斷連勇者', school: '測試小學', className: '6B', rankScore: 1800 }
      ]
    }
  },
  {
    epoch: 1,
    grades: {
      G6: [
        { rank: 1, nickname: 'mr to', school: '管理處', className: '6A', rankScore: 9999 },
        { rank: 2, nickname: '三連冠王', school: '測試小學', className: '6A', rankScore: 2000 },
        { rank: 3, nickname: '斷連勇者', school: '測試小學', className: '6B', rankScore: 1500 }
      ],
      G3: [
        { rank: 1, nickname: '舊雙連霸', school: '測試小學', className: '3A', rankScore: 1200 }
      ]
    }
  },
  {
    epoch: 2,
    grades: {
      G6: [
        { rank: 1, nickname: '三連冠王', school: '測試小學', className: '6A', rankScore: 2500 },
        { rank: 2, nickname: '雙季王', school: '測試小學', className: '6A', rankScore: 1900 }
      ],
      G3: [
        { rank: 2, nickname: '舊雙連霸', school: '測試小學', className: '3A', rankScore: 1400 }
      ]
    }
  }
]);

assert(streaksRes.currentByNick['三連冠王'] === 3 && streaksRes.maxByNick['三連冠王'] === 3, '3-season streak counted accurately out of order');
assert(streaksRes.currentByNick['雙季王'] === 2 && streaksRes.maxByNick['雙季王'] === 2, '2-season streak counted accurately');
assert(streaksRes.currentByNick['斷連勇者'] === 1 && streaksRes.maxByNick['斷連勇者'] === 1, 'broken streak resets to 1 when skipping epoch 2');
assert(streaksRes.currentByNick['舊雙連霸'] === 0 && streaksRes.maxByNick['舊雙連霸'] === 2, 'non-latest top3 sets current=0 while preserving max=2');
assert(!streaksRes.byNick['mr to'], 'built-in admin excluded from streak calculation');

assert(hrCtx.HonorRoll.formatStreakBadge(0) === null, '0 streak -> null badge');
assert(hrCtx.HonorRoll.formatStreakBadge(1).tier === 'medal', '1 streak -> medal tier');
assert(hrCtx.HonorRoll.formatStreakBadge(2).icon === '👑', '2 streak -> crown badge');
assert(hrCtx.HonorRoll.formatStreakBadge(3).icon === '💎', '3+ streak -> diamond badge');

const obNew = hrCtx.HonorRoll.evaluateOnboarding({
  nickname: '新人一號',
  ownedMonsters: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
  trainingUnitClears: {},
  gachaDraws: 0
});
assert(obNew.shouldShow === true && obNew.canClaimChest === false && obNew.completedCount === 0, 'brand new student sees onboarding 0/3');

const obReady = hrCtx.HonorRoll.evaluateOnboarding({
  nickname: '新人二號',
  ownedMonsters: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
  gachaDraws: 1,
  trainingUnitClears: { g1_u1: 1 }
});
assert(obReady.shouldShow === true && obReady.canClaimChest === true && obReady.completedCount === 2, 'onboarding ready to claim chest at 2/3');

const obAdmin = hrCtx.HonorRoll.evaluateOnboarding({ nickname: 'mr to', isAdmin: true, ownedMonsters: [] });
assert(obAdmin.shouldShow === false, 'admin hides onboarding guide');

// 3. achievements.js 連霸成就測試
const achCtx = {
  console,
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }
};
achCtx.window = achCtx;
vm.createContext(achCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'achievements.js'), 'utf8'), achCtx, { filename: 'achievements.js' });
assert(achCtx.Achievements.DEFS.length === 12, 'achievements.js keeps 10 existing + adds 2 streak achievements');
const achStreakRes = achCtx.Achievements.evaluateAll(
  { nickname: '學霸仔', ownedMonsters: [] },
  { getHonorStreak: function () { return 3; } }
);
const st2 = achStreakRes.find(function (a) { return a.id === 'streak_2'; });
const st3 = achStreakRes.find(function (a) { return a.id === 'streak_3'; });
assert(st2 && st2.unlocked === true && st3 && st3.unlocked === true, 'streak_2 and streak_3 unlock via getHonorStreak helper');

// 4. sheets-bridge-Code.gs 後端 Honor Roll VM 測試
const fakeRows = [
  ['結算時間', '賽季', '年級', '名次', '帳戶鍵', '暱稱', '學校', '班別', '班號', '積分', '金幣獎勵', 'EXP獎勵', '怪獸id', '發放狀態'],
  ['2026-11-15', 1, 'G5', 1, 'user_mr to', 'mr to', '中央管理處', '5A', 1, 9999, 4000, 300, 'season_kirin', '跳過'],
  ['2026-11-15', 1, 'G5', 1, 'user_s1', '小明', '梨木樹', '5A', 9, 1500, 4000, 300, 'season_kirin', '已入帳'],
  ['2026-12-06', 2, 'G5', 2, 'user_s1', '小明', '梨木樹', '5A', 9, 2100, 3300, 230, 'season_aurelion', '已入帳']
];
const gsCtx = {
  console,
  Date, Math, JSON, Number, String, Boolean, Array, Object,
  Utilities: { formatDate: function () { return '2026-12-07'; }, DigestAlgorithm: {}, Charset: {} },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: function (txt) {
      return {
        _text: txt,
        setMimeType: function () { return this; }
      };
    }
  },
  SpreadsheetApp: {
    openById: function () {
      return {
        getSheetByName: function () {
          return {
            getRange: function () { return { getValues: function () { return [fakeRows[0]]; }, setValues: function () {} }; },
            getFrozenRows: function () { return 1; },
            getDataRange: function () { return { getValues: function () { return fakeRows; } }; }
          };
        },
        insertSheet: function () { return this.getSheetByName(); }
      };
    }
  }
};
vm.createContext(gsCtx);
vm.runInContext(gsSrc, gsCtx, { filename: 'sheets-bridge-Code.gs' });

const getRes = JSON.parse(gsCtx.doGet()._text);
assert(Array.isArray(getRes.features) && getRes.features.includes('honor-roll'), 'doGet exposes honor-roll feature');
const postRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'honorRoll' }) } })._text);
assert(postRes.ok === true && postRes.action === 'honorRoll', 'doPost routes action=honorRoll');
assert(postRes.epochs.length === 2 && postRes.epochs[0].epoch === 2, 'honorRoll orders epochs descending');
assert(postRes.epochs[1].grades.G5.length === 1 && postRes.epochs[1].grades.G5[0].nickname === '小明', 'honorRoll excludes admin row in epoch 1');
assert(!('key' in postRes.epochs[0].grades.G5[0]) && !('classNo' in postRes.epochs[0].grades.G5[0]), 'honorRoll strips private key and classNo');
assert(postRes.streaks['小明'] && postRes.streaks['小明'].current === 2 && postRes.streaks['小明'].max === 2, 'honorRoll backend computes 2-season streak');

// 5. index.html 執行期沙盒與寶箱測試
function makeEl(id) {
  const classes = new Set();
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
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') {
        classes.clear();
        String(v).split(/\s+/).filter(Boolean).forEach(function (c) { classes.add(c); });
        el.hidden = classes.has('hidden');
      }
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener() {},
    scrollIntoView() {},
    focus() {},
    querySelector() { return makeEl(''); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 180 }; }
  };
  el.classList = {
    add() {
      Array.prototype.forEach.call(arguments, function (c) {
        classes.add(c);
        if (c === 'hidden') el.hidden = true;
      });
    },
    remove() {
      Array.prototype.forEach.call(arguments, function (c) {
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
    set(v) { this._html = String(v || ''); if (this._html === '') this.children = []; }
  });
  return el;
}

const els = Object.create(null);
const storage = Object.create(null);
let fetchCount = 0;
let usersDbWrites = 0;

const domCtx = {
  console,
  Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp, Set, Map,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  devicePixelRatio: 1,
  requestAnimationFrame() { return 0; },
  cancelAnimationFrame() {},
  alert() {},
  confirm() { return true; },
  setTimeout() { return 0; },
  clearTimeout() {},
  setInterval() { return 0; },
  clearInterval() {},
  fetch: async function () {
    fetchCount += 1;
    return { ok: false, status: 0, text: async function () { return '{"ok":false}'; } };
  },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem(k, v) {
      if (k === 'math_monster_users') usersDbWrites += 1;
      storage[k] = String(v);
    },
    removeItem(k) { delete storage[k]; }
  },
  performance: { now() { return 0; } },
  navigator: { userAgent: 'node' },
  document: {
    getElementById(id) {
      if (!els[id]) els[id] = makeEl(id);
      return els[id];
    },
    querySelector() { return makeEl(''); },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {},
    documentElement: makeEl('html'),
    body: makeEl('body')
  }
};
domCtx.window = domCtx;
domCtx.globalThis = domCtx;
vm.createContext(domCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'achievements.js'), 'utf8'), domCtx, { filename: 'achievements.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'honor-roll.js'), 'utf8'), domCtx, { filename: 'honor-roll.js' });
vm.runInContext(gameScript + `
  globalThis.__t = {
    getUser: function () { return currentUser; },
    setUser: function (u) { currentUser = u; activeUserKey = u ? ('user_' + u.nickname) : null; activePassword = u ? (u.password || 'pw') : null; },
    setGachaBusy: function (b) { gachaBusy = !!b; },
    isDemo: function () { return isClassroomDemoMode; }
  };
`, domCtx, { filename: 'index.html' });

// 測試 A: 新生 3 步寶箱領取＋自動收合＋防重複領
const student = {
  school: '梨木樹',
  className: '3A',
  classNo: 5,
  nickname: '測試新生',
  password: '1234',
  gold: 800,
  expPacks: 2,
  rankScore: 0,
  gachaDraws: 1,
  trainingUnitClears: { g3_u1: 1 },
  ownedMonsters: [
    { id: 'fire_base', level: 1, exp: 0 },
    { id: 'water_base', level: 1, exp: 0 },
    { id: 'grass_base', level: 1, exp: 0 },
    { id: 'thunder_base', level: 1, exp: 0 }
  ]
};
domCtx.__t.setUser(student);
domCtx.renderOnboardingGuide();
assert(domCtx.document.getElementById('onboarding-guide-card').classList.contains('hidden') === false, 'onboarding card visible before chest claim');
domCtx.claimOnboardingStarterChest();
assert(domCtx.__t.getUser().gold === 1100 && domCtx.__t.getUser().expPacks === 5 && domCtx.__t.getUser().starterChestClaimed === true, 'starter chest grants +300 gold & +3 expPacks');
assert(domCtx.document.getElementById('onboarding-guide-card').classList.contains('hidden') === true, 'onboarding card auto-hides after claim');
domCtx.claimOnboardingStarterChest();
assert(domCtx.__t.getUser().gold === 1100, 'starter chest cannot be double-claimed');

// 測試 B: 老師課堂示範模式純記憶體沙盒隔離
const teacher = {
  school: '中央管理處',
  className: '6A',
  classNo: 1,
  nickname: 'mr to',
  password: '3056',
  gold: 12345,
  expPacks: 50,
  rankScore: 2500,
  isAdmin: true,
  gachaDraws: 0,
  ownedMonsters: [
    { id: 'fire_base', level: 35, exp: 0 }
  ]
};
domCtx.__t.setUser(teacher);
fetchCount = 0;
usersDbWrites = 0;

domCtx.enterClassroomDemoMode();
assert(domCtx.__t.isDemo() === true, 'classroom demo mode activated for admin');
assert(domCtx.document.getElementById('classroom-demo-banner').classList.contains('hidden') === false, 'classroom demo banner shown');

domCtx.demoFreeGacha(1);
domCtx.__t.setGachaBusy(false);
assert(domCtx.__t.getUser().gold === 12345, 'demoFreeGacha(1) leaves net gold unchanged');

domCtx.demoFreeGacha(10);
domCtx.__t.setGachaBusy(false);
assert(domCtx.__t.getUser().gold === 12345, 'demoFreeGacha(10) leaves net gold unchanged');

domCtx.reportToTeacherSheet({ mode: '測試', result: '勝' });
domCtx.cloudSaveCurrentUserNow();
domCtx.saveCurrentUserData();

assert(fetchCount === 0, 'zero network calls emitted during classroom demo mode');
assert(usersDbWrites === 0, 'zero localStorage user DB writes during classroom demo mode');

domCtx.exitClassroomDemoMode();
assert(domCtx.__t.isDemo() === false, 'classroom demo mode exited cleanly');
assert(domCtx.document.getElementById('classroom-demo-banner').classList.contains('hidden') === true, 'classroom demo banner hidden on exit');
assert(domCtx.__t.getUser().gold === 12345 && domCtx.__t.getUser().ownedMonsters.length === 1 && (domCtx.__t.getUser().gachaDraws || 0) === 0, 'exact profile snapshot restored on exit');

if (!process.exitCode) console.log('step2-home-honor-demo-test: ALL PASSED');
