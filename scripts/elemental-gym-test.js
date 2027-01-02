/**
 * 八大元素道館（Elemental Gym）完整純 Node 驗證：
 * 1. 大廳「冒險塔」改為「元素道館」入口，8 座道館（5 層＋無限）取代原四神塔
 * 2. 8 大數學分佈產生器數學正確性（加/減/乘/除/四則混合/比大小/數列規律/本年級混合題）
 * 3. 每場限時 120 秒、答錯扣 3 秒、倒數歸零結算
 * 4. 防壟斷規則：每人最多同時佔 2 座道館＋釋放交換＋每週一 00:00 (HKT) 重置
 * 5. sheets-bridge-Code.gs 伺服器端 ScriptLock、帳密驗證、管理員排除、防刷上限
 *
 * node scripts/elemental-gym-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const html = require('./read-site-source').readCombinedIndexHtml(root);
const css = fs.readFileSync(path.join(root, 'main.css'), 'utf8');
const gsSrc = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

// 1. Lobby & 8 Elemental Gyms DOM/CSS checks
const advBtn = html.match(/<button[^>]*island-hotspot--adventure[\s\S]*?<\/button>/);
assert(advBtn && advBtn[0].includes('>元素道館<') && advBtn[0].includes('onclick="enterAdventure()"'), 'lobby adventure hotspot renamed to 元素道館');
assert(html.includes('id="adventure-result-throne"') && html.includes('#adventure-result-throne.hidden,'), 'result modal throne panel and hidden CSS present');
assert(html.includes('id="gym-weekly-summary"') && html.includes('id="gym-grade-pills"'), 'weekly summary and grade picker present');

['addition', 'subtraction', 'multiplication', 'division', 'mixed', 'compare', 'sequence', 'gradeMix'].forEach(function (id) {
  assert(html.includes('data-gym-card="' + id + '"'), 'gym hub has card for ' + id);
  assert(html.includes('id="adv-leader-' + id + '"'), 'gym hub has weekly leader badge for ' + id);
  assert(html.includes('id="adv-meta-' + id + '"'), 'gym hub has star meta for ' + id);
});
assert(/@media\s*\(pointer:\s*coarse\)[\s\S]*?\.tower-compare-btn[\s\S]*?min-height:\s*44px/.test(css), 'iPad touch controls >= 44px');

// 2. Load ADVENTURE_TOWER_LOGIC block into VM
const markerA = '/* ADVENTURE_TOWER_LOGIC_START */';
const markerB = '/* ADVENTURE_TOWER_LOGIC_END */';
const start = html.indexOf(markerA);
const end = html.indexOf(markerB);
assert(start >= 0 && end > start, 'ADVENTURE_TOWER_LOGIC markers present');

const ctx = { console, Math, Number, String, Boolean, Object, Array, Date, JSON, isFinite };
vm.createContext(ctx);
vm.runInContext(html.slice(start + markerA.length, end), ctx);

const ids = vm.runInContext('ADVENTURE_TOWER_IDS', ctx);
const towers = vm.runInContext('ADVENTURE_TOWERS', ctx);
assert(ids.length === 8, 'exactly 8 Elemental Gyms configured');

const expectedElem = {
  addition: 'fire',
  subtraction: 'water',
  multiplication: 'grass',
  division: 'thunder',
  mixed: 'fight',
  compare: 'rock',
  sequence: 'psy',
  gradeMix: 'holy'
};
Object.keys(expectedElem).forEach(function (id) {
  assert(ctx.adventureTowerElement(id) === expectedElem[id], id + ' -> ' + expectedElem[id]);
  const t = towers[id];
  assert(t && t.floors.length === 6 && t.floors[5].isEndless === true, id + ' has 5 floors + floor 6 endless');
});

// 3. Verify 4 new math generators mathematically across 50 rounds
function evalMathExpr(prompt) {
  const expr = String(prompt).replace(/=\s*\?/, '').replace(/×/g, '*').replace(/÷/g, '/').trim();
  return Function('"use strict"; return (' + expr + ');')();
}

let mathFails = 0;
for (let i = 0; i < 50; i++) {
  // Mixed (四則混合)
  [ctx.genMixedAddSub, ctx.genMixedMulAdd, ctx.genMixedMulSub, ctx.genMixedParens, ctx.genMixedDivCombo].forEach(function (fn) {
    const q = fn();
    const val = evalMathExpr(q.prompt);
    if (!(Number.isInteger(val) && val >= 0 && String(val) === q.ans)) mathFails++;
  });
  // Compare (比大小)
  [ctx.genCompare2Digit, ctx.genCompare3Digit, ctx.genCompareAddSub, ctx.genCompareMulDiv, ctx.genCompareFracDec].forEach(function (fn) {
    const q = fn();
    const m = String(q.prompt).replace(/^比大小：/, '').split('○');
    if (m.length !== 2 || q.inputMode !== 'compare') { mathFails++; return; }
    const l = evalMathExpr(m[0]);
    const r = evalMathExpr(m[1]);
    const expected = Math.abs(l - r) < 1e-9 ? '=' : (l > r ? '>' : '<');
    if (q.ans !== expected) mathFails++;
  });
  // Sequence (數列規律)
  [ctx.genSeqArithBasic, ctx.genSeqArithStep, ctx.genSeqGeo, ctx.genSeqGrowingDiff, ctx.genSeqAdvanced].forEach(function (fn) {
    const q = fn();
    const n = Number(q.ans);
    if (!(Number.isInteger(n) && n > 0 && q.prompt.includes('找規律'))) mathFails++;
  });
  // Endless for all 8 gyms
  ids.forEach(function (id) {
    const q1 = ctx.genEndlessQuestion(id, 2);
    const q2 = ctx.genEndlessQuestion(id, 9);
    if (!q1 || !q1.prompt || q1.ans == null || !q2 || !q2.prompt || q2.ans == null) mathFails++;
  });
}
assert(mathFails === 0, '50 rounds of all new gym generators (mixed/compare/sequence/gradeMix/endless) verified');

// 4. 120s timer & -3s wrong penalty rules
assert(vm.runInContext('GYM_TIME_LIMIT_SEC', ctx) === 120, 'GYM_TIME_LIMIT_SEC is 120s');
assert(vm.runInContext('GYM_WRONG_TIME_PENALTY_SEC', ctx) === 3, 'GYM_WRONG_TIME_PENALTY_SEC is 3s');
assert(vm.runInContext('GYM_MAX_OCCUPY', ctx) === 2, 'GYM_MAX_OCCUPY is 2 gyms');
assert(ctx.adventureApplyTimePenalty(120, 3) === 117, '120 - 3 = 117s');
assert(ctx.adventureApplyTimePenalty(2, 3) === 0, 'time penalty floors at 0s');
assert(ctx.adventureFormatCountdown(120) === '02:00' && ctx.adventureFormatCountdown(5) === '00:05', 'countdown formats mm:ss');
assert(ctx.adventureBattleShouldEnd(true, 10, 999, 100, 0, 2, 0) === true, 'endless ends when countdown hits 0');
assert(ctx.adventureBattleShouldEnd(false, 2, 30, 100, 0, 2, 0) === true, 'standard floor ends when countdown hits 0');
assert(ctx.adventureBattleShouldEnd(true, 10, 999, 100, 0, 2, 45) === false, 'endless continues while timer > 0 and alive');

// 5. Weekly Monday 00:00 HKT reset boundary
const sunNightHK = new Date('2027-01-03T15:59:59Z'); // 2027-01-03 23:59:59 HKT (Sunday)
const monZeroHK = new Date('2027-01-03T16:00:00Z');  // 2027-01-04 00:00:00 HKT (Monday)
assert(ctx.gymWeekKeyHK(sunNightHK) === '2026-12-28', 'Sunday 23:59:59 HKT stays in 2026-12-28 week');
assert(ctx.gymWeekKeyHK(monZeroHK) === '2027-01-04', 'Monday 00:00:00 HKT flips to new 2027-01-04 week');

// 6. Frontend anti-monopoly & weekly reset logic
let board = {};
const c1 = ctx.evaluateGymThroneClaim(board, { gymId: 'addition', key: 'u_a', nickname: '小明', score: 12, remainingSec: 40 }, '2026-12-28');
assert(c1.status === 'claimed' && c1.heldGyms.length === 1, 'player A claims 1st gym');
board = c1.leaders;

const c2 = ctx.evaluateGymThroneClaim(board, { gymId: 'mixed', key: 'u_a', nickname: '小明', score: 10, remainingSec: 30 }, '2026-12-28');
assert(c2.status === 'claimed' && c2.heldGyms.length === 2, 'player A claims 2nd gym');
board = c2.leaders;

const cDefend = ctx.evaluateGymThroneClaim(board, { gymId: 'addition', key: 'u_a', nickname: '小明', score: 15, remainingSec: 20 }, '2026-12-28');
assert(cDefend.status === 'defended_improved' && cDefend.heldGyms.length === 2 && cDefend.leaders.addition.score === 15, 'player A can improve own gym without hitting 2-gym cap');
board = cDefend.leaders;

const c3Blocked = ctx.evaluateGymThroneClaim(board, { gymId: 'compare', key: 'u_a', nickname: '小明', score: 14, remainingSec: 50 }, '2026-12-28');
assert(c3Blocked.status === 'max_gyms_reached' && c3Blocked.heldGyms.length === 2 && c3Blocked.leaders.compare === null, 'player A blocked from occupying a 3rd gym');

const c3Swap = ctx.evaluateGymThroneClaim(board, { gymId: 'compare', key: 'u_a', nickname: '小明', score: 14, remainingSec: 50, releaseGymId: 'mixed' }, '2026-12-28');
assert(c3Swap.status === 'claimed_with_release' && c3Swap.releasedGymId === 'mixed' && c3Swap.leaders.mixed === null && c3Swap.leaders.compare.key === 'u_a' && c3Swap.heldGyms.length === 2, 'player A swaps mixed for compare and stays at 2 gyms');
board = c3Swap.leaders;

const cTieFail = ctx.evaluateGymThroneClaim(board, { gymId: 'compare', key: 'u_b', nickname: '小紅', score: 14, remainingSec: 45 }, '2026-12-28');
assert(cTieFail.status === 'not_beaten', 'tie score with fewer remaining seconds does not dethrone');

const cTieWin = ctx.evaluateGymThroneClaim(board, { gymId: 'compare', key: 'u_b', nickname: '小紅', score: 14, remainingSec: 55 }, '2026-12-28');
assert(cTieWin.status === 'claimed' && cTieWin.leaders.compare.key === 'u_b', 'tie score with more remaining seconds dethrones incumbent');
board = cTieWin.leaders;

// Monday reset clears all prior week leaders automatically
const cNextWeek = ctx.evaluateGymThroneClaim(board, { gymId: 'addition', key: 'u_c', nickname: '小傑', score: 3, remainingSec: 10 }, '2027-01-04');
assert(cNextWeek.status === 'claimed' && cNextWeek.leaders.addition.key === 'u_c' && cNextWeek.leaders.compare === null, 'new Monday weekKey resets all previous week thrones');

// 6b. Fast * Accurate * Combo * Counter (+15%) scoring formula
assert(vm.runInContext('GYM_BASE_QUESTION_SCORE', ctx) === 100, 'GYM_BASE_QUESTION_SCORE is 100');
assert(vm.runInContext('GYM_COUNTER_BONUS_RATE', ctx) === 0.15, 'GYM_COUNTER_BONUS_RATE is 15%');
assert(vm.runInContext('GYM_MAX_SCORE', ctx) === 50000, 'GYM_MAX_SCORE is 50000');
assert(ctx.adventureComboMultiplier(1) === 1.0 && ctx.adventureComboMultiplier(2) === 1.0, 'combo 1-2 -> x1.0');
assert(ctx.adventureComboMultiplier(3) === 1.2 && ctx.adventureComboMultiplier(5) === 1.2, 'combo 3-5 -> x1.2');
assert(ctx.adventureComboMultiplier(6) === 1.5 && ctx.adventureComboMultiplier(9) === 1.5, 'combo 6-9 -> x1.5');
assert(ctx.adventureComboMultiplier(10) === 2.0 && ctx.adventureComboMultiplier(18) === 2.0, 'combo 10+ -> x2.0');
assert(ctx.adventureSpeedBonus(2500) === 40 && ctx.adventureSpeedBonus(5000) === 25 && ctx.adventureSpeedBonus(9000) === 10 && ctx.adventureSpeedBonus(15000) === 0, 'speed bonus tiers (+40/+25/+10/+0)');
const qFast10 = ctx.adventureQuestionScore(10, 2000);
assert(qFast10.points === 280 && qFast10.comboMult === 2.0 && qFast10.speed === 40, 'fast 10-combo answer yields (100+40)*2.0 = 280 pts');
assert(ctx.adventureAccuracyMultiplier(10, 10) === 1.1 && ctx.adventureAccuracyMultiplier(9, 10) === 1.05 && ctx.adventureAccuracyMultiplier(7, 10) === 1.0 && ctx.adventureAccuracyMultiplier(5, 10) === 0.9, 'accuracy multipliers (1.10/1.05/1.00/0.90)');

const mockChart = {
  fire: { grass: 1.5, water: 0.7 },
  water: { fire: 1.5, rock: 1.5 },
  rock: { fire: 1.5, thunder: 1.5 }
};
assert(ctx.adventureTeamHasCounterElement(['water', 'fire'], 'fire', mockChart) === true, 'water counters fire gym');
assert(ctx.adventureTeamHasCounterElement(['rock'], 'fire', mockChart) === true, 'rock counters fire gym');
assert(ctx.adventureTeamHasCounterElement(['fire'], 'fire', mockChart) === false, 'fire does not counter fire gym');

const baseFinal = ctx.computeGymFinalScore(1000, 10, 10, false);
const counterFinal = ctx.computeGymFinalScore(1000, 10, 10, true);
assert(baseFinal.finalScore === 1100 && counterFinal.finalScore === 1265 && counterFinal.counterBonus === true, 'counter element gives exact +15% total score bonus (1100 -> 1265)');

// 6c. Revenge alert UI & exact message copy
assert(html.includes('id="gym-revenge-modal"') && html.includes('#gym-revenge-modal.hidden,'), 'revenge modal DOM and hidden CSS rule present');
const revStart = html.indexOf('const GYM_REVENGE_SHORT_LABELS =');
const revEnd = html.indexOf('function loadLocalGymRevenge(');
assert(revStart > 0 && revEnd > revStart, 'revenge formatter block present');
vm.runInContext(html.slice(revStart, revEnd), ctx);
const exactMsg = ctx.formatGymRevengeMessage({
  challengerClass: '6A',
  challengerName: '陳小明',
  score: 1480,
  gymId: 'division'
});
assert(exactMsg === '⚔️ 6A 陳小明以 1,480 分奪走了你的【⚡ 雷霆道館】！', 'revenge message matches exact user spec: ' + exactMsg);

// 6d. Achievements.js counts stars & endless records from all 8 gyms
const achSrc = fs.readFileSync(path.join(root, 'achievements.js'), 'utf8');
const achCtx = { window: {}, localStorage: { getItem: () => '', setItem: () => {}, removeItem: () => {} }, Math, Number, String, Array, Object, Boolean };
achCtx.window = achCtx;
vm.createContext(achCtx);
vm.runInContext(achSrc, achCtx);
const achList = achCtx.Achievements.evaluateAll({
  adventureProgress: {
    addition: [3, 0, 0, 0, 0],
    mixed: [3, 3, 0, 0, 0],
    compare: [3, 0, 0, 0, 0],
    sequence: [3, 0, 0, 0, 0],
    gradeMix: [3, 0, 0, 0, 0],
    endlessBest: { sequence: 14 }
  }
});
const adv15 = achList.find(function (a) { return a.id === 'adv_stars_15'; });
const end10 = achList.find(function (a) { return a.id === 'endless_10'; });
assert(adv15 && adv15.rawCurrent === 18 && adv15.unlocked === true && end10 && end10.rawCurrent === 14 && end10.unlocked === true, 'achievements.js counts stars (18) and endlessBest (14) from all 8 gyms');

// 7. Backend sheets-bridge-Code.gs end-to-end harness (auth + LockService + weekly reset + anti-monopoly + release + revenge alerts)
function makeGsHarness() {
  const pwHash = crypto.createHash('sha256').update('pw123', 'utf8').digest('hex');
  const sheets = {
    '帳戶': [
      ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'],
      ['u_stu1', pwHash, '學生甲', JSON.stringify({ nickname: '學生甲', className: '5A', school: '測試小學' }), '', '', '', '5A', '1', '', ''],
      ['u_stu2', pwHash, '陳小明', JSON.stringify({ nickname: '陳小明', className: '6A', school: '測試小學' }), '', '', '', '6A', '2', '', ''],
      ['u_admin', pwHash, 'Mr To', JSON.stringify({ nickname: 'Mr To', isAdmin: true }), '', '', '', '', '', '', '']
    ]
  };
  const lockLog = [];
  function wrapSheet(name) {
    return {
      appendRow: function (row) {
        sheets[name].push(row.slice());
      },
      getRange: function (r, c, nr, nc) {
        return {
          getValue: function () { return (sheets[name][r - 1] && sheets[name][r - 1][c - 1]) || ''; },
          getValues: function () {
            const out = [];
            for (let i = 0; i < (nr || 1); i++) {
              const row = sheets[name][r - 1 + i] || [];
              const sl = [];
              for (let j = 0; j < (nc || 12); j++) sl.push(row[c - 1 + j] !== undefined ? row[c - 1 + j] : '');
              out.push(sl);
            }
            return out;
          },
          setValues: function (vals) {
            for (let i = 0; i < vals.length; i++) {
              while (sheets[name].length < r + i) sheets[name].push([]);
              for (let j = 0; j < vals[i].length; j++) sheets[name][r - 1 + i][c - 1 + j] = vals[i][j];
            }
          }
        };
      },
      getDataRange: function () {
        return { getValues: function () { return sheets[name].map(function (r) { return r.slice(); }); } };
      },
      getFrozenRows: function () { return 1; },
      setFrozenRows: function () {}
    };
  }
  const gsCtx = {
    console, Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, isFinite,
    LockService: {
      getScriptLock: function () {
        return {
          tryLock: function (ms) { lockLog.push('try:' + ms); return true; },
          releaseLock: function () { lockLog.push('rel'); }
        };
      }
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: function (_alg, str) {
        return Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest());
      },
      formatDate: function (d) {
        const dt = d instanceof Date ? d : new Date();
        const hk = new Date(dt.getTime() + 8 * 3600 * 1000);
        return hk.getUTCFullYear() + '-' + String(hk.getUTCMonth() + 1).padStart(2, '0') + '-' + String(hk.getUTCDate()).padStart(2, '0');
      }
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: function (txt) {
        return { setMimeType: function () { return txt; } };
      }
    },
    SpreadsheetApp: {
      openById: function () {
        return {
          getSheetByName: function (n) { return sheets[n] ? wrapSheet(n) : null; },
          insertSheet: function (n) { sheets[n] = [[]]; return wrapSheet(n); }
        };
      }
    }
  };
  vm.createContext(gsCtx);
  vm.runInContext(gsSrc, gsCtx);
  return { gsCtx, lockLog };
}

const { gsCtx, lockLog } = makeGsHarness();
assert(gsCtx.gymWeekKeyHK_(sunNightHK) === '2026-12-28' && gsCtx.gymWeekKeyHK_(monZeroHK) === '2027-01-04', 'gs gymWeekKeyHK_ matches Mon 00:00 HKT boundary');

const badAuth = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_stu1', password: 'wrong', gymId: 'addition', score: 1200, remainingSec: 50 }));
assert(badAuth.ok === false && badAuth.error === 'auth_failed', 'gs rejects bad password on gymLeaderClaim');

const adminTry = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_admin', password: 'pw123', gymId: 'addition', score: 9999, remainingSec: 100 }));
assert(adminTry.ok === true && adminTry.status === 'admin_excluded', 'gs excludes admin accounts from occupying student gyms');

const g1 = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_stu1', password: 'pw123', gymId: 'division', score: 1200, waves: 8, remainingSec: 30 }));
const g2 = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_stu1', password: 'pw123', gymId: 'sequence', score: 1100, waves: 7, remainingSec: 25 }));
const g3 = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_stu1', password: 'pw123', gymId: 'gradeMix', score: 1500, waves: 10, remainingSec: 40 }));
assert(g1.status === 'claimed' && g2.status === 'claimed', 'gs lets student occupy 2 gyms');
assert(g3.status === 'max_gyms_reached' && g3.heldGyms.length === 2, 'gs enforces max 2 gyms anti-monopoly limit');

const g3Swap = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_stu1', password: 'pw123', gymId: 'gradeMix', score: 1500, waves: 10, remainingSec: 40, releaseGymId: 'sequence' }));
assert(g3Swap.status === 'claimed_with_release' && g3Swap.leaders.sequence === null && g3Swap.leaders.gradeMix.key === 'u_stu1' && g3Swap.leaders.gradeMix.score === 1500 && g3Swap.leaders.gradeMix.waves === 10, 'gs atomically swaps released gym and preserves score + waves');

// Dethrone u_stu1 at division -> triggers revenge alert for u_stu1
const dethrone = JSON.parse(gsCtx.gymLeaderClaimHandler({ key: 'u_stu2', password: 'pw123', gymId: 'division', score: 1480, waves: 11, remainingSec: 35 }));
assert(dethrone.status === 'claimed' && dethrone.leaders.division.key === 'u_stu2' && dethrone.leaders.division.score === 1480, 'stu2 dethrones stu1 at division with 1,480 pts');

const stu1Poll = JSON.parse(gsCtx.gymLeadersGetHandler({ key: 'u_stu1' }));
assert(Array.isArray(stu1Poll.revengeAlerts) && stu1Poll.revengeAlerts.length === 1 && stu1Poll.revengeAlerts[0].gymId === 'division' && stu1Poll.revengeAlerts[0].score === 1480 && stu1Poll.revengeAlerts[0].challengerName === '陳小明' && stu1Poll.revengeAlerts[0].challengerClass === '6A', 'gs gymLeadersGet returns unread revenge alert for dethroned victim');
assert(ctx.formatGymRevengeMessage(stu1Poll.revengeAlerts[0]) === '⚔️ 6A 陳小明以 1,480 分奪走了你的【⚡ 雷霆道館】！', 'cloud revenge alert renders exact lobby popup copy');

const badAck = JSON.parse(gsCtx.gymRevengeAckHandler({ key: 'u_stu1', password: 'wrong', gymId: 'division', rowIndex: stu1Poll.revengeAlerts[0].rowIndex }));
assert(badAck.ok === false && badAck.error === 'auth_failed', 'gs rejects unauthenticated revenge ack');

const goodAck = JSON.parse(gsCtx.gymRevengeAckHandler({ key: 'u_stu1', password: 'pw123', gymId: 'division', rowIndex: stu1Poll.revengeAlerts[0].rowIndex }));
assert(goodAck.ok === true && goodAck.acked === 1, 'gs marks revenge alert read');

const stu1PollAfter = JSON.parse(gsCtx.gymLeadersGetHandler({ key: 'u_stu1' }));
assert(Array.isArray(stu1PollAfter.revengeAlerts) && stu1PollAfter.revengeAlerts.length === 0, 'acknowledged revenge alert is no longer returned');

const gRel = JSON.parse(gsCtx.gymLeaderReleaseHandler({ key: 'u_stu1', password: 'pw123', gymId: 'gradeMix' }));
assert(gRel.ok === true && gRel.released === true && gRel.heldGyms.length === 0 && gRel.leaders.gradeMix === null, 'gs voluntary release frees slot');

const gList = JSON.parse(gsCtx.gymLeadersGetHandler({ key: 'u_stu2' }));
assert(gList.ok === true && gList.maxGyms === 2 && gList.heldGyms.length === 1 && gList.leaders.division.nickname === '陳小明', 'gs gymLeadersGet returns live weekly leaders');
assert(lockLog.filter(function (x) { return x.startsWith('try:'); }).length >= 9 && lockLog.filter(function (x) { return x === 'rel'; }).length >= 9, 'gs acquires and releases ScriptLock on every claim/release/ack');

// Classroom demo mode isolation check
const settleSrc = html.slice(html.indexOf('function settleAdventureBattle'), html.indexOf('function adventureResultBack'));
assert(settleSrc.includes('isClassroomDemoMode') && settleSrc.includes('claimGymThroneAsync') && settleSrc.includes('computeGymFinalScore'), 'settleAdventureBattle isolates classroom demo mode and submits computed score');

if (process.exitCode) {
  console.error('elemental gym checks failed');
} else {
  console.log('elemental gym checks passed');
}
