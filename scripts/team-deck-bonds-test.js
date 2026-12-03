/**
 * 6 人主戰陣容（排序、各場館僅從 6 張中選）、雙層羈絆加成與防禦減傷、雲端同步合併。
 * node scripts/team-deck-bonds-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const gsSrc = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

function makeEl() {
  const classes = new Set();
  const el = {
    hidden: false,
    disabled: false,
    innerText: '',
    textContent: '',
    value: '',
    title: '',
    className: '',
    style: {},
    dataset: {},
    children: [],
    classList: {
      add() { for (const c of arguments) classes.add(c); },
      remove() { for (const c of arguments) classes.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    appendChild(child) { this.children.push(child); return child; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) {
      this._html = String(v);
      this.children = [];
    }
  });
  return el;
}

const els = Object.create(null);
const storage = Object.create(null);
const sandbox = {
  console,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  setInterval: function () { return 0; },
  clearInterval: function () {},
  Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {},
  confirm() { return true; },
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
  globalThis.__deckTest = {
    normalizeBattleDeck,
    getTeamCandidateIds,
    evaluateTeamBonds,
    applyDefMitigation,
    addMonsterToBattleDeck,
    removeMonsterFromBattleDeck,
    moveBattleDeckSlot,
    moveSelectedTeamSlot,
    openTeamSelect,
    loadPlayerActiveMonster,
    listOwnedBeastsForPvp,
    mergeProgressProfiles,
    profileForCloud,
    renderBattleDeckPanel,
    setUser(u) { currentUser = u; },
    user() { return currentUser; },
    selectedTeam() { return selectedBattleTeam.slice(); },
    activePlayer() { return activePlayerMonster; },
    availChildren() { return (document.getElementById('team-available-monsters').children || []).length; }
  };
`, sandbox, { filename: 'index.html' });

const api = sandbox.__deckTest;

// 1. normalizeBattleDeck: max 6, deduped, strips unowned
const ownedSample = ['fire_base', 'water_base', 'grass_base', 'thunder_base', 'sh1', 'sh3', 'sh9', 'sh15']
  .map(id => ({ id, level: 10, exp: 0 }));
const normalized = api.normalizeBattleDeck(
  ['sh1', 'fake_id', 'sh1', 'fire_base', 'water_base', 'grass_base', 'sh3', 'sh9', 'sh15'],
  ownedSample
);
assert(normalized.length === 6, 'battleDeck capped at 6 unique owned cards');
assert(normalized.join(',') === 'sh1,fire_base,water_base,grass_base,sh3,sh9', 'deck preserves order and strips duplicates/unowned');

// 2. User deck CRUD + order swap + candidate restriction in Training / Ranked / PvP
api.setUser({
  nickname: '測試生',
  className: '5A',
  gold: 500,
  expPacks: 5,
  rankScore: 0,
  ownedMonsters: ownedSample.slice(),
  battleDeck: []
});

// When deck is empty, all 8 owned monsters are candidates
assert(api.getTeamCandidateIds(api.user()).length === 8, 'unset deck falls back to all owned monsters');

// Add 6 monsters and reorder
['sh9', 'sh3', 'sh1', 'fire_base', 'water_base', 'grass_base'].forEach(id => api.addMonsterToBattleDeck(id));
assert(api.user().battleDeck.length === 6, 'added 6 cards to battleDeck');
api.moveBattleDeckSlot(2, -1); // swap sh1 (idx 2) left -> ['sh9', 'sh1', 'sh3', ...]
api.moveBattleDeckSlot(1, -1); // swap sh1 (idx 1) left -> ['sh1', 'sh9', 'sh3', ...]
assert(api.user().battleDeck[0] === 'sh1' && api.user().battleDeck[1] === 'sh9', 'moveBattleDeckSlot swaps order cleanly');

// Training modal only shows those 6 cards, pre-picks top 2 in order
api.openTeamSelect('G5_unit1', false);
assert(api.availChildren() === 6, 'training modal restricts choices strictly to the 6-card deck');
assert(api.selectedTeam().join(',') === 'sh1,sh9', 'training pre-fills top 2 in deck order');
api.moveSelectedTeamSlot(0, 1);
assert(api.selectedTeam().join(',') === 'sh9,sh1', 'selected team slots can swap order in modal');

// Ranked modal pre-picks top 3 in deck order from the 6 cards
api.openTeamSelect('ranked_mode', true, 12);
assert(api.availChildren() === 6, 'ranked modal restricts choices strictly to the 6-card deck');
assert(api.selectedTeam().join(',') === 'sh1,sh9,sh3', 'ranked pre-fills top 3 in deck order');

// PvP roster filters to the 6-card deck
const pvpList = api.listOwnedBeastsForPvp();
assert(pvpList.length === 6, 'PvP roster filters strictly to the 6-card deck when configured');
assert(!pvpList.some(b => b.id === 'sh15' || b.id === 'thunder_base'), 'PvP excludes owned cards outside the 6-card deck');

// 3. Bonds evaluation: Dragon Ancients + Starter Trinity + Water Resonance
const bondRes = api.evaluateTeamBonds(['sh1', 'sh3', 'sh9', 'fire_base', 'water_base', 'grass_base']);
assert(bondRes.active.some(b => b.id === 'dragon_ancients' && b.atkPct === 18 && b.defPct === 12), '太古龍魂 3/3 bond activates');
assert(bondRes.active.some(b => b.id === 'starter_trinity' && b.atkPct === 12 && b.defPct === 14), '御三家齊心 3/3 bond activates');
assert(bondRes.active.some(b => b.id === 'elem_water' && b.atkPct === 6 && b.defPct === 12), '潮汐共鳴×3 (sh1+sh9+water_base) activates');
assert(bondRes.active.some(b => b.id === 'elem_fire' && b.atkPct === 8 && b.defPct === 4), '烈焰共鳴×2 (sh3+fire_base) activates');
assert(bondRes.atkPct === 30 && bondRes.defPct === 30, 'total bond bonuses respect 30% safety cap');

// Codex safety: unowned names never leak in deck panel or near hints
api.setUser({
  nickname: '新手',
  className: '1A',
  gold: 0,
  expPacks: 0,
  rankScore: 0,
  ownedMonsters: [{ id: 'st_elden', level: 1, exp: 0 }],
  battleDeck: ['st_elden']
});
api.renderBattleDeckPanel();
const panelHtml = els['monster-deck-panel'].innerHTML;
assert(!panelHtml.includes('奧瑞利安') && !panelHtml.includes('season_aurelion'), 'deck panel does not leak unowned partner names');

// 4. Battle load applies bonds + DEF mitigation softens hits
api.setUser({
  nickname: '戰士',
  className: '5A',
  ownedMonsters: [
    { id: 'sh15', level: 10, exp: 0 },
    { id: 'sh16', level: 10, exp: 0 },
    { id: 'sh17', level: 10, exp: 0 },
    { id: 'sh18', level: 10, exp: 0 }
  ],
  battleDeck: ['sh15', 'sh16', 'sh17', 'sh18']
});
api.openTeamSelect('G5_unit1', false);
api.loadPlayerActiveMonster();
const ap = api.activePlayer();
assert(ap.atk > ap.baseAtk && ap.def > ap.baseDef, 'loadPlayerActiveMonster applies bond ATK & DEF buffs');
assert(api.applyDefMitigation(100, 130) < 100 && api.applyDefMitigation(100, 130) >= 70, 'DEF reduces damage cleanly up to 30% cap');
assert(api.applyDefMitigation(100, 0) === 100, '0 DEF applies no mitigation');

// 5. Client & Apps Script cloud sync preserve battleDeck
const localProf = {
  nickname: '雲端生',
  updatedAt: '2026-12-03T10:00:00Z',
  ownedMonsters: ownedSample.slice(),
  battleDeck: ['sh9', 'sh1', 'fire_base']
};
const cloudProf = {
  nickname: '雲端生',
  updatedAt: '2026-12-03T09:00:00Z',
  ownedMonsters: ownedSample.slice(),
  battleDeck: ['water_base', 'grass_base']
};
const mergedClient = api.mergeProgressProfiles(localProf, cloudProf);
assert(mergedClient.battleDeck.join(',') === 'sh9,sh1,fire_base', 'client merge keeps newer local battleDeck');
const cloudOut = api.profileForCloud(localProf);
assert(Array.isArray(cloudOut.battleDeck) && cloudOut.battleDeck.join(',') === 'sh9,sh1,fire_base', 'profileForCloud includes sanitized battleDeck');

// Apps Script sanitizeBattleDeck_
const gsCtx = { console, Math, Date, JSON, Object, Array, String, Number, isFinite };
vm.createContext(gsCtx);
vm.runInContext(gsSrc, gsCtx, { filename: 'sheets-bridge-Code.gs' });
const gsSanitized = gsCtx.sanitizeBattleDeck_(['sh1', 'bad<id>', 'sh1', 'sh3'], ownedSample);
assert(gsSanitized.join(',') === 'sh1,sh3', 'Code.gs sanitizeBattleDeck_ cleans and dedupes deck');

if (process.exitCode) {
  console.error('team deck and bonds checks failed');
} else {
  console.log('team deck and bonds checks passed');
}
