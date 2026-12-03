/**
 * 每日任務方案 B：雙機同步、伺服器香港時間計日、伺服器發包同防篡改檢查。
 * 同時測試 sheets-bridge-Code.gs 同 index.html 客戶端合併邏輯。
 *
 * node scripts/daily-missions-sync-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const gs = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}

// 1) Apps Script vm sandbox
const gsCtx = {
  console,
  Date,
  Math,
  JSON,
  Number,
  String,
  Boolean,
  Object,
  Array,
  isFinite,
  RegExp
};
vm.createContext(gsCtx);
vm.runInContext(gs, gsCtx);

const hkDayDec2 = new Date('2026-12-02T15:59:30Z'); // 23:59:30 HKT Dec 2
const hkDayDec3 = new Date('2026-12-02T16:00:30Z'); // 00:00:30 HKT Dec 3
assert(gsCtx.todayHK_(hkDayDec2) === '2026-12-02', 'server todayHK_ 15:59Z is Dec 2');
assert(gsCtx.todayHK_(hkDayDec3) === '2026-12-03', 'server todayHK_ 16:00Z is Dec 3');

// Server-managed initial login mission grant
const firstSave = gsCtx.reconcileSavedProfileDetailed_(
  {
    gold: 1000,
    expPacks: 2,
    rankScore: 0,
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }]
  },
  {
    gold: 1000,
    expPacks: 2,
    rankScore: 0,
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }],
    dailyMissions: {
      date: '2026-12-03',
      progress: { login: 1 },
      claimed: { login: true },
      paid: {},
      serverManaged: true
    }
  },
  hkDayDec3,
  'user_test1'
);
assert(firstSave.grantedMissionPacks === 10, 'first login mission grants 10 packs on server');
assert(firstSave.profile.expPacks === 12, 'expPacks becomes 12 on server');
assert(firstSave.profile.dailyMissions.paid.login === true, 'server marks login paid');
assert(!firstSave.tamperClamped, 'legitimate first mission is not flagged tamper');

// Second iPad tries to claim login again same day
const secondIpadSave = gsCtx.reconcileSavedProfileDetailed_(
  firstSave.profile,
  {
    gold: 1000,
    expPacks: 12,
    rankScore: 0,
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }],
    dailyMissions: {
      date: '2026-12-03',
      progress: { login: 1 },
      claimed: { login: true },
      paid: {},
      serverManaged: true
    }
  },
  hkDayDec3,
  'user_test1'
);
assert(secondIpadSave.grantedMissionPacks === 0, 'second iPad login does not grant again');
assert(secondIpadSave.profile.expPacks === 12, 'second iPad keeps expPacks at 12');

// Stale iPad B (offline before login was paid on iPad A, expPacks=2, paid={}) saves
const staleIpadSave = gsCtx.reconcileSavedProfileDetailed_(
  firstSave.profile,
  {
    gold: 1000,
    expPacks: 2,
    rankScore: 0,
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }],
    dailyMissions: {
      date: '2026-12-03',
      progress: { login: 1, training: 1 },
      claimed: { login: true, training: true },
      paid: {},
      serverManaged: true
    }
  },
  hkDayDec3,
  'user_test1'
);
assert(staleIpadSave.grantedMissionPacks === 10, 'stale iPad B still earns training +10 without double login');
assert(staleIpadSave.profile.expPacks === 22, 'stale iPad B preserves iPad A login +10 and adds training +10 -> 22, got ' + staleIpadSave.profile.expPacks);

// Client clears paid/claimed and spoofs clock to tomorrow 2026-12-04
const spoofTomorrow = gsCtx.reconcileSavedProfileDetailed_(
  staleIpadSave.profile,
  {
    gold: 1000,
    expPacks: 22,
    rankScore: 0,
    lastDailyClaimDate: '2026-12-04',
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }],
    dailyMissions: {
      date: '2026-12-04',
      progress: { login: 1, training: 1, tower: 1 },
      claimed: { login: true, training: true, tower: true },
      paid: { login: true, training: true, tower: true },
      serverManaged: true
    }
  },
  hkDayDec3,
  'user_test1'
);
assert(spoofTomorrow.grantedMissionPacks === 0, 'spoofed tomorrow date earns 0 packs');
assert(spoofTomorrow.tamperClamped === true, 'spoofed future dailyClaimDate is clamped');
assert(spoofTomorrow.profile.dailyMissions.date === '2026-12-03', 'server enforces todayHK_ 2026-12-03');
assert(spoofTomorrow.profile.dailyMissions.paid.tower === false, 'spoofed paid flags from client are ignored');
assert(spoofTomorrow.profile.dailyMissions.paid.login === true && spoofTomorrow.profile.dailyMissions.paid.training === true, 'stored paid flags for today remain');
assert(spoofTomorrow.profile.lastDailyClaimDate !== '2026-12-04', 'future lastDailyClaimDate is rejected');

// Tampering expPacks, gold, rankScore, and isAdmin directly in DevTools
const tamperAttempt = gsCtx.reconcileSavedProfileDetailed_(
  staleIpadSave.profile,
  {
    gold: 999999,
    expPacks: 9999,
    rankScore: 88888,
    isAdmin: true,
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }],
    dailyMissions: {
      date: '2026-12-03',
      progress: { login: 1, training: 1, correct: 5 },
      claimed: { login: true, training: true, correct: true },
      paid: { login: true, training: true },
      serverManaged: true
    }
  },
  hkDayDec3,
  'user_test1'
);
assert(tamperAttempt.tamperClamped === true, 'excessive expPacks/gold/rank jump is clamped');
assert(tamperAttempt.profile.gold === 1000 + 5000, 'gold clamped to stored + max delta');
assert(tamperAttempt.profile.expPacks === 22 + 20 + 10, 'expPacks clamped to battle buffer + newly earned mission 10, got ' + tamperAttempt.profile.expPacks);
assert(tamperAttempt.profile.rankScore === 2000, 'rankScore clamped to stored + max rank delta');
assert(tamperAttempt.profile.isAdmin === undefined, 'non-admin student cannot self-promote isAdmin');

// Legitimate gacha 10-pull (2000 gold -> up to 50 duplicate packs)
const legitGacha = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 3000, expPacks: 10, rankScore: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }] },
  { gold: 1000, expPacks: 60, rankScore: 0, ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }] },
  hkDayDec3,
  'user_test2'
);
assert(!legitGacha.tamperClamped && legitGacha.profile.expPacks === 60, 'legitimate gacha 10-pull duplicates (+50 packs for -2000 gold) are allowed');

// 2) Client index.html sandbox: server clock sync + server-managed noteDailyMission + mergeCloudProfileIntoCurrentUser
function makeEl() {
  const el = {
    hidden: true, textContent: '', innerText: '', innerHTML: '', className: '',
    value: 0, style: {}, children: [], attrs: Object.create(null),
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    addEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; }
  };
  Object.defineProperty(el, 'firstChild', { get() { return el.children[0] || null; } });
  el.classList = {
    add(n) { if (n === 'hidden') el.hidden = true; },
    remove(n) { if (n === 'hidden') el.hidden = false; },
    toggle() {},
    contains(n) { return n === 'hidden' ? el.hidden : false; }
  };
  return el;
}

const els = Object.create(null);
const storage = Object.create(null);
const toasts = [];
let lastBridgeBody = null;
const clientCtx = {
  console, Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  setTimeout: function () { return 0; },
  clearTimeout: function () {},
  setInterval: function () { return 0; },
  clearInterval: function () {},
  alert() {},
  confirm() { return false; },
  performance: { now() { return 0; } },
  navigator: { userAgent: 'node' },
  fetch: async function (_url, opts) {
    lastBridgeBody = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      text: async function () {
        return JSON.stringify({
          ok: true,
          serverNowMs: hkDayDec3.getTime(),
          serverDateHK: '2026-12-03',
          dailyMissionsServerManaged: true
        });
      }
    };
  },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem(k, v) { storage[k] = String(v); },
    removeItem(k) { delete storage[k]; }
  },
  document: {
    getElementById(id) { if (!els[id]) els[id] = makeEl(); return els[id]; },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    createElement() { return makeEl(); },
    addEventListener() {},
    documentElement: makeEl(),
    body: makeEl(),
    visibilityState: 'visible'
  }
};
clientCtx.window = clientCtx;
clientCtx.globalThis = clientCtx;
vm.createContext(clientCtx);

const logicAt = html.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
const scriptStart = html.indexOf('<script>', logicAt) + '<script>'.length;
const scriptEnd = html.lastIndexOf('</script>');
vm.runInContext(html.slice(scriptStart, scriptEnd) + `
  showSyncToast = function (m) { globalThis.__toasts.push(String(m)); };
  globalThis.__toasts = [];
  globalThis.__api = {
    callBridge: callBridge,
    setState(u, key, pwd, managed) {
      currentUser = u;
      activeUserKey = key;
      activePassword = pwd;
      dailyMissionsServerManaged = !!managed;
    },
    user() { return currentUser; },
    today() { return dailyMissionToday(); },
    note(id, n) { return noteDailyMission(id, n); },
    mergeCloud(p, meta) { return mergeCloudProfileIntoCurrentUser(p, meta); },
    merge(a, b, opts) { return mergeProgressProfiles(a, b, opts); },
    forCloud(u) { return profileForCloud(u); },
    serverManaged() { return dailyMissionsServerManaged; },
    skew() { return serverSeasonSkewMs; }
  };
`, clientCtx, { filename: 'index.html' });

(async function runClientChecks() {
  const api = clientCtx.__api;
  // Sync server clock via callBridge when device clock is spoofed by +2 days
  await api.callBridge({ action: 'login' });
  assert(api.serverManaged() === true, 'callBridge detects dailyMissionsServerManaged');
  // Test server skew calculation directly with spoofed Date.now offset
  const skew = hkDayDec3.getTime() - Date.now();
  assert(Math.abs(api.skew() - skew) < 5000, 'callBridge syncs serverSeasonSkewMs');
  assert(api.today() === '2026-12-03', 'dailyMissionToday uses synced server HK date');

  // In server-managed cloud mode, completing a mission does NOT self-mint expPacks locally
  const stu = {
    nickname: '雲端小明',
    school: '測試小學',
    className: '5A',
    classNo: 1,
    gold: 1000,
    expPacks: 2,
    rankScore: 0,
    ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }]
  };
  api.setState(stu, 'user_雲端小明', 'pw123', true);
  api.note('login', 1);
  assert(api.user().expPacks === 2, 'cloud server-managed mode does not self-mint expPacks before server confirms');
  assert(api.user().dailyMissions.claimed.login === true, 'client marks login claimed locally');
  const cloudPayload = api.forCloud(api.user());
  assert(cloudPayload.dailyMissions.serverManaged === true, 'profileForCloud tags dailyMissions.serverManaged');

  // Feed 1 pack while save is in flight (2 -> 1, Lv 1 -> Lv 2), then server save returns +10 mission packs (12, Lv 1)
  api.user().expPacks = 1;
  api.user().ownedMonsters[0].level = 2;
  api.mergeCloud(
    {
      gold: 1000,
      expPacks: 12,
      rankScore: 0,
      ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }],
      dailyMissions: {
        date: '2026-12-03',
        progress: { login: 1 },
        claimed: { login: true },
        paid: { login: true }
      },
      updatedAt: new Date(Date.now() + 10000).toISOString()
    },
    { grantedMissionPacks: 10, grantedMissionIds: ['login'] }
  );
  assert(api.user().expPacks === 11, 'in-flight monster feed + server mission grant conserves packs (2 - 1 + 10 = 11), got ' + api.user().expPacks);
  assert(api.user().dailyMissions.paid.login === true, 'client receives server paid.login flag');

  // Server tamperClamped response forces client back down to clamped server values
  api.user().expPacks = 9999;
  api.user().gold = 99999;
  api.mergeCloud(
    {
      gold: 6000,
      expPacks: 31,
      rankScore: 0,
      ownedMonsters: [{ id: 'fire_base', level: 2, exp: 0 }],
      dailyMissions: api.user().dailyMissions,
      updatedAt: new Date(Date.now() + 20000).toISOString()
    },
    { tamperClamped: true, grantedMissionPacks: 0 }
  );
  assert(api.user().expPacks === 31 && api.user().gold === 6000, 'tamperClamped server response resets tampered local values');

  if (failed) {
    console.error(failed + ' failed');
    process.exit(1);
  }
  console.log('daily missions sync & anti-tamper ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
