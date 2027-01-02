/**
 * 數理怪獸橋接：進度上報 + 跨裝置帳戶同步 + 老師待發放（加金幣／加EXP包）
 * Spreadsheet: 數理怪獸｜老師跟進示範
 *
 * 帳戶欄：A帳戶鍵 B密碼雜湊 C顯示名 D存檔JSON E最後更新 F加金幣 G加EXP包 H班別 I班號 J加怪獸 K已結算賽季
 * 老師喺 F／G 填正整數；學生下次 login 或 save 會自動加到 profile 並清空 F／G。
 * J 只存怪獸 id（例如 season_kirin），唔好貼 dataURL／圖片。已擁有則轉 EXP 包（同抽卡重複 +5）。
 * K 記錄已入帳嘅賽季編號（逗號分隔），用來令結算可以重跑而不重複發獎。
 * 學生總覽／戰鬥紀錄：班號同暱稱分欄（D=班號 E=暱稱）。
 *
 * 部署：網頁應用程式／執行身分：我／對象：任何人
 * 每次改 Code 後要「管理部署 → 編輯 → 新版本」
 * 賽季：專案時區 Asia/Hong_Kong，然後喺編輯器執行一次 installSeasonSettlementTrigger。
 * 結算會先寫「賽季結算」快照，再把獎勵加落 F／G／J，最後先將 rankScore 歸零並提高 leaderboardEpoch。
 *
 * 存檔 JSON 可含大廳頭像：
 * - avatarId：預設獸短 id（英數底線，最長 40）
 * - avatarData：data:image/(jpeg|jpg|png|webp);base64,... 最長 70000 字；唔符合就清成空字串
 * 唔接受外鏈。試算表儲存格約 5 萬字，客戶端會再壓細，唔好存未壓縮原圖。
 * 年級排行榜會公開回傳已清洗嘅 avatarId／avatarData（冇就空字串），方便榜上顯示頭像。唔回傳密碼。
 */
var SPREADSHEET_ID = '1O5b2ogfhia5Yso-5QY9c4eYtvDwu3WpYgUrxBoMjJY8';
var OVERVIEW = '學生總覽';
var LOG = '戰鬥紀錄';
var ACCOUNTS = '帳戶';
var SEASON_LOG = '賽季結算';
var SEASON_STATE = '賽季狀態';

// 與 index.html 賽季常數保持同步。
// 2026-10-26 00:00 Asia/Hong_Kong（無夏令）= 2026-10-25 16:00 UTC。
// epoch = 1 + floor((now - start) / 21 days)。開始當下係第 1 賽季。
var SEASON_LENGTH_DAYS = 21;
var SEASON_START_UTC_MS = Date.UTC(2026, 9, 25, 16, 0, 0, 0);
var SEASON_MS = SEASON_LENGTH_DAYS * 24 * 60 * 60 * 1000;
// 頭10名限定獸睇 SEASON_REWARD_MONSTER_BY_EPOCH。索引 0 不用；1…10 對名次。第 11 名起 rewardForRank_ 回傳空。
// 第1名 4000 金／300 EXP，第2名 3300／230，第3名 3000／230，第4–10名 2000／100。
// 已擁有唔再入一隻，改發 DUPLICATE_MONSTER_EXP。
var SEASON_REWARD_GOLD = [0, 4000, 3300, 3000, 2000, 2000, 2000, 2000, 2000, 2000, 2000];
var SEASON_REWARD_EXP = [0, 300, 230, 230, 100, 100, 100, 100, 100, 100, 100];
// 賽季 → 限定獸。第 1 季聖光麒麟、第 2 季聖光龍王・奧瑞利安、第 3 季虎威將軍・趙雲。
// 未列明嘅未來賽季唔好再發麒麟。已結算賽季靠 K 欄跳過，唔會改發。
var SEASON_REWARD_MONSTER_BY_EPOCH = { 1: 'season_kirin', 2: 'season_aurelion', 3: 'season_zhaoyun' };
var SEASON_KIRIN_MAX_RANK = 10;
var DUPLICATE_MONSTER_EXP = 5;
var SEASON_GRADES = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'];
var COL_MONSTER = 10;
var COL_PAID_EPOCHS = 11;

var DAILY_MISSION_GOALS_ = {
  login: 1,
  training: 1,
  correct: 5,
  tower: 1,
  ranked: 1,
  temple: 1
};
var DAILY_MISSION_PACKS_ = 10;
var MAX_SAVE_BATTLE_PACK_DELTA_ = 20;
var MAX_SAVE_GOLD_DELTA_ = 5000;
var MAX_SAVE_RANK_DELTA_ = 2000;
var RPG_DAILY_SHARD_CAP_ = 10;
var RPG_DAILY_UNIVERSAL_CAP_ = 2;
var RPG_DAILY_GOLD_CAP_ = 600;
var RPG_DAILY_EXP_PACKS_CAP_ = 10;

function sanitizeRpgDaily_(raw, todayHK) {
  var today = String(todayHK || '');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || String(raw.date || '') !== today) {
    return { date: today, total: 0, universal: 0, gold: 0, expPacks: 0, mutuClaimed: false };
  }
  var universal = Math.max(0, Math.min(RPG_DAILY_UNIVERSAL_CAP_, Math.floor(Number(raw.universal) || 0)));
  var total = Math.max(universal, Math.min(RPG_DAILY_SHARD_CAP_, Math.floor(Number(raw.total) || 0)));
  var gold = Math.max(0, Math.min(RPG_DAILY_GOLD_CAP_, Math.floor(Number(raw.gold) || 0)));
  var expPacks = Math.max(0, Math.min(RPG_DAILY_EXP_PACKS_CAP_, Math.floor(Number(raw.expPacks) || 0)));
  var mutuClaimed = Boolean(raw.mutuClaimed);
  return { date: today, total: total, universal: universal, gold: gold, expPacks: expPacks, mutuClaimed: mutuClaimed };
}

var XMAS_2026_START_ = '2026-12-16';
var XMAS_2026_END_ = '2026-12-31';

function sanitizeXmasLogin2026_(raw, todayHK) {
  var today = String(todayHK || '');
  var upper = (today && today < XMAS_2026_END_) ? today : XMAS_2026_END_;
  var daysOut = [];
  var seen = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Array.isArray(raw.days)) {
    for (var i = 0; i < raw.days.length; i++) {
      var d = String(raw.days[i] || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (d < XMAS_2026_START_ || d > upper) continue;
      if (seen[d]) continue;
      seen[d] = true;
      daysOut.push(d);
    }
  }
  daysOut.sort();
  return {
    days: daysOut.slice(0, 16),
    claimed: Boolean(raw && typeof raw === 'object' && raw.claimed === true)
  };
}

function mergeXmasLogin2026_(baseRaw, nextRaw, todayHK) {
  var a = sanitizeXmasLogin2026_(baseRaw, todayHK);
  var b = sanitizeXmasLogin2026_(nextRaw, todayHK);
  var seen = {};
  var mergedDays = [];
  var all = a.days.concat(b.days);
  for (var i = 0; i < all.length; i++) {
    if (!seen[all[i]]) {
      seen[all[i]] = true;
      mergedDays.push(all[i]);
    }
  }
  mergedDays.sort();
  return {
    days: mergedDays.slice(0, 16),
    claimed: Boolean(a.claimed || b.claimed)
  };
}

function sanitizeRpgTeamHp_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  var keys = Object.keys(raw).slice(0, 6).sort();
  var out = {};
  var cnt = 0;
  for (var i = 0; i < keys.length; i++) {
    var k = String(keys[i] || '').replace(/^\s+|\s+$/g, '').slice(0, 40);
    if (!k) continue;
    var val = Math.floor(Number(raw[keys[i]]));
    if (!isFinite(val)) continue;
    out[k] = Math.max(0, Math.min(500, val));
    cnt++;
  }
  return cnt > 0 ? out : null;
}

function sanitizeRpgState_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  var lv = Math.max(1, Math.min(99, Math.floor(Number(raw.lv) || 1)));
  var armLv = Math.max(0, Math.min(4, Math.floor(Number(raw.armLv) || 0)));
  var defMaxHp = 120 + (lv - 1) * 20 + armLv * 15;
  var defMaxMp = 40 + (lv - 1) * 10;
  var hp = raw.hp == null ? defMaxHp : Math.max(0, Math.min(99999, Math.floor(Number(raw.hp) || 0)));
  var mp = raw.mp == null ? defMaxMp : Math.max(0, Math.min(9999, Math.floor(Number(raw.mp) || 0)));
  var out = {
    lv: lv,
    exp: Math.max(0, Math.min(999999, Math.floor(Number(raw.exp) || 0))),
    gold: Math.max(0, Math.min(9999999, Math.floor(Number(raw.gold != null ? raw.gold : 50) || 0))),
    hp: hp,
    mp: mp,
    potHp: Math.max(0, Math.min(5, Math.floor(Number(raw.potHp) || 0))),
    potMp: Math.max(0, Math.min(5, Math.floor(Number(raw.potMp) || 0))),
    wpnLv: Math.max(0, Math.min(4, Math.floor(Number(raw.wpnLv) || 0))),
    armLv: armLv,
    gender: raw.gender === 'girl' ? 'girl' : (raw.gender === 'boy' ? 'boy' : ''),
    uAt: Math.max(0, Math.floor(Number(raw.uAt) || 0))
  };
  var cleanTeamHp = sanitizeRpgTeamHp_(raw.teamHp);
  if (cleanTeamHp) out.teamHp = cleanTeamHp;
  return out;
}

function mergeRpgState_(storedRaw, incomingRaw) {
  var b = sanitizeRpgState_(storedRaw);
  var n = sanitizeRpgState_(incomingRaw);
  if (!b && !n) return null;
  if (!b) return n;
  if (!n) return b;
  var primary = b.uAt > n.uAt ? b : n;
  var progBest = (b.lv !== n.lv) ? (b.lv > n.lv ? b : n) : (b.exp > n.exp ? b : n);
  var out = {
    lv: progBest.lv,
    exp: progBest.exp,
    gold: Math.min(primary.gold, b.gold + MAX_SAVE_GOLD_DELTA_),
    hp: primary.hp,
    mp: primary.mp,
    potHp: primary.potHp,
    potMp: primary.potMp,
    wpnLv: Math.max(b.wpnLv, n.wpnLv),
    armLv: Math.max(b.armLv, n.armLv),
    gender: primary.gender || n.gender || b.gender || '',
    uAt: Math.max(b.uAt, n.uAt)
  };
  if (primary.teamHp) out.teamHp = primary.teamHp;
  else if (n.teamHp || b.teamHp) out.teamHp = n.teamHp || b.teamHp;
  return sanitizeRpgState_(out);
}

var SANGUO_GENERAL_IDS_GS_ = [
  'god_liubei', 'god_caocao', 'god_sunquan',
  'liubei', 'guanyu', 'zhugeliang', 'machao', 'masu', 'liushan',
  'caocao', 'xiahoudun', 'guojia', 'simayi', 'simazhao', 'caoren', 'xiahouyuan', 'caoxiu',
  'sunquan', 'zhouyu', 'sunshangxiang', 'luxun',
  'lvbu', 'diaochan', 'zhangjiao', 'yuanshao', 'menghuo', 'zhangren', 'zhangxiu', 'tadun', 'yanbaihu', 'huangzu', 'hj_leader'
];
var SANGUO_SSR_IDS_GS_ = ['god_liubei', 'god_caocao', 'god_sunquan'];
var SANGUO_SSR_BY_ROUTE_GS_ = { '蜀': 'god_liubei', '魏': 'god_caocao', '吳': 'god_sunquan' };
var SANGUO_SSR_TO_MAIN_GS_ = { god_liubei: 'sg_god_liubei', god_caocao: 'sg_god_caocao', god_sunquan: 'sg_god_sunquan' };
var SANGUO_MAX_MERIT_DELTA_ = 5000;
var SANGUO_DAILY_GOLD_CAP_GS_ = 600;

function sanitizeSanguoState_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  var meritNum = Number(raw.merit);
  var merit = isFinite(meritNum) ? Math.max(0, Math.min(999999, Math.floor(meritNum))) : 200;
  var campaign = { '蜀': 1, '魏': 1, '吳': 1 };
  if (raw.campaign && typeof raw.campaign === 'object' && !Array.isArray(raw.campaign)) {
    ['蜀', '魏', '吳'].forEach(function (r) {
      var st = Math.floor(Number(raw.campaign[r]) || 1);
      campaign[r] = Math.max(1, Math.min(11, st));
    });
  }
  var levels = {};
  if (raw.levels && typeof raw.levels === 'object' && !Array.isArray(raw.levels)) {
    SANGUO_GENERAL_IDS_GS_.forEach(function (id) {
      if (!Object.prototype.hasOwnProperty.call(raw.levels, id)) return;
      var lv = Math.floor(Number(raw.levels[id]) || 1);
      if (lv > 1) levels[id] = Math.max(2, Math.min(40, lv));
    });
  }
  var unlockedSSR = {};
  if (raw.unlockedSSR && typeof raw.unlockedSSR === 'object' && !Array.isArray(raw.unlockedSSR)) {
    SANGUO_SSR_IDS_GS_.forEach(function (id) {
      if (raw.unlockedSSR[id]) unlockedSSR[id] = true;
    });
  }
  ['蜀', '魏', '吳'].forEach(function (r) {
    if (campaign[r] > 10) unlockedSSR[SANGUO_SSR_BY_ROUTE_GS_[r]] = true;
  });
  var out = {
    merit: merit,
    levels: levels,
    campaign: campaign,
    unlockedSSR: unlockedSSR,
    uAt: Math.max(0, Math.floor(Number(raw.uAt) || 0))
  };
  var gd = isValidIsoDate_(raw.goldDate) ? String(raw.goldDate) : '';
  if (gd) {
    out.goldDate = gd;
    out.goldToday = Math.max(0, Math.min(SANGUO_DAILY_GOLD_CAP_GS_, Math.floor(Number(raw.goldToday) || 0)));
  }
  return out;
}

function mergeSanguoState_(storedRaw, incomingRaw) {
  var b = sanitizeSanguoState_(storedRaw);
  var n = sanitizeSanguoState_(incomingRaw);
  if (!b && !n) return null;
  if (!b) return n;
  if (!n) return b;
  var primary = b.uAt > n.uAt ? b : n;
  var campaign = {
    '蜀': Math.max(b.campaign['蜀'], n.campaign['蜀']),
    '魏': Math.max(b.campaign['魏'], n.campaign['魏']),
    '吳': Math.max(b.campaign['吳'], n.campaign['吳'])
  };
  var levels = {};
  SANGUO_GENERAL_IDS_GS_.forEach(function (id) {
    var lv = Math.max(b.levels[id] || 1, n.levels[id] || 1);
    if (lv > 1) levels[id] = Math.min(40, lv);
  });
  var unlockedSSR = {};
  SANGUO_SSR_IDS_GS_.forEach(function (id) {
    if ((b.unlockedSSR && b.unlockedSSR[id]) || (n.unlockedSSR && n.unlockedSSR[id])) {
      unlockedSSR[id] = true;
    }
  });
  ['蜀', '魏', '吳'].forEach(function (r) {
    if (campaign[r] > 10) unlockedSSR[SANGUO_SSR_BY_ROUTE_GS_[r]] = true;
  });
  var clampedMerit = Math.min(primary.merit, b.merit + SANGUO_MAX_MERIT_DELTA_);
  var payload = {
    merit: Math.max(0, clampedMerit),
    levels: levels,
    campaign: campaign,
    unlockedSSR: unlockedSSR,
    uAt: Math.max(b.uAt, n.uAt)
  };
  var bDate = b.goldDate || '';
  var nDate = n.goldDate || '';
  if (bDate && nDate) {
    if (bDate === nDate) {
      payload.goldDate = bDate;
      payload.goldToday = Math.min(SANGUO_DAILY_GOLD_CAP_GS_, Math.max(b.goldToday || 0, n.goldToday || 0));
    } else if (bDate > nDate) {
      payload.goldDate = bDate;
      payload.goldToday = Math.min(SANGUO_DAILY_GOLD_CAP_GS_, b.goldToday || 0);
    } else {
      payload.goldDate = nDate;
      payload.goldToday = Math.min(SANGUO_DAILY_GOLD_CAP_GS_, n.goldToday || 0);
    }
  } else if (bDate || nDate) {
    payload.goldDate = bDate || nDate;
    payload.goldToday = Math.min(SANGUO_DAILY_GOLD_CAP_GS_, (bDate ? b.goldToday : n.goldToday) || 0);
  }
  return sanitizeSanguoState_(payload);
}

function todayHK_(now) {
  var d = now instanceof Date ? now : new Date();
  if (!isFinite(d.getTime())) d = new Date();
  if (typeof Utilities !== 'undefined' && Utilities && typeof Utilities.formatDate === 'function') {
    return Utilities.formatDate(d, 'Asia/Hong_Kong', 'yyyy-MM-dd');
  }
  var hk = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  var y = hk.getUTCFullYear();
  var m = ('0' + (hk.getUTCMonth() + 1)).slice(-2);
  var day = ('0' + hk.getUTCDate()).slice(-2);
  return y + '-' + m + '-' + day;
}

function doGet() {
  var now = new Date();
  return jsonOut({
    ok: true,
    service: 'math-monster-bridge',
    features: ['report', 'account-sync', 'pending-grants', 'leaderboard', 'honor-roll', 'ranch-social', 'ranch-decor-visit', 'playerStats', 'class-login', 'class-progress', 'season', 'lobby-avatar', 'leaderboard-avatar', 'daily-missions', 'elemental-gym'],
    serverNowMs: now.getTime(),
    serverDateHK: todayHK_(now),
    dailyMissionsServerManaged: true,
    season: seasonPublicInfo_(now)
  });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    var action = data.action || 'report';

    if (action === 'register') return accountRegister(data);
    if (action === 'login') return accountLogin(data);
    if (action === 'save') return accountSave(data);
    if (action === 'leaderboard') return leaderboardList(data);
    if (action === 'honorRoll') return honorRollList(data);
    if (action === 'ranchClassBoard') return ranchClassBoardList(data);
    if (action === 'ranchVisitInteract') return ranchVisitInteractHandler(data);
    if (action === 'gymLeadersGet') return gymLeadersGetHandler(data);
    if (action === 'gymLeaderClaim') return gymLeaderClaimHandler(data);
    if (action === 'gymLeaderRelease') return gymLeaderReleaseHandler(data);
    if (action === 'gymRevengeAck') return gymRevengeAckHandler(data);
    if (action === 'playerStats') return playerStats(data);
    if (action === 'classProgress') return classProgressAdmin(data);
    if (action === 'settleSeason') return settleSeasonAdmin(data);
    if (action === 'seasonPreview') return seasonPreviewAdmin(data);
    if (action === 'report' || !data.action) return progressReport(data);

    return jsonOut({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function nowHK() {
  return Utilities.formatDate(new Date(), 'Asia/Hong_Kong', 'yyyy-MM-dd HH:mm');
}

function sha256(text) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text || ''), Utilities.Charset.UTF_8);
  return raw.map(function (b) {
    var v = (b < 0) ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function accountsSheet() {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(ACCOUNTS);
  ensureAccountHeaders(sheet);
  return sheet;
}

/** Ensure A–I headers exist (idempotent; extends past G without wiping data). */
function ensureAccountHeaders(sheet) {
  if (!sheet) return;
  var headers = ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'];
  var range = sheet.getRange(1, 1, 1, headers.length);
  var current = range.getValues()[0];
  var needWrite = false;
  for (var i = 0; i < headers.length; i++) {
    if (String(current[i] || '') !== headers[i]) {
      needWrite = true;
      break;
    }
  }
  if (needWrite) range.setValues([headers]);
}

/** Write profile.className / classNo into columns H / I. */
function writeClassColumns(sheet, row, profile) {
  if (!sheet || row < 1) return;
  var p = profile && typeof profile === 'object' ? profile : {};
  var klass = p.className != null ? p.className : (p.class != null ? p.class : '');
  var classNo = p.classNo != null ? p.classNo : '';
  sheet.getRange(row, 8).setValue(klass);
  sheet.getRange(row, 9).setValue(classNo);
}

function findAccountRow(sheet, key) {
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(key)) return i + 1;
  }
  return -1;
}

/**
 * 大廳自訂頭像。只收 data:image/(jpeg|jpg|png|webp);base64, ；過長或唔係字串就清走。
 * 外鏈、script、其他 mime 一律變空字串（明確清除，唔留壞資料）。
 */
function sanitizeAvatarDataValue(value) {
  if (typeof value !== 'string' || !value) return '';
  if (value.length > 70000 || value.length < 32) return '';
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,/.test(value)) return '';
  var comma = value.indexOf(',');
  var payload = value.slice(comma + 1);
  if (!payload || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return '';
  var padAt = payload.indexOf('=');
  if (padAt >= 0 && !/=+$/.test(payload.slice(padAt))) return '';
  return value;
}

/** 預設獸短 id。空字串＝冇預設；其他怪字元就清走。 */
function sanitizeAvatarIdValue(id) {
  if (typeof id !== 'string') return '';
  if (!id) return '';
  if (!/^[A-Za-z0-9_]{1,40}$/.test(id)) return '';
  return id;
}

/** 有 avatarData／avatarId 先正規化，避免舊存檔被加空欄。 */
function sanitizeProfileAvatarFields(profile) {
  if (!profile || typeof profile !== 'object') return profile;
  if (Object.prototype.hasOwnProperty.call(profile, 'avatarData')) {
    profile.avatarData = sanitizeAvatarDataValue(profile.avatarData);
  }
  if (Object.prototype.hasOwnProperty.call(profile, 'avatarId')) {
    profile.avatarId = sanitizeAvatarIdValue(profile.avatarId);
  }
  return profile;
}

function parseNonNegInt(v) {
  if (v === null || v === undefined || v === '') return 0;
  var n = Number(v);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

/**
 * Read F/G/J pending grants, add into profile.
 * J 係怪獸 id（可逗號多於一隻）。已擁有 → 用抽卡同一個重複獎勵（+DUPLICATE_MONSTER_EXP），唔再加一隻。
 * options.writeAlways: true → always write D+E (accountSave)；
 * false → 只喺有發放時先寫入同清待發放欄（accountLogin 零發放唔好改 updatedAt／重寫列）。
 * Returns { profile, grantedGold, grantedExp, grantedMonsters, convertedMonsters }.
 * grantedExp 包含「重複怪獸轉成嘅 EXP 包」，方便客戶端喺跟本機經濟時補加。
 */
function applyPendingGrants(sheet, row, profile, options) {
  options = options || {};
  var writeAlways = !!options.writeAlways;
  var p = profile && typeof profile === 'object' ? profile : {};
  sanitizeProfileAvatarFields(p);
  var addGold = parseNonNegInt(sheet.getRange(row, 6).getValue());
  var addExp = parseNonNegInt(sheet.getRange(row, 7).getValue());
  var monsterRaw = String(sheet.getRange(row, COL_MONSTER).getValue() || '');
  var monsterIds = parseMonsterIdList_(monsterRaw);
  var hasMonster = monsterIds.length > 0;
  // 拒收 dataURL／超長字串，避免有人把圖片貼入待發放欄。
  var dropBadMonster = !hasMonster && (monsterRaw.indexOf('data:') >= 0 || monsterRaw.length > 80);
  var hasEconomy = addGold > 0 || addExp > 0;
  var hasGrants = hasEconomy || hasMonster || dropBadMonster;

  // allow zero base (new users); treat missing as 0
  var gold;
  var packs;
  if (p.gold == null || p.gold === '') gold = 0;
  else gold = Math.max(0, Math.floor(Number(p.gold) || 0));
  if (p.expPacks == null || p.expPacks === '') packs = 0;
  else packs = Math.max(0, Math.floor(Number(p.expPacks) || 0));

  if (addGold > 0) gold += addGold;
  if (addExp > 0) packs += addExp;

  p.gold = gold;
  p.expPacks = packs;
  var monsterGrant = applyMonsterIdsToProfile_(p, monsterIds);
  var grantedMonsters = monsterGrant.grantedMonsters;
  var convertedMonsters = monsterGrant.convertedMonsters;

  // 只喺真正發放時先 bump updatedAt；零發放 login 唔好令舊金幣看起來「較新」
  if (hasGrants) {
    p.updatedAt = new Date().toISOString();
  }

  if (writeAlways || hasGrants) {
    sheet.getRange(row, 4).setValue(JSON.stringify(p));
    sheet.getRange(row, 5).setValue(nowHK());
    writeClassColumns(sheet, row, p);
    if (hasEconomy) {
      sheet.getRange(row, 6).setValue('');
      sheet.getRange(row, 7).setValue('');
    }
    if (hasMonster || dropBadMonster) sheet.getRange(row, COL_MONSTER).setValue('');
  }

  return {
    profile: p,
    grantedGold: addGold,
    grantedExp: addExp + convertedMonsters.length * DUPLICATE_MONSTER_EXP,
    grantedMonsters: grantedMonsters,
    convertedMonsters: convertedMonsters
  };
}

function withAccountScriptLock_(fn) {
  var lock = (typeof LockService !== 'undefined' && LockService && typeof LockService.getScriptLock === 'function')
    ? LockService.getScriptLock()
    : null;
  if (lock) {
    var got = false;
    try { got = lock.tryLock(10000); } catch (err) { got = false; }
    if (!got) return jsonOut({ ok: false, error: 'busy' });
  }
  try {
    return fn();
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (eRel) {}
    }
  }
}

function accountRegister(data) {
  return withAccountScriptLock_(function () {
    return accountRegisterUnlocked_(data);
  });
}

function accountRegisterUnlocked_(data) {
  var key = String(data.key || '').trim();
  var password = String(data.password || '');
  var profile = data.profile || {};
  if (!key || !password) return jsonOut({ ok: false, error: 'missing_key_or_password' });
  if (!profile || typeof profile !== 'object') profile = {};
  sanitizeProfileAvatarFields(profile);

  var now = new Date();
  var today = todayHK_(now);
  // 新註冊唔信任客戶端預填已派發／未來日期
  profile.dailyMissions = sanitizeDailyMissions_(profile.dailyMissions, today, false);
  if (Object.prototype.hasOwnProperty.call(profile, 'xmasLogin2026')) {
    profile.xmasLogin2026 = sanitizeXmasLogin2026_(profile.xmasLogin2026, today);
  }
  if (Object.prototype.hasOwnProperty.call(profile, 'sanguoState')) {
    var initSanguo = sanitizeSanguoState_(profile.sanguoState);
    if (initSanguo) profile.sanguoState = initSanguo;
    else delete profile.sanguoState;
  }
  if (isValidIsoDate_(profile.lastDailyClaimDate) && String(profile.lastDailyClaimDate) > today) {
    profile.lastDailyClaimDate = '';
  }

  // 新戶若客戶端仲寫住舊賽季編號、又未有積分，直接加入而家進行中嘅賽季。
  var currentEp = seasonEpochAt_(now);
  if (currentEp < 1) currentEp = 1;
  var incomingEp = Math.floor(Number(profile.leaderboardEpoch) || 0);
  var incomingRank = Math.max(0, Math.floor(Number(profile.rankScore) || 0));
  if (incomingRank <= 0 && incomingEp < currentEp) profile.leaderboardEpoch = currentEp;

  var sheet = accountsSheet();
  if (findAccountRow(sheet, key) > 0) return jsonOut({ ok: false, error: 'exists' });

  var hash = sha256(password);
  var json = JSON.stringify(profile);
  // A–K：新戶 F/G/J/K 留空；H/I 寫班別／班號
  sheet.appendRow([
    key,
    hash,
    profile.displayName || profile.alias || key,
    json,
    nowHK(),
    '',
    '',
    profile.className != null ? profile.className : (profile.class || ''),
    profile.classNo != null ? profile.classNo : '',
    '',
    ''
  ]);
  return jsonOut({
    ok: true,
    action: 'register',
    profile: profile,
    serverNowMs: now.getTime(),
    serverDateHK: today,
    dailyMissionsServerManaged: true,
    season: seasonPublicInfo_(now)
  });
}

function accountLogin(data) {
  return withAccountScriptLock_(function () {
    return accountLoginUnlocked_(data);
  });
}

function accountLoginUnlocked_(data) {
  var key = String((data && data.key) || '').trim();
  var password = String((data && data.password) || '');
  var reqClass = normalizeClassName((data && (data.className || data.class)) || '');
  var reqNo = (data && data.classNo != null) ? String(data.classNo).trim() : '';
  var reqSchool = String((data && data.school) || '').trim().toLowerCase();

  if (!password || (!key && (!reqClass || !reqNo))) {
    return jsonOut({ ok: false, error: 'missing_key_or_password' });
  }

  var sheet = accountsSheet();
  var row = -1;
  var profile = {};
  var pwHash = sha256(password);

  if (key) {
    row = findAccountRow(sheet, key);
    if (row < 0) return jsonOut({ ok: false, error: 'not_found' });
    var hash = String(sheet.getRange(row, 2).getValue());
    if (hash !== pwHash) return jsonOut({ ok: false, error: 'bad_password' });
    var json = String(sheet.getRange(row, 4).getValue() || '{}');
    try { profile = JSON.parse(json); } catch (e) { profile = {}; }
  } else {
    var values = sheet.getDataRange().getValues();
    var sawIdentityMatch = false;
    for (var i = 1; i < values.length; i++) {
      var rk = String(values[i][0] || '').trim();
      if (!rk) continue;
      var rp = {};
      try { rp = JSON.parse(String(values[i][3] || '{}')); } catch (e2) { rp = {}; }
      if (!rp || typeof rp !== 'object') rp = {};
      var rowClass = normalizeClassName(values[i][7] || rp.className || '');
      var rawNo = (values[i][8] !== '' && values[i][8] != null) ? values[i][8] : (rp.classNo != null ? rp.classNo : '');
      var rowNo = String(rawNo).trim();
      if (rowClass !== reqClass || rowNo !== reqNo) continue;
      var rowSchool = String(rp.school || '').trim().toLowerCase();
      if (reqSchool && rowSchool) {
        if (rowSchool !== reqSchool && rowSchool.indexOf(reqSchool) === -1 && reqSchool.indexOf(rowSchool) === -1) {
          continue;
        }
      }
      sawIdentityMatch = true;
      if (String(values[i][1] || '') === pwHash) {
        row = i + 1;
        key = rk;
        profile = rp;
        break;
      }
    }
    if (row < 0) {
      return jsonOut({ ok: false, error: sawIdentityMatch ? 'bad_password' : 'not_found' });
    }
  }

  var now = new Date();
  var today = todayHK_(now);
  // 零發放唔重寫列／唔 bump updatedAt（避免蓋掉學生勝利金幣）
  var applied = applyPendingGrants(sheet, row, profile, { writeAlways: false });
  if (applied.profile && typeof applied.profile === 'object') {
    applied.profile.dailyMissions = sanitizeDailyMissions_(applied.profile.dailyMissions, today, true);
  }
  return jsonOut({
    ok: true,
    action: 'login',
    key: key,
    profile: applied.profile,
    grantedGold: applied.grantedGold,
    grantedExp: applied.grantedExp,
    grantedMonsters: applied.grantedMonsters || [],
    convertedMonsters: applied.convertedMonsters || [],
    serverNowMs: now.getTime(),
    serverDateHK: today,
    dailyMissionsServerManaged: true,
    season: seasonPublicInfo_(now)
  });
}

function accountSave(data) {
  return withAccountScriptLock_(function () {
    return accountSaveUnlocked_(data);
  });
}

function accountSaveUnlocked_(data) {
  var key = String(data.key || '').trim();
  var password = String(data.password || '');
  var profile = data.profile || {};
  if (!key || !password) return jsonOut({ ok: false, error: 'missing_key_or_password' });
  sanitizeProfileAvatarFields(profile);

  var sheet = accountsSheet();
  var row = findAccountRow(sheet, key);
  if (row < 0) return jsonOut({ ok: false, error: 'not_found' });

  var hash = String(sheet.getRange(row, 2).getValue());
  if (hash !== sha256(password)) return jsonOut({ ok: false, error: 'bad_password' });

  var storedJson = String(sheet.getRange(row, 4).getValue() || '{}');
  var stored = {};
  try { stored = JSON.parse(storedJson); } catch (e2) { stored = {}; }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) stored = {};
  // 雲端賽季編號較高＝已結算歸零，唔好被舊客戶端積分蓋返。
  // 同賽季積分只升唔跌。已發放嘅怪獸若客戶端存檔未有，保留雲端嗰隻。
  // 每日任務由伺服器香港時間計日同防重複／防篡改發放經驗包。
  var now = new Date();
  var today = todayHK_(now);
  var reconciled = reconcileSavedProfileDetailed_(stored, profile, now, key);
  profile = reconciled.profile;

  sheet.getRange(row, 3).setValue(profile.displayName || profile.alias || profile.nickname || key);

  // 確保有 updatedAt（客戶端合併用）；伺服器新發任務包或糾正篡改時推進時間戳，確保客戶端同步跟雲端
  if (!profile.updatedAt) {
    profile.updatedAt = now.toISOString();
  } else if (reconciled.grantedMissionPacks > 0 || reconciled.tamperClamped) {
    var prevTs = Date.parse(profile.updatedAt) || 0;
    profile.updatedAt = new Date(Math.max(now.getTime(), prevTs + 1)).toISOString();
  }

  // 套用老師待發放後一律寫入學生送來嘅存檔（writeAlways）；H/I 亦由 applyPendingGrants 寫
  var applied = applyPendingGrants(sheet, row, profile, { writeAlways: true });
  // 再保險：即使 grants 路徑未觸發，亦寫入班別／班號
  writeClassColumns(sheet, row, applied.profile);
  return jsonOut({
    ok: true,
    action: 'save',
    profile: applied.profile,
    grantedGold: applied.grantedGold,
    grantedExp: applied.grantedExp,
    grantedMonsters: applied.grantedMonsters || [],
    convertedMonsters: applied.convertedMonsters || [],
    grantedMissionPacks: reconciled.grantedMissionPacks,
    grantedMissionIds: reconciled.grantedMissionIds,
    tamperClamped: reconciled.tamperClamped,
    serverNowMs: now.getTime(),
    serverDateHK: today,
    dailyMissionsServerManaged: true,
    season: seasonPublicInfo_(now)
  });
}

function progressReport(data) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var now = nowHK();
  var school = data.school || '';
  var klass = data.className || data.class || '';
  var classNo = data.classNo != null ? data.classNo : '';
  var name = data.name || data.alias || '';
  var gold = data.gold != null ? data.gold : '';
  var score = data.score != null ? data.score : '';
  var expPacks = data.expPacks != null ? data.expPacks : '';
  var monsters = data.monsters != null ? data.monsters : '';
  var unit = data.unit || '';
  var result = data.result || '';
  var correct = data.correct != null ? data.correct : '';
  var totalQ = data.totalQuestions != null ? data.totalQuestions : '';
  var mode = data.mode || '冒險';
  var grade = data.grade || '';
  var goldDelta = data.goldDelta != null ? data.goldDelta : '';

  // 戰鬥紀錄：時間,學校,班別,班號,暱稱,模式,年級,單元,結果,答對,金幣變化
  ss.getSheetByName(LOG).appendRow([
    now, school, klass, classNo, name, mode, grade, unit, result, correct, goldDelta
  ]);

  var ov = ss.getSheetByName(OVERVIEW);
  var values = ov.getDataRange().getValues();
  // 匹配：學校+班別+暱稱（B,C,E；舊列 D 班號可能空）
  var key = [school, klass, name].join('|');
  var found = -1;
  for (var i = 1; i < values.length; i++) {
    var nickCol = values[i][4]; // E 暱稱（欄位移後）
    // 若 E 空而 D 有字，可能係未移位嘅舊列（D=暱稱）
    if (nickCol === '' || nickCol == null) nickCol = values[i][3];
    var rowKey = [values[i][1], values[i][2], nickCol].join('|');
    if (rowKey === key) { found = i + 1; break; }
  }
  // 學生總覽：最後更新,學校,班別,班號,暱稱,金幣,積分,EXP包,怪獸數,最近單元,最近結果,答對題數,累計答題
  var row = [now, school, klass, classNo, name, gold, score, expPacks, monsters, unit, result, correct, totalQ];
  if (found > 0) ov.getRange(found, 1, 1, row.length).setValues([row]);
  else ov.appendRow(row);

  return jsonOut({ ok: true, action: 'report' });
}


/** 正規化班別：去空白、大寫 → 1A–6D */
function normalizeClassName(className) {
  var s = String(className || '').toUpperCase().replace(/\s+/g, '');
  s = s.replace(/[Ａ-Ｚ]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 65248); });
  s = s.replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 65248); });
  var m = s.match(/([1-6])([A-D])/);
  return m ? (m[1] + m[2]) : String(className || '').trim();
}

/** 班別 → 年級（與前端 parseGradeFromClass 一致） */
function parseGradeFromClass(className) {
  var s = String(className || '');
  if (!s) return 'G6';
  if (s.indexOf('1') >= 0 || s.indexOf('一') >= 0) return 'G1';
  if (s.indexOf('2') >= 0 || s.indexOf('二') >= 0) return 'G2';
  if (s.indexOf('3') >= 0 || s.indexOf('三') >= 0) return 'G3';
  if (s.indexOf('4') >= 0 || s.indexOf('四') >= 0) return 'G4';
  if (s.indexOf('5') >= 0 || s.indexOf('五') >= 0) return 'G5';
  return 'G6';
}

function ranchWeekKeyHK_(now) {
  var d = now instanceof Date ? now : new Date();
  var str = todayHK_(d);
  var parts = str.split('-');
  var utc = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  var sinceMon = (utc.getUTCDay() + 6) % 7;
  var mon = new Date(utc.getTime() - sinceMon * 86400 * 1000);
  var y = mon.getUTCFullYear();
  var m = ('0' + (mon.getUTCMonth() + 1)).slice(-2);
  var day = ('0' + mon.getUTCDate()).slice(-2);
  return y + '-' + m + '-' + day;
}

var RANCH_DECOR_ALLOW_GS_ = {
  house: ['classic', 'sakura', 'starlight', 'palace'],
  pond: ['lotus', 'koi', 'ducks', 'fountain'],
  slotLeft: ['none', 'scarecrow', 'lantern', 'swing'],
  slotTop: ['none', 'windmill', 'tent', 'observatory'],
  slotBottom: ['none', 'picnic', 'doghouse', 'statue'],
  weather: ['sunny', 'auto_daynight', 'sakura', 'snow', 'meteor']
};
var RANCH_PROP_IDS_GS_ = ['scarecrow', 'lantern', 'swing', 'windmill', 'tent', 'observatory', 'picnic', 'doghouse', 'statue'];
var RANCH_PROP_DEFAULTS_GS_ = {
  scarecrow: { x: 61.5, y: 74.5 },
  lantern: { x: 33.5, y: 42.0 },
  swing: { x: 33.5, y: 48.0 },
  windmill: { x: 66.0, y: 55.5 },
  tent: { x: 86.5, y: 64.0 },
  observatory: { x: 86.5, y: 52.0 },
  picnic: { x: 58.5, y: 78.5 },
  doghouse: { x: 56.5, y: 68.5 },
  statue: { x: 56.0, y: 58.0 }
};
var RANCH_STICKERS_GS_ = [
  'pretty', 'watered', 'cool_pet', 'coop', 'harvest', 'thanks',
  'cross_visit', 'math_cheer', 'nice_decor', 'come_visit', 'super_strong', 'holiday', 'good_luck', 'friends'
];
var RANCH_WATER_MULT_GS_ = { 1: 1.25, 2: 1.35, 3: 1.5 };
var RANCH_CROP_HOURS_GS_ = { wheat: 18, berry: 20, herb: 24 };

function sanitizeRanchDecorSlot_(raw, key, fallback) {
  var list = RANCH_DECOR_ALLOW_GS_[key] || [fallback];
  return list.indexOf(raw) >= 0 ? raw : fallback;
}

function sanitizeRanchPlacedProps_(rawPlaced, legacySlots) {
  var out = [];
  var seen = {};
  if (Array.isArray(rawPlaced)) {
    for (var i = 0; i < rawPlaced.length && out.length < 6; i++) {
      var item = rawPlaced[i];
      if (!item || typeof item !== 'object') continue;
      var id = String(item.id || '').trim();
      if (RANCH_PROP_IDS_GS_.indexOf(id) < 0 || seen[id]) continue;
      seen[id] = true;
      var defPos = RANCH_PROP_DEFAULTS_GS_[id] || { x: 50, y: 65 };
      var nx = Number(item.x);
      var ny = Number(item.y);
      var cx = isFinite(nx) ? Math.max(9, Math.min(91, nx)) : defPos.x;
      var cy = isFinite(ny) ? Math.max(21, Math.min(87, ny)) : defPos.y;
      out.push({
        id: id,
        x: Math.round(cx * 10) / 10,
        y: Math.round(cy * 10) / 10
      });
    }
    return out;
  }
  var legacy = legacySlots && typeof legacySlots === 'object' ? legacySlots : {};
  ['slotLeft', 'slotTop', 'slotBottom'].forEach(function (slotKey) {
    var val = String(legacy[slotKey] || 'none');
    if (val !== 'none' && RANCH_PROP_IDS_GS_.indexOf(val) >= 0 && !seen[val] && out.length < 6) {
      seen[val] = true;
      var def = RANCH_PROP_DEFAULTS_GS_[val] || { x: 50, y: 65 };
      out.push({ id: val, x: def.x, y: def.y });
    }
  });
  return out;
}

function sanitizeRanchUpgrades_(rawUpg) {
  var u = rawUpg && typeof rawUpg === 'object' ? rawUpg : {};
  return {
    waterLv: Math.max(1, Math.min(3, Math.floor(Number(u.waterLv) || 1))),
    soilLv: Math.max(1, Math.min(3, Math.floor(Number(u.soilLv) || 1))),
    fenceLv: Math.max(1, Math.min(2, Math.floor(Number(u.fenceLv) || 1)))
  };
}

function publicRanchPreviewFromProfile_(p, weekKey, nowDate) {
  var prof = p && typeof p === 'object' ? p : {};
  var rs = (prof.ranchState && typeof prof.ranchState === 'object') ? prof.ranchState : {};
  var now = nowDate instanceof Date ? nowDate : new Date();
  var wk = weekKey || ranchWeekKeyHK_(now);
  var cw = (rs.coopWeek && typeof rs.coopWeek === 'object' && String(rs.coopWeek.weekKey || '') === wk)
    ? rs.coopWeek
    : {};
  var upgrades = sanitizeRanchUpgrades_(rs.upgrades);
  var maxMon = upgrades.fenceLv >= 2 ? 4 : 3;
  var active = [];
  if (Array.isArray(rs.activeMonsterIds)) {
    for (var i = 0; i < rs.activeMonsterIds.length && active.length < maxMon; i++) {
      var id = String(rs.activeMonsterIds[i] || '').trim();
      if (id && active.indexOf(id) === -1) active.push(id);
    }
  }
  var d = (rs.decor && typeof rs.decor === 'object') ? rs.decor : {};
  var decor = {
    house: sanitizeRanchDecorSlot_(d.house, 'house', 'classic'),
    pond: sanitizeRanchDecorSlot_(d.pond, 'pond', 'lotus'),
    slotLeft: sanitizeRanchDecorSlot_(d.slotLeft, 'slotLeft', 'none'),
    slotTop: sanitizeRanchDecorSlot_(d.slotTop, 'slotTop', 'none'),
    slotBottom: sanitizeRanchDecorSlot_(d.slotBottom, 'slotBottom', 'none'),
    weather: sanitizeRanchDecorSlot_(d.weather, 'weather', 'sunny')
  };
  decor.placed = sanitizeRanchPlacedProps_(d.placed, decor);
  var mult = RANCH_WATER_MULT_GS_ ? (RANCH_WATER_MULT_GS_[upgrades.waterLv] || 1.25) : 1.25;
  var rawPlots = Array.isArray(rs.plots) ? rs.plots : [];
  var compactPlots = [];
  var nowMs = now.getTime();
  for (var pi = 0; pi < rawPlots.length && pi < 16; pi++) {
    var pl = rawPlots[pi];
    if (!pl || typeof pl !== 'object') continue;
    var crop = String(pl.c !== undefined ? pl.c : (pl.crop || '')).trim();
    if (!RANCH_CROP_HOURS_GS_[crop]) continue;
    var plantedAt = Math.max(0, Math.floor(Number(pl.t !== undefined ? pl.t : pl.plantedAt) || 0));
    var w = (pl.w === 1 || pl.w === true || pl.watered === true) ? 1 : 0;
    var totalMs = RANCH_CROP_HOURS_GS_[crop] * 3600 * 1000;
    var prog = plantedAt > 0 ? Math.min(1, (Math.max(0, nowMs - plantedAt) * (w ? mult : 1)) / totalMs) : 0;
    compactPlots.push({
      i: pi,
      c: crop,
      w: w,
      r: prog >= 1 ? 1 : 0,
      p: Math.round(prog * 100)
    });
  }
  return {
    avatarMode: rs.avatarMode === 'hero' ? 'hero' : 'summoner',
    heroId: String(rs.heroId || 'hero_elden'),
    outfitId: Math.max(0, Math.floor(Number(rs.outfitId) || 0)),
    gender: rs.gender === 'f' ? 'f' : 'm',
    activeMonsterIds: active,
    decor: decor,
    upgrades: upgrades,
    likesCount: Math.max(0, Math.floor(Number(rs.likesCount) || 0)),
    plots: compactPlots,
    coopWeek: {
      weekKey: wk,
      harvests: Math.max(0, Math.floor(Number(cw.harvests) || 0)),
      dews: Math.max(0, Math.floor(Number(cw.dews) || 0)),
      waters: Math.max(0, Math.floor(Number(cw.waters) || 0))
    }
  };
}

/**
 * 由帳戶 D 欄 JSON 抽出公開榜資料（唔回傳密碼雜湊）。
 * avatarId／avatarData 經同一套清洗：外鏈、壞 data URL、非法 id 變空字串。
 */
function publicEntryFromProfile(displayName, profileJson, updatedAtCell) {
  var p = {};
  try { p = JSON.parse(String(profileJson || '{}')); } catch (e) { p = {}; }
  if (!p || typeof p !== 'object' || Array.isArray(p)) p = {};
  var nickname = String(p.nickname || p.displayName || p.alias || displayName || '').trim();
  if (!nickname) nickname = String(displayName || '冒險者').trim() || '冒險者';
  var avatarId = '';
  var avatarData = '';
  if (Object.prototype.hasOwnProperty.call(p, 'avatarId')) {
    avatarId = sanitizeAvatarIdValue(p.avatarId);
  }
  if (Object.prototype.hasOwnProperty.call(p, 'avatarData')) {
    avatarData = sanitizeAvatarDataValue(p.avatarData);
  }
  return {
    nickname: nickname,
    school: String(p.school || ''),
    className: String(p.className || p.class || ''),
    classNo: p.classNo != null ? p.classNo : '',
    rankScore: Math.max(0, Math.floor(Number(p.rankScore) || 0)),
    updatedAt: String(p.updatedAt || updatedAtCell || ''),
    grade: parseGradeFromClass(p.className || p.class || ''),
    avatarId: avatarId,
    avatarData: avatarData,
    ranchPreview: publicRanchPreviewFromProfile_(p)
  };
}

/**
 * 全服／年級排行榜（公開讀：暱稱／班／積分／已清洗大廳頭像）
 * POST { action:'leaderboard', grade:'G6' }  // grade 可選；空＝全部
 * 排序仍然只睇積分，同分先用暱稱。頭像唔參與排名。
 */
function leaderboardList(data) {
  var gradeFilter = String((data && data.grade) || '').trim().toUpperCase();
  var sheet = accountsSheet();
  var values = sheet.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (!key) continue;
    var profileObj = {};
    try { profileObj = JSON.parse(String(values[i][3] || '{}')); } catch (e) { profileObj = {}; }
    // 老師／管理員帳唔上學生排位榜（例：mr to、yin）
    if (isAdminProfile(profileObj, key)) continue;
    var entry = publicEntryFromProfile(values[i][2], values[i][3], values[i][4]);
    if (gradeFilter && entry.grade !== gradeFilter) continue;
    list.push(entry);
  }
  list.sort(function (a, b) {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return String(a.nickname).localeCompare(String(b.nickname), 'zh');
  });
  // 上限 200，避免回傳過大
  if (list.length > 200) list = list.slice(0, 200);
  return jsonOut({
    ok: true,
    action: 'leaderboard',
    grade: gradeFilter || 'ALL',
    count: list.length,
    entries: list,
    season: seasonPublicInfo_(new Date())
  });
}

/** 驗證帳戶密碼；成功回傳 { row, profile }，失敗回 null */
function authenticateAccount(key, password) {
  key = String(key || '').trim();
  password = String(password || '');
  if (!key || !password) return null;
  var sheet = accountsSheet();
  var row = findAccountRow(sheet, key);
  if (row < 0) return null;
  var hash = String(sheet.getRange(row, 2).getValue());
  if (hash !== sha256(password)) return null;
  var json = String(sheet.getRange(row, 4).getValue() || '{}');
  var profile = {};
  try { profile = JSON.parse(json); } catch (e) { profile = {}; }
  return { sheet: sheet, row: row, profile: profile || {} };
}

function isAdminProfile(profile, key) {
  if (profile && profile.isAdmin === true) return true;
  var nick = String((profile && (profile.nickname || profile.displayName || profile.alias)) || '').trim().toLowerCase();
  if (nick === 'mr to' || nick === 'yin') return true;
  var k = String(key || '').trim().toLowerCase();
  if (k === 'user_mr to' || k === 'user_mrto' || k === 'user_yin') return true;
  return false;
}

/**
 * 管理員：參加人數統計（要帳戶 key+password，且 isAdmin）
 * POST { action:'playerStats', key, password }
 * 只回聚合數，唔回個人敏感欄。
 */
function playerStats(data) {
  var auth = authenticateAccount(data && data.key, data && data.password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  if (!isAdminProfile(auth.profile, data.key)) {
    return jsonOut({ ok: false, error: 'forbidden' });
  }

  var sheet = auth.sheet;
  var values = sheet.getDataRange().getValues();
  var totalAccounts = 0;
  var byClass = {};
  var byGrade = {};
  var withRankScore = 0;

  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (!key) continue;
    totalAccounts++;
    var entry = publicEntryFromProfile(values[i][2], values[i][3], values[i][4]);
    var klass = normalizeClassName(entry.className) || entry.className || '未填班別';
    if (!klass) klass = '未填班別';
    var grade = entry.grade || 'G6';
    byClass[klass] = (byClass[klass] || 0) + 1;
    byGrade[grade] = (byGrade[grade] || 0) + 1;
    if (entry.rankScore > 0) withRankScore++;
  }

  return jsonOut({
    ok: true,
    action: 'playerStats',
    totalAccounts: totalAccounts,
    byClass: byClass,
    byGrade: byGrade,
    withRankScore: withRankScore,
    season: seasonPublicInfo_(new Date())
  });
}

function cpParseHkDayMidMs_(dayStr) {
  var m = String(dayStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function cpParseTimestampMs_(val) {
  if (val instanceof Date && isFinite(val.getTime())) return val.getTime();
  var s = String(val || '').trim();
  if (!s) return 0;
  var hm = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
  if (hm) {
    return Date.UTC(Number(hm[1]), Number(hm[2]) - 1, Number(hm[3]), Number(hm[4]) - 8, Number(hm[5]));
  }
  var parsed = Date.parse(s);
  return isFinite(parsed) ? parsed : 0;
}

/**
 * 科任老師／管理員：全班學習進度彙總（需管理員 key + password）
 * POST { action:'classProgress', key, password, className? }
 * 絕不回傳密碼／雜湊／大圖 avatarData，並過濾系統管理員帳號。
 */
function classProgressAdmin(data) {
  var auth = authenticateAccount(data && data.key, data && data.password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  if (!isAdminProfile(auth.profile, data && data.key)) {
    return jsonOut({ ok: false, error: 'forbidden' });
  }

  var now = new Date();
  var todayStr = todayHK_(now);
  var todayMidMs = cpParseHkDayMidMs_(todayStr);
  var weekKey = ranchWeekKeyHK_(now);
  var ss = auth.sheet.getParent();

  var recentByNick = {};
  var unitBuckets = {};
  try {
    var logSheet = ss ? ss.getSheetByName(LOG) : null;
    if (logSheet) {
      var logVals = logSheet.getDataRange().getValues();
      var startRow = Math.max(1, logVals.length - 1500);
      var cutoffMs = now.getTime() - 14 * 86400 * 1000;
      for (var li = startRow; li < logVals.length; li++) {
        var lr = logVals[li];
        var lName = String(lr[4] || lr[3] || '').trim();
        var lMode = String(lr[5] || '').trim();
        var lUnit = String(lr[7] || '').trim();
        var lRes = String(lr[8] || '').trim();
        var lCorr = Math.max(0, Math.floor(Number(lr[9]) || 0));
        var lMs = cpParseTimestampMs_(lr[0]);
        if (lMs && lMs < cutoffMs) continue;
        if (lMode === '系統' || lMode === '小小休憩區牧場' || !lUnit || lUnit === '作物／牧場互動') continue;

        var isWin = /勝利|通關|完成|贏|通過/.test(lRes);
        var isFail = /失敗|戰敗|落敗/.test(lRes);
        if (lName) {
          var nk = lName.toLowerCase();
          if (!recentByNick[nk]) {
            recentByNick[nk] = {
              recentSessions: 0,
              recentCorrect: 0,
              recentWins: 0,
              recentLosses: 0,
              lastUnit: '',
              lastResult: '',
              lastLogTime: ''
            };
          }
          var rs = recentByNick[nk];
          rs.recentSessions += 1;
          rs.recentCorrect += lCorr;
          if (isWin) rs.recentWins += 1;
          if (isFail) rs.recentLosses += 1;
          rs.lastUnit = lUnit;
          rs.lastResult = lRes;
          rs.lastLogTime = lr[0] instanceof Date ? todayHK_(lr[0]) : String(lr[0] || '');
        }

        var lClass = normalizeClassName(lr[2] || '') || String(lr[2] || '').trim() || '未填班別';
        var uKey = lClass + '|' + lUnit;
        if (!unitBuckets[uKey]) {
          unitBuckets[uKey] = {
            className: lClass,
            unit: lUnit,
            attempts: 0,
            wins: 0,
            fails: 0,
            totalCorrect: 0
          };
        }
        var ub = unitBuckets[uKey];
        ub.attempts += 1;
        if (isWin) ub.wins += 1;
        if (isFail) ub.fails += 1;
        ub.totalCorrect += lCorr;
      }
    }
  } catch (eLog) {}

  var reqFilter = String((data && data.className) || '').trim();
  var normFilter = (!reqFilter || reqFilter.toUpperCase() === 'ALL')
    ? ''
    : (normalizeClassName(reqFilter) || reqFilter);

  var values = auth.sheet.getDataRange().getValues();
  var classCounts = {};
  var allStudents = [];

  for (var i = 1; i < values.length; i++) {
    var rowKey = String(values[i][0] || '').trim();
    if (!rowKey) continue;
    var prof = {};
    try { prof = JSON.parse(String(values[i][3] || '{}')); } catch (eProf) { prof = {}; }
    if (!prof || typeof prof !== 'object' || Array.isArray(prof)) prof = {};
    if (isAdminProfile(prof, rowKey)) continue;

    var nick = String(prof.nickname || prof.displayName || prof.alias || values[i][2] || '').trim();
    if (!nick) continue;
    var rawClass = (values[i][7] !== '' && values[i][7] != null) ? values[i][7] : (prof.className || prof.class || '');
    var klass = normalizeClassName(rawClass) || String(rawClass || '').trim() || '未填班別';
    var rawNo = (values[i][8] !== '' && values[i][8] != null) ? values[i][8] : (prof.classNo != null ? prof.classNo : '');
    var classNo = String(rawNo).trim();
    var grade = prof.grade ? String(prof.grade) : parseGradeFromClass(klass);

    classCounts[klass] = (classCounts[klass] || 0) + 1;

    var clearsMap = (prof.trainingUnitClears && typeof prof.trainingUnitClears === 'object') ? prof.trainingUnitClears : {};
    var clearedUnitKeys = Object.keys(clearsMap).filter(function (uk) { return Number(clearsMap[uk]) > 0; });

    var dm = sanitizeDailyMissions_(prof.dailyMissions, todayStr, true);
    var dmDone = 0;
    var dmProg = (dm && dm.progress && typeof dm.progress === 'object') ? dm.progress : {};
    var dmClaimed = (dm && dm.claimed && typeof dm.claimed === 'object') ? dm.claimed : {};
    Object.keys(DAILY_MISSION_GOALS_).forEach(function (mk) {
      if (dmClaimed[mk] || (Number(dmProg[mk]) || 0) >= DAILY_MISSION_GOALS_[mk]) dmDone++;
    });

    var rsObj = (prof.ranchState && typeof prof.ranchState === 'object') ? prof.ranchState : {};
    var cw = (rsObj.coopWeek && typeof rsObj.coopWeek === 'object' && String(rsObj.coopWeek.weekKey || '') === weekKey)
      ? rsObj.coopWeek
      : {};
    var ranchCoopWeek = Math.max(0, Math.floor(Number(cw.harvests) || 0))
      + Math.max(0, Math.floor(Number(cw.dews) || 0)) * 2
      + Math.max(0, Math.floor(Number(cw.waters) || 0));

    var profMs = cpParseTimestampMs_(prof.updatedAt);
    var colMs = cpParseTimestampMs_(values[i][4]);
    var lastActiveMs = Math.max(profMs, colMs);
    var lastActiveHK = lastActiveMs > 0 ? todayHK_(new Date(lastActiveMs)) : '';
    var daysInactive = null;
    if (lastActiveHK) {
      var activeMid = cpParseHkDayMidMs_(lastActiveHK);
      if (isFinite(activeMid) && isFinite(todayMidMs)) {
        daysInactive = Math.max(0, Math.round((todayMidMs - activeMid) / 86400000));
      }
    }

    var rec = recentByNick[nick.toLowerCase()] || null;
    allStudents.push({
      nickname: nick,
      school: String(prof.school || ''),
      className: klass,
      classNo: classNo,
      grade: grade,
      rankScore: Math.max(0, Math.floor(Number(prof.rankScore) || 0)),
      gold: Math.max(0, Math.floor(Number(prof.gold) || 0)),
      expPacks: Math.max(0, Math.floor(Number(prof.expPacks) || 0)),
      monsterCount: Array.isArray(prof.ownedMonsters) ? prof.ownedMonsters.length : 0,
      adventureClimbBest: Math.max(0, Math.floor(Number(prof.adventureClimbBest) || 0)),
      clearedUnitsCount: clearedUnitKeys.length,
      clearedUnitKeys: clearedUnitKeys,
      dailyMissionsToday: dmDone,
      ranchCoopWeek: ranchCoopWeek,
      lastActiveMs: lastActiveMs,
      lastActiveHK: lastActiveHK,
      daysInactive: daysInactive,
      recentSessions: rec ? rec.recentSessions : 0,
      recentCorrect: rec ? rec.recentCorrect : 0,
      lastUnit: rec ? rec.lastUnit : '',
      lastResult: rec ? rec.lastResult : '',
      lastLogTime: rec ? rec.lastLogTime : ''
    });
  }

  var availableClasses = Object.keys(classCounts).sort(function (a, b) {
    if (a === '未填班別') return 1;
    if (b === '未填班別') return -1;
    return a.localeCompare(b, 'zh');
  }).map(function (c) {
    return { className: c, count: classCounts[c] };
  });

  var filteredStudents = normFilter
    ? allStudents.filter(function (s) { return s.className === normFilter; })
    : allStudents.slice();

  filteredStudents.sort(function (a, b) {
    if (a.className !== b.className) {
      if (a.className === '未填班別') return 1;
      if (b.className === '未填班別') return -1;
      return a.className.localeCompare(b.className, 'zh');
    }
    var na = parseInt(a.classNo, 10);
    var nb = parseInt(b.classNo, 10);
    var fa = isFinite(na) && String(na) === String(a.classNo).trim();
    var fb = isFinite(nb) && String(nb) === String(b.classNo).trim();
    if (fa && fb && na !== nb) return na - nb;
    if (fa !== fb) return fa ? -1 : 1;
    return a.nickname.localeCompare(b.nickname, 'zh');
  });

  var activeToday = 0;
  var active7Days = 0;
  var inactive7Days = 0;
  var missionsCompletedStudents = 0;
  var totalCleared = 0;
  filteredStudents.forEach(function (s) {
    if (s.daysInactive === 0) activeToday++;
    if (s.daysInactive !== null && s.daysInactive <= 6) active7Days++;
    else inactive7Days++;
    if (s.dailyMissionsToday > 0) missionsCompletedStudents++;
    totalCleared += s.clearedUnitsCount;
  });

  var unitMapMerged = {};
  Object.keys(unitBuckets).forEach(function (k) {
    var b = unitBuckets[k];
    if (normFilter && b.className !== normFilter) return;
    var uName = b.unit;
    if (!unitMapMerged[uName]) {
      unitMapMerged[uName] = { unit: uName, attempts: 0, wins: 0, fails: 0, totalCorrect: 0 };
    }
    unitMapMerged[uName].attempts += b.attempts;
    unitMapMerged[uName].wins += b.wins;
    unitMapMerged[uName].fails += b.fails;
    unitMapMerged[uName].totalCorrect += b.totalCorrect;
  });

  var unitStats = Object.keys(unitMapMerged).map(function (uName) {
    var u = unitMapMerged[uName];
    return {
      unit: u.unit,
      attempts: u.attempts,
      wins: u.wins,
      fails: u.fails,
      totalCorrect: u.totalCorrect,
      passRate: u.attempts > 0 ? Math.round((u.wins / u.attempts) * 100) : 0
    };
  }).sort(function (a, b) {
    if (a.passRate !== b.passRate) return a.passRate - b.passRate;
    return b.attempts - a.attempts;
  });

  return jsonOut({
    ok: true,
    action: 'classProgress',
    serverDateHK: todayStr,
    weekKey: weekKey,
    classFilter: normFilter || 'ALL',
    availableClasses: availableClasses,
    summary: {
      totalStudents: filteredStudents.length,
      activeToday: activeToday,
      active7Days: active7Days,
      inactive7Days: inactive7Days,
      missionsCompletedStudents: missionsCompletedStudents,
      avgClearedUnits: filteredStudents.length ? Math.round((totalCleared / filteredStudents.length) * 10) / 10 : 0
    },
    unitStats: unitStats,
    students: filteredStudents
  });
}

function seasonEpochAt_(now) {
  var t = now instanceof Date ? now.getTime() : Number(now);
  if (!isFinite(t)) t = Date.now();
  return 1 + Math.floor((t - SEASON_START_UTC_MS) / SEASON_MS);
}

function seasonBoundsForEpoch_(epoch) {
  var ep = Math.floor(Number(epoch) || 1);
  var start = SEASON_START_UTC_MS + (ep - 1) * SEASON_MS;
  return { epoch: ep, startMs: start, endMs: start + SEASON_MS };
}

function seasonPublicInfo_(now) {
  var n = now instanceof Date ? now : new Date();
  var epoch = seasonEpochAt_(n);
  var shown = epoch < 1 ? 1 : epoch;
  var bounds = seasonBoundsForEpoch_(shown);
  return {
    epoch: epoch,
    displayEpoch: shown,
    lengthDays: SEASON_LENGTH_DAYS,
    startMs: bounds.startMs,
    endMs: bounds.endMs,
    serverNowMs: n.getTime(),
    monsterId: seasonRewardMonsterId_(shown),
    kirinMaxRank: SEASON_KIRIN_MAX_RANK,
    duplicateExp: DUPLICATE_MONSTER_EXP,
    goldByRank: SEASON_REWARD_GOLD.slice(1),
    expByRank: SEASON_REWARD_EXP.slice(1)
  };
}

function seasonRewardMonsterId_(epoch) {
  var ep = Math.floor(Number(epoch) || 0);
  var id = SEASON_REWARD_MONSTER_BY_EPOCH[ep];
  return id ? String(id) : '';
}

function rewardForRank_(rank, epoch) {
  var r = Math.floor(Number(rank) || 0);
  // 1…SEASON_KIRIN_MAX_RANK 各得該季限定獸一隻；第 11 名起唔發。未列明嘅賽季只有金幣／EXP。
  if (r < 1 || r > SEASON_KIRIN_MAX_RANK) return { gold: 0, exp: 0, monsterId: '' };
  return {
    gold: SEASON_REWARD_GOLD[r] || 0,
    exp: SEASON_REWARD_EXP[r] || 0,
    monsterId: seasonRewardMonsterId_(epoch)
  };
}

/**
 * 把頭10名：聖光麒麟（或其他待發放 id）寫入存檔。
 * 已擁有同一 id 就唔再 push，改加 DUPLICATE_MONSTER_EXP，避免重複一隻搞壞帳戶。
 */
function applyMonsterIdsToProfile_(profile, monsterIds) {
  var p = profile && typeof profile === 'object' ? profile : {};
  if (!Array.isArray(p.ownedMonsters)) p.ownedMonsters = [];
  var packs;
  if (p.expPacks == null || p.expPacks === '') packs = 0;
  else packs = Math.max(0, Math.floor(Number(p.expPacks) || 0));
  var grantedMonsters = [];
  var convertedMonsters = [];
  (Array.isArray(monsterIds) ? monsterIds : []).forEach(function (id) {
    if (!isSafeMonsterId_(id)) return;
    if (profileOwnsMonster_(p, id)) {
      packs += DUPLICATE_MONSTER_EXP;
      convertedMonsters.push(id);
    } else {
      p.ownedMonsters.push({ id: String(id), level: 1, exp: 0 });
      grantedMonsters.push(id);
    }
  });
  p.expPacks = packs;
  return {
    profile: p,
    grantedMonsters: grantedMonsters,
    convertedMonsters: convertedMonsters
  };
}

/** 舊存檔 leaderboardEpoch 0／空＝第 1 賽季（2026-10-26 起）。 */
function effectiveScoreEpoch_(profile) {
  var ep = Math.floor(Number(profile && profile.leaderboardEpoch) || 0);
  if (ep < 1) return 1;
  return ep;
}

function isSafeMonsterId_(id) {
  var s = String(id || '').trim();
  if (!s || s.length > 40) return false;
  if (s.indexOf('data:') === 0) return false;
  return /^[A-Za-z][A-Za-z0-9_\-]*$/.test(s);
}

function parseMonsterIdList_(raw) {
  var text = String(raw == null ? '' : raw);
  if (text.indexOf('data:') >= 0) return [];
  var parts = text.split(/[,，\s]+/);
  var out = [];
  var seen = {};
  for (var i = 0; i < parts.length; i++) {
    var id = String(parts[i] || '').trim();
    if (!isSafeMonsterId_(id) || seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}

function sanitizeBattleDeck_(rawDeck, ownedMonsters) {
  if (!Array.isArray(rawDeck)) return [];
  var ownedMap = {};
  var hasOwned = Array.isArray(ownedMonsters);
  if (hasOwned) {
    for (var i = 0; i < ownedMonsters.length; i++) {
      var om = ownedMonsters[i];
      if (om && om.id) ownedMap[String(om.id)] = true;
    }
  }
  var out = [];
  var seen = {};
  for (var j = 0; j < rawDeck.length && out.length < 6; j++) {
    var id = String(rawDeck[j] || '').trim();
    if (!isSafeMonsterId_(id) || seen[id]) continue;
    if (hasOwned && !ownedMap[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}

function appendMonsterId_(current, id) {
  var cur = String(current == null ? '' : current);
  if (!isSafeMonsterId_(id)) return cur;
  var parts = parseMonsterIdList_(cur);
  if (parts.indexOf(id) === -1) parts.push(id);
  return parts.join(',');
}

function parseEpochList_(raw) {
  var out = {};
  String(raw == null ? '' : raw).split(/[,，\s]+/).forEach(function (part) {
    var n = Math.floor(Number(part));
    if (isFinite(n) && n > 0) out[n] = true;
  });
  return out;
}

function formatEpochList_(map) {
  return Object.keys(map || {}).map(function (k) { return Number(k); }).filter(function (n) {
    return isFinite(n) && n > 0;
  }).sort(function (a, b) { return a - b; }).join(',');
}

function profileOwnsMonster_(profile, id) {
  var list = profile && Array.isArray(profile.ownedMonsters) ? profile.ownedMonsters : [];
  for (var i = 0; i < list.length; i++) {
    if (list[i] && String(list[i].id) === String(id)) return true;
  }
  return false;
}

function mergeOwnedMonsterLists_(listA, listB) {
  var map = {};
  function take(list) {
    (Array.isArray(list) ? list : []).forEach(function (m) {
      if (!m || m.id == null) return;
      var id = String(m.id);
      if (!isSafeMonsterId_(id)) return;
      var level = Math.max(1, Math.floor(Number(m.level) || 1));
      var exp = Math.max(0, Math.floor(Number(m.exp) || 0));
      var prev = map[id];
      if (!prev) {
        map[id] = { id: id, level: level, exp: exp };
        return;
      }
      var pl = Math.max(1, Math.floor(Number(prev.level) || 1));
      var pe = Math.max(0, Math.floor(Number(prev.exp) || 0));
      if (level > pl || (level === pl && exp > pe)) {
        map[id] = { id: id, level: level, exp: exp };
      }
    });
  }
  take(listA);
  take(listB);
  return Object.keys(map).map(function (k) { return map[k]; });
}

/** 只比較兩邊都有嘅怪獸。一邊等級／經驗嚴格領先、另一邊冇領先先算贏。 */
function sharedMonsterProgressWinner_(listA, listB) {
  var mapA = {};
  var mapB = {};
  function put(map, list) {
    (Array.isArray(list) ? list : []).forEach(function (m) {
      if (!m || m.id == null) return;
      map[String(m.id)] = {
        level: Math.max(0, Math.floor(Number(m.level) || 0)),
        exp: Math.max(0, Math.floor(Number(m.exp) || 0))
      };
    });
  }
  put(mapA, listA);
  put(mapB, listB);
  var aWins = 0;
  var bWins = 0;
  Object.keys(mapA).forEach(function (id) {
    if (!mapB[id]) return;
    var a = mapA[id];
    var b = mapB[id];
    if (a.level > b.level || (a.level === b.level && a.exp > b.exp)) aWins++;
    else if (b.level > a.level || (b.level === a.level && b.exp > a.exp)) bWins++;
  });
  if (aWins > 0 && bWins === 0) return 'a';
  if (bWins > 0 && aWins === 0) return 'b';
  return 'tie';
}

var TRAINING_QUESTION_WINDOW_ = 35;

function sanitizeTrainingQuestionKey_(value) {
  var s = String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, '').trim();
  if (!s) return '';
  if (s.length > 300) s = s.slice(0, 300);
  return s;
}

function normalizeTrainingQuestionWindow_(list) {
  var arr = Array.isArray(list) ? list : [];
  var seen = {};
  var out = [];
  var i;
  for (i = arr.length - 1; i >= 0; i--) {
    var key = sanitizeTrainingQuestionKey_(arr[i]);
    if (!key || seen[key]) continue;
    seen[key] = true;
    out.push(key);
  }
  out.reverse();
  if (out.length > TRAINING_QUESTION_WINDOW_) out = out.slice(out.length - TRAINING_QUESTION_WINDOW_);
  return out;
}

/** 較新 updatedAt 放窗尾；空清單唔好抹走另一邊。 */
function mergeTrainingQuestionWindow_(stored, incoming) {
  var sTs = Date.parse(stored && stored.updatedAt) || 0;
  var iTs = Date.parse(incoming && incoming.updatedAt) || 0;
  var incomingNewer = iTs >= sTs;
  var primary = normalizeTrainingQuestionWindow_(incomingNewer ? incoming && incoming.trainingRecentQuestions : stored && stored.trainingRecentQuestions);
  var secondary = normalizeTrainingQuestionWindow_(incomingNewer ? stored && stored.trainingRecentQuestions : incoming && incoming.trainingRecentQuestions);
  if (!primary.length) return secondary;
  if (!secondary.length) return primary;
  var seen = {};
  primary.forEach(function (k) { seen[k] = true; });
  var prefix = [];
  secondary.forEach(function (k) {
    if (!seen[k]) prefix.push(k);
  });
  var merged = prefix.concat(primary);
  if (merged.length > TRAINING_QUESTION_WINDOW_) merged = merged.slice(merged.length - TRAINING_QUESTION_WINDOW_);
  return merged;
}

function isValidIsoDate_(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function sanitizeDailyMissions_(dm, todayHK, allowPaid) {
  var progress = {};
  var claimed = {};
  var paid = {};
  var sameDay = !!(dm && typeof dm === 'object' && String(dm.date || '') === todayHK);
  Object.keys(DAILY_MISSION_GOALS_).forEach(function (id) {
    var goal = DAILY_MISSION_GOALS_[id];
    var n = 0;
    var wasClaimed = false;
    var wasPaid = false;
    if (sameDay) {
      if (dm.progress && typeof dm.progress === 'object') {
        n = Math.floor(Number(dm.progress[id]) || 0);
      }
      if (dm.claimed && typeof dm.claimed === 'object') {
        wasClaimed = !!dm.claimed[id];
      }
      if (allowPaid && dm.paid && typeof dm.paid === 'object') {
        wasPaid = !!dm.paid[id];
      }
    }
    if (!isFinite(n) || n < 0) n = 0;
    if (n > goal) n = goal;
    if (wasPaid) wasClaimed = true;
    if (wasClaimed) n = goal;
    progress[id] = n;
    claimed[id] = wasClaimed;
    paid[id] = wasPaid;
  });
  return {
    date: todayHK,
    progress: progress,
    claimed: claimed,
    paid: paid
  };
}

function reconcileDailyMissions_(base, next, todayHK) {
  var sDM = sanitizeDailyMissions_(base && base.dailyMissions, todayHK, true);
  var iDM = sanitizeDailyMissions_(next && next.dailyMissions, todayHK, false);
  var progress = {};
  var claimed = {};
  var paid = {};
  var newlyPaidIds = [];
  Object.keys(DAILY_MISSION_GOALS_).forEach(function (id) {
    var goal = DAILY_MISSION_GOALS_[id];
    var p = Math.max(sDM.progress[id] || 0, iDM.progress[id] || 0);
    if (p > goal) p = goal;
    var c = !!(sDM.claimed[id] || iDM.claimed[id] || sDM.paid[id]);
    if (c) p = goal;
    progress[id] = p;
    claimed[id] = c;
    paid[id] = !!sDM.paid[id];
    if (c && !paid[id]) {
      newlyPaidIds.push(id);
    }
  });
  return {
    merged: {
      date: todayHK,
      progress: progress,
      claimed: claimed,
      paid: paid
    },
    newlyPaidIds: newlyPaidIds
  };
}

/**
 * 儲存時保護賽季重置：雲端 epoch 較高就跟雲端積分。
 * 同一個 epoch 積分取較大（只升唔跌）。怪獸聯集，避免舊客戶端蓋走已發放嘅限定怪。
 * 經驗包：若儲存檔怪獸領先而來檔包數更多，就係另一部 iPad 帶住升級前嘅包數，唔好補返。
 * 訓練場最近 35 題一併合併，空清單唔覆蓋。
 * 每日任務：由伺服器香港時間計日、合併兩機進度並防重複／防篡改領取經驗包。
 */
function reconcileSavedProfileDetailed_(stored, incoming, now, accountKey) {
  var next = incoming && typeof incoming === 'object' && !Array.isArray(incoming) ? Object.assign({}, incoming) : {};
  var base = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  var today = todayHK_(now || new Date());
  var tamperClamped = false;

  if (accountKey != null) {
    if (isAdminProfile(base, accountKey)) next.isAdmin = true;
    else delete next.isAdmin;
  }

  var nowDate = now || new Date();
  var sEp = Math.max(0, Math.floor(Number(base.leaderboardEpoch) || 0));
  var iEp = Math.max(0, Math.floor(Number(next.leaderboardEpoch) || 0));
  var sRank = Math.max(0, Math.floor(Number(base.rankScore) || 0));
  var iRank = Math.max(0, Math.floor(Number(next.rankScore) || 0));
  var currentEp = Math.max(1, seasonEpochAt_(nowDate));
  var maxAllowedEp = Math.max(sEp, currentEp);
  if (iEp > maxAllowedEp) {
    iEp = maxAllowedEp;
    tamperClamped = true;
  }
  if (sEp > iEp) {
    next.rankScore = sRank;
    next.leaderboardEpoch = sEp;
  } else if (iEp === sEp) {
    if (iRank - sRank > MAX_SAVE_RANK_DELTA_) {
      iRank = sRank + MAX_SAVE_RANK_DELTA_;
      tamperClamped = true;
    }
    next.rankScore = Math.max(sRank, iRank);
    next.leaderboardEpoch = sEp;
  } else {
    if (iRank > MAX_SAVE_RANK_DELTA_) {
      iRank = MAX_SAVE_RANK_DELTA_;
      tamperClamped = true;
    }
    next.rankScore = iRank;
    next.leaderboardEpoch = iEp;
  }

  // 防止改 iPad 系統日期提早每日打卡
  var incomingClaim = isValidIsoDate_(next.lastDailyClaimDate) ? String(next.lastDailyClaimDate) : '';
  var storedClaim = isValidIsoDate_(base.lastDailyClaimDate) ? String(base.lastDailyClaimDate) : '';
  if (incomingClaim && incomingClaim > today) {
    incomingClaim = storedClaim;
    tamperClamped = true;
  }
  if (storedClaim && (!incomingClaim || storedClaim > incomingClaim)) {
    next.lastDailyClaimDate = storedClaim;
  } else if (incomingClaim) {
    next.lastDailyClaimDate = incomingClaim;
  } else {
    delete next.lastDailyClaimDate;
  }
  var dailyCheckinGranted = (String(next.lastDailyClaimDate || '') === today && storedClaim !== today);

  var hasStoredEconomy = Object.keys(base).length > 0 && (base.expPacks != null || base.gold != null);
  var storedGold = Math.max(0, Math.floor(Number(base.gold) || 0));
  var incomingGold = Math.max(0, Math.floor(Number(next.gold) || 0));
  if (hasStoredEconomy) {
    var maxGold = storedGold + (dailyCheckinGranted ? 200 : 0) + MAX_SAVE_GOLD_DELTA_;
    if (incomingGold > maxGold) {
      incomingGold = maxGold;
      next.gold = maxGold;
      tamperClamped = true;
    }
  }

  var serverManaged = !!(next.dailyMissions && typeof next.dailyMissions === 'object' && next.dailyMissions.serverManaged === true);
  var dmResult = reconcileDailyMissions_(base, next, today);
  var mergedDM = dmResult.merged;
  var newlyPaidIds = dmResult.newlyPaidIds;

  var storedPacks = Math.max(0, Math.floor(Number(base.expPacks) || 0));
  var incomingPacks = Math.max(0, Math.floor(Number(next.expPacks) || 0));
  var progressWinner = sharedMonsterProgressWinner_(base.ownedMonsters, next.ownedMonsters);
  if (progressWinner === 'a' && storedPacks < incomingPacks) {
    next.expPacks = storedPacks;
  } else if (progressWinner === 'b' && incomingPacks < storedPacks) {
    next.expPacks = incomingPacks;
  } else if (hasStoredEconomy) {
    var goldSpent = Math.max(0, storedGold - incomingGold);
    var goldSpentPackAllowance = Math.floor(goldSpent / 40);
    var dailyCheckinPackAllowance = dailyCheckinGranted ? 10 : 0;
    var clientMissionAllowance = serverManaged ? 0 : (newlyPaidIds.length * DAILY_MISSION_PACKS_);
    var maxPacks = storedPacks + dailyCheckinPackAllowance + goldSpentPackAllowance + clientMissionAllowance + MAX_SAVE_BATTLE_PACK_DELTA_;
    if (incomingPacks > maxPacks) {
      next.expPacks = maxPacks;
      tamperClamped = true;
    }
  }

  var incomingPaid = (next.dailyMissions && typeof next.dailyMissions === 'object' && next.dailyMissions.date === today && next.dailyMissions.paid && typeof next.dailyMissions.paid === 'object')
    ? next.dailyMissions.paid
    : {};
  var missingPaidCount = 0;
  Object.keys(DAILY_MISSION_GOALS_).forEach(function (id) {
    if (mergedDM.paid[id] && !incomingPaid[id]) missingPaidCount += 1;
  });
  if (serverManaged && missingPaidCount > 0 && hasStoredEconomy) {
    var currentOutPacks = Math.max(0, Math.floor(Number(next.expPacks) || 0));
    if (currentOutPacks < storedPacks) {
      next.expPacks = Math.min(storedPacks, currentOutPacks + missingPaidCount * DAILY_MISSION_PACKS_);
    }
  }

  var grantedMissionPacks = 0;
  var grantedMissionIds = [];
  if (newlyPaidIds.length > 0) {
    newlyPaidIds.forEach(function (id) {
      mergedDM.paid[id] = true;
      grantedMissionIds.push(id);
    });
    if (serverManaged) {
      grantedMissionPacks = newlyPaidIds.length * DAILY_MISSION_PACKS_;
      next.expPacks = Math.max(0, Math.floor(Number(next.expPacks) || 0)) + grantedMissionPacks;
    }
  }

  if (Object.prototype.hasOwnProperty.call(base, 'dailyMissions') || Object.prototype.hasOwnProperty.call(next, 'dailyMissions')) {
    next.dailyMissions = mergedDM;
  }

  next.ownedMonsters = mergeOwnedMonsterLists_(base.ownedMonsters, next.ownedMonsters);
  if (Object.prototype.hasOwnProperty.call(next, 'battleDeck')) {
    var cleanNextDeck = sanitizeBattleDeck_(next.battleDeck, next.ownedMonsters);
    if (cleanNextDeck.length > 0 || (Array.isArray(next.battleDeck) && next.battleDeck.length === 0)) {
      next.battleDeck = cleanNextDeck;
    }
  } else if (Object.prototype.hasOwnProperty.call(base, 'battleDeck')) {
    next.battleDeck = sanitizeBattleDeck_(base.battleDeck, next.ownedMonsters);
  }
  if (normalizeTrainingQuestionWindow_(base.trainingRecentQuestions).length
      || normalizeTrainingQuestionWindow_(next.trainingRecentQuestions).length
      || Object.prototype.hasOwnProperty.call(base, 'trainingRecentQuestions')
      || Object.prototype.hasOwnProperty.call(next, 'trainingRecentQuestions')) {
    next.trainingRecentQuestions = mergeTrainingQuestionWindow_(base, next);
  }
  if (base.ranchState && typeof base.ranchState === 'object') {
    var rsBase = base.ranchState;
    var rsNext = (next.ranchState && typeof next.ranchState === 'object') ? next.ranchState : null;
    if (!rsNext) {
      next.ranchState = rsBase;
    } else {
      rsNext.likesCount = Math.max(Math.floor(Number(rsBase.likesCount) || 0), Math.floor(Number(rsNext.likesCount) || 0));
      rsNext.lastReadGuestbookAt = Math.max(Math.floor(Number(rsBase.lastReadGuestbookAt) || 0), Math.floor(Number(rsNext.lastReadGuestbookAt) || 0));
      var gbSeen = {};
      var mergedGb = [];
      (Array.isArray(rsNext.guestbook) ? rsNext.guestbook : []).concat(Array.isArray(rsBase.guestbook) ? rsBase.guestbook : []).forEach(function (entry) {
        if (!entry || typeof entry !== 'object' || !entry.from) return;
        var k = String(entry.from) + '|' + String(entry.kind || '') + '|' + String(entry.stickerId || '') + '|' + Math.floor((Number(entry.at) || 0) / 60000);
        if (gbSeen[k]) return;
        gbSeen[k] = true;
        mergedGb.push(entry);
      });
      mergedGb.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
      rsNext.guestbook = mergedGb.slice(0, 12);
      if (Array.isArray(rsBase.plots) && Array.isArray(rsNext.plots)) {
        for (var rpi = 0; rpi < rsNext.plots.length && rpi < rsBase.plots.length; rpi++) {
          var np = rsNext.plots[rpi];
          var bp = rsBase.plots[rpi];
          if (np && bp && np.c && bp.c === np.c && Number(bp.t || bp.plantedAt) === Number(np.t || np.plantedAt) && (bp.w === 1 || bp.w === true)) {
            np.w = 1;
          }
        }
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(base, 'rpgDaily') || Object.prototype.hasOwnProperty.call(next, 'rpgDaily')) {
    var rBase = sanitizeRpgDaily_(base.rpgDaily, today);
    var rNext = sanitizeRpgDaily_(next.rpgDaily, today);
    var rUniv = Math.min(RPG_DAILY_UNIVERSAL_CAP_, Math.max(rBase.universal, rNext.universal));
    var rTotal = Math.min(RPG_DAILY_SHARD_CAP_, Math.max(rBase.total, rNext.total, rUniv));
    var rGold = Math.min(RPG_DAILY_GOLD_CAP_, Math.max(rBase.gold, rNext.gold));
    var rExp = Math.min(RPG_DAILY_EXP_PACKS_CAP_, Math.max(rBase.expPacks, rNext.expPacks));
    var rMutu = Boolean(rBase.mutuClaimed || rNext.mutuClaimed);
    next.rpgDaily = { date: today, total: rTotal, universal: rUniv, gold: rGold, expPacks: rExp, mutuClaimed: rMutu };
  }
  if (Object.prototype.hasOwnProperty.call(base, 'rpgState') || Object.prototype.hasOwnProperty.call(next, 'rpgState')) {
    var mergedRpgState = mergeRpgState_(base.rpgState, next.rpgState);
    if (mergedRpgState) next.rpgState = mergedRpgState;
    else delete next.rpgState;
  }
  if (Object.prototype.hasOwnProperty.call(base, 'xmasLogin2026') || Object.prototype.hasOwnProperty.call(next, 'xmasLogin2026')) {
    next.xmasLogin2026 = mergeXmasLogin2026_(base.xmasLogin2026, next.xmasLogin2026, today);
  }
  if (Object.prototype.hasOwnProperty.call(base, 'sanguoState') || Object.prototype.hasOwnProperty.call(next, 'sanguoState')) {
    var mergedSanguoState = mergeSanguoState_(base.sanguoState, next.sanguoState);
    if (mergedSanguoState) {
      next.sanguoState = mergedSanguoState;
      if (mergedSanguoState.unlockedSSR && typeof mergedSanguoState.unlockedSSR === 'object') {
        if (!Array.isArray(next.ownedMonsters)) next.ownedMonsters = [];
        SANGUO_SSR_IDS_GS_.forEach(function (genId) {
          if (!mergedSanguoState.unlockedSSR[genId]) return;
          var mainId = SANGUO_SSR_TO_MAIN_GS_[genId];
          if (mainId && !profileOwnsMonster_(next, mainId)) {
            next.ownedMonsters.push({ id: mainId, level: 1, exp: 0 });
          }
        });
      }
    } else {
      delete next.sanguoState;
    }
  }
  return {
    profile: next,
    grantedMissionPacks: grantedMissionPacks,
    grantedMissionIds: grantedMissionIds,
    tamperClamped: tamperClamped
  };
}

function reconcileSavedProfile_(stored, incoming, now) {
  return reconcileSavedProfileDetailed_(stored, incoming, now).profile;
}

/**
 * 把賽季獎勵加到待發放欄。K 已有呢個賽季就唔再加（重跑安全）。
 * 金幣／EXP 係加落現有 F／G，唔會清走老師未發放嘅數。
 */
function applySeasonRewardToCells_(goldCell, expCell, monsterCell, paidCell, reward, epoch) {
  var paid = parseEpochList_(paidCell);
  var ep = Math.floor(Number(epoch) || 0);
  var prize = reward || {};
  if (ep > 0 && paid[ep]) {
    return {
      applied: false,
      gold: goldCell,
      exp: expCell,
      monster: String(monsterCell == null ? '' : monsterCell),
      paid: formatEpochList_(paid)
    };
  }
  var gold = parseNonNegInt(goldCell) + Math.max(0, Math.floor(Number(prize.gold) || 0));
  var exp = parseNonNegInt(expCell) + Math.max(0, Math.floor(Number(prize.exp) || 0));
  if (ep > 0) paid[ep] = true;
  return {
    applied: true,
    gold: gold > 0 ? gold : '',
    exp: exp > 0 ? exp : '',
    monster: appendMonsterId_(monsterCell, prize.monsterId),
    paid: formatEpochList_(paid)
  };
}

function compareNickname_(a, b) {
  var as = String(a || '');
  var bs = String(b || '');
  try {
    return as.localeCompare(bs, 'zh');
  } catch (e) {
    if (as < bs) return -1;
    if (as > bs) return 1;
    return 0;
  }
}

/** 各年級積分 > 0 嘅頭 10。同分用暱稱升序（同排行榜）。 */
function rankGradeTop10_(players, epoch) {
  var byGrade = {};
  SEASON_GRADES.forEach(function (g) { byGrade[g] = []; });
  (Array.isArray(players) ? players : []).forEach(function (p) {
    if (!p || !(p.rankScore > 0)) return;
    var g = byGrade[p.grade] ? p.grade : 'G6';
    byGrade[g].push(p);
  });
  var winners = [];
  SEASON_GRADES.forEach(function (g) {
    var list = byGrade[g].slice().sort(function (a, b) {
      if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
      return compareNickname_(a.nickname, b.nickname);
    });
    if (list.length > 10) list = list.slice(0, 10);
    list.forEach(function (p, idx) {
      var rank = idx + 1;
      winners.push({
        key: p.key,
        grade: g,
        rank: rank,
        nickname: p.nickname,
        school: p.school || '',
        className: p.className || '',
        classNo: p.classNo != null ? p.classNo : '',
        rankScore: p.rankScore,
        reward: rewardForRank_(rank, epoch)
      });
    });
  });
  return winners;
}

function ensureSheet_(name, headers) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var range = sh.getRange(1, 1, 1, headers.length);
  var current = range.getValues()[0];
  var need = false;
  for (var i = 0; i < headers.length; i++) {
    if (String(current[i] || '') !== headers[i]) {
      need = true;
      break;
    }
  }
  if (need) range.setValues([headers]);
  try {
    if (sh.getFrozenRows() < 1) sh.setFrozenRows(1);
  } catch (e) { /* ignore */ }
  return sh;
}

function seasonLogHeaders_() {
  return ['結算時間', '賽季', '年級', '名次', '帳戶鍵', '暱稱', '學校', '班別', '班號', '積分', '金幣獎勵', 'EXP獎勵', '怪獸id', '發放狀態'];
}

function seasonStateHeaders_() {
  return ['賽季', '結算時間', '結算後所屬賽季', '新發獎人數', '重置帳戶數', '上榜人數', '備註'];
}

function loadSettledEpochMap_() {
  var sh = ensureSheet_(SEASON_STATE, seasonStateHeaders_());
  var values = sh.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < values.length; i++) {
    var ep = Math.floor(Number(values[i][0]) || 0);
    if (ep > 0) map[ep] = true;
  }
  return { sheet: sh, map: map };
}

function readEpochSnapshot_(epoch) {
  var sh = ensureSheet_(SEASON_LOG, seasonLogHeaders_());
  var values = sh.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    if (Math.floor(Number(values[i][1]) || 0) !== epoch) continue;
    var key = String(values[i][4] || '').trim();
    if (!key) continue;
    rows.push({
      sheetRow: i + 1,
      key: key,
      grade: String(values[i][2] || ''),
      rank: Math.floor(Number(values[i][3]) || 0),
      nickname: String(values[i][5] || ''),
      school: String(values[i][6] || ''),
      className: String(values[i][7] || ''),
      classNo: values[i][8],
      rankScore: Math.max(0, Math.floor(Number(values[i][9]) || 0)),
      gold: parseNonNegInt(values[i][10]),
      exp: parseNonNegInt(values[i][11]),
      monsterId: String(values[i][12] || '').trim(),
      status: String(values[i][13] || '')
    });
  }
  return { sheet: sh, values: values, rows: rows };
}

function computeHonorRollFromRows_(values) {
  var rows = Array.isArray(values) ? values : [];
  var validGrades = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'];
  var epochMap = {};

  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;
    var epoch = Math.floor(Number(row[1]) || 0);
    if (epoch <= 0) continue;
    var grade = String(row[2] || '').trim().toUpperCase();
    if (validGrades.indexOf(grade) === -1) continue;
    var rank = Math.floor(Number(row[3]) || 0);
    if (rank < 1 || rank > 3) continue;
    var key = String(row[4] || '').trim();
    var nickname = String(row[5] || '').trim();
    if (!nickname) continue;
    if (isAdminProfile({ nickname: nickname }, key)) continue;

    if (!epochMap[epoch]) {
      epochMap[epoch] = {
        epoch: epoch,
        grades: { G1: [], G2: [], G3: [], G4: [], G5: [], G6: [] },
        _seenRank: {}
      };
    }
    var bucket = epochMap[epoch];
    var dedupKey = grade + '#' + rank + '#' + nickname.toLowerCase();
    if (bucket._seenRank[dedupKey]) continue;
    bucket._seenRank[dedupKey] = true;

    bucket.grades[grade].push({
      rank: rank,
      grade: grade,
      nickname: nickname,
      school: String(row[6] || '').trim(),
      className: String(row[7] || '').trim(),
      rankScore: Math.max(0, Math.floor(Number(row[9]) || 0)),
      monsterId: String(row[12] || '').trim()
    });
  }

  var epochNumsAsc = Object.keys(epochMap).map(function (k) {
    return Math.floor(Number(k) || 0);
  }).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; });

  var streaks = {};
  var latestEpoch = epochNumsAsc.length ? epochNumsAsc[epochNumsAsc.length - 1] : 0;

  for (var eIdx = 0; eIdx < epochNumsAsc.length; eIdx++) {
    var epNum = epochNumsAsc[eIdx];
    var epObj = epochMap[epNum];
    var seenInEpoch = {};
    for (var gIdx = 0; gIdx < validGrades.length; gIdx++) {
      var g = validGrades[gIdx];
      epObj.grades[g].sort(function (a, b) {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return b.rankScore - a.rankScore;
      });
      if (epObj.grades[g].length > 3) epObj.grades[g] = epObj.grades[g].slice(0, 3);
      for (var rIdx = 0; rIdx < epObj.grades[g].length; rIdx++) {
        var entry = epObj.grades[g][rIdx];
        var nk = entry.nickname.toLowerCase();
        if (!nk || seenInEpoch[nk]) continue;
        seenInEpoch[nk] = true;
        if (!streaks[nk]) {
          streaks[nk] = { current: 0, max: 0, nickname: entry.nickname, grade: g, lastEpoch: 0 };
        }
        var st = streaks[nk];
        st.nickname = entry.nickname;
        st.grade = g;
        if (st.lastEpoch === epNum - 1) st.current += 1;
        else if (st.lastEpoch !== epNum) st.current = 1;
        st.lastEpoch = epNum;
        if (st.current > st.max) st.max = st.current;
      }
    }
  }

  var streakKeys = Object.keys(streaks);
  for (var sIdx = 0; sIdx < streakKeys.length; sIdx++) {
    var sObj = streaks[streakKeys[sIdx]];
    if (latestEpoch > 0 && sObj.lastEpoch !== latestEpoch) {
      sObj.current = 0;
    }
    delete sObj.lastEpoch;
  }

  var epochsDesc = epochNumsAsc.slice().reverse().map(function (epNum) {
    return {
      epoch: epNum,
      grades: epochMap[epNum].grades
    };
  });

  return {
    epochs: epochsDesc,
    streaks: streaks
  };
}

function honorRollList(data) {
  var sh = ensureSheet_(SEASON_LOG, seasonLogHeaders_());
  var values = sh.getDataRange().getValues();
  var res = computeHonorRollFromRows_(values);
  return jsonOut({
    ok: true,
    action: 'honorRoll',
    season: seasonPublicInfo_(new Date()),
    epochs: res.epochs,
    streaks: res.streaks
  });
}

function computeRanchClassBoard_(values, classFilter, now, gradeFilter) {
  var rows = Array.isArray(values) ? values : [];
  var targetClass = classFilter ? normalizeClassName(classFilter) : '';
  var rawGrade = String(gradeFilter || '').trim().toUpperCase();
  var targetGrade = (!targetClass && /^G[1-6]$/.test(rawGrade))
    ? rawGrade
    : (!targetClass && gradeFilter ? parseGradeFromClass(gradeFilter) : '');
  var wk = ranchWeekKeyHK_(now || new Date());
  var classmates = [];
  var classSet = {};
  var coopHarvests = 0;
  var coopDews = 0;
  var coopWaters = 0;

  for (var i = 1; i < rows.length; i++) {
    var key = String(rows[i][0] || '').trim();
    if (!key) continue;
    var profileObj = {};
    try { profileObj = JSON.parse(String(rows[i][3] || '{}')); } catch (e) { profileObj = {}; }
    if (isAdminProfile(profileObj, key)) continue;
    var entry = publicEntryFromProfile(rows[i][2], rows[i][3], rows[i][4]);
    var normClass = normalizeClassName(entry.className);
    if (normClass) classSet[normClass] = true;
    if (targetClass && normClass !== targetClass) continue;
    if (targetGrade && parseGradeFromClass(normClass || entry.className) !== targetGrade) continue;
    var rp = entry.ranchPreview || publicRanchPreviewFromProfile_(profileObj, wk);
    var cw = (rp && rp.coopWeek && rp.coopWeek.weekKey === wk) ? rp.coopWeek : { harvests: 0, dews: 0, waters: 0 };
    coopHarvests += cw.harvests || 0;
    coopDews += cw.dews || 0;
    coopWaters += cw.waters || 0;
    classmates.push({
      nickname: entry.nickname,
      school: entry.school,
      className: entry.className,
      rankScore: entry.rankScore,
      ranchPreview: rp
    });
  }
  var availableClasses = Object.keys(classSet).sort(function (a, b) {
    return a.localeCompare(b, 'en', { numeric: true });
  });
  classmates.sort(function (a, b) {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return String(a.nickname).localeCompare(String(b.nickname), 'zh');
  });
  var maxPeers = targetGrade ? 120 : 40;
  if (classmates.length > maxPeers) classmates = classmates.slice(0, maxPeers);

  return {
    className: targetClass || String(classFilter || ''),
    grade: targetGrade,
    weekKey: wk,
    harvests: coopHarvests,
    dews: coopDews,
    waters: coopWaters,
    totalActions: coopHarvests + coopDews * 2 + coopWaters,
    memberCount: classmates.length,
    tiers: [10, 25, 50],
    classmates: classmates,
    availableClasses: availableClasses
  };
}

function ranchClassBoardList(data) {
  var classFilter = String((data && data.className) || '').trim();
  var gradeFilter = String((data && data.grade) || '').trim();
  var sheet = accountsSheet();
  var values = sheet.getDataRange().getValues();
  var board = computeRanchClassBoard_(values, classFilter, new Date(), gradeFilter);
  return jsonOut({
    ok: true,
    action: 'ranchClassBoard',
    className: board.className,
    grade: board.grade || '',
    weekKey: board.weekKey,
    classmates: board.classmates,
    availableClasses: board.availableClasses || [],
    classCoop: {
      className: board.className,
      weekKey: board.weekKey,
      harvests: board.harvests,
      dews: board.dews,
      waters: board.waters,
      totalActions: board.totalActions,
      memberCount: board.memberCount,
      tiers: board.tiers
    }
  });
}

function applyRanchVisitInteraction_(profileObj, data, nowDate) {
  if (!profileObj || typeof profileObj !== 'object' || Array.isArray(profileObj)) {
    return { ok: false, error: 'invalid_profile' };
  }
  var fromNick = String((data && data.fromNickname) || '').trim().slice(0, 32);
  var fromClass = String((data && data.fromClassName) || '').trim().slice(0, 16);
  var kind = String((data && data.kind) || '').trim();
  var stickerId = String((data && data.stickerId) || '').trim();
  if (!fromNick) return { ok: false, error: 'missing_from' };
  if (kind !== 'water' && kind !== 'pick' && kind !== 'sticker') {
    return { ok: false, error: 'invalid_kind' };
  }
  if (kind === 'sticker' && RANCH_STICKERS_GS_.indexOf(stickerId) < 0) {
    return { ok: false, error: 'invalid_sticker' };
  }
  if (kind !== 'sticker') {
    stickerId = RANCH_STICKERS_GS_.indexOf(stickerId) >= 0 ? stickerId : '';
  }

  var now = nowDate instanceof Date ? nowDate : new Date();
  var today = todayHK_(now);
  var rs = (profileObj.ranchState && typeof profileObj.ranchState === 'object' && !Array.isArray(profileObj.ranchState))
    ? Object.assign({}, profileObj.ranchState)
    : {};
  var gb = Array.isArray(rs.guestbook) ? rs.guestbook.slice() : [];
  var fromLower = fromNick.toLowerCase();
  var senderCountToday = 0;
  var duplicateToday = false;
  for (var gi = 0; gi < gb.length; gi++) {
    var entry = gb[gi];
    if (!entry || typeof entry !== 'object') continue;
    var entryFrom = String(entry.from || '').trim().toLowerCase();
    var entryDay = todayHK_(new Date(Number(entry.at) || 0));
    if (entryFrom === fromLower && entryDay === today) {
      senderCountToday += 1;
      if (String(entry.kind || '') === kind && String(entry.stickerId || '') === stickerId) {
        duplicateToday = true;
      }
    }
  }
  if (!duplicateToday && senderCountToday >= 4) {
    return { ok: false, error: 'daily_limit_reached' };
  }

  if (!duplicateToday) {
    gb.unshift({
      from: fromNick,
      className: fromClass,
      kind: kind,
      stickerId: stickerId,
      at: now.getTime()
    });
    gb.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
    rs.guestbook = gb.slice(0, 12);
    rs.likesCount = Math.max(0, Math.floor(Number(rs.likesCount) || 0)) + 1;
  } else {
    rs.guestbook = gb.slice(0, 12);
    rs.likesCount = Math.max(0, Math.floor(Number(rs.likesCount) || 0));
  }

  if (kind === 'water' && Array.isArray(rs.plots)) {
    rs.plots = rs.plots.map(function (pl) {
      if (!pl || typeof pl !== 'object') return pl;
      var hasCrop = Boolean(pl.c || pl.crop);
      if (hasCrop && !pl.w && !pl.watered) {
        return Object.assign({}, pl, { c: pl.c || pl.crop, t: pl.t || pl.plantedAt || 0, w: 1 });
      }
      return pl;
    });
  }

  profileObj.ranchState = rs;
  return {
    ok: true,
    duplicateToday: duplicateToday,
    likesCount: rs.likesCount,
    guestbook: rs.guestbook,
    profile: profileObj
  };
}

function ranchVisitInteractHandler(data) {
  var targetNick = String((data && data.targetNickname) || '').trim();
  var fromNick = String((data && data.fromNickname) || '').trim();
  var rawAuthKey = String((data && (data.key || data.fromKey)) || '').trim();
  var rawAuthPwd = String((data && data.password) || '');
  var hasAuthInput = Boolean(rawAuthKey || rawAuthPwd);
  if (hasAuthInput && (!rawAuthKey || !rawAuthPwd)) {
    return jsonOut({ ok: false, error: 'auth_failed' });
  }
  if (!targetNick || (!fromNick && !hasAuthInput)) {
    return jsonOut({ ok: false, error: 'missing_nickname' });
  }
  if (fromNick && targetNick.toLowerCase() === fromNick.toLowerCase()) {
    return jsonOut({ ok: false, error: 'self_visit_ignored' });
  }

  var lock = (typeof LockService !== 'undefined' && LockService && typeof LockService.getScriptLock === 'function')
    ? LockService.getScriptLock()
    : null;
  if (lock) {
    var got = false;
    try { got = lock.tryLock(8000); } catch (err) { got = false; }
    if (!got) return jsonOut({ ok: false, error: 'busy' });
  }
  try {
    var sheet = accountsSheet();
    var values = sheet.getDataRange().getValues();
    var effectiveFromNick = fromNick;
    var effectiveFromClass = String((data && data.fromClassName) || '').trim();
    if (hasAuthInput) {
      var expectedHash = sha256(rawAuthPwd);
      var authedProfile = null;
      var authedRowName = '';
      var authedRowClass = '';
      for (var a = 1; a < values.length; a++) {
        if (String(values[a][0] || '').trim() === rawAuthKey) {
          if (String(values[a][1] || '') !== expectedHash) {
            return jsonOut({ ok: false, error: 'auth_failed' });
          }
          try { authedProfile = JSON.parse(String(values[a][3] || '{}')); } catch (eAuth) { authedProfile = {}; }
          if (!authedProfile || typeof authedProfile !== 'object') authedProfile = {};
          authedRowName = String(values[a][2] || '').trim();
          authedRowClass = String(values[a][7] || '').trim();
          break;
        }
      }
      if (!authedProfile) {
        return jsonOut({ ok: false, error: 'auth_failed' });
      }
      effectiveFromNick = String(authedProfile.nickname || authedProfile.displayName || authedRowName || '').trim();
      effectiveFromClass = String(authedProfile.className || authedRowClass || effectiveFromClass || '').trim();
      if (!effectiveFromNick) {
        return jsonOut({ ok: false, error: 'missing_nickname' });
      }
    }

    var targetLower = targetNick.toLowerCase();
    var foundRow = -1;
    var targetKey = '';
    var targetRowName = '';
    var targetProfile = null;
    for (var i = 1; i < values.length; i++) {
      var key = String(values[i][0] || '').trim();
      if (!key) continue;
      var profileObj = {};
      try { profileObj = JSON.parse(String(values[i][3] || '{}')); } catch (e) { profileObj = {}; }
      if (isAdminProfile(profileObj, key)) continue;
      var nick = String(profileObj.nickname || profileObj.displayName || values[i][2] || '').trim().toLowerCase();
      if (nick === targetLower) {
        foundRow = i + 1;
        targetKey = key;
        targetRowName = String(values[i][2] || '').trim();
        targetProfile = profileObj;
        break;
      }
    }
    if (foundRow < 0 || !targetProfile) {
      return jsonOut({ ok: false, error: 'target_not_found' });
    }
    if (hasAuthInput && rawAuthKey === targetKey) {
      return jsonOut({ ok: false, error: 'self_visit_ignored' });
    }
    var effectiveLower = effectiveFromNick.toLowerCase();
    var targetAliases = [
      targetNick,
      String(targetProfile.nickname || ''),
      String(targetProfile.displayName || ''),
      String(targetProfile.alias || ''),
      targetRowName
    ];
    for (var ta = 0; ta < targetAliases.length; ta++) {
      if (targetAliases[ta].trim().toLowerCase() === effectiveLower) {
        return jsonOut({ ok: false, error: 'self_visit_ignored' });
      }
    }

    var now = new Date();
    var interactPayload = Object.assign({}, data, {
      fromNickname: effectiveFromNick,
      fromClassName: effectiveFromClass
    });
    var res = applyRanchVisitInteraction_(targetProfile, interactPayload, now);
    if (!res.ok) return jsonOut(res);
    sheet.getRange(foundRow, 4).setValue(JSON.stringify(res.profile));
    sheet.getRange(foundRow, 5).setValue(nowHK());
    return jsonOut({
      ok: true,
      action: 'ranchVisitInteract',
      targetNickname: targetNick,
      likesCount: res.likesCount,
      duplicateToday: res.duplicateToday
    });
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (eRel) {}
    }
  }
}

function readAccountTable_() {
  var sheet = accountsSheet();
  var values = sheet.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (!key) continue;
    while (values[i].length < 11) values[i].push('');
    var profile = {};
    try { profile = JSON.parse(String(values[i][3] || '{}')); } catch (e) { profile = {}; }
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) profile = {};
    var entry = publicEntryFromProfile(values[i][2], JSON.stringify(profile), values[i][4]);
    list.push({
      rowIndex: i,
      row: i + 1,
      key: key,
      nickname: entry.nickname,
      school: entry.school,
      className: entry.className,
      classNo: entry.classNo,
      rankScore: entry.rankScore,
      grade: entry.grade,
      profile: profile
    });
  }
  return { sheet: sheet, values: values, list: list };
}

/**
 * 寫入前再讀該列，只改積分／賽季編號同待發放欄，避免結算用舊快照蓋走剛剛儲存嘅金幣或怪獸。
 */
function patchAccountForSettlement_(sheet, rowNumber, epoch, rewardOrNull) {
  var row = sheet.getRange(rowNumber, 1, 1, COL_PAID_EPOCHS).getValues()[0];
  var profile = {};
  try { profile = JSON.parse(String(row[3] || '{}')); } catch (e) { profile = {}; }
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) profile = {};

  var granted = false;
  if (rewardOrNull) {
    var applied = applySeasonRewardToCells_(row[5], row[6], row[9], row[10], rewardOrNull, epoch);
    if (applied.applied) {
      row[5] = applied.gold;
      row[6] = applied.exp;
      row[9] = applied.monster;
      row[10] = applied.paid;
      granted = true;
    }
  }

  var reset = false;
  if (effectiveScoreEpoch_(profile) <= epoch) {
    profile.rankScore = 0;
    profile.leaderboardEpoch = epoch + 1;
    row[3] = JSON.stringify(profile);
    reset = true;
  }

  if (granted) {
    sheet.getRange(rowNumber, 6, 1, 2).setValues([[row[5], row[6]]]);
    sheet.getRange(rowNumber, COL_MONSTER, 1, 2).setValues([[row[9], row[10]]]);
  }
  if (reset) sheet.getRange(rowNumber, 4).setValue(row[3]);
  return { granted: granted, reset: reset };
}

function winnersFromSnapshot_(rows, epoch) {
  var fallback = seasonRewardMonsterId_(epoch);
  return (rows || []).map(function (r) {
    var rank = Math.floor(Number(r.rank) || 0);
    var monsterId = isSafeMonsterId_(r.monsterId) ? r.monsterId : '';
    // 舊快照可能只記第 1 名怪獸。未記 id 的 1…10 補該季限定獸。
    // 第 1 季仍然補聖光麒麟；第 2 季補聖光龍王・奧瑞利安；第 3 季補虎威將軍・趙雲。已寫入嘅 id 唔改。
    // 該賽季若已寫入 K 欄，applySeasonRewardToCells_ 會跳過，唔會重複發。
    if (!monsterId && fallback && rank >= 1 && rank <= SEASON_KIRIN_MAX_RANK) {
      monsterId = fallback;
    }
    return {
      key: r.key,
      grade: r.grade,
      rank: r.rank,
      nickname: r.nickname,
      school: r.school,
      className: r.className,
      classNo: r.classNo,
      rankScore: r.rankScore,
      reward: { gold: r.gold, exp: r.exp, monsterId: monsterId }
    };
  });
}

/**
 * 結算一個已完結賽季。呼叫方要持有 script lock。
 * 1) 若未有快照：按各年級頭 10 寫入「賽季結算」（之後重跑跟呢份快照，唔會因歸零而換人）
 * 2) 獎勵加落 F／G／J，並喺 K 記低賽季（已記過就跳過）
 * 3) 仍屬於呢個賽季（或更早）嘅帳戶：rankScore=0、leaderboardEpoch=epoch+1
 * 4) 最後先喺「賽季狀態」標記完成
 */
function settleOneEpochUnlocked_(epoch, now) {
  var ep = Math.floor(Number(epoch) || 0);
  var stamp = nowHK();
  var table = readAccountTable_();
  var snap = readEpochSnapshot_(ep);
  var winners;
  if (snap.rows.length) {
    winners = winnersFromSnapshot_(snap.rows, ep);
  } else {
    var eligibleForRank = table.list.filter(function (p) {
      if (isAdminProfile(p.profile, p.key)) return false;
      return effectiveScoreEpoch_(p.profile) <= ep;
    });
    var computed = rankGradeTop10_(eligibleForRank, ep);
    if (computed.length) {
      var logRows = computed.map(function (w) {
        return [
          stamp,
          ep,
          w.grade,
          w.rank,
          w.key,
          w.nickname,
          w.school,
          w.className,
          w.classNo,
          w.rankScore,
          w.reward.gold,
          w.reward.exp,
          w.reward.monsterId || '',
          '已快照'
        ];
      });
      var start = snap.sheet.getLastRow() + 1;
      snap.sheet.getRange(start, 1, logRows.length, logRows[0].length).setValues(logRows);
    }
    winners = computed;
  }

  var granted = 0;
  var resetCount = 0;
  var byGrade = {};
  SEASON_GRADES.forEach(function (g) { byGrade[g] = 0; });
  var winnerByKey = {};
  winners.forEach(function (w) {
    if (byGrade[w.grade] != null) byGrade[w.grade] += 1;
    else byGrade[w.grade] = 1;
    winnerByKey[w.key] = w;
  });

  table.list.forEach(function (p) {
    var w = winnerByKey[p.key] || null;
    var needsReset = effectiveScoreEpoch_(p.profile) <= ep;
    if (!w && !needsReset) return;
    var patched = patchAccountForSettlement_(table.sheet, p.row, ep, w ? w.reward : null);
    if (patched.granted) granted++;
    if (patched.reset) resetCount++;
  });

  if (snap.rows.length || winners.length) {
    var fresh = readEpochSnapshot_(ep);
    if (fresh.values.length > 1) {
      var statusCol = [];
      for (var s = 1; s < fresh.values.length; s++) {
        var status = fresh.values[s][13];
        if (Math.floor(Number(fresh.values[s][1]) || 0) === ep) status = '已入帳';
        statusCol.push([status]);
      }
      if (statusCol.length) fresh.sheet.getRange(2, 14, statusCol.length, 1).setValues(statusCol);
    }
  }

  var state = loadSettledEpochMap_();
  if (!state.map[ep]) {
    state.sheet.appendRow([ep, stamp, ep + 1, granted, resetCount, winners.length, 'ok']);
  }

  return {
    epoch: ep,
    granted: granted,
    resetAccounts: resetCount,
    winnerCount: winners.length,
    byGrade: byGrade
  };
}

function settleDueSeasonsUnlocked_(now) {
  var n = now instanceof Date ? now : new Date();
  var current = seasonEpochAt_(n);
  var info = seasonPublicInfo_(n);
  if (current <= 1) {
    return {
      ok: true,
      action: 'settleSeason',
      settled: false,
      reason: 'season_in_progress',
      currentEpoch: current,
      season: info,
      results: []
    };
  }

  var state = loadSettledEpochMap_();
  var results = [];
  for (var guard = 0; guard < 24; guard++) {
    var next = null;
    for (var e = 1; e < current; e++) {
      if (!state.map[e]) {
        next = e;
        break;
      }
    }
    if (next === null) break;
    var one = settleOneEpochUnlocked_(next, n);
    state.map[next] = true;
    results.push(one);
  }

  return {
    ok: true,
    action: 'settleSeason',
    settled: results.length > 0,
    reason: results.length ? 'settled' : 'already_settled',
    currentEpoch: current,
    season: info,
    results: results
  };
}

function settleSeasonAdmin(data) {
  var auth = authenticateAccount(data && data.key, data && data.password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  if (!isAdminProfile(auth.profile, data.key)) return jsonOut({ ok: false, error: 'forbidden' });
  var lock = LockService.getScriptLock();
  var got = false;
  try { got = lock.tryLock(30000); } catch (err) { got = false; }
  if (!got) return jsonOut({ ok: false, error: 'busy' });
  try {
    return jsonOut(settleDueSeasonsUnlocked_(new Date()));
  } finally {
    lock.releaseLock();
  }
}

function seasonPreviewAdmin(data) {
  var auth = authenticateAccount(data && data.key, data && data.password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  if (!isAdminProfile(auth.profile, data.key)) return jsonOut({ ok: false, error: 'forbidden' });
  return seasonPreviewUnlocked_(data);
}

function seasonPreviewUnlocked_(data) {
    var now = new Date();
    var current = seasonEpochAt_(now);
    var previewEpoch = current < 1 ? 1 : current;
    var table = readAccountTable_();
    var pool = table.list.filter(function (p) {
      if (isAdminProfile(p.profile, p.key)) return false;
      return effectiveScoreEpoch_(p.profile) <= previewEpoch;
    });
    var winners = rankGradeTop10_(pool, previewEpoch);
    var grades = {};
    SEASON_GRADES.forEach(function (g) { grades[g] = []; });
    winners.forEach(function (w) {
      if (!grades[w.grade]) grades[w.grade] = [];
      grades[w.grade].push({
        rank: w.rank,
        nickname: w.nickname,
        school: w.school,
        className: w.className,
        classNo: w.classNo,
        rankScore: w.rankScore,
        gold: w.reward.gold,
        exp: w.reward.exp,
        monsterId: w.reward.monsterId || ''
      });
    });
  return jsonOut({
    ok: true,
    action: 'seasonPreview',
    currentEpoch: current,
    previewEpoch: previewEpoch,
    season: seasonPublicInfo_(now),
    grades: grades
  });
}

/** 編輯器手動執行一次：每小時檢查，過咗季先結算。專案時區請設 Asia/Hong_Kong。 */
function installSeasonSettlementTrigger() {
  removeSeasonSettlementTrigger();
  ScriptApp.newTrigger('settleSeasonTrigger').timeBased().everyHours(1).create();
}

function removeSeasonSettlementTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'settleSeasonTrigger') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}

function settleSeasonTrigger() {
  var lock = LockService.getScriptLock();
  var got = false;
  try {
    got = lock.tryLock(30000);
  } catch (err) {
    got = false;
  }
  if (!got) return;
  try {
    settleDueSeasonsUnlocked_(new Date());
  } finally {
    lock.releaseLock();
  }
}

/* ==========================================================================
   ELEMENTAL GYM WEEKLY THRONE (8 道館 · 週一 00:00 HKT 重置 · 每人最多佔 2 座 · 復仇通知)
   ========================================================================== */
var ELEMENTAL_GYM_SHEET_ = '元素道館館主';
var ELEMENTAL_GYM_REVENGE_SHEET_ = '元素道館復仇通知';
var GYM_IDS_GS_ = ['addition', 'subtraction', 'multiplication', 'division', 'mixed', 'compare', 'sequence', 'gradeMix'];
var GYM_ELEMENTS_GS_ = {
  addition: 'fire',
  subtraction: 'water',
  multiplication: 'grass',
  division: 'thunder',
  mixed: 'fight',
  compare: 'rock',
  sequence: 'psy',
  gradeMix: 'holy'
};
var GYM_MAX_OCCUPY_GS_ = 2;
var GYM_TIME_LIMIT_GS_ = 120;
var GYM_MAX_SCORE_GS_ = 50000;
var GYM_MAX_WAVES_GS_ = 250;

function gymWeekKeyHK_(now) {
  var d = (now instanceof Date && isFinite(now.getTime())) ? now : new Date();
  var hk = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  var dow = hk.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  var daysSinceMon = (dow + 6) % 7;
  var mon = new Date(Date.UTC(hk.getUTCFullYear(), hk.getUTCMonth(), hk.getUTCDate() - daysSinceMon));
  var y = mon.getUTCFullYear();
  var m = ('0' + (mon.getUTCMonth() + 1)).slice(-2);
  var day = ('0' + mon.getUTCDate()).slice(-2);
  return y + '-' + m + '-' + day;
}

function gymBeatsRecord_(candidate, incumbent) {
  if (!candidate || !(Math.floor(Number(candidate.score) || 0) >= 1)) return false;
  if (!incumbent || !incumbent.key) return true;
  var cs = Math.floor(Number(candidate.score) || 0);
  var is = Math.floor(Number(incumbent.score) || 0);
  if (cs !== is) return cs > is;
  var cr = Math.max(0, Math.floor(Number(candidate.remainingSec) || 0));
  var ir = Math.max(0, Math.floor(Number(incumbent.remainingSec) || 0));
  return cr > ir;
}

function evaluateGymThroneClaim_(leadersMap, claim, weekKey) {
  var wk = String(weekKey || gymWeekKeyHK_(new Date()));
  var active = {};
  GYM_IDS_GS_.forEach(function (id) {
    var row = leadersMap && leadersMap[id];
    if (row && row.key && String(row.weekKey || '') === wk) {
      active[id] = Object.assign({}, row);
    } else {
      active[id] = null;
    }
  });
  var gymId = claim && String(claim.gymId || '');
  var playerKey = claim && String(claim.key || '').trim();
  var score = Math.max(0, Math.min(GYM_MAX_SCORE_GS_, Math.floor(Number(claim && claim.score) || 0)));
  var waves = Math.max(0, Math.min(GYM_MAX_WAVES_GS_, Math.floor(Number(claim && claim.waves) || 0)));
  var remainingSec = Math.max(0, Math.min(GYM_TIME_LIMIT_GS_, Math.floor(Number(claim && claim.remainingSec) || 0)));
  var releaseGymId = claim && claim.releaseGymId ? String(claim.releaseGymId) : '';

  function listHeldBy_(k) {
    return GYM_IDS_GS_.filter(function (id) { return active[id] && active[id].key === k; });
  }

  if (!GYM_ELEMENTS_GS_[gymId] || !playerKey || score < 1) {
    return { ok: false, status: 'invalid', weekKey: wk, maxGyms: GYM_MAX_OCCUPY_GS_, heldGyms: playerKey ? listHeldBy_(playerKey) : [], leaders: active };
  }

  var incumbent = active[gymId];
  var samePlayer = Boolean(incumbent && incumbent.key === playerKey);
  var entry = {
    weekKey: wk,
    gymId: gymId,
    element: GYM_ELEMENTS_GS_[gymId],
    key: playerKey,
    nickname: String((claim && claim.nickname) || playerKey).slice(0, 32),
    className: String((claim && claim.className) || '').slice(0, 16),
    school: String((claim && claim.school) || '').slice(0, 48),
    score: score,
    waves: waves,
    remainingSec: remainingSec,
    monsterId: String((claim && claim.monsterId) || '').slice(0, 48),
    claimedAt: String((claim && claim.claimedAt) || '')
  };

  if (!gymBeatsRecord_(entry, incumbent)) {
    return {
      ok: true,
      status: samePlayer ? 'kept_record' : 'not_beaten',
      weekKey: wk,
      maxGyms: GYM_MAX_OCCUPY_GS_,
      heldGyms: listHeldBy_(playerKey),
      currentLeader: incumbent,
      leaders: active
    };
  }

  if (samePlayer) {
    active[gymId] = entry;
    return {
      ok: true,
      status: 'defended_improved',
      weekKey: wk,
      maxGyms: GYM_MAX_OCCUPY_GS_,
      heldGyms: listHeldBy_(playerKey),
      leaders: active
    };
  }

  var heldOther = GYM_IDS_GS_.filter(function (id) {
    return id !== gymId && active[id] && active[id].key === playerKey;
  });
  if (heldOther.length >= GYM_MAX_OCCUPY_GS_) {
    if (releaseGymId && heldOther.indexOf(releaseGymId) >= 0) {
      active[releaseGymId] = null;
      active[gymId] = entry;
      return {
        ok: true,
        status: 'claimed_with_release',
        releasedGymId: releaseGymId,
        previousLeader: incumbent,
        weekKey: wk,
        maxGyms: GYM_MAX_OCCUPY_GS_,
        heldGyms: listHeldBy_(playerKey),
        leaders: active
      };
    }
    return {
      ok: true,
      status: 'max_gyms_reached',
      weekKey: wk,
      maxGyms: GYM_MAX_OCCUPY_GS_,
      heldGyms: heldOther,
      currentLeader: incumbent,
      leaders: active
    };
  }

  active[gymId] = entry;
  return {
    ok: true,
    status: 'claimed',
    previousLeader: incumbent,
    weekKey: wk,
    maxGyms: GYM_MAX_OCCUPY_GS_,
    heldGyms: listHeldBy_(playerKey),
    leaders: active
  };
}

function gymLeadersHeaders_() {
  return ['週期', '道館ID', '元素', '館主帳戶鍵', '館主暱稱', '班別', '學校', '分數', '波數', '剩餘秒數', '星靈ID', '登基時間'];
}

function gymRevengeHeaders_() {
  return ['週期', '受害者帳戶鍵', '道館ID', '奪館者暱稱', '奪館者班別', '奪館分數', '奪館時間', '已讀'];
}

function loadGymLeadersMap_(weekKey) {
  var sh = ensureSheet_(ELEMENTAL_GYM_SHEET_, gymLeadersHeaders_());
  var values = sh.getDataRange().getValues();
  var map = {};
  GYM_IDS_GS_.forEach(function (id) { map[id] = null; });
  var hasWavesCol = Boolean(values[0] && values[0].length >= 12 && String(values[0][8] || '').trim() === '波數');
  for (var i = 1; i < values.length; i++) {
    var rowWk = String(values[i][0] || '').trim();
    var gid = String(values[i][1] || '').trim();
    var key = String(values[i][3] || '').trim();
    if (!GYM_ELEMENTS_GS_[gid] || !key || rowWk !== weekKey) continue;
    var score = Math.max(0, Math.min(GYM_MAX_SCORE_GS_, Math.floor(Number(values[i][7]) || 0)));
    if (score < 1) continue;
    var waves = hasWavesCol ? Math.max(0, Math.min(GYM_MAX_WAVES_GS_, Math.floor(Number(values[i][8]) || 0))) : 0;
    var remIdx = hasWavesCol ? 9 : 8;
    var monIdx = hasWavesCol ? 10 : 9;
    var timeIdx = hasWavesCol ? 11 : 10;
    map[gid] = {
      weekKey: rowWk,
      gymId: gid,
      element: GYM_ELEMENTS_GS_[gid],
      key: key,
      nickname: String(values[i][4] || '').trim(),
      className: String(values[i][5] || '').trim(),
      school: String(values[i][6] || '').trim(),
      score: score,
      waves: waves,
      remainingSec: Math.max(0, Math.min(GYM_TIME_LIMIT_GS_, Math.floor(Number(values[i][remIdx]) || 0))),
      monsterId: String(values[i][monIdx] || '').trim(),
      claimedAt: String(values[i][timeIdx] || '').trim()
    };
  }
  return { sheet: sh, map: map };
}

function saveGymLeadersMap_(sheet, leadersMap, weekKey) {
  var headers = gymLeadersHeaders_();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  var rows = GYM_IDS_GS_.map(function (gid) {
    var e = leadersMap && leadersMap[gid];
    if (!e || !e.key || String(e.weekKey || '') !== weekKey) {
      return [weekKey, gid, GYM_ELEMENTS_GS_[gid], '', '', '', '', '', '', '', '', ''];
    }
    return [
      weekKey,
      gid,
      GYM_ELEMENTS_GS_[gid],
      e.key,
      e.nickname || '',
      e.className || '',
      e.school || '',
      e.score,
      e.waves || 0,
      e.remainingSec,
      e.monsterId || '',
      e.claimedAt || ''
    ];
  });
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function recordGymRevengeAlert_(victimKey, gymId, challengerName, challengerClass, score, weekKey, claimedAt) {
  if (!victimKey || !GYM_ELEMENTS_GS_[gymId]) return;
  var sh = ensureSheet_(ELEMENTAL_GYM_REVENGE_SHEET_, gymRevengeHeaders_());
  sh.appendRow([
    String(weekKey || gymWeekKeyHK_(new Date())),
    String(victimKey).trim(),
    String(gymId).trim(),
    String(challengerName || '挑戰者').trim().slice(0, 32),
    String(challengerClass || '').trim().slice(0, 16),
    Math.max(0, Math.min(GYM_MAX_SCORE_GS_, Math.floor(Number(score) || 0))),
    String(claimedAt || nowHK()),
    ''
  ]);
}

function loadUnreadGymRevengeAlerts_(victimKey, weekKey) {
  var target = String(victimKey || '').trim();
  if (!target) return [];
  var sh = ensureSheet_(ELEMENTAL_GYM_REVENGE_SHEET_, gymRevengeHeaders_());
  var values = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var rowWk = String(values[i][0] || '').trim();
    var rowVictim = String(values[i][1] || '').trim();
    var gid = String(values[i][2] || '').trim();
    var readMark = String(values[i][7] || '').trim().toUpperCase();
    if (rowWk !== weekKey || rowVictim !== target || !GYM_ELEMENTS_GS_[gid]) continue;
    if (readMark === 'YES' || readMark === 'TRUE' || readMark === '1') continue;
    out.push({
      rowIndex: i + 1,
      weekKey: rowWk,
      gymId: gid,
      challengerName: String(values[i][3] || '挑戰者').trim(),
      challengerClass: String(values[i][4] || '').trim(),
      score: Math.max(0, Math.min(GYM_MAX_SCORE_GS_, Math.floor(Number(values[i][5]) || 0))),
      claimedAt: String(values[i][6] || '').trim()
    });
  }
  return out.slice(-5);
}

function ackGymRevengeAlert_(victimKey, gymId, rowIndex, weekKey) {
  var target = String(victimKey || '').trim();
  if (!target) return 0;
  var sh = ensureSheet_(ELEMENTAL_GYM_REVENGE_SHEET_, gymRevengeHeaders_());
  var values = sh.getDataRange().getValues();
  var acked = 0;
  var rIdx = Math.floor(Number(rowIndex) || 0);
  if (rIdx >= 2 && rIdx <= values.length) {
    var row = values[rIdx - 1];
    if (String(row[1] || '').trim() === target && (!gymId || String(row[2] || '').trim() === gymId)) {
      sh.getRange(rIdx, 8, 1, 1).setValues([['YES']]);
      return 1;
    }
  }
  for (var i = 1; i < values.length; i++) {
    var rowWk = String(values[i][0] || '').trim();
    var rowVictim = String(values[i][1] || '').trim();
    var rowGym = String(values[i][2] || '').trim();
    var readMark = String(values[i][7] || '').trim().toUpperCase();
    if (rowWk !== weekKey || rowVictim !== target) continue;
    if (gymId && rowGym !== gymId) continue;
    if (readMark === 'YES' || readMark === 'TRUE' || readMark === '1') continue;
    sh.getRange(i + 1, 8, 1, 1).setValues([['YES']]);
    acked += 1;
  }
  return acked;
}

function publicGymLeaders_(leadersMap) {
  var out = {};
  GYM_IDS_GS_.forEach(function (gid) {
    var e = leadersMap && leadersMap[gid];
    if (!e || !e.key) {
      out[gid] = null;
      return;
    }
    out[gid] = {
      weekKey: e.weekKey,
      gymId: e.gymId,
      element: e.element,
      key: e.key,
      nickname: e.nickname,
      className: e.className,
      school: e.school,
      score: e.score,
      waves: e.waves || 0,
      remainingSec: e.remainingSec,
      monsterId: e.monsterId,
      claimedAt: e.claimedAt
    };
  });
  return out;
}

function gymLeadersGetHandler(data) {
  var now = new Date();
  var weekKey = gymWeekKeyHK_(now);
  var loaded = loadGymLeadersMap_(weekKey);
  var reqKey = String((data && data.key) || '').trim();
  var heldGyms = reqKey
    ? GYM_IDS_GS_.filter(function (id) { return loaded.map[id] && loaded.map[id].key === reqKey; })
    : [];
  var revengeAlerts = reqKey ? loadUnreadGymRevengeAlerts_(reqKey, weekKey) : [];
  return jsonOut({
    ok: true,
    weekKey: weekKey,
    maxGyms: GYM_MAX_OCCUPY_GS_,
    heldGyms: heldGyms,
    revengeAlerts: revengeAlerts,
    leaders: publicGymLeaders_(loaded.map),
    serverNowMs: now.getTime()
  });
}

function gymLeaderClaimHandler(data) {
  return withAccountScriptLock_(function () {
    return gymLeaderClaimUnlocked_(data);
  });
}

function gymLeaderClaimUnlocked_(data) {
  var key = String((data && data.key) || '').trim();
  var password = String((data && data.password) || '');
  var auth = authenticateAccount(key, password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  var now = new Date();
  var weekKey = gymWeekKeyHK_(now);
  var loaded = loadGymLeadersMap_(weekKey);
  if (isAdminProfile(auth.profile, key)) {
    return jsonOut({
      ok: true,
      status: 'admin_excluded',
      weekKey: weekKey,
      maxGyms: GYM_MAX_OCCUPY_GS_,
      heldGyms: [],
      leaders: publicGymLeaders_(loaded.map)
    });
  }
  var prof = auth.profile || {};
  var claim = {
    gymId: String((data && data.gymId) || '').trim(),
    key: key,
    nickname: String(prof.nickname || prof.displayName || (data && data.nickname) || key).trim(),
    className: String(prof.className != null ? prof.className : (data && data.className) || '').trim(),
    school: String(prof.school != null ? prof.school : (data && data.school) || '').trim(),
    score: data && data.score,
    waves: data && data.waves,
    remainingSec: data && data.remainingSec,
    monsterId: String((data && data.monsterId) || '').trim(),
    releaseGymId: String((data && data.releaseGymId) || '').trim(),
    claimedAt: nowHK()
  };
  var res = evaluateGymThroneClaim_(loaded.map, claim, weekKey);
  if (res.ok && (res.status === 'claimed' || res.status === 'claimed_with_release' || res.status === 'defended_improved')) {
    saveGymLeadersMap_(loaded.sheet, res.leaders, weekKey);
    if ((res.status === 'claimed' || res.status === 'claimed_with_release')
        && res.previousLeader && res.previousLeader.key && res.previousLeader.key !== key) {
      var winner = res.leaders[claim.gymId];
      recordGymRevengeAlert_(
        res.previousLeader.key,
        claim.gymId,
        winner ? winner.nickname : claim.nickname,
        winner ? winner.className : claim.className,
        winner ? winner.score : claim.score,
        weekKey,
        claim.claimedAt
      );
    }
  }
  return jsonOut({
    ok: res.ok,
    status: res.status,
    releasedGymId: res.releasedGymId || '',
    weekKey: res.weekKey,
    maxGyms: res.maxGyms,
    heldGyms: res.heldGyms,
    currentLeader: res.currentLeader || null,
    leaders: publicGymLeaders_(res.leaders),
    serverNowMs: now.getTime()
  });
}

function gymLeaderReleaseHandler(data) {
  return withAccountScriptLock_(function () {
    return gymLeaderReleaseUnlocked_(data);
  });
}

function gymLeaderReleaseUnlocked_(data) {
  var key = String((data && data.key) || '').trim();
  var password = String((data && data.password) || '');
  var gymId = String((data && data.gymId) || '').trim();
  var auth = authenticateAccount(key, password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  var now = new Date();
  var weekKey = gymWeekKeyHK_(now);
  var loaded = loadGymLeadersMap_(weekKey);
  var released = false;
  if (GYM_ELEMENTS_GS_[gymId] && loaded.map[gymId] && loaded.map[gymId].key === key) {
    loaded.map[gymId] = null;
    saveGymLeadersMap_(loaded.sheet, loaded.map, weekKey);
    released = true;
  }
  var heldGyms = GYM_IDS_GS_.filter(function (id) { return loaded.map[id] && loaded.map[id].key === key; });
  return jsonOut({
    ok: true,
    released: released,
    weekKey: weekKey,
    maxGyms: GYM_MAX_OCCUPY_GS_,
    heldGyms: heldGyms,
    leaders: publicGymLeaders_(loaded.map),
    serverNowMs: now.getTime()
  });
}

function gymRevengeAckHandler(data) {
  return withAccountScriptLock_(function () {
    return gymRevengeAckUnlocked_(data);
  });
}

function gymRevengeAckUnlocked_(data) {
  var key = String((data && data.key) || '').trim();
  var password = String((data && data.password) || '');
  var auth = authenticateAccount(key, password);
  if (!auth) return jsonOut({ ok: false, error: 'auth_failed' });
  var now = new Date();
  var weekKey = gymWeekKeyHK_(now);
  var gymId = String((data && data.gymId) || '').trim();
  var rowIndex = data && data.rowIndex;
  var acked = ackGymRevengeAlert_(key, gymId, rowIndex, weekKey);
  return jsonOut({
    ok: true,
    acked: acked,
    weekKey: weekKey,
    serverNowMs: now.getTime()
  });
}

