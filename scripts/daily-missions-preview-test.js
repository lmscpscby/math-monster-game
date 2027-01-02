/**
 * 每日任務預覽：六項草案、每項 10 個經驗包、六項 60、
 * 5 塊 SSR 碎片只係文字、香港時間午夜重置、帳戶分開、唔寫碎片庫。
 *
 * node scripts/daily-missions-preview-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = require('./read-site-source').readCombinedIndexHtml(root);
const peer = fs.readFileSync(path.join(root, 'pvp-peer.js'), 'utf8');
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}

function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing ' + name);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unclosed ' + name);
}

const blockStart = html.indexOf('/* DAILY_MISSIONS_PREVIEW_START');
const blockEnd = html.indexOf('/* DAILY_MISSIONS_PREVIEW_END */');
assert(blockStart !== -1 && blockEnd > blockStart, 'preview block is marked');
const block = html.slice(blockStart, blockEnd);
const dateFn = extractFunction(html, 'getHongKongDateString');

const labels = [
  '今日登入',
  '訓練場完成 1 場',
  '答對 5 題（任何模式）',
  '元素道館挑戰 1 層',
  '積分爭霸完成 1 場',
  '進知識聖殿看 1 則故事'
];
labels.forEach(function (label) {
  assert(block.indexOf("label: '" + label + "'") !== -1, 'draft label ' + label);
  assert(html.indexOf(label) !== -1, 'page can show ' + label);
});
assert(block.indexOf('var DAILY_MISSION_PACKS = 10;') !== -1, 'each mission is 10 packs');
assert(block.indexOf('var DAILY_MISSION_ALL_FRAGMENTS = 1;') !== -1, 'all-clear 6/6 grants 1 universal shard');
assert(html.indexOf('完成全部 6 項每日任務可獲 1 塊萬用碎片') !== -1, 'all-clear 1 universal shard copy');
assert(html.indexOf('>草案<') === -1 && html.indexOf('草案：') === -1, 'draft badge and draft intro copy are removed');
assert(html.indexOf('六項共 60 個') !== -1, 'sixty packs are stated');
assert(html.indexOf('香港時間 00:00 重置') !== -1, 'Hong Kong midnight reset is stated');
assert(block.indexOf('ssrShards') !== -1 && block.indexOf('shardGranted') !== -1, 'all-clear 6/6 grants 1 universal shard into ssrShards');
assert(html.indexOf("id=\"view-missions\"") !== -1, 'missions view exists');
assert(html.indexOf("switchView('missions')") !== -1, 'entry calls switchView missions');
assert(html.indexOf("'home', 'missions',") !== -1, 'switchView hides the missions room with the others');

const styleStart = html.indexOf('<style>');
const styleEnd = html.indexOf('</style>');
const css = html.slice(styleStart, styleEnd);
const hoverAt = css.indexOf('.mission-card:hover');
assert(hoverAt !== -1, 'mission card hover exists');
assert(/@media \(hover: hover\) and \(pointer: fine\)/.test(css.slice(Math.max(0, hoverAt - 80), hoverAt)), 'mission hover is inside hover:hover and pointer:fine');
assert(css.indexOf('#view-missions.hidden') !== -1, 'missions room has a first-party hide rule');
assert(html.indexOf('Noto+Sans+TC:wght@400;700;900') !== -1, 'Noto Sans weights stay 400/700/900');
assert(html.indexOf('Noto+Sans+TC:wght@600') === -1 && html.indexOf('Noto Sans TC:wght@800') === -1, 'Noto Sans 600/800 are not requested');

assert(html.indexOf("noteDailyMission('correct', 1)") !== -1, 'correct answers hook the mission');
assert(html.indexOf("noteDailyMission('tower', 1)") !== -1, 'adventure floor settle hooks the mission');
assert(html.indexOf("noteDailyMission(isRankedMode ? 'ranked' : 'training', 1)") !== -1, 'training and ranked settles hook the mission');
assert(html.indexOf('noteDailyMissionLogin') !== -1, 'login hooks the mission');
assert(html.indexOf('watchDailyMissionStories') !== -1, 'temple stories are observed');
assert(peer.indexOf("noteDailyMission('correct', 1)") !== -1, 'cloud duel correct answers count');

const storage = Object.create(null);
const saves = [];
let clock = new Date('2026-12-02T15:30:00Z');
const els = Object.create(null);

function makeEl(tag) {
  const el = {
    tag: tag || 'div',
    textContent: '',
    value: 0,
    hidden: false,
    className: '',
    children: [],
    parentNode: null,
    attrs: Object.create(null),
    style: {},
    classList: null
  };
  el.classList = {
    contains(name) { return el.className.split(/\s+/).indexOf(name) !== -1; },
    add(name) { if (!el.classList.contains(name)) el.className += (el.className ? ' ' : '') + name; },
    remove(name) { el.className = el.className.split(/\s+/).filter(function (part) { return part && part !== name; }).join(' '); }
  };
  el.setAttribute = function (k, v) { el.attrs[k] = String(v); };
  el.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(el.attrs, k) ? el.attrs[k] : null; };
  el.addEventListener = function () {};
  el.appendChild = function (child) { child.parentNode = el; el.children.push(child); return child; };
  el.removeChild = function (child) {
    const at = el.children.indexOf(child);
    if (at >= 0) el.children.splice(at, 1);
    child.parentNode = null;
    return child;
  };
  Object.defineProperty(el, 'firstChild', { get: function () { return el.children[0] || null; } });
  return el;
}

['missions-list', 'missions-pack-line', 'missions-reset-line', 'missions-count', 'missions-meter', 'missions-fragment-status', 'daily-missions-label', 'missions-lobby-meta', 'daily-missions-btn', 'view-temple-star', 'view-temple-shanhai'].forEach(function (id) {
  els[id] = makeEl('div');
});

const sandbox = {
  console: console,
  Date: Date,
  Math: Math,
  JSON: JSON,
  Number: Number,
  String: String,
  Boolean: Boolean,
  Object: Object,
  Array: Array,
  parseInt: parseInt,
  parseFloat: parseFloat,
  isFinite: isFinite,
  isNaN: isNaN,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  setInterval: function () { return 0; },
  clearInterval: function () {},
  localStorage: {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem: function (k, v) { storage[k] = String(v); },
    removeItem: function (k) { delete storage[k]; }
  },
  document: {
    getElementById: function (id) { return els[id] || null; },
    createElement: function (tag) { return makeEl(tag); },
    addEventListener: function () {},
    visibilityState: 'visible'
  },
  currentUser: null,
  activeUserKey: '',
  saveCurrentUserData: function () { saves.push(Math.floor(Number(sandbox.currentUser.expPacks) || 0)); },
  showSyncToast: function (msg) { sandbox.toasts.push(String(msg)); },
  toasts: [],
  enterTraining: function () { sandbox.gone = 'training'; },
  enterAdventure: function () { sandbox.gone = 'adventure'; },
  switchView: function (name) { sandbox.gone = name; },
  requestAnimationFrame: function (fn) { fn(); },
  IntersectionObserver: function (cb) {
    this.cb = cb;
    this.observe = function () {};
    this.disconnect = function () {};
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(dateFn + '\n' + block, sandbox, { filename: 'daily-missions-preview.js' });
sandbox.dailyMissionNow = function () { return clock; };

assert(sandbox.getHongKongDateString(new Date('2026-12-02T15:59:30Z')) === '2026-12-02', '15:59 UTC is still 2 Dec in Hong Kong');
assert(sandbox.getHongKongDateString(new Date('2026-12-02T16:00:30Z')) === '2026-12-03', '16:00 UTC is 3 Dec midnight in Hong Kong');

sandbox.currentUser = { nickname: '小明', expPacks: 2, isAdmin: false };
sandbox.activeUserKey = 'user_小明';
sandbox.noteDailyMission('login', 1);
assert(sandbox.currentUser.expPacks === 12, 'login grants exactly 10 packs, got ' + sandbox.currentUser.expPacks);
assert(!sandbox.currentUser.ssrShards || sandbox.currentUser.ssrShards.universal === 0, 'login alone does not grant the 6/6 universal shard');
sandbox.noteDailyMission('login', 1);
assert(sandbox.currentUser.expPacks === 12, 'login does not grant twice the same day');

for (let i = 0; i < 4; i++) sandbox.noteDailyMission('correct', 1);
assert(sandbox.currentUser.expPacks === 12, 'four correct answers do not pay yet');
sandbox.noteDailyMission('correct', 1);
assert(sandbox.currentUser.expPacks === 22, 'fifth correct answer grants 10');
sandbox.noteDailyMission('correct', 1);
assert(sandbox.currentUser.expPacks === 22, 'further correct answers do not pay again');

sandbox.noteDailyMission('training', 1);
sandbox.noteDailyMission('tower', 1);
sandbox.noteDailyMission('ranked', 1);
assert(sandbox.currentUser.expPacks === 52, 'training, tower, and ranked each add 10');
const beforeTemple = sandbox.currentUser.expPacks;
sandbox.noteDailyMission('temple', 1);
assert(sandbox.currentUser.expPacks === beforeTemple + 10, 'temple story grants the last 10');
assert(sandbox.currentUser.expPacks === 62, 'six missions add 60 packs on top of the starting 2');
assert(sandbox.dailyMissionEarnedPacks(sandbox.dailyMissionRead()) === 60, 'earned counter is 60');
assert(sandbox.dailyMissionCompletedCount(sandbox.dailyMissionRead()) === 6, 'all six are complete');
assert(sandbox.toasts.some(function (msg) { return msg.indexOf('萬用碎片 +1') !== -1; }), 'all-clear 6/6 toast announces +1 universal shard');
assert(sandbox.currentUser.ssrShards && sandbox.currentUser.ssrShards.universal === 1, 'completing all 6 missions grants 1 universal shard');
const saved = JSON.parse(storage.mmg_daily_missions_preview_v1);
assert(saved.v === 1 && saved.byAccount['user_小明'].claimed.temple === true, 'progress is in localStorage for this account');
assert(saved.byAccount['user_小明'].shardGranted === true, 'all-clear shard grant is recorded once per day');

sandbox.currentUser = { nickname: '小華', expPacks: 0, isAdmin: false };
sandbox.activeUserKey = 'user_小華';
sandbox.noteDailyMission('login', 1);
assert(sandbox.currentUser.expPacks === 10, 'a second student on the same iPad still gets login packs');
assert(saved.byAccount['user_小明'] || JSON.parse(storage.mmg_daily_missions_preview_v1).byAccount['user_小明'], 'the first student row is kept');
sandbox.currentUser = { nickname: '小明', expPacks: 62, isAdmin: false };
sandbox.activeUserKey = 'user_小明';
sandbox.noteDailyMission('login', 1);
assert(sandbox.currentUser.expPacks === 62, 'returning student does not get login packs again');

clock = new Date('2026-12-02T16:05:00Z');
sandbox.noteDailyMission('login', 1);
assert(sandbox.currentUser.expPacks === 72, 'Hong Kong midnight starts a new login grant');
const nextDay = sandbox.dailyMissionRead();
assert(nextDay.date === '2026-12-03', 'stored day is the Hong Kong date');
assert(nextDay.claimed.training !== true && nextDay.progress.training === 0, 'yesterday training does not carry over');
assert(JSON.parse(storage.mmg_daily_missions_preview_v1).byAccount['user_小華'] == null, 'yesterday rows are pruned on the new day');

sandbox.noteDailyMission('nope', 1);
sandbox.noteDailyMission('correct', 0);
sandbox.noteDailyMission('correct', -3);
assert(sandbox.currentUser.expPacks === 72, 'unknown or empty progress does not pay');

sandbox.currentUser = null;
sandbox.noteDailyMission('training', 1);
assert(sandbox.currentUser == null, 'logged-out progress is ignored');

sandbox.currentUser = { nickname: '小明', expPacks: 72, isAdmin: false };
sandbox.renderDailyMissions();
const titles = els['missions-list'].children.map(function (li) {
  return li.children[0].children[0].textContent;
});
assert(titles.join('|') === labels.join('|'), 'rendered order matches the draft, got ' + titles.join('|'));
assert(els['missions-pack-line'].textContent.indexOf('10 / 60') !== -1, 'header pack line shows the new day login only');
assert(els['missions-reset-line'].textContent.indexOf('2026-12-03') !== -1, 'reset line shows the Hong Kong date');
assert(els['daily-missions-label'].textContent === '每日任務 1/6', 'header tab shows 1/6');
sandbox.dailyMissionGo('training');
assert(sandbox.gone === 'training', 'practice button opens training');
sandbox.dailyMissionGo('temple');
assert(sandbox.gone === 'temple', 'story button opens the temple');

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('daily missions preview ok');
