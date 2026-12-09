/**
 * Audit Fixes Regression Test (Batch A2: Frontend Logic, Security & iPad HTML)
 * Pure Node test — verifies both static HTML/CSS/JS invariants and runtime behavior
 * (wrong-note drill lock, battle timer cleanup, shared-iPad saveKey guard,
 * postMessage hardening, PvP matchOver socket close, ranch demo classmates preservation).
 *
 * node scripts/audit-fixes-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const pvpJs = fs.readFileSync(path.join(root, 'pvp-peer.js'), 'utf8');
const ranchHtml = fs.readFileSync(path.join(root, 'ranch', 'index.html'), 'utf8');

let passCount = 0;
let failCount = 0;

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    failCount++;
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
    passCount++;
  }
}

function extractFunction(src, fnName) {
  const re = new RegExp(`function\\s+${fnName}\\s*\\(`);
  const m = re.exec(src);
  if (!m) throw new Error('Function not found: ' + fnName);
  const start = m.index;
  const braceStart = src.indexOf('{', start);
  let depth = 0;
  let inStr = null;
  let escaped = false;
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      inStr = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('Unclosed function: ' + fnName);
}

// ---------------------------------------------------------------------------
// 1. Static HTML / CSS / Security checks in index.html
// ---------------------------------------------------------------------------
assert(
  /<meta\s+name="viewport"\s+content="[^"]*viewport-fit=cover[^"]*"/i.test(indexHtml),
  'index.html viewport meta includes viewport-fit=cover'
);

const styleStart = indexHtml.indexOf('<style>');
const styleEnd = indexHtml.indexOf('</style>');
const headStyle = indexHtml.slice(styleStart, styleEnd);
const requiredHiddenIds = [
  '#ranked-result-modal.hidden',
  '#training-result-modal.hidden',
  '#monster-evo-modal.hidden',
  '#monster-upgrade-confirm-modal.hidden',
  '#wrong-note-modal.hidden',
  '#achievements-modal.hidden',
  '#gacha-vfx-overlay.hidden',
  '#view-grade-boards.hidden',
  '#view-gacha.hidden',
  '#view-adventure.hidden',
  '#view-training.hidden',
  '#view-battle.hidden',
  '#view-temple.hidden',
  '#view-temple-star.hidden',
  '#view-temple-shanhai.hidden',
  '#view-desert.hidden'
];
requiredHiddenIds.forEach(sel => {
  assert(headStyle.includes(sel), 'first-party-room-hide includes ' + sel);
});
assert(!/(^|[{},;\s])\.hidden\s*\{/.test(headStyle), 'no bare .hidden rule in index.html head style');

assert(/<audio\s+id="bgm-audio"[^>]*preload="none"/.test(indexHtml), '#bgm-audio uses preload="none"');
assert(/<audio\s+id="battle-bgm-audio"[^>]*preload="none"/.test(indexHtml), '#battle-bgm-audio uses preload="none"');
assert(!indexHtml.includes('src="背景音樂.mp3"'), 'dead 背景音樂.mp3 fallback removed');
assert(!indexHtml.includes('src="背景音樂.wav"'), 'dead 背景音樂.wav fallback removed');
assert(!indexHtml.includes('src="背景音樂.m4a"'), 'dead 背景音樂.m4a fallback removed');

assert(!indexHtml.includes("getElementById('main-cover-img')"), 'dead #main-cover-img lookup removed');
assert(indexHtml.includes('document.exitFullscreen().then(') && /exitFullscreen\(\)\.then\([\s\S]{0,120}\)\.catch\(/.test(indexHtml), 'document.exitFullscreen() has .catch()');
assert(!indexHtml.includes('min-h-[32px] inline-flex items-center justify-center text-[11px] font-bold text-rose-200'), 'team-select remove button no longer min-h-[32px]');
assert(indexHtml.includes('min-h-[44px] inline-flex items-center justify-center text-[11px] font-bold text-rose-200'), 'team-select remove button bumped to min-h-[44px]');

// postMessage hardening
const shardIdx = indexHtml.indexOf("msg.type !== 'mmg_rpg_shard_gain'");
const shardBlock = indexHtml.slice(shardIdx - 120, shardIdx + 600);
assert(shardBlock.includes('ev.source !== desertFrame.contentWindow'), 'mmg_rpg_shard_gain verifies ev.source === desertFrame.contentWindow');
assert(shardBlock.includes('ev.origin !== location.origin'), 'mmg_rpg_shard_gain verifies same-origin');
assert(shardBlock.includes('Math.min(5, Math.max(1,'), 'mmg_rpg_shard_gain caps amount at 5');

const ranchMsgIdx = indexHtml.indexOf("msg.type !== 'ranch:ready'");
const ranchMsgBlock = indexHtml.slice(ranchMsgIdx, ranchMsgIdx + 700);
assert(
  ranchMsgBlock.includes('if (!rf || !rf.contentWindow) return;') &&
  ranchMsgBlock.includes('ev.source !== rf.contentWindow') &&
  ranchMsgBlock.includes('ev.origin !== location.origin'),
  'ranch postMessage listener requires rf && rf.contentWindow, ev.source === rf.contentWindow, and same-origin'
);

// Demo mode skips fetchRanchClassPeersAsync
assert(indexHtml.includes('if (!isClassroomDemoMode) fetchRanchClassPeersAsync(ranchFrame);'), 'sendRanchInitToFrame skips fetchRanchClassPeersAsync in demo mode');
assert(indexHtml.includes('if (isClassroomDemoMode || !SHEET_REPORT_URL'), 'fetchRanchClassPeersAsync returns early in demo mode');

// ---------------------------------------------------------------------------
// 2. Static checks in pvp-peer.js & ranch/index.html
// ---------------------------------------------------------------------------
const onCloseIdx = pvpJs.indexOf('socket.onclose = function ()');
const onCloseBlock = pvpJs.slice(onCloseIdx, onCloseIdx + 450);
assert(onCloseBlock.includes('if (state.matchOver)') && onCloseBlock.includes('paintRematch()'), 'pvp-peer.js socket.onclose guards state.matchOver and preserves result screen');

assert(/@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*?\.back-lobby-btn[\s\S]*?\.gender-tab[\s\S]*?min-height:\s*44px[\s\S]*?\.decor-remove-btn::before/.test(ranchHtml), 'ranch/index.html pointer:coarse covers .back-lobby-btn, .gender-tab, and .decor-remove-btn::before');
assert(/defaultSpawn:\s*\{\s*x:\s*56\.5,\s*y:\s*55\.5\s*\}/.test(ranchHtml), 'ranch/index.html hub defaultSpawn offset away from 星軌書屋 label');
assert(ranchHtml.includes('if (Array.isArray(msg.classmates) && (msg.classmates.length || !isDemoMode)) classPeers = msg.classmates;'), 'ranch/index.html preserves demo classmates on empty ranch:classUpdate');
assert(ranchHtml.includes('id="unlockOutfitImg"') && /id="unlockOutfitImg"[^>]*loading="lazy"[^>]*decoding="async"/.test(ranchHtml), 'ranch/index.html offscreen unlock image has loading="lazy" decoding="async"');

// ---------------------------------------------------------------------------
// 3. Runtime VM test: Wrong-note drill lock prevents double gold & timer race
// ---------------------------------------------------------------------------
(function testWrongNoteDrillLock() {
  const fns = [
    extractFunction(indexHtml, 'clearWrongNoteDrillTimer'),
    extractFunction(indexHtml, 'closeWrongNoteModal'),
    extractFunction(indexHtml, 'renderWrongNoteList'),
    extractFunction(indexHtml, 'startWrongNoteDrill'),
    extractFunction(indexHtml, 'renderWrongNoteDrillQuestion'),
    extractFunction(indexHtml, 'submitWrongNoteDrillAnswer')
  ].join('\n');

  const scheduled = new Map();
  let nextTid = 1;
  const removedIds = [];
  const fakeBtns = [{ disabled: false }, { disabled: false }];
  const fakeGoBtn = { disabled: false };
  const fakeInput = { disabled: false };
  const fakeFb = { innerHTML: '' };
  const fakeModal = { classList: { add() {}, remove() {} } };

  const ctx = vm.createContext({
    wrongNoteDrillQueue: [{ id: 'q1', prompt: '2+2=?', correctAnswer: '4', options: ['3', '4'], source: '訓練場' }],
    wrongNoteDrillIndex: 0,
    wrongNoteDrillSolved: 0,
    wrongNoteDrillLocked: false,
    wrongNoteDrillTimer: null,
    currentUser: { nickname: '小明', gold: 100, expPacks: 0 },
    window: {
      WrongNote: {
        removeNote(nick, id) { removedIds.push(id); },
        loadNotebook() { return []; },
        escHtml(s) { return String(s); }
      }
    },
    document: {
      getElementById(id) {
        if (id === 'wn-drill-opts') return { querySelectorAll() { return fakeBtns; } };
        if (id === 'wn-drill-go') return fakeGoBtn;
        if (id === 'wn-drill-input') return fakeInput;
        if (id === 'wn-drill-feedback') return fakeFb;
        if (id === 'wrong-note-modal') return fakeModal;
        return null;
      }
    },
    saveCurrentUserData() {},
    updateUserDashboardUI() {},
    refreshWrongNoteButton() {},
    playSFX() {},
    setTimeout(fn, ms) {
      const id = nextTid++;
      scheduled.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      scheduled.delete(id);
    }
  });

  vm.runInContext(fns, ctx);

  // Rapid triple submit of correct answer
  ctx.submitWrongNoteDrillAnswer('4');
  ctx.submitWrongNoteDrillAnswer('4');
  ctx.submitWrongNoteDrillAnswer('4');

  assert(ctx.currentUser.gold === 120, 'wrong-note drill rapid submit awards +20 gold only once (got ' + ctx.currentUser.gold + ')');
  assert(ctx.wrongNoteDrillSolved === 1, 'wrong-note drill rapid submit increments solved only once');
  assert(removedIds.length === 1, 'wrong-note drill removes note only once');
  assert(fakeBtns.every(b => b.disabled === true) && fakeGoBtn.disabled === true, 'wrong-note drill disables option and submit buttons during feedback delay');
  assert(scheduled.size === 1, 'exactly one next-question timer scheduled');

  // Closing modal cancels the pending timer
  ctx.closeWrongNoteModal();
  assert(scheduled.size === 0, 'closeWrongNoteModal clears pending wrongNoteDrillTimer');
  assert(ctx.wrongNoteDrillLocked === false, 'closeWrongNoteModal resets wrongNoteDrillLocked');
})();

// ---------------------------------------------------------------------------
// 4. Runtime VM test: Battle timer cleanup & handleVictory null-user guard
// ---------------------------------------------------------------------------
(function testBattleTimerCleanup() {
  const fns = [
    extractFunction(indexHtml, 'cleanupActiveBattleTimers'),
    extractFunction(indexHtml, 'handleVictory')
  ].join('\n');

  const clearedIntervals = [];
  const clearedTimeouts = [];
  let stopSpeechCalled = 0;
  let transientCleared = 0;

  const ctx = vm.createContext({
    bossTimer: 101,
    adventureClock: 202,
    pendingNextQuestionTimer: 303,
    battleSettled: false,
    currentUser: null,
    isClimbMode: false,
    adventureTowerId: null,
    battleRewardGranted: false,
    window: {
      StudyTools: {
        stopSpeech() { stopSpeechCalled++; }
      }
    },
    clearInterval(id) { clearedIntervals.push(id); },
    clearTimeout(id) { clearedTimeouts.push(id); },
    clearBattleTransientUi() { transientCleared++; }
  });

  vm.runInContext(fns, ctx);

  ctx.cleanupActiveBattleTimers();
  assert(clearedIntervals.includes(101) && ctx.bossTimer === null, 'cleanupActiveBattleTimers clears bossTimer');
  assert(clearedIntervals.includes(202) && ctx.adventureClock === null, 'cleanupActiveBattleTimers clears adventureClock');
  assert(clearedTimeouts.includes(303) && ctx.pendingNextQuestionTimer === null, 'cleanupActiveBattleTimers clears pendingNextQuestionTimer');
  assert(ctx.battleSettled === true, 'cleanupActiveBattleTimers sets battleSettled = true');
  assert(stopSpeechCalled === 1, 'cleanupActiveBattleTimers calls StudyTools.stopSpeech()');

  let threw = false;
  try {
    ctx.handleVictory();
  } catch (e) {
    threw = true;
  }
  assert(!threw, 'handleVictory() safely returns without throwing when currentUser is null');

  // Verify switchView and logout call cleanupActiveBattleTimers
  const switchViewSrc = extractFunction(indexHtml, 'switchView');
  const logoutSrc = extractFunction(indexHtml, 'logout');
  assert(switchViewSrc.includes('cleanupActiveBattleTimers()'), 'switchView() calls cleanupActiveBattleTimers() when leaving battle');
  assert(logoutSrc.includes('cleanupActiveBattleTimers()'), 'logout() calls cleanupActiveBattleTimers()');
})();

// ---------------------------------------------------------------------------
// 5. Runtime VM test: Shared-iPad cloudSaveCurrentUserNow saveKey guard
// ---------------------------------------------------------------------------
(async function testSharedIpadCloudSaveGuard() {
  const fnSrc = extractFunction(indexHtml, 'cloudSaveCurrentUserNow');

  let resolveBridge;
  let rejectBridge;
  let mergedCalls = 0;
  let noCorsPayloads = [];

  const ctx = vm.createContext({
    isClassroomDemoMode: false,
    SHEET_REPORT_URL: 'https://example.test/bridge',
    currentUser: { nickname: 'StudentA', gold: 500 },
    activeUserKey: 'user_StudentA',
    activePassword: 'pwdA',
    cloudSaveInFlight: false,
    cloudSavePending: false,
    profileForCloud(u) { return JSON.parse(JSON.stringify(u)); },
    callBridge() {
      return new Promise((res, rej) => { resolveBridge = res; rejectBridge = rej; });
    },
    mergeCloudProfileIntoCurrentUser() { mergedCalls++; },
    handleCloudAccountGone() {},
    fetch(url, opts) {
      noCorsPayloads.push(JSON.parse(opts.body));
      return Promise.resolve();
    },
    setTimeout() {}
  });

  vm.runInContext(fnSrc, ctx);

  // Case A: Student A starts save, then Student B logs in before bridge resolves
  ctx.cloudSaveCurrentUserNow();
  ctx.currentUser = { nickname: 'StudentB', gold: 10 };
  ctx.activeUserKey = 'user_StudentB';
  ctx.activePassword = 'pwdB';
  resolveBridge({ ok: true, profile: { nickname: 'StudentA', gold: 999 } });
  await new Promise(r => setImmediate(r));

  assert(mergedCalls === 0, 'in-flight cloudSave for Student A does NOT merge into Student B after account switch');
  assert(ctx.currentUser.nickname === 'StudentB' && ctx.currentUser.gold === 10, 'Student B profile remains untouched');

  // Case B: Student A starts save, logs out, and bridge rejects -> fallbackNoCorsSave uses captured snapshot/key/pwd
  ctx.currentUser = { nickname: 'StudentA', gold: 777 };
  ctx.activeUserKey = 'user_StudentA';
  ctx.activePassword = 'pwdA';
  ctx.cloudSaveCurrentUserNow();
  ctx.currentUser = null;
  ctx.activeUserKey = null;
  ctx.activePassword = null;
  rejectBridge(new Error('network down'));
  await new Promise(r => setImmediate(r));

  assert(noCorsPayloads.length === 1, 'fallbackNoCorsSave sends captured snapshot on network error');
  assert(
    noCorsPayloads[0].key === 'user_StudentA' &&
    noCorsPayloads[0].password === 'pwdA' &&
    noCorsPayloads[0].profile.gold === 777,
    'fallbackNoCorsSave sends Student A captured key, password, and snapshot after logout'
  );

  // ---------------------------------------------------------------------------
  // 6. Runtime check: Ranch demo classmates preservation
  // ---------------------------------------------------------------------------
  const demoPeers = [{ nickname: '小晴' }, { nickname: '阿豪' }];
  function applyClassUpdate(isDemoMode, currentPeers, msg) {
    let classPeers = currentPeers.slice();
    if (Array.isArray(msg.classmates) && (msg.classmates.length || !isDemoMode)) classPeers = msg.classmates;
    else if (isDemoMode && !classPeers.length) classPeers = demoPeers.slice();
    return classPeers;
  }
  assert(applyClassUpdate(true, demoPeers, { classmates: [] }).length === 2, 'ranch demo mode preserves demo classmates on empty ranch:classUpdate');
  assert(applyClassUpdate(false, demoPeers, { classmates: [] }).length === 0, 'ranch non-demo mode updates classmates to [] on empty ranch:classUpdate');

  console.log(`\nSummary: ${passCount} passed, ${failCount} failed`);
})();
