/**
 * 星靈覺醒泉：一鍵升到下一進化等級 / 一鍵升級 使用羊皮紙確認視窗（唔用瀏覽器原生 confirm）。
 * node scripts/monster-upgrade-confirm-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'main.css'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

// 1. Static HTML / CSS assertions
assert(html.includes('id="monster-upgrade-confirm-modal"'), 'index.html contains #monster-upgrade-confirm-modal');
assert(html.includes('id="upgrade-confirm-title"'), 'index.html contains #upgrade-confirm-title');
assert(html.includes('id="upgrade-confirm-stats"'), 'index.html contains #upgrade-confirm-stats');
assert(html.includes('onclick="closeMonsterUpgradeConfirmModal()"'), 'cancel button calls closeMonsterUpgradeConfirmModal()');
assert(html.includes('onclick="confirmMonsterUpgradeAction()"'), 'confirm button calls confirmMonsterUpgradeAction()');
assert(/#monster-upgrade-confirm-modal\.hidden\s*\{\s*display:\s*none\s*!important;\s*\}/.test(css), 'main.css hides #monster-upgrade-confirm-modal.hidden with !important');

// Ensure feedExpPackToNextEvo and feedExpPackMax do not call native confirm(
const evoFnMatch = html.match(/function feedExpPackToNextEvo\([\s\S]*?\n        function feedExpPack\(/);
assert(Boolean(evoFnMatch), 'located feedExpPackToNextEvo function body');
assert(evoFnMatch && !/\bconfirm\s*\(/.test(evoFnMatch[0]), 'feedExpPackToNextEvo does not call native confirm()');

const maxFnMatch = html.match(/function feedExpPackMax\([\s\S]*?\n        \/\*\*\n         \* 四神塔/);
assert(Boolean(maxFnMatch), 'located feedExpPackMax function body');
assert(maxFnMatch && !/\bconfirm\s*\(/.test(maxFnMatch[0]), 'feedExpPackMax does not call native confirm()');

// 2. Runtime VM tests with DOM modal present
function makeEl() {
  const el = {
    hidden: true,
    textContent: '',
    innerText: '',
    innerHTML: '',
    className: '',
    style: {},
    children: [],
    classList: null,
    getBoundingClientRect() { return { width: 420, height: 340 }; },
    setAttribute() {},
    getAttribute() { return null; },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; }
  };
  el.classList = {
    add(name) { if (name === 'hidden') el.hidden = true; },
    remove(name) { if (name === 'hidden') el.hidden = false; },
    toggle() {},
    contains(name) { return name === 'hidden' ? el.hidden : false; }
  };
  return el;
}

const els = Object.create(null);
const storage = Object.create(null);
let nativeConfirmCalls = 0;

const sandbox = {
  console,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  setInterval: function () { return 0; },
  clearInterval: function () {},
  Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {},
  confirm() { nativeConfirmCalls += 1; return true; },
  fetch: async function () { return { ok: false, status: 0, text: async function () { return '{"ok":false}'; } }; },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem(k, v) { storage[k] = String(v); },
    removeItem(k) { delete storage[k]; }
  },
  performance: { now() { return 0; } },
  navigator: { userAgent: 'node' },
  document: {
    getElementById(id) {
      if (!els[id]) els[id] = makeEl();
      return els[id];
    },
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
  globalThis.__test = {
    setUser(u) { currentUser = u; },
    user() { return currentUser; },
    feedNextEvo(id) { feedExpPackToNextEvo(id); },
    feedMax(id) { feedExpPackMax(id); },
    cancelConfirm() { closeMonsterUpgradeConfirmModal(); },
    okConfirm() { confirmMonsterUpgradeAction(); }
  };
`, sandbox, { filename: 'index.html' });

const api = sandbox.__test;

// Test A: feedExpPackToNextEvo opens parchment modal, cancel leaves state untouched
api.setUser({
  username: 'tester',
  gold: 100,
  expPacks: 50,
  hpPotions: 0,
  rankScore: 0,
  ownedMonsters: [{ id: 'fire_base', level: 8, exp: 0 }]
});

api.feedNextEvo('fire_base');
assert(nativeConfirmCalls === 0, 'feedExpPackToNextEvo never invokes native confirm()');
assert(els['monster-upgrade-confirm-modal'].hidden === false, 'parchment confirm modal opens on feedExpPackToNextEvo');
assert(els['upgrade-confirm-title'].textContent.includes('確定升級到進化級別'), 'confirm modal title mentions evolution upgrade');
assert(els['upgrade-confirm-desc'].textContent.includes('Lv.8 → Lv.10'), 'confirm modal desc shows Lv.8 -> Lv.10');
assert(els['upgrade-confirm-arrow'].style.display === '', 'evolution confirm shows arrow between forms');
assert(els['upgrade-confirm-after-wrap'].style.display === '', 'evolution confirm shows evolved form preview');
assert(els['upgrade-confirm-stats'].innerHTML.includes('evo-stat-cell'), 'confirm modal renders projected stat deltas');

// Cancel does not deduct packs or level up
api.cancelConfirm();
assert(els['monster-upgrade-confirm-modal'].hidden === true, 'cancel hides confirm modal');
assert(api.user().expPacks === 50 && api.user().ownedMonsters[0].level === 8, 'cancel leaves expPacks and level untouched');

// Test B: confirm executes upgrade, deducts packs, evolves to Lv.10, and opens #monster-evo-modal
api.feedNextEvo('fire_base');
api.okConfirm();
assert(els['monster-upgrade-confirm-modal'].hidden === true, 'confirm closes upgrade confirm modal');
assert(api.user().ownedMonsters[0].level === 10, 'confirm upgrades monster to Lv.10 evolution threshold');
assert(api.user().expPacks < 50, 'confirm deducts EXP packs');
assert(els['monster-evo-modal'].hidden === false, 'evolution celebration modal opens after confirming evolution');

// Test C: feedExpPackMax without crossing evolution hides arrow & evolved slot, confirms cleanly
els['monster-evo-modal'].classList.add('hidden');
api.setUser({
  username: 'tester',
  gold: 100,
  expPacks: 2,
  hpPotions: 0,
  rankScore: 0,
  ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }]
});

api.feedMax('fire_base');
assert(nativeConfirmCalls === 0, 'feedExpPackMax never invokes native confirm()');
assert(els['monster-upgrade-confirm-modal'].hidden === false, 'parchment confirm modal opens on feedExpPackMax');
assert(els['upgrade-confirm-title'].textContent.includes('確定一鍵升級'), 'non-evo max upgrade title is 確定一鍵升級');
assert(els['upgrade-confirm-arrow'].style.display === 'none', 'non-evo max upgrade hides arrow');
assert(els['upgrade-confirm-after-wrap'].style.display === 'none', 'non-evo max upgrade hides second monster slot');

api.okConfirm();
assert(api.user().expPacks === 0, 'confirming feedExpPackMax uses available packs');
assert(api.user().ownedMonsters[0].level > 1, 'confirming feedExpPackMax increases monster level');
assert(nativeConfirmCalls === 0, 'total native confirm() calls remains 0');
