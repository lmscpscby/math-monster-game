/**
 * Backend Security & Consistency Tests for sheets-bridge-Code.gs
 * Verifies:
 * 1. LockService script lock on accountRegister, accountLogin, accountSave (acquire/release + busy timeout)
 * 2. Epoch & rankScore tamper clamp in reconcileSavedProfileDetailed_
 * 3. ranchVisitInteractHandler hardening (optional auth, canonical sender, alias/key self-visit, daily cap, legacy compat)
 * 4. seasonPreviewUnlocked_ excludes admin accounts
 * 5. RANCH_PROP_DEFAULTS_GS_ matches PROP_DEFAULTS in ranch-bridge.js
 *
 * Run: node scripts/sheets-security-lock-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const gsSrc = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');
const rbSrc = fs.readFileSync(path.join(root, 'ranch-bridge.js'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log('ok:', msg);
}

// Hygiene check
assert(!/gradeBoards|staffLeaderboard/.test(gsSrc), 'sheets-bridge-Code.gs contains no forbidden identifiers');

function createHarness(initialRows, lockConfig) {
  const rows = initialRows.map((r) => r.slice());
  const lockEvents = [];
  let lockShouldSucceed = lockConfig && lockConfig.succeed === false ? false : true;
  let lastLockTimeout = null;

  const sheetObj = {
    getRange: function (r, c, numRows, numCols) {
      return {
        getValue: function () {
          return rows[r - 1] ? rows[r - 1][c - 1] : '';
        },
        getValues: function () {
          const nr = numRows || 1;
          const nc = numCols || (rows[0] ? rows[0].length : 11);
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = rows[r - 1 + i] || [];
            const slice = [];
            for (let j = 0; j < nc; j++) {
              slice.push(row[c - 1 + j] !== undefined ? row[c - 1 + j] : '');
            }
            out.push(slice);
          }
          return out;
        },
        setValue: function (v) {
          while (rows.length < r) rows.push(new Array(11).fill(''));
          rows[r - 1][c - 1] = v;
        },
        setValues: function (vals) {
          for (let i = 0; i < vals.length; i++) {
            while (rows.length < r + i) rows.push(new Array(11).fill(''));
            for (let j = 0; j < vals[i].length; j++) {
              rows[r - 1 + i][c - 1 + j] = vals[i][j];
            }
          }
        }
      };
    },
    appendRow: function (row) {
      rows.push(row.slice());
    },
    getFrozenRows: function () { return 1; },
    getLastRow: function () { return rows.length; },
    getDataRange: function () {
      return {
        getValues: function () {
          return rows.map((r) => r.slice());
        }
      };
    }
  };

  const ctx = {
    console, Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, isFinite,
    LockService: {
      getScriptLock: function () {
        return {
          tryLock: function (ms) {
            lastLockTimeout = ms;
            lockEvents.push({ op: 'tryLock', ms: ms, ok: lockShouldSucceed });
            return lockShouldSucceed;
          },
          releaseLock: function () {
            lockEvents.push({ op: 'releaseLock' });
          }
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
        const y = hk.getUTCFullYear();
        const m = String(hk.getUTCMonth() + 1).padStart(2, '0');
        const day = String(hk.getUTCDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
      }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: function (txt) {
        return { _text: txt, setMimeType: function () { return this; } };
      }
    },
    SpreadsheetApp: {
      openById: function () {
        return {
          getSheetByName: function () { return sheetObj; },
          insertSheet: function () { return sheetObj; }
        };
      }
    }
  };

  vm.createContext(ctx);
  vm.runInContext(gsSrc, ctx, { filename: 'sheets-bridge-Code.gs' });

  return {
    ctx,
    rows,
    lockEvents,
    setLockSucceed: function (v) { lockShouldSucceed = v; },
    getLastLockTimeout: function () { return lastLockTimeout; },
    post: function (payload) {
      return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(payload) } })._text);
    }
  };
}

function sha256Hex(s) {
  return crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
}

// =========================================================================
// 1. LockService script lock on accountRegister, accountLogin, accountSave
// =========================================================================
{
  const header = ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'];
  const h = createHarness([header]);

  // Register acquires 10000ms lock and releases
  const regRes = h.post({
    action: 'register',
    key: 'user_alice',
    password: 'pw1',
    profile: { nickname: 'Alice', className: '4A', classNo: 1, gold: 100, expPacks: 2, rankScore: 50 }
  });
  assert(regRes.ok === true && regRes.action === 'register', 'accountRegister succeeds with script lock');
  assert(
    h.lockEvents.length === 2 &&
    h.lockEvents[0].op === 'tryLock' && h.lockEvents[0].ms === 10000 &&
    h.lockEvents[1].op === 'releaseLock',
    'accountRegister acquires 10000ms lock and releases it in finally'
  );

  // Login acquires 10000ms lock and releases
  h.lockEvents.length = 0;
  const loginRes = h.post({ action: 'login', key: 'user_alice', password: 'pw1' });
  assert(loginRes.ok === true && loginRes.action === 'login', 'accountLogin succeeds with script lock');
  assert(
    h.lockEvents.length === 2 &&
    h.lockEvents[0].op === 'tryLock' && h.lockEvents[0].ms === 10000 &&
    h.lockEvents[1].op === 'releaseLock',
    'accountLogin acquires 10000ms lock and releases it in finally'
  );

  // Save acquires 10000ms lock and releases
  h.lockEvents.length = 0;
  const saveRes = h.post({
    action: 'save',
    key: 'user_alice',
    password: 'pw1',
    profile: { nickname: 'Alice', className: '4A', classNo: 1, gold: 150, expPacks: 2, rankScore: 100 }
  });
  assert(saveRes.ok === true && saveRes.action === 'save', 'accountSave succeeds with script lock');
  assert(
    h.lockEvents.length === 2 &&
    h.lockEvents[0].op === 'tryLock' && h.lockEvents[0].ms === 10000 &&
    h.lockEvents[1].op === 'releaseLock',
    'accountSave acquires 10000ms lock and releases it in finally'
  );

  // Busy timeout on register, login, save returns { ok: false, error: 'busy' } and does NOT call releaseLock
  h.setLockSucceed(false);
  for (const act of ['register', 'login', 'save']) {
    h.lockEvents.length = 0;
    const busyRes = h.post({ action: act, key: 'user_alice', password: 'pw1', profile: {} });
    assert(
      busyRes.ok === false && busyRes.error === 'busy' &&
      h.lockEvents.length === 1 && h.lockEvents[0].op === 'tryLock' && h.lockEvents[0].ms === 10000,
      'account ' + act + ' returns busy on lock timeout without releasing unheld lock'
    );
  }
}

// =========================================================================
// 2. Rank/Epoch tamper clamp in reconcileSavedProfileDetailed_
// =========================================================================
{
  const h = createHarness([['帳戶鍵']]);
  const ctx = h.ctx;
  const startMs = ctx.SEASON_START_UTC_MS;
  const ep2Now = new Date(startMs + 22 * 86400 * 1000); // epoch 2
  const ep3Now = new Date(startMs + 43 * 86400 * 1000); // epoch 3
  assert(ctx.seasonEpochAt_(ep2Now) === 2 && ctx.seasonEpochAt_(ep3Now) === 3, 'test dates map to epoch 2 and 3');

  // Case A: future epoch 999 + inflated rankScore 999999 when stored is epoch 2, current is epoch 3
  const rA = ctx.reconcileSavedProfileDetailed_(
    { leaderboardEpoch: 2, rankScore: 100, gold: 50, expPacks: 1 },
    { leaderboardEpoch: 999, rankScore: 999999, gold: 50, expPacks: 1 },
    ep3Now
  );
  assert(
    rA.profile.leaderboardEpoch === 3 &&
    rA.profile.rankScore === ctx.MAX_SAVE_RANK_DELTA_ &&
    rA.tamperClamped === true,
    'future epoch 999 + huge rankScore capped to currentEp=3 and clamped to MAX_SAVE_RANK_DELTA_ with tamperClamped=true'
  );

  // Case B: future epoch 999 + inflated rankScore when stored is already currentEp=3
  const rB = ctx.reconcileSavedProfileDetailed_(
    { leaderboardEpoch: 3, rankScore: 150, gold: 50, expPacks: 1 },
    { leaderboardEpoch: 999, rankScore: 999999, gold: 50, expPacks: 1 },
    ep3Now
  );
  assert(
    rB.profile.leaderboardEpoch === 3 &&
    rB.profile.rankScore === 150 + ctx.MAX_SAVE_RANK_DELTA_ &&
    rB.tamperClamped === true,
    'future epoch 999 with stored at currentEp=3 clamps to sRank + MAX_SAVE_RANK_DELTA_ with tamperClamped=true'
  );

  // Case C: future epoch 999 with small score still flags tamperClamped
  const rC = ctx.reconcileSavedProfileDetailed_(
    { leaderboardEpoch: 2, rankScore: 100, gold: 50, expPacks: 1 },
    { leaderboardEpoch: 999, rankScore: 120, gold: 50, expPacks: 1 },
    ep2Now
  );
  assert(
    rC.profile.leaderboardEpoch === 2 &&
    rC.profile.rankScore === 120 &&
    rC.tamperClamped === true,
    'future epoch 999 with normal score is capped to currentEp=2 and flags tamperClamped=true'
  );

  // Case D: legitimate epoch advance (stored 1 -> incoming 2 at ep2) with normal score
  const rD = ctx.reconcileSavedProfileDetailed_(
    { leaderboardEpoch: 1, rankScore: 3000, gold: 50, expPacks: 1 },
    { leaderboardEpoch: 2, rankScore: 500, gold: 50, expPacks: 1 },
    ep2Now
  );
  assert(
    rD.profile.leaderboardEpoch === 2 &&
    rD.profile.rankScore === 500 &&
    rD.tamperClamped === false,
    'legitimate epoch advance with rankScore <= MAX_SAVE_RANK_DELTA_ succeeds without tamperClamped'
  );

  // Case E: legitimate epoch advance (stored 1 -> incoming 2 at ep2) with tampered rankScore > MAX_SAVE_RANK_DELTA_
  const rE = ctx.reconcileSavedProfileDetailed_(
    { leaderboardEpoch: 1, rankScore: 3000, gold: 50, expPacks: 1 },
    { leaderboardEpoch: 2, rankScore: 50000, gold: 50, expPacks: 1 },
    ep2Now
  );
  assert(
    rE.profile.leaderboardEpoch === 2 &&
    rE.profile.rankScore === ctx.MAX_SAVE_RANK_DELTA_ &&
    rE.tamperClamped === true,
    'epoch advance with tampered rankScore treats sRank=0 and clamps to MAX_SAVE_RANK_DELTA_'
  );
}

// =========================================================================
// 3. ranchVisitInteractHandler hardening + backwards compatibility
// =========================================================================
{
  const header = ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'];
  const h = createHarness([
    header,
    ['user_bob', sha256Hex('bobpw'), '小寶別名', JSON.stringify({ nickname: '小寶', displayName: '小寶別名', className: '4A', ranchState: { plots: [{ c: 'wheat', t: Date.now() - 3600000, w: 0 }] } }), '2026-12-09', 0, 0, '4A', 1, '', ''],
    ['user_amy', sha256Hex('amypw'), '小美', JSON.stringify({ nickname: '小美', className: '4A' }), '2026-12-09', 0, 0, '4A', 2, '', '']
  ]);

  // 3a. Bad credentials rejected
  const badAuth = h.post({
    action: 'ranchVisitInteract',
    key: 'user_amy',
    password: 'wrong',
    fromNickname: '小美',
    targetNickname: '小寶',
    kind: 'sticker',
    stickerId: 'pretty'
  });
  assert(badAuth.ok === false && badAuth.error === 'auth_failed', 'ranchVisitInteract rejects bad password when credentials provided');

  // 3b. Partial credentials (key without password) rejected
  const partialAuth = h.post({
    action: 'ranchVisitInteract',
    fromKey: 'user_amy',
    fromNickname: '小美',
    targetNickname: '小寶',
    kind: 'sticker',
    stickerId: 'pretty'
  });
  assert(partialAuth.ok === false && partialAuth.error === 'auth_failed', 'ranchVisitInteract rejects partial credentials (fromKey without password)');

  // 3c. Authenticated self-visit by key rejected even if fromNickname is spoofed
  const authSelf = h.post({
    action: 'ranchVisitInteract',
    key: 'user_bob',
    password: 'bobpw',
    fromNickname: '假冒訪客',
    targetNickname: '小寶',
    kind: 'sticker',
    stickerId: 'pretty'
  });
  assert(authSelf.ok === false && authSelf.error === 'self_visit_ignored', 'ranchVisitInteract rejects authenticated self-visit even with spoofed fromNickname');

  // 3d. Valid auth enforces canonical sender nickname from stored profile (ignoring spoofed fromNickname)
  const authGood = h.post({
    action: 'ranchVisitInteract',
    key: 'user_amy',
    password: 'amypw',
    fromNickname: '假冒名字',
    targetNickname: '小寶',
    kind: 'sticker',
    stickerId: 'pretty'
  });
  assert(authGood.ok === true && authGood.likesCount === 1, 'ranchVisitInteract succeeds with valid credentials');
  const bobAfter1 = JSON.parse(h.rows[1][3]);
  assert(bobAfter1.ranchState.guestbook[0].from === '小美', 'ranchVisitInteract records canonical authenticated nickname instead of spoofed fromNickname');

  // 3e. Unauthenticated alias self-visit rejected
  const aliasSelf = h.post({
    action: 'ranchVisitInteract',
    fromNickname: '小寶別名',
    targetNickname: '小寶',
    kind: 'sticker',
    stickerId: 'thanks'
  });
  assert(aliasSelf.ok === false && aliasSelf.error === 'self_visit_ignored', 'ranchVisitInteract rejects self-visit matching target displayName/alias');

  // 3f. Legacy unauthenticated call still works + daily per-sender rate cap blocks 5th distinct action
  const leg1 = h.post({ action: 'ranchVisitInteract', fromNickname: '小美', targetNickname: '小寶', kind: 'water', stickerId: 'watered' });
  const leg2 = h.post({ action: 'ranchVisitInteract', fromNickname: '小美', targetNickname: '小寶', kind: 'pick', stickerId: 'harvest' });
  const leg3 = h.post({ action: 'ranchVisitInteract', fromNickname: '小美', targetNickname: '小寶', kind: 'sticker', stickerId: 'thanks' });
  const leg4 = h.post({ action: 'ranchVisitInteract', fromNickname: '小美', targetNickname: '小寶', kind: 'sticker', stickerId: 'cool_pet' });
  assert(leg1.ok && leg2.ok && leg3.ok, 'legacy unauthenticated ranchVisitInteract calls up to daily cap succeed');
  assert(leg4.ok === false && leg4.error === 'daily_limit_reached', 'ranchVisitInteract enforces daily per-sender interaction cap (blocks 5th distinct action)');
}

// =========================================================================
// 4. seasonPreviewUnlocked_ excludes admin accounts
// =========================================================================
{
  const header = ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'];
  const h = createHarness([
    header,
    ['user_mr to', sha256Hex('adminpw'), 'mr to', JSON.stringify({ nickname: 'mr to', className: '4A', rankScore: 9999, isAdmin: true }), '2026-12-09', 0, 0, '4A', 0, '', ''],
    ['user_yin', sha256Hex('yinpw'), 'yin', JSON.stringify({ nickname: 'yin', className: '4A', rankScore: 8888 }), '2026-12-09', 0, 0, '4A', 0, '', ''],
    ['user_stu1', sha256Hex('s1'), '學生甲', JSON.stringify({ nickname: '學生甲', className: '4A', rankScore: 500 }), '2026-12-09', 0, 0, '4A', 1, '', '']
  ]);

  const prevRes = JSON.parse(h.ctx.seasonPreviewUnlocked_({})._text);
  assert(prevRes.ok === true && prevRes.action === 'seasonPreview', 'seasonPreviewUnlocked_ returns ok');
  const g4 = prevRes.grades.G4 || [];
  assert(
    g4.length === 1 && g4[0].nickname === '學生甲' && g4[0].rank === 1,
    'seasonPreviewUnlocked_ excludes mr to and yin admin accounts so student is rank 1'
  );
}

// =========================================================================
// 5. RANCH_PROP_DEFAULTS_GS_ synced with PROP_DEFAULTS in ranch-bridge.js
// =========================================================================
{
  const h = createHarness([['帳戶鍵']]);
  const rbCtx = { console, Date, Math, JSON, Number, String, Boolean, Array, Object, Set };
  rbCtx.window = rbCtx;
  rbCtx.globalThis = rbCtx;
  vm.createContext(rbCtx);
  vm.runInContext(rbSrc, rbCtx, { filename: 'ranch-bridge.js' });

  const propMatch = rbSrc.match(/var\s+PROP_DEFAULTS\s*=\s*(\{[\s\S]*?\});/);
  assert(Boolean(propMatch), 'found PROP_DEFAULTS in ranch-bridge.js');
  const rbDefaults = vm.runInNewContext('(' + propMatch[1] + ')');

  const gsDefaults = h.ctx.RANCH_PROP_DEFAULTS_GS_;
  const gsKeys = Object.keys(gsDefaults).sort();
  const rbKeys = Object.keys(rbDefaults).sort();
  assert(JSON.stringify(gsKeys) === JSON.stringify(rbKeys), 'RANCH_PROP_DEFAULTS_GS_ has identical keys to ranch-bridge.js PROP_DEFAULTS');
  for (const k of rbKeys) {
    assert(
      gsDefaults[k].x === rbDefaults[k].x && gsDefaults[k].y === rbDefaults[k].y,
      'RANCH_PROP_DEFAULTS_GS_.' + k + ' matches ranch-bridge.js (' + rbDefaults[k].x + ', ' + rbDefaults[k].y + ')'
    );
  }
}

console.log('ALL sheets-security-lock-test CHECKS PASSED');
