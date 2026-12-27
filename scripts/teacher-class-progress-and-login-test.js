/**
 * 預設本校＋大按鈕點選班別／學號登入＋科任老師全班學習進度視圖 單元／VM 測試
 *
 * node scripts/teacher-class-progress-and-login-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'main.css'), 'utf8');
const gs = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', msg);
  } else {
    console.log('ok:', msg);
  }
}

function grabFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing function ' + name);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unclosed function ' + name);
}

// =========================================================================
// 1) HTML + CSS invariants
// =========================================================================
assert(html.includes("var DEFAULT_SCHOOL_NAME = '';"), 'default school constant is empty (no hardcoded school)');
assert(html.includes('<script src="hk-primary-schools.js"></script>'), 'hk-primary-schools.js dataset is loaded');
assert(html.includes('id="login-school" value="" autocomplete="off"'), 'login-school starts blank with custom autocomplete');
assert(html.includes('id="reg-school" value="" autocomplete="off"'), 'reg-school starts blank with custom autocomplete');
assert(!/id="(?:login|reg)-school"[^>]*value="梨木樹天主教小學"/.test(html), 'school inputs do not prefill 梨木樹天主教小學');

const schoolRadioTag = html.match(/<input[^>]*id="login-mode-school-radio"[^>]*>/);
assert(schoolRadioTag && /\bchecked\b/.test(schoolRadioTag[0]), 'login-mode-school-radio is checked by default');

const nickRadioTag = html.match(/<input[^>]*id="login-mode-nickname-radio"[^>]*>/);
assert(nickRadioTag && !/\bchecked\b/.test(nickRadioTag[0]), 'login-mode-nickname-radio is not checked by default');

const nickBoxMatch = html.match(/<div id="login-mode-nickname"[^>]*>/);
const schoolBoxMatch = html.match(/<div id="login-mode-school"[^>]*>/);
assert(nickBoxMatch && /\bhidden\b/.test(nickBoxMatch[0]), 'login-mode-nickname starts hidden');
assert(schoolBoxMatch && !/\bhidden\b/.test(schoolBoxMatch[0]), 'login-mode-school starts visible');

['login-grade-grid', 'login-letter-grid', 'login-no-grid', 'reg-grade-grid', 'reg-letter-grid', 'reg-no-grid'].forEach(function (id) {
  assert(html.includes('id="' + id + '"'), 'quick picker container #' + id + ' exists');
});

assert(html.includes('id="admin-class-progress-card"') && html.includes('onclick="openClassProgressView()"'), 'admin entry button for class progress exists');
assert(html.includes('<section id="view-class-progress" class="hidden staff-boards class-progress-view"'), 'view-class-progress section exists and starts hidden');

const hideStyle = html.match(/<style>[\s\S]*?first-party-room-hide[\s\S]*?<\/style>/);
assert(hideStyle && hideStyle[0].includes('#view-class-progress.hidden'), '#view-class-progress.hidden is protected in first-party-room-hide');
assert(!/(^|[}\s,])\.hidden\s*\{/m.test(css), 'main.css has zero bare .hidden rules');
assert(css.includes('.auth-quick-picker') && css.includes('.auth-pick-btn'), 'main.css contains auth quick picker rules');
assert(css.includes('.cp-kpi-grid') && css.includes('.cp-unit-radar') && css.includes('.cp-table'), 'main.css contains teacher class progress rules');

// =========================================================================
// 2) Apps Script (sheets-bridge-Code.gs) VM tests
// =========================================================================
function makeMockSheet(initialRows) {
  const rows = initialRows.map(function (r) { return r.slice(); });
  return {
    rows,
    getDataRange() {
      return { getValues: () => rows.map(function (r) { return r.slice(); }) };
    },
    getRange(r, c, numRows, numCols) {
      const r0 = r - 1;
      const c0 = c - 1;
      const nr = numRows || 1;
      const nc = numCols || 1;
      return {
        getValue() {
          return (rows[r0] && rows[r0][c0] !== undefined) ? rows[r0][c0] : '';
        },
        setValue(val) {
          while (rows.length <= r0) rows.push([]);
          while (rows[r0].length <= c0) rows[r0].push('');
          rows[r0][c0] = val;
        },
        getValues() {
          const out = [];
          for (let ri = 0; ri < nr; ri++) {
            const rowOut = [];
            for (let ci = 0; ci < nc; ci++) {
              rowOut.push((rows[r0 + ri] && rows[r0 + ri][c0 + ci] !== undefined) ? rows[r0 + ri][c0 + ci] : '');
            }
            out.push(rowOut);
          }
          return out;
        },
        setValues(vals) {
          for (let ri = 0; ri < vals.length; ri++) {
            while (rows.length <= r0 + ri) rows.push([]);
            for (let ci = 0; ci < vals[ri].length; ci++) {
              while (rows[r0 + ri].length <= c0 + ci) rows[r0 + ri].push('');
              rows[r0 + ri][c0 + ci] = vals[ri][ci];
            }
          }
        }
      };
    },
    appendRow(arr) {
      rows.push(arr.slice());
    }
  };
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function fmtHK(d, fmt) {
  const ms = (d instanceof Date ? d.getTime() : Date.now()) + 8 * 3600000;
  const hk = new Date(ms);
  const y = hk.getUTCFullYear();
  const m = String(hk.getUTCMonth() + 1).padStart(2, '0');
  const day = String(hk.getUTCDate()).padStart(2, '0');
  const hh = String(hk.getUTCHours()).padStart(2, '0');
  const mm = String(hk.getUTCMinutes()).padStart(2, '0');
  if (fmt === 'yyyy-MM-dd') return `${y}-${m}-${day}`;
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

const nowDate = new Date();
const todayHKStr = fmtHK(nowDate, 'yyyy-MM-dd');
const staleDateIso = new Date(nowDate.getTime() - 10 * 86400000).toISOString();
const recentIso = new Date(nowDate.getTime() - 3 * 86400000).toISOString();
const todayIso = nowDate.toISOString();

const accountsHeader = ['帳戶鍵', '密碼雜湊', '顯示名', '存檔JSON', '最後更新', '加金幣', '加EXP包', '班別', '班號', '加怪獸', '已結算賽季'];
const stuAProfile = {
  nickname: '阿明',
  school: '梨木樹天主教小學',
  className: '4B',
  classNo: '12',
  gold: 1850,
  expPacks: 6,
  rankScore: 420,
  trainingUnitClears: { p4_div: 2, p4_mul: 1 },
  dailyMissions: { date: todayHKStr, progress: { login: 1, training: 1, correct: 5 }, claimed: { login: true } },
  ownedMonsters: [{ id: 'fire_base' }, { id: 'water_base' }],
  ranchState: { coopWeek: { harvests: 2, dews: 1, waters: 3 } },
  avatarData: 'data:image/png;base64,AAAA123456789012345678901234567890',
  updatedAt: todayIso
};
const stuBProfile = {
  nickname: '小芳',
  school: '梨木樹天主教小學',
  className: '5A',
  classNo: '4',
  gold: 950,
  expPacks: 1,
  rankScore: 150,
  trainingUnitClears: {},
  ownedMonsters: [{ id: 'grass_base' }],
  updatedAt: staleDateIso
};
const adminMrTo = {
  nickname: 'mr to',
  school: '中央管理處',
  className: '老師',
  classNo: '1',
  gold: 200000,
  rankScore: 2500,
  isAdmin: true,
  updatedAt: todayIso
};
const adminYin = {
  nickname: 'yin',
  school: '中央管理處',
  gold: 5000,
  isAdmin: true,
  updatedAt: recentIso
};

const accountsSheetMock = makeMockSheet([
  accountsHeader,
  ['user_阿明', sha256Hex('pass1234'), '阿明', JSON.stringify(stuAProfile), fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '', '', '4B', '12', '', ''],
  ['user_小芳', sha256Hex('pass5678'), '小芳', JSON.stringify(stuBProfile), fmtHK(new Date(staleDateIso), 'yyyy-MM-dd HH:mm'), '', '', '5A', '4', '', ''],
  ['user_mr to', sha256Hex('3056'), 'mr to', JSON.stringify(adminMrTo), fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '', '', '老師', '1', '', ''],
  ['user_yin', sha256Hex('9999'), 'yin', JSON.stringify(adminYin), fmtHK(new Date(recentIso), 'yyyy-MM-dd HH:mm'), '', '', '老師', '2', '', '']
]);

const logHeader = ['時間', '學校', '班別', '班號', '別號', '模式', '年級', '課題單元', '結果', '答對數'];
const logSheetMock = makeMockSheet([
  logHeader,
  [fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '梨木樹天主教小學', '4B', '12', '阿明', '訓練場', 'P4', '分數認識', '失敗', 2],
  [fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '梨木樹天主教小學', '4B', '12', '阿明', '訓練場', 'P4', '分數認識', '失敗', 1],
  [fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '梨木樹天主教小學', '4B', '12', '阿明', '訓練場', 'P4', '分數認識', '勝利', 5],
  [fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '梨木樹天主教小學', '4B', '12', '阿明', '訓練場', 'P4', '多位數除法', '勝利', 5],
  [fmtHK(nowDate, 'yyyy-MM-dd HH:mm'), '梨木樹天主教小學', '4B', '12', '阿明', '小小休憩區牧場', 'P4', '作物／牧場互動', '完成', 1]
]);

// Fix ranchState weekKey dynamically after GS loads
const gsSandbox = {
  console, Date, Math, JSON, Number, String, Boolean, Object, Array, isFinite, RegExp, parseInt,
  Utilities: {
    formatDate(d, _tz, fmt) { return fmtHK(d, fmt); },
    Charset: { UTF_8: 'UTF_8' },
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest(_algo, text) {
      return Array.from(crypto.createHash('sha256').update(String(text || ''), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b));
    }
  },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput(str) {
      return {
        _raw: str,
        setMimeType() { return this; },
        getContent() { return str; }
      };
    }
  },
  SpreadsheetApp: {
    openById() {
      const parent = {
        getSheetByName(name) {
          if (name === '帳戶') return accountsSheetMock;
          if (name === '戰鬥紀錄') return logSheetMock;
          return null;
        }
      };
      accountsSheetMock.getParent = () => parent;
      logSheetMock.getParent = () => parent;
      return parent;
    }
  }
};
vm.createContext(gsSandbox);
vm.runInContext(gs, gsSandbox);

// Inject current server weekKey into stuAProfile on mock sheet
stuAProfile.ranchState.coopWeek.weekKey = gsSandbox.ranchWeekKeyHK_(nowDate);
accountsSheetMock.rows[1][3] = JSON.stringify(stuAProfile);

const parseOut = (textOutput) => JSON.parse(textOutput.getContent());

// Test doGet features
const getPayload = parseOut(gsSandbox.doGet());
assert(
  getPayload.ok && Array.isArray(getPayload.features) &&
  getPayload.features.includes('class-login') &&
  getPayload.features.includes('class-progress'),
  'doGet advertises class-login and class-progress'
);

// Test cross-device login via school + className + classNo + password
const schoolLoginRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'login', school: '梨木樹天主教小學', className: '4B', classNo: '12', password: 'pass1234' }) }
}));
assert(schoolLoginRes.ok === true && schoolLoginRes.key === 'user_阿明' && schoolLoginRes.profile.nickname === '阿明', 'school+className+classNo cross-device login succeeds and returns key');

const badPwRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'login', school: '梨木樹天主教小學', className: '4B', classNo: '12', password: 'wrong' }) }
}));
assert(badPwRes.ok === false && badPwRes.error === 'bad_password', 'school+classNo login rejects wrong password with bad_password');

const notFoundRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'login', school: '梨木樹天主教小學', className: '6D', classNo: '29', password: 'pass1234' }) }
}));
assert(notFoundRes.ok === false && notFoundRes.error === 'not_found', 'school+classNo login returns not_found for missing account');

// Test existing nickname key login still works
const nickLoginRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'login', key: 'user_阿明', password: 'pass1234' }) }
}));
assert(nickLoginRes.ok === true && nickLoginRes.profile.gold === 1850, 'nickname key login still succeeds unchanged');

// Test classProgressAdmin forbidden for students
const stuCpRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'classProgress', key: 'user_阿明', password: 'pass1234' }) }
}));
assert(stuCpRes.ok === false && stuCpRes.error === 'forbidden', 'classProgressAdmin denies non-admin student account');

// Test classProgressAdmin for mr to (ALL)
const adminCpRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'classProgress', key: 'user_mr to', password: '3056' }) }
}));
const rawCpJson = JSON.stringify(adminCpRes);
assert(adminCpRes.ok === true && adminCpRes.action === 'classProgress', 'classProgressAdmin succeeds for admin');
assert(!rawCpJson.includes('password') && !rawCpJson.includes('avatarData') && !rawCpJson.includes('sha256'), 'classProgress payload leaks zero passwords/hashes/avatarData');
assert(adminCpRes.students.length === 2, 'classProgress excludes built-in admins (mr to & yin), keeping 2 students');
assert(adminCpRes.summary.activeToday === 1 && adminCpRes.summary.inactive7Days === 1, 'classProgress computes activeToday=1 & inactive7Days=1');

const stMing = adminCpRes.students.find((s) => s.nickname === '阿明');
assert(stMing && stMing.dailyMissionsToday === 3 && stMing.clearedUnitsCount === 2 && stMing.ranchCoopWeek === 7, 'student metrics compute dailyMissionsToday=3, clearedUnitsCount=2, ranchCoopWeek=7');
assert(stMing && stMing.recentSessions === 4, 'student recentSessions excludes ranch farm log row');

const weakFraction = adminCpRes.unitStats.find((u) => u.unit === '分數認識');
const strongDiv = adminCpRes.unitStats.find((u) => u.unit === '多位數除法');
assert(weakFraction && weakFraction.passRate === 33 && weakFraction.attempts === 3, 'weak unit 分數認識 aggregated at 33% (<65%)');
assert(strongDiv && strongDiv.passRate === 100 && strongDiv.attempts === 1, 'unit 多位數除法 aggregated at 100%');

// Test classProgressAdmin class filter ('4B')
const class4BRes = parseOut(gsSandbox.doPost({
  postData: { contents: JSON.stringify({ action: 'classProgress', key: 'user_mr to', password: '3056', className: '4B' }) }
}));
assert(class4BRes.students.length === 1 && class4BRes.students[0].nickname === '阿明', 'classProgress filters by className=4B');
assert(class4BRes.availableClasses.length === 2, 'classProgress preserves availableClasses tabs even when filtered');

// =========================================================================
// 3) Frontend VM tests (quick picker + teacher class progress + CSV)
// =========================================================================
const fakeEls = {};
function makeFakeEl(id, initial) {
  if (!fakeEls[id]) {
    const obj = Object.assign({
      id,
      value: '',
      textContent: '',
      innerText: '',
      _innerHTML: '',
      checked: false,
      children: [],
      attributes: {},
      classList: {
        _set: new Set(),
        add(...cls) { cls.forEach((c) => this._set.add(c)); },
        remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
        toggle(c, force) {
          if (force === true) this._set.add(c);
          else if (force === false) this._set.delete(c);
          else if (this._set.has(c)) this._set.delete(c);
          else this._set.add(c);
        },
        contains(c) { return this._set.has(c); }
      },
      appendChild(ch) { this.children.push(ch); },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      focus() {},
      contains() { return false; }
    }, initial || {});
    Object.defineProperty(obj, 'innerHTML', {
      get() { return this._innerHTML; },
      set(val) {
        this._innerHTML = String(val == null ? '' : val);
        if (this._innerHTML === '') this.children = [];
      },
      configurable: true
    });
    fakeEls[id] = obj;
  }
  return fakeEls[id];
}

['login-school', 'login-class', 'login-class-no', 'login-nickname', 'reg-school', 'reg-class', 'reg-class-no',
 'login-grade-grid', 'login-letter-grid', 'login-no-grid',
 'reg-grade-grid', 'reg-letter-grid', 'reg-no-grid',
 'login-school-chip', 'login-school-badge', 'login-school-switch-btn', 'login-school-wrap', 'login-school-clear', 'login-school-suggest',
 'reg-school-chip', 'reg-school-badge', 'reg-school-switch-btn', 'reg-school-wrap', 'reg-school-clear', 'reg-school-suggest',
 'auth-identity-confirm', 'reg-identity-confirm', 'auth-teacher-hint',
 'login-mode-school-radio', 'login-mode-nickname-radio', 'login-mode-school', 'login-mode-nickname'
].forEach((id) => makeFakeEl(id));
fakeEls['login-school'].value = '';
fakeEls['reg-school'].value = '';
fakeEls['login-mode-nickname'].classList.add('hidden');
fakeEls['login-school-chip'].classList.add('hidden');
fakeEls['reg-school-chip'].classList.add('hidden');
fakeEls['login-school-suggest'].classList.add('hidden');
fakeEls['reg-school-suggest'].classList.add('hidden');
fakeEls['auth-identity-confirm'].classList.add('hidden');

const hkSchools = require(path.join(root, 'hk-primary-schools.js'));
assert(Array.isArray(hkSchools.HK_PRIMARY_SCHOOLS) && hkSchools.HK_PRIMARY_SCHOOLS.length >= 640, 'hk-primary-schools.js has >= 640 HK primary schools, got ' + hkSchools.HK_PRIMARY_SCHOOLS.length);
const skhRes = hkSchools.searchHkPrimarySchools('聖公會', 100);
assert(skhRes.items.filter(x => x.matchType === 'prefix').length >= 45, 'search 聖公會 returns >= 45 prefix matches');
const lmsRes = hkSchools.searchHkPrimarySchools('梨木樹', 10);
assert(lmsRes.items.length >= 2 && lmsRes.items[0].name === '梨木樹天主教小學' && lmsRes.items[0].matchType === 'prefix', 'search 梨木樹 ranks 梨木樹天主教小學 #1');

const mockStorage = {
  math_monster_users: JSON.stringify({
    'user_阿明': stuAProfile,
    'user_小芳': stuBProfile,
    'user_mr to': adminMrTo,
    'user_yin': adminYin
  })
};

const feSandbox = {
  console, Date, Math, JSON, Number, String, Boolean, Object, Array, isFinite, RegExp, parseInt, isNaN, setTimeout, clearTimeout,
  searchHkPrimarySchools: hkSchools.searchHkPrimarySchools,
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(mockStorage, k) ? mockStorage[k] : null; },
    setItem(k, v) { mockStorage[k] = String(v); }
  },
  document: {
    activeElement: null,
    getElementById(id) { return makeFakeEl(id); },
    createElement(tag) { return makeFakeEl('_anon_' + Math.random(), { tagName: tag }); },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  }
};
vm.createContext(feSandbox);

const feChunks = [
  "var DEFAULT_SCHOOL_NAME = '';",
  "var LAST_SCHOOL_STORAGE_KEY = 'mmg_last_school_v1';",
  "var authPickerState = { login: { grade: '', letter: '', no: '' }, reg: { grade: '', letter: '', no: '' } };",
  "var schoolSuggestState = { login: { items: [], activeIndex: -1, blurTimer: null }, reg: { items: [], activeIndex: -1, blurTimer: null } };",
  "var classProgressCache = null, classProgressRequestId = 0, cpSelectedClass = 'ALL', cpStatusFilter = 'all', cpSortBy = 'classNo';",
  "var CP_DAILY_MISSION_GOALS = { login: 1, training: 1, correct: 5, tower: 1, ranked: 1, temple: 1 };",
  "function syncAuthOffMode() {}",
  "function focusAuthFirstField() {}",
  "function switchAuthTab() {}",
  "function getUsersDatabase() { return JSON.parse(localStorage.getItem('math_monster_users') || '{}'); }",
  grabFunction(html, 'normalizeClassName'),
  grabFunction(html, 'isBuiltInAdmin'),
  grabFunction(html, 'getSavedLastSchool'),
  grabFunction(html, 'escapeSchoolHtml'),
  grabFunction(html, 'highlightSchoolMatch'),
  grabFunction(html, 'updateSchoolClearBtn'),
  grabFunction(html, 'closeSchoolSuggestions'),
  grabFunction(html, 'renderSchoolSuggestions'),
  grabFunction(html, 'selectSchoolSuggestion'),
  grabFunction(html, 'clearAuthSchoolInput'),
  grabFunction(html, 'toggleCustomSchoolInput'),
  grabFunction(html, 'rememberLastSchool'),
  grabFunction(html, 'prefillLastSchool'),
  grabFunction(html, 'updateSchoolChipUi'),
  grabFunction(html, 'renderAuthQuickPicker'),
  grabFunction(html, 'syncSelectFromPickerState'),
  grabFunction(html, 'pickAuthGrade'),
  grabFunction(html, 'pickAuthLetter'),
  grabFunction(html, 'pickAuthClassNo'),
  grabFunction(html, 'syncPickerFromSelect'),
  grabFunction(html, 'updateAuthIdentityConfirm'),
  grabFunction(html, 'toggleLoginMode'),
  grabFunction(html, 'activateTeacherAuthHint'),
  grabFunction(html, 'escapeCpHtml'),
  grabFunction(html, 'escapeCsvCell'),
  grabFunction(html, 'cpTodayHkDateStr'),
  grabFunction(html, 'cpHkDayMidMs'),
  grabFunction(html, 'cpHkWeekKeyStr'),
  grabFunction(html, 'buildLocalClassProgressData'),
  grabFunction(html, 'filterAndSortCpStudents'),
  grabFunction(html, 'cpCsvStatusLabel'),
  grabFunction(html, 'buildClassProgressCsvString')
];
vm.runInContext(feChunks.join('\n'), feSandbox);

// Fresh device: school starts blank, chip stays hidden, input stays visible
feSandbox.prefillLastSchool();
assert(fakeEls['login-school'].value === '' && fakeEls['reg-school'].value === '', 'fresh device leaves school inputs blank');
assert(fakeEls['login-school-chip'].classList.contains('hidden'), 'fresh device hides saved school chip');
assert(!fakeEls['login-school-wrap'].classList.contains('is-collapsed'), 'fresh device keeps school search input visible');

// Autocomplete typing & selection
fakeEls['login-school'].value = '聖公會';
feSandbox.renderSchoolSuggestions('login');
assert(!fakeEls['login-school-suggest'].classList.contains('hidden') && fakeEls['login-school-suggest'].innerHTML.includes('聖公會主愛小學'), 'typing 聖公會 opens suggestion dropdown');
feSandbox.selectSchoolSuggestion('login', '梨木樹天主教小學');
assert(fakeEls['login-school'].value === '梨木樹天主教小學' && fakeEls['login-school-suggest'].classList.contains('hidden'), 'selecting suggestion fills input and closes dropdown');

// Remember last school per device
feSandbox.rememberLastSchool('聖公會主愛小學(梨木樹)');
fakeEls['login-school'].value = '';
feSandbox.prefillLastSchool();
assert(fakeEls['login-school'].value === '聖公會主愛小學(梨木樹)', 'returning device prefills last logged-in school');
assert(!fakeEls['login-school-chip'].classList.contains('hidden') && fakeEls['login-school-wrap'].classList.contains('is-collapsed'), 'returning device collapses input behind saved-school chip');
feSandbox.toggleCustomSchoolInput('login');
assert(fakeEls['login-school'].value === '' && fakeEls['login-school-chip'].classList.contains('hidden') && !fakeEls['login-school-wrap'].classList.contains('is-collapsed'), 'clicking 更換學校 reveals blank search input');
feSandbox.selectSchoolSuggestion('login', '梨木樹天主教小學');

// Test quick picker sync + P1-P3 vs P4-P6 clamping
feSandbox.pickAuthGrade('login', '4');
feSandbox.pickAuthLetter('login', 'D');
feSandbox.pickAuthClassNo('login', '12');
assert(fakeEls['login-class'].value === '4D' && fakeEls['login-class-no'].value === '12', 'P4 D class & #12 syncs login-class=4D and login-class-no=12');
assert(fakeEls['auth-identity-confirm'].textContent.includes('梨木樹天主教小學 4D 班 12 號'), 'auth confirmation banner shows selected school + 4D #12');

// Switch to P2 -> D gets clamped since P1-P3 only has A/B!
feSandbox.pickAuthGrade('login', '2');
assert(fakeEls['login-letter-grid'].children.length === 2, 'P2 shows 2 class buttons (A, B)');
assert(fakeEls['login-class'].value === '', 'switching from 4D to P2 clears invalid letter D');
feSandbox.pickAuthLetter('login', 'B');
assert(fakeEls['login-class'].value === '2B', 'picking B in P2 sets login-class=2B');

// Teacher hint switches mode back to nickname
feSandbox.activateTeacherAuthHint();
assert(fakeEls['login-mode-nickname-radio'].checked === true, 'activateTeacherAuthHint selects nickname radio');
assert(!fakeEls['login-mode-nickname'].classList.contains('hidden') && fakeEls['login-mode-school'].classList.contains('hidden'), 'activateTeacherAuthHint shows nickname input box and hides school box');
assert(!fakeEls['auth-teacher-hint'].classList.contains('hidden'), 'activateTeacherAuthHint reveals teacher instructions');

// Frontend local class progress + filtering/sorting + CSV export
const localCp = feSandbox.buildLocalClassProgressData('ALL');
assert(localCp.ok && localCp.students.length === 2 && localCp.summary.activeToday === 1 && localCp.summary.inactive7Days === 1, 'buildLocalClassProgressData aggregates non-admin local users accurately');

feSandbox.cpStatusFilter = 'inactive7';
const inactiveOnly = feSandbox.filterAndSortCpStudents(localCp.students);
assert(inactiveOnly.length === 1 && inactiveOnly[0].nickname === '小芳', 'inactive7 filter isolates 10-day inactive student');

feSandbox.cpStatusFilter = 'activeToday';
const todayOnly = feSandbox.filterAndSortCpStudents(localCp.students);
assert(todayOnly.length === 1 && todayOnly[0].nickname === '阿明', 'activeToday filter isolates today active student');

feSandbox.cpStatusFilter = 'all';
feSandbox.cpSortBy = 'rankScore';
const sortedByRank = feSandbox.filterAndSortCpStudents(localCp.students);
assert(sortedByRank[0].rankScore >= sortedByRank[1].rankScore, 'sort by rankScore orders descending');

const csvStr = feSandbox.buildClassProgressCsvString([
  Object.assign({}, localCp.students[0], { lastUnit: '分數, "通分"' })
]);
assert(csvStr.startsWith('\uFEFF'), 'CSV starts with UTF-8 BOM for Excel Chinese support');
assert(csvStr.includes('班別,學號,別號,學校,活躍狀態'), 'CSV includes expected Traditional Chinese headers');
assert(csvStr.includes('"分數, ""通分"""'), 'CSV escapes commas and double quotes per RFC 4180');

if (!failed) {
  console.log('teacher class progress & quick login: all checks passed');
} else {
  process.exitCode = 1;
}
