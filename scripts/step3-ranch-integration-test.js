/**
 * 第三步整合測試：小小休憩區（星靈像素牧場）
 * 涵蓋：生產檔案與體積檢查、ranch-bridge.js 單元測試、sheets-bridge-Code.gs VM 測試、
 * ranch/index.html 靜態與語法檢查、index.html VM 對接＋沙盒隔離＋跨裝置合併測試。
 *
 * node scripts/step3-ranch-integration-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ranchHtml = fs.readFileSync(path.join(root, 'ranch', 'index.html'), 'utf8');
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

// 1. 生產目錄與資源衛生檢查（< 3.2MB，無未清除示範檔／設計稿）
const ranchDir = path.join(root, 'ranch');
const assetsDir = path.join(ranchDir, 'assets');
assert(fs.existsSync(path.join(ranchDir, 'index.html')), 'ranch/index.html exists');
const ranchEntries = fs.readdirSync(ranchDir);
assert(
  ranchEntries.every(function (name) { return name === 'index.html' || name === 'assets'; }),
  'ranch/ contains ONLY index.html and assets/ (no standalone/wave2/md files)'
);
const assetFiles = fs.readdirSync(assetsDir).filter(function (f) { return f.endsWith('.webp'); });
assert(assetFiles.length === 174, 'ranch/assets/ contains exactly 174 .webp sprites (got ' + assetFiles.length + ')');

function dirBytes(dir) {
  let sum = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    sum += st.isDirectory() ? dirBytes(full) : st.size;
  }
  return sum;
}
const totalRanchBytes = dirBytes(ranchDir);
assert(totalRanchBytes < 3.2 * 1024 * 1024, 'ranch/ size is under 3.2 MB (' + (totalRanchBytes / 1024 / 1024).toFixed(2) + ' MB)');

// 2. 語法與結構靜態檢查
['ranch-bridge.js', 'study-tools.js', 'unsolvable-blacklist.js'].forEach(function (file) {
  const res = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
  assert(res.status === 0, file + ' syntax ok');
});

const honorIdx = html.indexOf('<script src="honor-roll.js"></script>');
const ranchBridgeIdx = html.indexOf('<script src="ranch-bridge.js"></script>');
const logicIdx = html.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
assert(honorIdx !== -1 && ranchBridgeIdx > honorIdx && logicIdx > ranchBridgeIdx, 'ranch-bridge.js loads after honor-roll.js and before inline script');

const ranchScriptStart = ranchHtml.lastIndexOf('<script>') + '<script>'.length;
const ranchScriptEnd = ranchHtml.lastIndexOf('</script>');
const ranchScript = ranchHtml.slice(ranchScriptStart, ranchScriptEnd);
new vm.Script(ranchScript, { filename: 'ranch/index.html' });
console.log('ok: ranch/index.html inline script parses cleanly');

const mainScriptStart = html.indexOf('<script>', logicIdx) + '<script>'.length;
const mainScriptEnd = html.lastIndexOf('</script>');
const mainScript = html.slice(mainScriptStart, mainScriptEnd);
new vm.Script(mainScript, { filename: 'index.html' });
console.log('ok: index.html inline script parses cleanly');

assert(html.includes('#view-ranch.hidden'), 'first-party-room-hide covers #view-ranch.hidden');
assert(!/\n\s*\.hidden\s*\{[^}]*display:\s*none/.test(combinedHtml), 'no global bare .hidden CSS rule');
assert(html.includes('id="view-ranch"') && html.includes('id="ranch-frame"'), '#view-ranch and #ranch-frame markup exist');
assert(!/gradeBoards|staffLeaderboard/.test(gsSrc), 'sheets-bridge-Code.gs stays free of forbidden identifiers');

[
  'study-tools.js',
  'id="btnMathSpeak"',
  'id="btnMathHighlight"',
  'id="uiMathExplain"',
  'id="friendsModal"',
  'id="btnClassPlaza"',
  'id="trophyStandHotspot"',
  'id="uiDemoBadge"',
  'id="buildModal"',
  'id="mailboxModal"',
  'id="decorLayer"',
  'id="weatherLayer"',
  'id="visitDockGroup"',
  'BUILD_CATALOG',
  'UPGRADE_DEFS',
  'STICKER_DEFS',
  'enterVisitRanch',
  'pickFriendShareFruit',
  'sendFriendSticker',
  'waterAllPlots',
  'CNY_EVENT',
  'isHktWeekend',
  'tryAwardCatchupSeasonalStamp',
  'monster-thunder',
  'correctAnswer:',
  'to_desert',
  'hs_desert',
  'openGoldenDesert',
  'ranch:openDesert',
  '@media (hover: hover) and (pointer: fine)',
  '@media (pointer: coarse)'
].forEach(function (token) {
  assert(ranchHtml.includes(token), 'ranch/index.html contains ' + token);
});
assert(html.includes("'ranch:openDesert'"), 'index.html handles ranch:openDesert message');

// hero_caesar 嚴禁進入主站抽卡 SSR 池
const gachaSection = html.slice(html.indexOf('GACHA_BASE_POOL'), html.indexOf('function updateGachaAltarHud'));
assert(!gachaSection.includes('hero_caesar'), 'hero_caesar is never in main-site gacha pool');
assert(!html.includes("'hero_caesar'") && !html.includes('"hero_caesar"'), 'hero_caesar is strictly ranch-only');

// 3. ranch-bridge.js 單元測試
const rbCtx = { console, Date, Math, JSON, Number, String, Boolean, Array, Object, Set };
rbCtx.window = rbCtx;
rbCtx.globalThis = rbCtx;
vm.createContext(rbCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'unsolvable-blacklist.js'), 'utf8'), rbCtx, { filename: 'unsolvable-blacklist.js' });
vm.runInContext(fs.readFileSync(path.join(root, '數學試題庫.js'), 'utf8'), rbCtx, { filename: '數學試題庫.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'ranch-bridge.js'), 'utf8'), rbCtx, { filename: 'ranch-bridge.js' });

const RB = rbCtx.RanchBridge;
assert(Object.keys(RB.MAIN_TO_RANCH_MONSTER).length === 18, 'all 18 ranch monsters are mapped');
assert(Object.keys(RB.MAIN_TO_RANCH_HERO).length === 12, 'all 12 main hero keys are mapped');
assert(RB.MAIN_TO_RANCH_MONSTER.sh16 === 'sh_baihu' && RB.MAIN_TO_RANCH_MONSTER.season_kirin === 'sh_qilin', 'v4.0 monster mappings include sh16..18 and season_kirin');
assert(RB.MAIN_TO_RANCH_HERO.st_noctis === 'hero_noctis' && RB.MAIN_TO_RANCH_HERO.st_silvas === 'hero_sylvas' && RB.MAIN_TO_RANCH_HERO.st_sylvas === 'hero_sylvas', 'v4.0 hero mappings include st_noctis and silvas/sylvas alias');

const lowStudent = {
  nickname: '低年級小將',
  className: '2B',
  gold: 300,
  expPacks: 4,
  hpPotions: 1,
  rankScore: 400,
  ownedMonsters: [
    { id: 'thunder_base', level: 3 },
    { id: 'sh1', level: 2 },
    { id: 'st_elden', level: 5 }
  ]
};
assert(
  JSON.stringify(RB.getOwnedRanchMonsterIds(lowStudent)) === JSON.stringify(['thunder', 'sh_qinglong']),
  'getOwnedRanchMonsterIds maps owned monsters including thunder & sh_qinglong and hides unowned'
);
assert(
  JSON.stringify(RB.getOwnedRanchHeroIds(lowStudent)) === JSON.stringify(['hero_elden']),
  'normal student does NOT unlock hero_caesar'
);
assert(
  RB.getOwnedRanchHeroIds({ ...lowStudent, honorStreak: 2 }).includes('hero_caesar'),
  'honorStreak >= 2 unlocks ranch-only hero_caesar'
);
assert(
  RB.getOwnedRanchHeroIds({ ...lowStudent, isAdmin: true }).includes('hero_caesar'),
  'admin unlocks ranch-only hero_caesar'
);
assert(
  RB.getOwnedRanchHeroIds({ ...lowStudent, rankScore: 1500 }).includes('hero_caesar'),
  'rankScore >= 1500 unlocks ranch-only hero_caesar'
);

// 題庫過濾測試：跳過有圖題與黑名單題
const fakeBank = [
  { id: 'img1', grade: 4, question: '看圖計算', image: 'foo.png', options: ['1', '2'], answer: '1' },
  { id: 'img2', grade: 4, question: '有圖題', hasImage: true, options: ['1', '2'], answer: '1' },
  { id: '3B_L14_Q07', grade: 4, question: '黑名單題', options: ['1', '2'], answer: '1' },
  { id: 'clean1', grade: 4, topic: '分數', question: '1/2 + 1/2 = ?', options: ['1', '2'], answer: '1', steps: ['同分母相加'] }
];
const filteredPool = RB.buildRanchQuestionPool(fakeBank, rbCtx.BATTLE_UNSOLVABLE_BLACKLIST_SET);
assert(filteredPool.length === 1 && filteredPool[0].id === 'clean1', 'buildRanchQuestionPool skips image & blacklisted questions');

const realPool = RB.buildRanchQuestionPool(rbCtx.WORD_QUESTION_BANK, rbCtx.BATTLE_UNSOLVABLE_BLACKLIST_SET);
assert(realPool.length > 0, 'real WORD_QUESTION_BANK yields filtered ranch questions (' + realPool.length + ')');
assert(realPool.every(function (q) { return q && q.question && Array.isArray(q.options) && !rbCtx.BATTLE_UNSOLVABLE_BLACKLIST_SET[q.id]; }), 'zero blacklisted IDs remain in real ranch pool');

// 存檔壓縮與跨裝置合併測試
const merged = RB.mergeRanchStates(
  {
    unlockedOutfits: [0, 1],
    xmasStamps: ['2026-12-01'],
    cnyStamps: ['2027-01-01'],
    activeMonsterIds: ['fire', 'water', 'grass', 'thunder'],
    monsterStats: { thunder: { affection: 3, lastBonusDay: '2026-12-07' } },
    heroStats: { hero_elden: { bond: 2, lastChatDay: '2026-12-08' } },
    training: { monsterIds: ['sh_qinglong', 'sh_baihu'], heroIds: ['hero_elden', 'hero_noctis'], memberExp: { sh_qinglong: 42.5, hero_elden: 15 }, pendingExpPacks: 2, expProgress: 0.4, lastTickAt: 3000 },
    decor: { house: 'sakura', pond: 'fountain', unlocked: ['house:sakura', 'pond:fountain'] },
    upgrades: { waterLv: 2, soilLv: 1, fenceLv: 2 },
    likesCount: 5,
    lastReadGuestbookAt: 1000,
    guestbook: [{ from: '小雅', className: '4A', kind: 'sticker', stickerId: 'pretty', at: 1800 }],
    daily: { day: RB.getHktDateStr(), dewUsed: 1, trainUsed: 1, cafeChats: 2, trainClaimedExp: 1, waterCount: 4, petCount: 2, petBonusCount: 2, claimed: { water: true }, wateredFriends: ['小明'], pickedFriends: ['小雅'], likedFriends: [], visitPetCount: 1, catchupUsed: false },
    coopWeek: { weekKey: RB.getHktWeekKey(), harvests: 2, dews: 1, waters: 1, claimedTiers: [10] },
    plots: [{ c: 'wheat', t: 1000, w: 1 }],
    updatedAt: 2000
  },
  {
    unlockedOutfits: [0, 4],
    xmasStamps: ['2026-12-02'],
    cnyStamps: ['2027-01-02'],
    monsterStats: { thunder: { affection: 5, lastBonusDay: '2026-12-05' } },
    heroStats: { hero_elden: { bond: 4, lastChatDay: '2026-12-07' }, hero_fey: { bond: 3, lastChatDay: '2026-12-09' } },
    training: { monsterIds: ['fire'], heroIds: ['hero_fey'], memberExp: { sh_qinglong: 60, hero_fey: 25 }, pendingExpPacks: 1, expProgress: 0.2, lastTickAt: 4000 },
    decor: { house: 'classic', slotTop: 'windmill', unlocked: ['slotTop:windmill'] },
    upgrades: { waterLv: 3, soilLv: 2, fenceLv: 1 },
    likesCount: 9,
    lastReadGuestbookAt: 1500,
    guestbook: [{ from: '阿豪', className: '4A', kind: 'water', stickerId: 'watered', at: 1900 }],
    daily: { day: RB.getHktDateStr(), dewUsed: 2, trainUsed: 2, cafeChats: 3, trainClaimedExp: 2, waterCount: 1, petCount: 3, petBonusCount: 4, claimed: { pet: true }, wateredFriends: ['小花'], pickedFriends: ['阿豪'], likedFriends: ['詩詩'], visitPetCount: 3, catchupUsed: true },
    coopWeek: { weekKey: RB.getHktWeekKey(), harvests: 5, dews: 0, waters: 3, claimedTiers: [] },
    plots: [{ c: 'berry', t: 999, w: 0 }],
    updatedAt: 1500
  },
  true
);
assert(merged.unlockedOutfits.includes(1) && merged.unlockedOutfits.includes(4), 'mergeRanchStates unions unlockedOutfits');
assert(merged.xmasStamps.length === 2 && merged.cnyStamps.length === 2, 'mergeRanchStates unions seasonal stamps');
assert(merged.monsterStats.thunder.affection === 5, 'mergeRanchStates takes max monster affection');
assert(merged.heroStats.hero_elden.bond === 4 && merged.heroStats.hero_elden.lastChatDay === '2026-12-08' && merged.heroStats.hero_fey.bond === 3, 'mergeRanchStates merges heroStats max bond and latest chat day');
assert(merged.training && merged.training.monsterIds.includes('sh_baihu') && merged.training.memberExp.sh_qinglong === 60 && merged.training.memberExp.hero_fey === 25 && merged.training.pendingExpPacks === 2 && merged.training.lastTickAt === 4000, 'mergeRanchStates merges training roster, memberExp, and lastTickAt');
assert(merged.daily.dewUsed === 2 && merged.daily.trainUsed === 2 && merged.daily.cafeChats === 3 && merged.daily.trainClaimedExp === 2 && merged.daily.waterCount === 4 && merged.daily.petBonusCount === 4 && merged.daily.claimed.water && merged.daily.claimed.pet && merged.daily.catchupUsed === true && merged.daily.wateredFriends.length === 2, 'mergeRanchStates unions daily progress, v4.1 petBonusCount/training/cafe counters, & wateredFriends');
assert(merged.daily.pickedFriends.length === 2 && merged.daily.likedFriends.length === 1 && merged.daily.visitPetCount === 3, 'mergeRanchStates unions visit daily progress');
assert(merged.coopWeek.harvests === 5 && merged.coopWeek.waters === 3 && merged.coopWeek.claimedTiers.includes(10), 'mergeRanchStates maxes coopWeek & unions tiers');
assert(merged.plots[0].c === 'wheat', 'mergeRanchStates keeps newer plots');
assert(merged.decor.unlocked.includes('house:sakura') && merged.decor.unlocked.includes('slotTop:windmill'), 'mergeRanchStates unions unlocked decor');
assert(merged.upgrades.waterLv === 3 && merged.upgrades.soilLv === 2 && merged.upgrades.fenceLv === 2, 'mergeRanchStates takes max upgrades');
assert(merged.activeMonsterIds.length === 4, 'mergeRanchStates preserves 4 active monsters when fenceLv === 2');
assert(merged.likesCount === 9 && merged.lastReadGuestbookAt === 1500 && merged.guestbook.length === 2, 'mergeRanchStates merges likesCount, lastReadGuestbookAt, and guestbook');

const normBadDecor = RB.normalizeDecor({ house: 'evil_xss', pond: 'hack', slotLeft: 'none', weather: 'meteor', unlocked: ['bad:token', 'weather:meteor'] });
assert(normBadDecor.house === 'classic' && normBadDecor.pond === 'lotus' && normBadDecor.weather === 'meteor' && !normBadDecor.unlocked.includes('bad:token'), 'normalizeDecor allowlists slots and tokens');
const normGb = RB.normalizeGuestbook([
  ...Array.from({ length: 15 }, (_, idx) => ({ from: 'P' + idx, kind: 'sticker', stickerId: 'bad_sticker', at: 1000 + idx })),
  { from: '', kind: 'sticker', stickerId: 'pretty', at: 5000 }
]);
assert(normGb.length === 12 && normGb[0].stickerId === 'pretty' && normGb[0].at === 1014, 'normalizeGuestbook sanitizes stickers, ignores blank sender, and caps at 12');

// applyRanchSyncToUser 防刷夾限測試
const syncUser = { gold: 100, expPacks: 2, hpPotions: 1 };
const syncRes = RB.applyRanchSyncToUser(syncUser, {
  deltaCoins: 99999,
  deltaExp: 999,
  deltaPot: 999,
  ranchState: merged
});
assert(syncRes.deltaCoins === 1000 && syncUser.gold === 1100, 'applyRanchSyncToUser clamps gold delta to server-safe ceiling');
assert(syncRes.deltaExp === 20 && syncRes.deltaPot === 10, 'applyRanchSyncToUser clamps exp & pot deltas');

const builtPreview = RB.buildRanchPreview({
  nickname: '測試員',
  ranchState: {
    decor: { house: 'palace', pond: 'koi', slotLeft: 'swing', slotTop: 'windmill', slotBottom: 'statue', weather: 'sakura' },
    upgrades: { waterLv: 3, soilLv: 2, fenceLv: 2 },
    likesCount: 7,
    activeMonsterIds: ['fire', 'water', 'grass', 'thunder'],
    plots: [{ c: 'wheat', t: Date.now() - 10 * 3600 * 1000, w: 1 }]
  }
});
assert(builtPreview.decor.house === 'palace' && builtPreview.upgrades.fenceLv === 2 && builtPreview.likesCount === 7 && builtPreview.plots.length === 1 && builtPreview.plots[0].w === 1, 'buildRanchPreview exposes Phase A+B fields');

// aggregateClassCoop 班級合作統計
const coopSum = RB.aggregateClassCoop(
  '4A',
  { nickname: '甲同學', isAdmin: false, ranchState: { coopWeek: { weekKey: RB.getHktWeekKey(), harvests: 3, dews: 2, waters: 1 } } },
  [
    { nickname: '甲同學', ranchPreview: { coopWeek: { weekKey: RB.getHktWeekKey(), harvests: 3, dews: 2, waters: 1 } } }, // 重複應去重
    { nickname: '乙同學', ranchPreview: { coopWeek: { weekKey: RB.getHktWeekKey(), harvests: 4, dews: 1, waters: 2 } } }
  ]
);
assert(coopSum.memberCount === 2 && coopSum.harvests === 7 && coopSum.dews === 3 && coopSum.waters === 3 && coopSum.totalActions === 16, 'aggregateClassCoop dedupes members and computes totalActions correctly');

// 4. sheets-bridge-Code.gs VM 後端測試
const wkNow = RB.getHktWeekKey();
const fakeAccRows = [
  ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'],
  ['user_mr to', 'SECRET_HASH', 'mr to', JSON.stringify({ nickname: 'mr to', className: '4A', isAdmin: true, ranchState: { coopWeek: { weekKey: wkNow, harvests: 99 } } }), '2026-12-07', 0, 0, '4A', 1, '', ''],
  ['user_p1', 'HASH1', '阿寶', JSON.stringify({ nickname: '阿寶', school: '測試小學', className: '4A', rankScore: 900, ranchState: { avatarMode: 'summoner', outfitId: 2, gender: 'f', activeMonsterIds: ['thunder', 'sh_qinglong'], decor: { house: 'sakura', pond: 'ducks', weather: 'sakura' }, upgrades: { waterLv: 2, soilLv: 2, fenceLv: 1 }, plots: [{ c: 'wheat', t: Date.now() - 25 * 3600 * 1000, w: 0 }], coopWeek: { weekKey: wkNow, harvests: 4, dews: 2, waters: 1 } } }), '2026-12-07', 0, 0, '4A', 2, '', ''],
  ['user_p2', 'HASH2', '其他班', JSON.stringify({ nickname: '其他班', school: '測試小學', className: '5B', rankScore: 800 }), '2026-12-07', 0, 0, '5B', 3, '', '']
];
let lockAcquireCount = 0;
let lockReleaseCount = 0;
const gsCtx = {
  console, Date, Math, JSON, Number, String, Boolean, Array, Object,
  LockService: {
    getScriptLock: function () {
      return {
        tryLock: function () { lockAcquireCount += 1; return true; },
        releaseLock: function () { lockReleaseCount += 1; }
      };
    }
  },
  Utilities: { formatDate: function () { return RB.getHktDateStr(); }, DigestAlgorithm: {}, Charset: {} },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: function (txt) { return { _text: txt, setMimeType: function () { return this; } }; }
  },
  SpreadsheetApp: {
    openById: function () {
      return {
        getSheetByName: function () {
          return {
            getRange: function (r, c) {
              return {
                getValues: function () { return [fakeAccRows[0]]; },
                setValues: function () {},
                setValue: function (v) {
                  if (typeof r === 'number' && typeof c === 'number' && r >= 1 && r <= fakeAccRows.length) {
                    fakeAccRows[r - 1][c - 1] = v;
                  }
                }
              };
            },
            getFrozenRows: function () { return 1; },
            getDataRange: function () { return { getValues: function () { return fakeAccRows; } }; }
          };
        },
        insertSheet: function () { return this.getSheetByName(); }
      };
    }
  }
};
vm.createContext(gsCtx);
vm.runInContext(gsSrc, gsCtx, { filename: 'sheets-bridge-Code.gs' });
const doGetOut = JSON.parse(gsCtx.doGet()._text);
assert(Array.isArray(doGetOut.features) && doGetOut.features.includes('ranch-social') && doGetOut.features.includes('ranch-decor-visit'), 'sheets-bridge doGet exposes ranch-social and ranch-decor-visit');

const boardRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'ranchClassBoard', className: '4a' }) } })._text);
assert(boardRes.ok === true && boardRes.action === 'ranchClassBoard' && boardRes.className === '4A', 'ranchClassBoard filters normalized class 4A');
assert(boardRes.classmates.length === 1 && boardRes.classmates[0].nickname === '阿寶', 'ranchClassBoard excludes admins and other classes');
assert(!('password' in boardRes.classmates[0]) && !('key' in boardRes.classmates[0]), 'ranchClassBoard exposes only public preview without credentials');
assert(boardRes.classCoop.totalActions === 9 && boardRes.classmates[0].ranchPreview.outfitId === 2 && boardRes.classmates[0].ranchPreview.decor.house === 'sakura', 'ranchClassBoard aggregates coopWeek and preserves decor/upgrades preview');

// Phase B ranchVisitInteract 後端測試
const selfVisitRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'ranchVisitInteract', fromNickname: '阿寶', targetNickname: '阿寶', kind: 'sticker', stickerId: 'pretty' }) } })._text);
assert(selfVisitRes.ok === false && selfVisitRes.error === 'self_visit_ignored', 'ranchVisitInteract rejects self visit');

const badStickerRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'ranchVisitInteract', fromNickname: '小明', targetNickname: '阿寶', kind: 'sticker', stickerId: 'free_text_hack' }) } })._text);
assert(badStickerRes.ok === false && badStickerRes.error === 'invalid_sticker', 'ranchVisitInteract rejects non-whitelisted stickerId');

const waterVisitRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'ranchVisitInteract', fromNickname: '小明', fromClassName: '4A', targetNickname: '阿寶', kind: 'water', stickerId: 'watered' }) } })._text);
assert(waterVisitRes.ok === true && waterVisitRes.likesCount === 1 && lockAcquireCount >= 1 && lockReleaseCount === lockAcquireCount, 'ranchVisitInteract water uses LockService & increments likes');
const p1AfterWater = JSON.parse(fakeAccRows[2][3]);
assert(p1AfterWater.ranchState.plots[0].w === 1 && p1AfterWater.ranchState.guestbook.length === 1, 'ranchVisitInteract water updates target plot w=1 & prepends guestbook');

const dupWaterRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'ranchVisitInteract', fromNickname: '小明', fromClassName: '4A', targetNickname: '阿寶', kind: 'water', stickerId: 'watered' }) } })._text);
assert(dupWaterRes.ok === true && dupWaterRes.duplicateToday === true && dupWaterRes.likesCount === 1, 'ranchVisitInteract deduplicates repeated same-day action');

const pickVisitRes = JSON.parse(gsCtx.doPost({ postData: { contents: JSON.stringify({ action: 'ranchVisitInteract', fromNickname: '小明', fromClassName: '4A', targetNickname: '阿寶', kind: 'pick', stickerId: 'harvest' }) } })._text);
assert(pickVisitRes.ok === true && pickVisitRes.likesCount === 2, 'ranchVisitInteract pick records guestbook & likes');
const p1AfterPick = JSON.parse(fakeAccRows[2][3]);
assert(p1AfterPick.ranchState.plots[0].c === 'wheat' && p1AfterPick.ranchState.guestbook.length === 2, 'ranchVisitInteract pick leaves host crop intact (zero-bullying)');

const reconciledHost = gsCtx.reconcileSavedProfileDetailed_(p1AfterPick, {
  nickname: '阿寶',
  gold: 500,
  expPacks: 2,
  ranchState: {
    likesCount: 0,
    lastReadGuestbookAt: 0,
    guestbook: [],
    plots: [{ c: 'wheat', t: p1AfterPick.ranchState.plots[0].t, w: 0 }]
  }
}, new Date());
assert(reconciledHost.profile.ranchState.likesCount === 2 && reconciledHost.profile.ranchState.guestbook.length === 2 && reconciledHost.profile.ranchState.plots[0].w === 1, 'reconcileSavedProfileDetailed_ preserves visitor guestbook, likesCount, and watered plots');

// 5. index.html VM 對接＋沙盒隔離＋跨裝置合併測試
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
    postedMessages: [],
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
  if (id === 'ranch-frame') {
    el.contentWindow = {
      focus() {},
      postMessage(msg, target) { el.postedMessages.push({ msg: msg, target: target }); }
    };
  }
  el.classList = {
    add() { Array.prototype.forEach.call(arguments, function (c) { classes.add(c); if (c === 'hidden') el.hidden = true; }); },
    remove() { Array.prototype.forEach.call(arguments, function (c) { classes.delete(c); if (c === 'hidden') el.hidden = false; }); },
    toggle(c, force) {
      const next = (force !== undefined) ? !!force : !classes.has(c);
      if (next) classes.add(c); else classes.delete(c);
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
const winListeners = [];
let fetchRequests = [];
let usersDbWrites = 0;

const domCtx = {
  console, Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp, Set, Map,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  devicePixelRatio: 1,
  location: { hash: '', pathname: '/', search: '' },
  history: { replaceState() {} },
  scrollTo() {},
  requestAnimationFrame() { return 0; },
  cancelAnimationFrame() {},
  alert() {},
  confirm() { return true; },
  setTimeout() { return 0; },
  clearTimeout() {},
  setInterval() { return 0; },
  clearInterval() {},
  fetch: async function (_url, opts) {
    let bodyObj = null;
    try { bodyObj = opts && opts.body ? JSON.parse(opts.body) : null; } catch (e) {}
    fetchRequests.push(bodyObj);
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
  addEventListener(type, fn) { winListeners.push({ type: type, fn: fn }); },
  dispatchWindowMessage(data) {
    winListeners.filter(function (l) { return l.type === 'message'; }).forEach(function (l) {
      l.fn({ data: data, source: null });
    });
  },
  document: {
    getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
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
['unsolvable-blacklist.js', '數學試題庫.js', 'achievements.js', 'honor-roll.js', 'ranch-bridge.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), domCtx, { filename: f });
});
vm.runInContext(mainScript + `
  globalThis.__t = {
    getUser: function () { return currentUser; },
    setUser: function (u) { currentUser = u; activeUserKey = u ? ('user_' + u.nickname) : null; activePassword = u ? (u.password || 'pw') : null; },
    isDemo: function () { return isClassroomDemoMode; },
    getRanchReturnView: function () { return ranchReturnView; },
    setRanchReturnView: function (v) { ranchReturnView = v; },
    mergeProfiles: function (a, b, ln) { return mergeProgressProfiles(a, b, ln); }
  };
`, domCtx, { filename: 'index.html' });

// 種子：本機用戶資料庫（同班同學）
storage['math_monster_users'] = JSON.stringify({
  user_peer: {
    nickname: '同班小明',
    school: '測試小學',
    className: '4A',
    rankScore: 1100,
    ranchState: { avatarMode: 'summoner', outfitId: 5, gender: 'm', activeMonsterIds: ['fire', 'thunder'] }
  },
  user_student: {
    nickname: '陳小樂',
    school: '測試小學',
    className: '4A',
    gold: 500,
    expPacks: 3,
    hpPotions: 1,
    rankScore: 800,
    ownedMonsters: [{ id: 'thunder_base', level: 2, exp: 0 }, { id: 'st_elden', level: 4, exp: 0 }]
  }
});

const mainStudent = JSON.parse(storage['math_monster_users']).user_student;
domCtx.__t.setUser(mainStudent);

// 切換入小小休憩區 -> iframe lazy mount -> ranch:ready 觸發 ranch:init
domCtx.switchView('ranch');
const rf = domCtx.document.getElementById('ranch-frame');
assert(rf.getAttribute('data-loaded') === '1' && rf.src === 'ranch/index.html?v=4.1', 'switchView(ranch) mounts ranch iframe with ?v=4.1');
assert(domCtx.document.body.classList.contains('ranch-open') === true, 'body gets ranch-open class');

domCtx.dispatchWindowMessage({ type: 'ranch:ready', version: '3.1' });
assert(rf.postedMessages.length >= 1 && rf.postedMessages[0].msg.type === 'ranch:init', 'ranch:ready sends ranch:init payload');
const initPayload = rf.postedMessages[0].msg;
assert(initPayload.ownedMonsterIds.includes('thunder') && !initPayload.ownedMonsterIds.includes('sh_taotie'), 'init payload passes ONLY owned ranch monsters');
assert(initPayload.ownedHeroIds.includes('hero_elden') && !initPayload.ownedHeroIds.includes('hero_caesar'), 'init payload excludes unowned hero_caesar');
assert(initPayload.classmates.length === 1 && initPayload.classmates[0].nickname === '同班小明', 'init payload injects local same-class classmates');

// 正常帳號同步：金幣/EXP/牧場存檔寫入 currentUser 並儲存
usersDbWrites = 0;
domCtx.dispatchWindowMessage({
  type: 'ranch:sync',
  deltaCoins: 60,
  deltaExp: 1,
  deltaPot: 0,
  ranchState: { gender: 'f', outfitId: 2, unlockedOutfits: [0, 2], xmasStamps: ['2026-12-07'], cnyStamps: [], activeMonsterIds: ['thunder'], coopWeek: { weekKey: wkNow, harvests: 1, dews: 0, waters: 0 }, plots: [] }
});
assert(domCtx.__t.getUser().gold === 560 && domCtx.__t.getUser().expPacks === 4, 'ranch:sync credits gold & expPacks to student');
assert(domCtx.__t.getUser().ranchState.unlockedOutfits.includes(2) && usersDbWrites >= 1, 'ranch:sync saves student ranchState to local users DB');

// 正常帳號 ranch:visitInteract 更新同班同學本地人氣與小信箱
usersDbWrites = 0;
domCtx.dispatchWindowMessage({
  type: 'ranch:visitInteract',
  targetNickname: '同班小明',
  kind: 'sticker',
  stickerId: 'pretty'
});
const peerAfterVisit = JSON.parse(storage['math_monster_users']).user_peer;
assert(usersDbWrites >= 1 && peerAfterVisit.ranchState.likesCount === 1 && peerAfterVisit.ranchState.guestbook[0].stickerId === 'pretty', 'ranch:visitInteract updates local same-class peer likes & guestbook');

// ranch:openDesert 由南門木橋直通黃金荒漠 RPG：重置 ranchReturnView='home'、卸載牧場 iframe 並載入荒漠視圖
domCtx.__t.setRanchReturnView('desert');
domCtx.dispatchWindowMessage({ type: 'ranch:openDesert' });
const desertFrame = domCtx.document.getElementById('rpg-desert-frame');
assert(domCtx.__t.getRanchReturnView() === 'home', 'ranch:openDesert resets ranchReturnView to home');
assert(rf.src === 'about:blank' && !rf.getAttribute('data-loaded'), 'ranch:openDesert unloads ranch iframe');
assert(domCtx.document.body.classList.contains('ranch-open') === false, 'ranch:openDesert removes body ranch-open class');
assert(domCtx.document.getElementById('view-desert').classList.contains('hidden') === false, 'ranch:openDesert opens #view-desert');
assert(typeof desertFrame.src === 'string' && desertFrame.src.indexOf('rpg/index.html') !== -1, 'ranch:openDesert mounts rpg-desert-frame (' + desertFrame.src + ')');

// 重新開啟牧場再測 ranch:close 回到大廳並卸載 iframe
domCtx.switchView('ranch');
domCtx.dispatchWindowMessage({ type: 'ranch:close' });
assert(rf.src === 'about:blank' && !rf.getAttribute('data-loaded'), 'ranch:close returns home and unloads ranch iframe');

// 課堂示範模式隔離測試：ranch:sync 與 ranch:visitInteract 絕不可污染 localStorage 或發寫入請求
const teacherUser = {
  nickname: 'mr to',
  school: '中央管理處',
  className: '6A',
  gold: 9000,
  expPacks: 20,
  isAdmin: true,
  ownedMonsters: [{ id: 'fire_base', level: 30, exp: 0 }]
};
domCtx.__t.setUser(teacherUser);
domCtx.enterClassroomDemoMode();
usersDbWrites = 0;
fetchRequests = [];
rf.postedMessages = [];
domCtx.switchView('ranch');
domCtx.dispatchWindowMessage({ type: 'ranch:ready' });
assert(rf.postedMessages[0].msg.isDemoMode === true, 'demo mode flags isDemoMode=true to ranch iframe');
const syncFetchStart = fetchRequests.length;
domCtx.dispatchWindowMessage({
  type: 'ranch:sync',
  deltaCoins: 100,
  deltaExp: 5,
  ranchState: { outfitId: 7, unlockedOutfits: [0, 7] }
});
domCtx.dispatchWindowMessage({
  type: 'ranch:visitInteract',
  targetNickname: '同班小明',
  kind: 'sticker',
  stickerId: 'pretty'
});
assert(usersDbWrites === 0, 'demo mode ranch:sync + ranch:visitInteract write ZERO times to localStorage math_monster_users');
assert(fetchRequests.length === syncFetchStart, 'demo mode ranch:sync + ranch:visitInteract send ZERO POST calls');
assert(
  fetchRequests.every(function (r) { const act = r && r.action ? r.action : 'report'; return act !== 'save' && act !== 'report' && act !== 'ranchVisitInteract'; }),
  'demo mode never issues save, report, or ranchVisitInteract POST writes'
);

domCtx.exitClassroomDemoMode();
assert(domCtx.__t.getUser().gold === 9000 && !domCtx.__t.getUser().ranchState, 'exiting demo mode restores clean teacher profile');

// 跨裝置 mergeProgressProfiles 保留兩側 ranchState 合集
const mergedProf = domCtx.__t.mergeProfiles(
  { nickname: 'A', gold: 100, expPacks: 2, updatedAt: 2000, ownedMonsters: [], ranchState: { unlockedOutfits: [0, 2], xmasStamps: ['2026-12-01'], updatedAt: 2000 } },
  { nickname: 'A', gold: 100, expPacks: 2, updatedAt: 1000, ownedMonsters: [], ranchState: { unlockedOutfits: [0, 4], xmasStamps: ['2026-12-02'], updatedAt: 1000 } },
  true
);
assert(mergedProf.ranchState && mergedProf.ranchState.unlockedOutfits.includes(2) && mergedProf.ranchState.unlockedOutfits.includes(4), 'mergeProgressProfiles merges ranchState across devices');

// Phase A+ 自由佈置模式：靜態檢查、RanchBridge normalizePlacedProps 與 Apps Script VM 驗證
(() => {
  const fsAPlus = require('fs');
  const pathAPlus = require('path');
  const vmAPlus = require('vm');
  const ranchHtmlSrc = fsAPlus.readFileSync(pathAPlus.join(__dirname, '..', 'ranch', 'index.html'), 'utf8');
  ['btnEditLayout', 'editDockGroup', 'editZonesLayer', 'enterEditLayoutMode', 'snapToSafeGrass', 'movePlacedProp'].forEach(tok => {
    assert(ranchHtmlSrc.includes(tok), `ranch/index.html contains Free-Placement token "${tok}"`);
  });

  const rbBox = { window: {} };
  rbBox.global = rbBox;
  rbBox.self = rbBox;
  vmAPlus.runInNewContext(fsAPlus.readFileSync(pathAPlus.join(__dirname, '..', 'ranch-bridge.js'), 'utf8'), rbBox, { filename: 'ranch-bridge.js' });
  const RBFree = rbBox.RanchBridge || rbBox.window.RanchBridge;
  assert(RBFree && typeof RBFree.normalizePlacedProps === 'function', 'RanchBridge exports normalizePlacedProps');

  // 1) Clamp coords [9,91]x[21,87], dedup, and cap at 6
  const clampedPlaced = RBFree.normalizePlacedProps([
    { id: 'scarecrow', x: -12, y: 999 },
    { id: 'scarecrow', x: 50, y: 50 },
    { id: 'invalid_prop', x: 20, y: 40 },
    { id: 'lantern', x: 14.56, y: 58.14 },
    { id: 'swing', x: 16.5, y: 62.5 },
    { id: 'windmill', x: 55.8, y: 24.5 },
    { id: 'tent', x: 64.5, y: 24.5 },
    { id: 'observatory', x: 74.5, y: 24.5 },
    { id: 'picnic', x: 54.5, y: 77.2 }
  ]);
  assert(clampedPlaced.length === 6, 'normalizePlacedProps caps unique valid placed props at 6');
  assert(clampedPlaced[0].id === 'scarecrow' && clampedPlaced[0].x === 9 && clampedPlaced[0].y === 87, 'normalizePlacedProps clamps x to [9,91] and y to [21,87]');
  assert(clampedPlaced[1].id === 'lantern' && clampedPlaced[1].x === 14.6 && clampedPlaced[1].y === 58.1, 'normalizePlacedProps deduplicates and rounds to 1 decimal place');

  // 2) Intentional [] stays [], while undefined migrates legacy slots
  assert(RBFree.normalizePlacedProps([], { slotLeft: 'scarecrow', slotTop: 'windmill', slotBottom: 'none' }).length === 0, 'normalizePlacedProps preserves intentional empty []');
  const migratedPlaced = RBFree.normalizePlacedProps(undefined, { slotLeft: 'scarecrow', slotTop: 'windmill', slotBottom: 'picnic' });
  assert(migratedPlaced.length === 3 && migratedPlaced[0].id === 'scarecrow' && migratedPlaced[1].id === 'windmill' && migratedPlaced[2].id === 'picnic', 'normalizePlacedProps auto-migrates legacy slotLeft/slotTop/slotBottom when rawPlaced is undefined');

  // 3) mergeRanchStates & buildRanchPreview preserve decor.placed
  const mergedRanch = RBFree.mergeRanchStates(
    { decor: { house: 'sakura', placed: [{ id: 'scarecrow', x: 45.2, y: 24.4 }], unlocked: ['house:sakura'] }, updatedAt: 5000 },
    { decor: { house: 'classic', placed: [{ id: 'windmill', x: 55.8, y: 24.5 }], unlocked: ['house:palace'] }, updatedAt: 2000 }
  );
  assert(mergedRanch.decor && Array.isArray(mergedRanch.decor.placed) && mergedRanch.decor.placed.length === 1 && mergedRanch.decor.placed[0].id === 'scarecrow', 'mergeRanchStates preserves newer winner decor.placed');
  const previewOut = RBFree.buildRanchPreview({
    nickname: '測試員',
    ranchState: { decor: { house: 'sakura', placed: [{ id: 'swing', x: 16.5, y: 62.5 }, { id: 'tent', x: 64.5, y: 24.5 }] } }
  });
  assert(previewOut.decor && Array.isArray(previewOut.decor.placed) && previewOut.decor.placed.length === 2 && previewOut.decor.placed[1].id === 'tent', 'buildRanchPreview carries normalized decor.placed');

  // 4) sheets-bridge-Code.gs VM test for publicRanchPreviewFromProfile_
  const gsBox = { console };
  vmAPlus.runInNewContext(fsAPlus.readFileSync(pathAPlus.join(__dirname, '..', 'sheets-bridge-Code.gs'), 'utf8'), gsBox, { filename: 'sheets-bridge-Code.gs' });
  assert(typeof gsBox.publicRanchPreviewFromProfile_ === 'function', 'sheets-bridge-Code.gs defines publicRanchPreviewFromProfile_');
  const gsPrev = gsBox.publicRanchPreviewFromProfile_({
    nickname: '測試同學',
    ranchState: {
      decor: {
        house: 'starlight',
        placed: [
          { id: 'doghouse', x: 120, y: 5 },
          { id: 'bad_prop', x: 50, y: 50 },
          { id: 'statue', x: 75.24, y: 76.16 }
        ]
      }
    }
  });
  assert(
    gsPrev && gsPrev.decor && Array.isArray(gsPrev.decor.placed) &&
    gsPrev.decor.placed.length === 2 &&
    gsPrev.decor.placed[0].id === 'doghouse' && gsPrev.decor.placed[0].x === 91 && gsPrev.decor.placed[0].y === 21 &&
    gsPrev.decor.placed[1].id === 'statue' && gsPrev.decor.placed[1].x === 75.2 && gsPrev.decor.placed[1].y === 76.2,
    'sheets-bridge-Code.gs publicRanchPreviewFromProfile_ outputs sanitized decor.placed'
  );

  // 5) Cross-class visiting & 14 safe preset messages (Wave 2 — Option 2A)
  assert(RBFree.STICKER_IDS.length === 14 && RBFree.STICKER_IDS.includes('cross_visit') && RBFree.STICKER_IDS.includes('math_cheer'), 'RanchBridge exposes all 14 safe preset message sticker IDs');
  assert(Array.isArray(gsBox.RANCH_STICKERS_GS_) && gsBox.RANCH_STICKERS_GS_.length === 14 && gsBox.RANCH_STICKERS_GS_.includes('cross_visit'), 'sheets-bridge-Code.gs RANCH_STICKERS_GS_ matches 14 preset IDs');
  const mockSheetRows = [
    ['鍵', '雜湊', '名', 'JSON', '更新'],
    ['u1', 'h', '小明', JSON.stringify({ nickname: '小明', className: '4A', rankScore: 200 }), '2026-12-17'],
    ['u2', 'h', '小美', JSON.stringify({ nickname: '小美', className: '5B', rankScore: 300 }), '2026-12-17'],
    ['u3', 'h', '小強', JSON.stringify({ nickname: '小強', className: '5B', rankScore: 150 }), '2026-12-17']
  ];
  const board5B = gsBox.computeRanchClassBoard_(mockSheetRows, '5B', new Date());
  assert(board5B.classmates.length === 2 && board5B.classmates[0].nickname === '小美', 'computeRanchClassBoard_ filters classmates to requested cross-class 5B');
  assert(Array.isArray(board5B.availableClasses) && board5B.availableClasses.join(',') === '4A,5B', 'computeRanchClassBoard_ returns sorted availableClasses across school');
  const mockGradeRows = mockSheetRows.concat([
    ['u4', 'h', '阿樂', JSON.stringify({ nickname: '阿樂', className: '4B', rankScore: 250 }), '2026-12-26'],
    ['u5', 'h', '小文', JSON.stringify({ nickname: '小文', className: '4C', rankScore: 180 }), '2026-12-26']
  ]);
  const boardG4 = gsBox.computeRanchClassBoard_(mockGradeRows, '', new Date(), 'G4');
  assert(boardG4.grade === 'G4' && boardG4.classmates.length === 3 && boardG4.classmates.map(function (m) { return m.nickname; }).join(',') === '阿樂,小明,小文', 'computeRanchClassBoard_ returns all classmates in grade G4 sorted by rankScore');
  assert(Array.isArray(boardG4.availableClasses) && boardG4.availableClasses.join(',') === '4A,4B,4C,5B', 'computeRanchClassBoard_ grade mode preserves availableClasses across school');
  const crossProfile = { nickname: '小美', className: '5B', ranchState: { likesCount: 0, guestbook: [] } };
  const crossRes = gsBox.applyRanchVisitInteraction_(crossProfile, {
    fromNickname: '小明',
    fromClassName: '4A',
    kind: 'sticker',
    stickerId: 'cross_visit'
  }, new Date());
  assert(crossRes.ok && crossRes.likesCount === 1 && crossRes.guestbook[0].stickerId === 'cross_visit' && crossRes.guestbook[0].className === '4A', 'applyRanchVisitInteraction_ records cross-class sticker with visitor className');
  const ranchHtmlCross = fsAPlus.readFileSync(pathAPlus.join(__dirname, '..', 'ranch', 'index.html'), 'utf8');
  const mainHtmlCross = fsAPlus.readFileSync(pathAPlus.join(__dirname, '..', 'index.html'), 'utf8');
  assert(ranchHtmlCross.includes('id="plazaClassSelect"') && ranchHtmlCross.includes('requestPlazaClass'), 'ranch/index.html renders cross-class selector and requestPlazaClass');
  assert(ranchHtmlCross.includes('value="__GRADE__"') && ranchHtmlCross.includes('id="plazaSearchInput"'), 'ranch/index.html renders whole-grade __GRADE__ option and plazaSearchInput');
  assert(mainHtmlCross.includes("'ranch:requestClass'"), 'index.html allowlists ranch:requestClass message');
})();

console.log('\nALL STEP 3 + PHASE A+B + FREE-PLACEMENT CHECKS PASSED!');
