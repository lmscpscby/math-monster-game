/**
 * 圖鑑：只顯示已擁有，星軌命途同山海經分頁分開。
 *
 * 擁有權點樣模擬
 * ----------------
 * 背包、祈願同圖鑑用同一份名單：`currentUser.ownedMonsters`。
 * 每一項係 `{ id, level, exp }`，同 `drawGacha` 寫入背包、`loginUserSuccess` 讀取嘅格式一樣。
 * 呢個測試唔另起解鎖旗、唔改抽卡機率。
 *
 * - 已擁有：把 `currentUser.ownedMonsters` 設成指定 id。
 * - 未擁有：該 id 唔喺陣列入面。
 * - 訪客／未登入：`currentUser = null`，或者 `ownedMonsters` 唔係陣列。
 *   頁面登出同冇 session 都會再呼叫 `renderMonsterCollection()`。
 *
 * 斷言只讀 `renderMonsterCollection()` 寫入 `#monster-collection-grid` 嘅 HTML
 * （卡牌 innerHTML、空狀態、onclick 預覽），以及放大故事 `openCardZoomModal()`。
 * 祈願卡池常數仍然有全名，因為抽卡要用，但學生未擁有嘅名字唔可以出現喺圖鑑畫面。
 * 管理員係 `currentUser.isAdmin`（登入時 `isBuiltInAdmin` 先會設，同各年級排行榜一樣）。
 *
 * node scripts/codex-ownership-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

const STAR = {
  st_elden: '艾爾德',
  st_elijah: '伊利亞',
  st_fey: '菲雅',
  st_lucia: '露西亞',
  st_malakor: '馬爾科斯',
  st_noah: '諾亞',
  st_selina: '席琳娜',
  st_serafina: '賽拉菲娜',
  st_thorin: '索倫',
  st_warwick: '沃里克',
  st_silvas: '荒野賢者：希爾瓦斯',
  st_calista: '聖穹樞機：卡莉斯塔',
  st_baiqian: '醉風武僧：白乾',
  st_noctis: '永夜幻刃：諾克提斯'
};
const SHAN = {
  sh1: '青龍',
  sh2: '帝江',
  sh3: '燭龍',
  sh4: '饕餮',
  sh5: '九尾狐',
  sh6: '窮奇',
  sh9: '應龍',
  sh10: '朱厭',
  sh11: '畢方',
  sh12: '白澤',
  sh13: '夔牛',
  sh15: '青龍EX',
  sh16: '白虎',
  sh17: '玄武',
  sh18: '朱雀'
};
const ELEMENTAL = {
  fire_base: '火寶寶',
  water_base: '水滴龜',
  grass_base: '萌芽獸',
  thunder_base: '雷電幼龍',
  fight_base: '菜鳥鬥士',
  rock_base: '礫石幼崽',
  psy_base: '念力幼雛',
  holy_base: '天使幼雛'
};
const NEW_SHAN_IDS = ['sh9', 'sh10', 'sh11', 'sh12', 'sh13'];

function makeEl() {
  const el = {
    hidden: false,
    innerText: '',
    textContent: '',
    className: '',
    title: '',
    src: '',
    alt: '',
    disabled: false,
    value: '',
    style: {},
    dataset: {},
    children: [],
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    },
    setAttribute(name, value) {
      this.attributes = this.attributes || {};
      this.attributes[name] = String(value);
    },
    getAttribute(name) {
      return this.attributes && Object.prototype.hasOwnProperty.call(this.attributes, name)
        ? this.attributes[name]
        : null;
    },
    removeAttribute() {},
    appendChild(child) { this.children.push(child); return child; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    focus() {},
    click() {}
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

function loadGame() {
  const els = Object.create(null);
  const storage = Object.create(null);
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Object,
    Array,
    Promise,
    Error,
    RegExp,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    URL,
    URLSearchParams,
    alert() {},
    confirm() { return false; },
    fetch: async function () {
      return { ok: false, status: 0, text: async function () { return '{"ok":false}'; } };
    },
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; }
    },
    performance: { now() { return Date.now(); } },
    navigator: { userAgent: 'node-codex-test' },
    document: {
      getElementById(id) {
        if (!els[id]) els[id] = makeEl();
        return els[id];
      },
      querySelector() { return makeEl(); },
      querySelectorAll() { return []; },
      createElement() { return makeEl(); },
      addEventListener() {},
      removeEventListener() {},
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
  const script = html.slice(scriptStart, scriptEnd) + `
    globalThis.__test = {
      setUser(u) { currentUser = u; },
      user() { return currentUser; },
      render: renderMonsterCollection,
      filter: filterMonsters,
      open: openCardZoomModal,
      closeZoom: closeCardZoomModal,
      runtime: getMonsterRuntimeData,
      shanhai: SHANHAIJING_BEASTS,
      star: STAR_TRAIL_BEASTS,
      seasons: SEASON_LIMITED_BEASTS,
      events: EVENT_LIMITED_BEASTS,
      sanguo: SANGUO_BEASTS,
      codexAdmin: codexViewerIsAdmin
    };
  `;
  vm.runInContext(script, sandbox, { filename: 'index.html' });
  sandbox.__els = els;
  return sandbox;
}

function gridHtml(game) {
  const el = game.__els['monster-collection-grid'];
  if (!el) return '';
  return (el.children || []).map(function (child) {
    return (child.innerHTML || '') + '\n' + (child.textContent || '');
  }).join('\n');
}

function zoomIds(rendered) {
  const ids = [];
  const re = /openCardZoomModal\('([^']+)'/g;
  let match;
  while ((match = re.exec(rendered))) ids.push(match[1]);
  return ids;
}

function dataValues(rendered) {
  const values = [];
  const re = /data-[a-z0-9-]+=("([^"]*)"|'([^']*)')/gi;
  let match;
  while ((match = re.exec(rendered))) values.push(match[2] || match[3] || '');
  return values;
}

function owns(ids) {
  return {
    school: '測試',
    className: '6A',
    classNo: 1,
    nickname: 'codex-test',
    gold: 0,
    expPacks: 3,
    rankScore: 0,
    ownedMonsters: ids.map(function (id) { return { id: id, level: 1, exp: 0 }; })
  };
}

function assertHidden(rendered, label, names, ids, allowReview) {
  names.forEach(function (name) {
    assert(rendered.indexOf(name) === -1, label + ' does not show name ' + name);
  });
  ids.forEach(function (id) {
    assert(rendered.indexOf(id) === -1, label + ' does not leak id ' + id);
    assert(zoomIds(rendered).indexOf(id) === -1, label + ' has no preview handler for ' + id);
  });
  dataValues(rendered).forEach(function (value) {
    ids.forEach(function (id) {
      assert(value.indexOf(id) === -1, label + ' data attribute does not carry ' + id);
    });
  });
  if (!allowReview) {
    assert(rendered.indexOf('data-codex-review') === -1, label + ' has no admin review marker');
    assert(rendered.indexOf('管理員檢視') === -1, label + ' has no admin review label');
  }
}

function assertVisible(rendered, label, name, id) {
  assert(rendered.indexOf(name) !== -1, label + ' shows ' + name);
  assert(zoomIds(rendered).indexOf(id) !== -1, label + ' preview handler is the owned id ' + id);
}

const viewStart = html.indexOf('id="view-monsters"');
const viewEnd = html.indexOf('<!-- VIEW 4:');
assert(viewStart >= 0 && viewEnd > viewStart, 'codex view markers');
const view = html.slice(viewStart, viewEnd);
assert(view.includes('data-filter="star-trail"') && view.includes("filterMonsters('star-trail')"), '星軌命途 tab is wired');
assert(view.includes('data-filter="sanguo"') && view.includes("filterMonsters('sanguo')") && view.includes('>三國英傑<'), '三國英傑 tab is wired');
assert(view.includes('>星軌命途：符文紀元<'), '星軌命途 tab label matches the gacha series name');
assert(view.includes('>星靈覺醒泉<'), 'monsters page title is 星靈覺醒泉');
assert(!view.includes('怪獸圖鑑') && !view.includes('圖鑑'), 'monsters view no longer says 圖鑑');
assert(view.includes('>山海經神獸<') && view.includes('>八屬性進化系<') && view.includes('>全部<'), 'existing codex tabs stay');
assert(!view.includes('st_elden') && !view.includes('艾爾德') && !view.includes('應龍'), 'codex markup does not prelist roster names');

const game = loadGame();
const api = game.__test;
assert(api.shanhai.some(function (b) { return b.id === 'sh13' && b.name === '夔牛' && b.skillText === '夔牛鼓聲震五百里！'; }), 'sh13 display name is 夔牛');
assert(!api.shanhai.some(function (b) {
  return /夔|薕/.test((b.name + b.skillText + b.title + b.desc).split('夔牛').join(''));
}), 'sh13 copy is 夔牛, not a bare 夔 or 薕');
assert(api.star.map(function (b) { return b.id; }).join(',') === Object.keys(STAR).join(','), 'star-trail roster order st_elden … st_noctis');

const hiddenChrome = ['未解鎖', 'grayscale', 'opacity-40', 'fa-lock', '尚未發現：'];

function paint(user, filter) {
  api.setUser(user);
  api.filter(filter);
  return gridHtml(game);
}

['all', 'elemental', 'mythic', 'star-trail'].forEach(function (filter) {
  const rendered = paint(null, filter);
  const emptyCopy = filter === 'all' ? '尚未發現任何怪獸' : '尚未發現此系列';
  const otherCopy = filter === 'all' ? '尚未發現此系列' : '尚未發現任何怪獸';
  assert(rendered.indexOf(emptyCopy) !== -1, 'guest ' + filter + ' uses ' + emptyCopy);
  assert(rendered.indexOf(otherCopy) === -1, 'guest ' + filter + ' does not use the other empty line');
  assert(rendered.trim() === emptyCopy, 'guest ' + filter + ' is only the empty state');
  assertHidden(rendered, 'guest ' + filter, Object.values(STAR).concat(Object.values(SHAN), Object.values(ELEMENTAL), ['聖光麒麟', '聖光龍王・奧瑞利安', '虎威將軍・趙雲', '凱薩爾']), Object.keys(STAR).concat(Object.keys(SHAN), NEW_SHAN_IDS, ['season_aurelion', 'season_zhaoyun']));
  hiddenChrome.forEach(function (token) {
    assert(rendered.indexOf(token) === -1, 'guest ' + filter + ' has no locked chrome ' + token);
  });
});

const emptyVisitor = paint({ nickname: '訪客', ownedMonsters: null }, 'mythic');
assert(emptyVisitor.trim() === '尚未發現此系列', 'visitor without an ownedMonsters array sees the empty state');

const starter = paint(owns(['fire_base', 'water_base', 'grass_base', 'thunder_base']), 'all');
['火寶寶', '水滴龜', '萌芽獸', '雷電幼龍'].forEach(function (name) {
  assert(starter.indexOf(name) !== -1, 'starter 全部 shows owned ' + name);
});
assertHidden(
  starter,
  'starter 全部',
  ['菜鳥鬥士', '礫石幼崽', '念力幼雛', '天使幼雛'].concat(Object.values(SHAN), Object.values(STAR)),
  ['fight_base', 'rock_base', 'psy_base', 'holy_base'].concat(Object.keys(SHAN), Object.keys(STAR))
);

const starterShan = paint(owns(['fire_base', 'water_base', 'grass_base', 'thunder_base']), 'mythic');
assert(starterShan.trim() === '尚未發現此系列', 'starter 山海經 tab does not list the missing roster');
assertHidden(starterShan, 'starter 山海經', Object.values(SHAN).concat(Object.values(STAR)), Object.keys(SHAN).concat(Object.keys(STAR)));

const starterStar = paint(owns(['fire_base']), 'star-trail');
assert(starterStar.trim() === '尚未發現此系列', 'empty 星軌命途 tab does not list hidden names');
assertHidden(starterStar, 'empty 星軌', Object.values(STAR).concat(Object.values(SHAN)), Object.keys(STAR).concat(Object.keys(SHAN)));
assert(!/\d+\s*\/\s*\d+/.test(starterStar), 'empty 星軌 tab has no owned/missing count');

const ownedIds = ['fire_base', 'sh1', 'sh6'].concat(NEW_SHAN_IDS, ['st_elden', 'st_fey', 'st_thorin', 'season_kirin']);
const allOwned = paint(owns(ownedIds), 'all');
assertVisible(allOwned, '全部', '火寶寶', 'fire_base');
assertVisible(allOwned, '全部', '青龍', 'sh1');
assertVisible(allOwned, '全部', '窮奇', 'sh6');
NEW_SHAN_IDS.forEach(function (id) {
  assertVisible(allOwned, '全部', SHAN[id], id);
});
assertVisible(allOwned, '全部', '艾爾德', 'st_elden');
assertVisible(allOwned, '全部', '菲雅', 'st_fey');
assertVisible(allOwned, '全部', '索倫', 'st_thorin');
assertVisible(allOwned, '全部', '聖光麒麟', 'season_kirin');
assert(allOwned.indexOf('夔牛') !== -1 && allOwned.split('夔牛').join('').indexOf('夔') === -1 && allOwned.indexOf('薕') === -1, 'owned sh13 renders as 夔牛');
assert(allOwned.indexOf('青龍EX') === -1 && allOwned.indexOf('荒野賢者：希爾瓦斯') === -1 && allOwned.indexOf('聖穹樞機：卡莉斯塔') === -1, 'student codex hides unowned SSR names');
assert(allOwned.indexOf('sh15-qinglong-ex.mp4') === -1 && allOwned.indexOf('st-silvas.mp4') === -1, 'student codex does not embed unowned SSR clips');
assert(allOwned.indexOf('ui-shan-kui.webp') !== -1, 'sh13 keeps the kui asset filename');
assertHidden(
  allOwned,
  '全部',
  ['帝江', '燭龍', '饕餮', '九尾狐', '水滴龜', '伊利亞', '露西亞', '馬爾科斯', '諾亞', '席琳娜', '賽拉菲娜', '沃里克'],
  ['sh2', 'sh3', 'sh4', 'sh5', 'water_base', 'st_elijah', 'st_lucia', 'st_malakor', 'st_noah', 'st_selina', 'st_serafina', 'st_warwick']
);
ownedIds.forEach(function (id) {
  const hits = zoomIds(allOwned).filter(function (found) { return found === id; }).length;
  assert(hits === 2, '全部 previews owned ' + id + ' twice (art and name), got ' + hits);
});

const shanTab = paint(owns(ownedIds), 'mythic');
['青龍', '窮奇', '應龍', '朱厭', '畢方', '白澤', '夔牛', '聖光麒麟'].forEach(function (name) {
  assert(shanTab.indexOf(name) !== -1, '山海經 tab shows owned ' + name);
});
assertHidden(shanTab, '山海經', ['火寶寶', '艾爾德', '菲雅', '索倫', '帝江'], ['fire_base', 'st_elden', 'st_fey', 'st_thorin', 'sh2']);
assert(zoomIds(shanTab).indexOf('sh9') !== -1 && zoomIds(shanTab).indexOf('sh13') !== -1, 'new shan hai cards keep preview handlers');

const starTab = paint(owns(ownedIds), 'star-trail');
assertVisible(starTab, '星軌', '艾爾德', 'st_elden');
assertVisible(starTab, '星軌', '菲雅', 'st_fey');
assertVisible(starTab, '星軌', '索倫', 'st_thorin');
assert(starTab.split('openCardZoomModal').length - 1 === 6, 'star tab has one art handler and one name handler per owned card');
assertHidden(
  starTab,
  '星軌',
  ['青龍', '應龍', '夔牛', '火寶寶', '聖光麒麟', '聖光龍王・奧瑞利安', '虎威將軍・趙雲', '伊利亞', '露西亞', '馬爾科斯', '諾亞', '席琳娜', '賽拉菲娜', '沃里克'],
  ['sh1', 'sh9', 'sh13', 'fire_base', 'season_kirin', 'season_aurelion', 'season_zhaoyun', 'st_elijah', 'st_lucia', 'st_malakor', 'st_noah', 'st_selina', 'st_serafina', 'st_warwick']
);

const aurelionStar = paint(owns(['season_aurelion']), 'star-trail');
assertVisible(aurelionStar, '星軌', '聖光龍王・奧瑞利安', 'season_aurelion');
assert(aurelionStar.indexOf('賽季神獸 · S2') !== -1, 'owned aurelion card is marked S2');
assert(aurelionStar.indexOf('凱薩爾') === -1, 'codex card keeps the poster name, not the manuscript name');
assert(aurelionStar.indexOf('data-aurelion-motion="codex"') !== -1 && aurelionStar.indexOf('season_aurelion.mp4?v=982656ff') !== -1, 'owned aurelion card uses the motion clip');
assert(aurelionStar.indexOf('preload="none"') !== -1 && aurelionStar.indexOf('autoplay') === -1, 'codex clip does not autoplay from markup');
assert(aurelionStar.indexOf('season_aurelion.jpg') === -1, 'codex card does not use the battle still');
assert(paint(null, 'all').indexOf('season_aurelion.mp4') === -1, 'guest codex does not embed the motion clip');
const aurelionMythic = paint(owns(['season_aurelion']), 'mythic');
assert(aurelionMythic.trim() === '尚未發現此系列', 'aurelion is not filed under 山海經');
assert(!api.star.some(function (b) { return b.id === 'season_aurelion' || b.name === '聖光龍王・奧瑞利安'; }), 'aurelion is not in the star-trail gacha roster');

const zhaoyunAll = paint(owns(['season_zhaoyun']), 'all');
assertVisible(zhaoyunAll, '全部', '虎威將軍・趙雲', 'season_zhaoyun');
assert(zhaoyunAll.indexOf('賽季神獸 · S3') !== -1, 'owned zhaoyun card is marked S3');
const zhaoyunMythic = paint(owns(['season_zhaoyun']), 'mythic');
assertVisible(zhaoyunMythic, '神獸', '虎威將軍・趙雲', 'season_zhaoyun');
assert(zhaoyunMythic.indexOf('data-aurelion-motion="codex"') !== -1 && zhaoyunMythic.indexOf('season_zhaoyun.mp4?v=15fb26e7') !== -1, 'owned zhaoyun codex card uses motion clip');
assert(zhaoyunMythic.indexOf('poster="assets/monsters/season_zhaoyun.jpg?v=99e03f4f"') !== -1 && zhaoyunMythic.indexOf('preload="none"') !== -1 && zhaoyunMythic.indexOf('autoplay') === -1, 'zhaoyun codex clip uses official poster without autoplay');
assert(paint(null, 'all').indexOf('season_zhaoyun.mp4') === -1, 'guest codex does not embed zhaoyun motion clip');
const zhaoyunStar = paint(owns(['season_zhaoyun']), 'star-trail');
assert(zhaoyunStar.trim() === '尚未發現此系列', 'zhaoyun is not filed under 星軌');
assert(!api.shanhai.some(function (b) { return b.id === 'season_zhaoyun'; }) && !api.star.some(function (b) { return b.id === 'season_zhaoyun'; }), 'zhaoyun is not in gacha rosters');

const elementalTab = paint(owns(ownedIds), 'elemental');
assert(elementalTab.indexOf('火寶寶') !== -1, '八屬性 tab shows the owned line');
assertHidden(elementalTab, '八屬性', ['青龍', '應龍', '夔牛', '艾爾德', '水滴龜'], ['sh1', 'sh9', 'sh13', 'st_elden', 'water_base']);

const wiped = paint(null, 'all');
assert(wiped.trim() === '尚未發現任何怪獸', 'logging out to guest clears previously rendered names');
assertHidden(wiped, 'after logout', Object.values(STAR).concat(Object.values(SHAN), ['火寶寶', '聖光麒麟']), Object.keys(STAR).concat(Object.keys(SHAN), ['fire_base']));

const codexFnStart = html.indexOf('function renderMonsterCollection()');
const codexFnEnd = html.indexOf('let feedExpBusy', codexFnStart);
const codexFn = html.slice(codexFnStart, codexFnEnd);
assert(codexFn.includes('codexViewerIsAdmin()'), 'codex uses the shared admin check');
assert(!codexFn.includes("nick === 'mr to'") && !codexFn.includes("nick === 'yin'"), 'codex does not add a second nickname allowlist');
assert(html.includes('function codexViewerIsAdmin()') && html.includes('return !!(currentUser && currentUser.isAdmin);'), 'admin codex flag is currentUser.isAdmin');
const loginFnStart = html.indexOf('function loginUserSuccess(');
const loginFnEnd = html.indexOf('function logout(', loginFnStart);
assert(html.slice(loginFnStart, loginFnEnd).includes('isBuiltInAdmin('), 'login still promotes the built-in admins with isBuiltInAdmin');
assert(html.slice(html.indexOf('function logout('), html.indexOf('function saveCurrentUserData(', html.indexOf('function logout('))).includes('closeCardZoomModal()'), 'logout closes the codex detail view');

const baseIds = Object.keys(ELEMENTAL);
const shanBeasts = api.shanhai;
const starBeasts = api.star;
const seasonBeasts = api.seasons;
const eventBeasts = api.events || [];
const sanguoBeasts = api.sanguo || [];
const allIds = baseIds.concat(
  shanBeasts.map(function (b) { return b.id; }),
  seasonBeasts.map(function (b) { return b.id; }),
  starBeasts.map(function (b) { return b.id; }),
  eventBeasts.map(function (b) { return b.id; }),
  sanguoBeasts.map(function (b) { return b.id; })
);
const allNames = Object.values(ELEMENTAL).concat(
  shanBeasts.map(function (b) { return b.name; }),
  seasonBeasts.map(function (b) { return b.name; }),
  starBeasts.map(function (b) { return b.name; }),
  eventBeasts.map(function (b) { return b.name; }),
  sanguoBeasts.map(function (b) { return b.name; })
);

function reviewCount(rendered) {
  return rendered.split('data-codex-review="unowned"').length - 1;
}

function assertFullBook(rendered, label, ids, names) {
  const zooms = zoomIds(rendered);
  assert(zooms.length === ids.length * 2, label + ' has two previews per entry, got ' + zooms.length);
  ids.forEach(function (id, i) {
    const hits = zooms.filter(function (found) { return found === id; }).length;
    assert(hits === 2, label + ' previews ' + id + ' twice, got ' + hits);
    assert(rendered.indexOf(names[i]) !== -1, label + ' shows ' + names[i]);
  });
  assert(rendered.indexOf('尚未發現') === -1, label + ' is not the empty state');
  assert(reviewCount(rendered) === ids.length, label + ' marks every unowned entry for review');
  hiddenChrome.forEach(function (token) {
    assert(rendered.indexOf(token) === -1, label + ' has no locked chrome ' + token);
  });
}

function adminUser(ids, nickname) {
  const user = owns(ids);
  user.isAdmin = true;
  user.nickname = nickname;
  return user;
}

['mr to', 'yin'].forEach(function (nickname) {
  const book = paint(adminUser([], nickname), 'all');
  assertFullBook(book, nickname + ' 全部', allIds, allNames);
  assert(api.user().ownedMonsters.length === 0, nickname + ' review does not add monsters to the collection');
  assert(book.indexOf('season_aurelion.mp4?v=982656ff') !== -1 && book.indexOf('data-aurelion-motion="codex"') !== -1, nickname + ' unowned aurelion card uses the owner motion clip');
  assert(book.indexOf('凱薩爾') === -1, nickname + ' card keeps the poster name');
});

const adminMythic = paint(adminUser([], 'mr to'), 'mythic');
const mythicIds = shanBeasts.map(function (b) { return b.id; }).concat(['season_kirin', 'season_zhaoyun']);
const mythicNames = shanBeasts.map(function (b) { return b.name; }).concat(['聖光麒麟', '虎威將軍・趙雲']);
assertFullBook(adminMythic, 'admin 山海經', mythicIds, mythicNames);
assert(adminMythic.indexOf('賽季神獸 · S3') !== -1, 'admin unowned zhaoyun card is marked S3');
assertHidden(adminMythic, 'admin 山海經 excludes other series', Object.values(STAR).concat(Object.values(ELEMENTAL), ['聖光龍王・奧瑞利安', '艾爾德EX']), Object.keys(STAR).concat(baseIds, ['season_aurelion', 'xmas_elden_ex']), true);

const adminStar = paint(adminUser([], 'yin'), 'star-trail');
const starIds = starBeasts.map(function (b) { return b.id; }).concat(['season_aurelion', 'xmas_elden_ex']);
const starNames = starBeasts.map(function (b) { return b.name; }).concat(['聖光龍王・奧瑞利安', '艾爾德EX']);
assertFullBook(adminStar, 'admin 星軌', starIds, starNames);
assert(adminStar.indexOf('賽季神獸 · S2') !== -1, 'admin unowned aurelion card is marked S2');
assert(adminStar.indexOf('data-aurelion-motion="codex"') !== -1, 'admin unowned aurelion card embeds the motion clip');
assertHidden(adminStar, 'admin 星軌 excludes other series', Object.values(SHAN).concat(Object.values(ELEMENTAL), ['聖光麒麟', '虎威將軍・趙雲']), Object.keys(SHAN).concat(baseIds, ['season_kirin', 'season_zhaoyun']), true);

const adminLines = paint(adminUser([], 'mr to'), 'elemental');
assertFullBook(adminLines, 'admin 八屬性', baseIds, Object.values(ELEMENTAL));
assertHidden(adminLines, 'admin 八屬性 excludes other series', Object.values(SHAN).concat(Object.values(STAR), ['聖光麒麟', '聖光龍王・奧瑞利安', '虎威將軍・趙雲', '艾爾德EX']), Object.keys(SHAN).concat(Object.keys(STAR), ['season_kirin', 'season_aurelion', 'season_zhaoyun', 'xmas_elden_ex']), true);

const adminPartial = adminUser(['fire_base'], 'yin');
adminPartial.ownedMonsters[0].level = 35;
const adminEvo = paint(adminPartial, 'elemental');
assert(adminEvo.indexOf('火鳳凰') !== -1 && adminEvo.indexOf('Lv. 35') !== -1, 'admin keeps the owned evolution stage');
assert(adminEvo.indexOf("feedExpPack('fire_base')") !== -1, 'admin can still feed an owned line');
assert(adminEvo.indexOf("feedExpPack('water_base')") === -1, 'admin review does not attach feed actions to an unowned line');
assert(reviewCount(adminEvo) === baseIds.length - 1, 'admin review marks only the unowned lines');
assert(adminEvo.indexOf('水滴龜') !== -1 && adminEvo.indexOf('天使幼雛') !== -1, 'admin still sees the unowned evolution lines');
assert(api.user().ownedMonsters.length === 1 && api.user().ownedMonsters[0].id === 'fire_base' && api.user().ownedMonsters[0].level === 35, 'review leaves the owned level untouched');

const yinStudent = owns(['fire_base']);
yinStudent.nickname = 'yin';
yinStudent.isAdmin = false;
const yinHidden = paint(yinStudent, 'all');
assert(yinHidden.indexOf('火寶寶') !== -1, 'nickname yin without isAdmin still sees owned entries');
assertHidden(yinHidden, 'yin without isAdmin', Object.values(SHAN).concat(Object.values(STAR), ['水滴龜', '聖光麒麟', '聖光龍王・奧瑞利安', '虎威將軍・趙雲', '艾爾德EX']), Object.keys(SHAN).concat(Object.keys(STAR), ['water_base', 'season_kirin', 'season_aurelion', 'season_zhaoyun', 'xmas_elden_ex']));
assert(yinHidden.indexOf('season_aurelion.mp4') === -1, 'non-admin unowned aurelion does not embed the motion clip');

function zoomHtml() {
  const el = game.__els['zoom-card-content'];
  return el ? (el.innerHTML || '') : '';
}

api.setUser(owns(['sh1']));
api.open('season_aurelion', 1);
assert(zoomHtml() === '', 'student detail refuses an unowned aurelion entry');
assert(zoomHtml().indexOf('season_aurelion.mp4') === -1, 'student detail does not embed the unowned motion clip');
api.open('sh2', 1);
assert(zoomHtml().indexOf('帝江') === -1, 'student detail refuses an unowned shan hai entry');
api.open('sh1', 12);
assert(zoomHtml().indexOf('青龍') !== -1, 'student detail still opens an owned entry');
api.closeZoom();
assert(zoomHtml() === '', 'closing the detail clears the owned entry');

api.setUser(adminUser([], 'mr to'));
api.open('season_aurelion', 1);
const adminLore = zoomHtml();
assert(adminLore.indexOf('聖光龍王・奧瑞利安') !== -1, 'admin detail shows the unowned season entry');
assert(adminLore.indexOf('data-aurelion-motion="lore"') !== -1 && adminLore.indexOf('season_aurelion.mp4?v=982656ff') !== -1, 'admin lore uses the owner motion clip');
assert(adminLore.indexOf('凱薩爾在白金帝國') !== -1, 'admin lore includes the season story');
api.setUser(owns(['fire_base']));
api.open('season_aurelion', 1);
assert(zoomHtml() === '', 'a student open clears an admin lore view they cannot own');
api.setUser(owns(['season_aurelion']));
api.open('season_aurelion', 1);
assert(zoomHtml().indexOf('data-aurelion-motion="lore"') !== -1, 'an owner still opens the season lore');

api.setUser(owns(['sh1']));
api.open('season_zhaoyun', 1);
assert(zoomHtml() === '', 'student detail refuses an unowned zhaoyun entry');
assert(zoomHtml().indexOf('season_zhaoyun.mp4') === -1, 'student detail does not embed unowned zhaoyun mp4');
api.setUser(adminUser([], 'mr to'));
api.open('season_zhaoyun', 1);
assert(zoomHtml().indexOf('data-aurelion-motion="detail"') !== -1 && zoomHtml().indexOf('season_zhaoyun.mp4?v=15fb26e7') !== -1, 'admin detail plays zhaoyun motion clip');
api.setUser(owns(['season_zhaoyun']));
api.open('season_zhaoyun', 1);
assert(zoomHtml().indexOf('data-aurelion-motion="detail"') !== -1 && zoomHtml().indexOf('season_zhaoyun.mp4?v=15fb26e7') !== -1, 'owner detail plays zhaoyun motion clip');
api.closeZoom();

api.setUser(owns(['sh1']));
api.open('xmas_elden_ex', 1);
assert(zoomHtml() === '', 'student detail refuses an unowned xmas_elden_ex entry');
assert(zoomHtml().indexOf('xmas-elden-ex.mp4') === -1, 'student detail does not embed unowned xmas_elden_ex mp4');
api.setUser(adminUser([], 'mr to'));
api.open('xmas_elden_ex', 1);
assert(zoomHtml().indexOf('xmas-elden-ex.mp4?v=4138611b') !== -1, 'admin detail plays xmas_elden_ex motion clip');
api.setUser(owns(['xmas_elden_ex']));
api.open('xmas_elden_ex', 1);
assert(zoomHtml().indexOf('xmas-elden-ex.mp4?v=4138611b') !== -1, 'owner detail plays xmas_elden_ex motion clip');
api.closeZoom();

// 三國英傑分頁：學生未擁有唔顯示／唔洩漏影片；擁有後只顯示自己擁有嘅卡；管理員可檢視全部 15 張
const guestSanguo = paint(null, 'sanguo');
assert(guestSanguo.trim() === '尚未發現此系列', 'guest sanguo tab shows empty state');
assert(guestSanguo.indexOf('ssr_god_') === -1 && guestSanguo.indexOf('sg_guanyu') === -1, 'guest sanguo tab leaks no ids or SSR videos');

const stuSanguo = paint(owns(['sg_guanyu', 'fire_base']), 'sanguo');
assertVisible(stuSanguo, 'student sanguo', '關羽', 'sg_guanyu');
assert(stuSanguo.indexOf('神‧劉備') === -1 && stuSanguo.indexOf('ssr_god_liubei.mp4') === -1 && stuSanguo.indexOf('火寶寶') === -1, 'student sanguo tab hides unowned generals, SSR videos, and other series');

api.setUser(owns(['sg_guanyu']));
api.open('sg_god_liubei', 1);
assert(zoomHtml() === '' && zoomHtml().indexOf('ssr_god_liubei.mp4') === -1, 'student detail refuses unowned sg_god_liubei');
api.setUser(owns(['sg_god_liubei']));
api.open('sg_god_liubei', 1);
assert(zoomHtml().indexOf('ssr_god_liubei.mp4?v=715e6e01') !== -1, 'owner detail plays sg_god_liubei motion clip');
api.closeZoom();

const adminSanguo = paint(adminUser([], 'yin'), 'sanguo');
assertFullBook(adminSanguo, 'admin 三國英傑', sanguoBeasts.map(b => b.id), sanguoBeasts.map(b => b.name));
assert(adminSanguo.indexOf('ssr_god_caocao.mp4?v=e4dd3594') !== -1, 'admin sanguo tab embeds animated SSR clip');

const afterAdmin = paint(null, 'star-trail');
assert(afterAdmin.trim() === '尚未發現此系列', 'guest star tab stays empty after an admin review');
assert(afterAdmin.indexOf('season_aurelion.mp4') === -1, 'guest star tab does not keep the admin motion clip');
assertHidden(afterAdmin, 'guest after admin', Object.values(STAR).concat(['聖光龍王・奧瑞利安', '艾爾德EX']), Object.keys(STAR).concat(['season_aurelion', 'xmas_elden_ex']));

if (process.exitCode) {
  console.error('codex ownership checks failed');
  process.exit(process.exitCode);
}
console.log('codex ownership checks passed');
