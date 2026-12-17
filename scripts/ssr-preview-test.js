/**
 * Preview SSR roster, per-monster rates, and SR ten-pull pity.
 * node scripts/ssr-preview-test.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = require('./read-site-source').readCombinedIndexHtml(root);

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

function fileHash(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex').slice(0, 8);
}

const SSR = {
  sh15: { name: '青龍EX', element: 'grass', hp: 272, atk: 134, def: 110, spd: 120, total: 636, skill: '青木破軍龍吟！', file: 'sh15-qinglong-ex' },
  sh16: { name: '白虎', element: 'rock', hp: 258, atk: 132, def: 126, spd: 104, total: 620, skill: '白虎裂甲一擊！', file: 'sh16-baihu' },
  sh17: { name: '玄武', element: 'water', hp: 298, atk: 112, def: 132, spd: 88, total: 630, skill: '玄武玄甲守護！', file: 'sh17-xuanwu' },
  sh18: { name: '朱雀', element: 'fire', hp: 248, atk: 140, def: 98, spd: 130, total: 616, skill: '朱雀炎羽焚天！', file: 'sh18-zhuque' },
  st_silvas: { name: '荒野賢者：希爾瓦斯', element: 'grass', hp: 295, atk: 118, def: 128, spd: 90, total: 631, skill: '暴熊森怒一擊！', file: 'st-silvas' },
  st_calista: { name: '聖穹樞機：卡莉斯塔', element: 'holy', hp: 258, atk: 128, def: 130, spd: 108, total: 624, skill: '天秤神光裁決！', file: 'st-calista' },
  st_baiqian: { name: '醉風武僧：白乾', element: 'fight', hp: 250, atk: 138, def: 100, spd: 130, total: 618, skill: '濁酒一杖破塵！', file: 'st-baiqian' },
  st_noctis: { name: '永夜幻刃：諾克提斯', element: 'psy', hp: 240, atk: 144, def: 98, spd: 134, total: 616, skill: '暗影終局一刃！', file: 'st-noctis' }
};

const OLD_SHAN = ['sh1', 'sh2', 'sh3', 'sh4', 'sh5', 'sh6', 'sh9', 'sh10', 'sh11', 'sh12', 'sh13'];
const OLD_STAR = ['st_elden', 'st_elijah', 'st_fey', 'st_lucia', 'st_malakor', 'st_noah', 'st_selina', 'st_serafina', 'st_thorin', 'st_warwick'];

function makeEl() {
  const el = {
    hidden: false,
    innerText: '',
    textContent: '',
    className: '',
    title: '',
    style: {},
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    appendChild(child) { this.children.push(child); return child; },
    addEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    focus() {}
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) { this._html = String(v); this.children = []; }
  });
  return el;
}

function loadGame() {
  const els = Object.create(null);
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math: Object.assign(Object.create(Math), { random() { return sandbox.__random(); } }),
    JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp,
    parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    URL, URLSearchParams,
    alert() {},
    confirm() { return false; },
    fetch: async function () { return { ok: false, status: 0, text: async function () { return '{"ok":false}'; } }; },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    performance: { now() { return 0; } },
    navigator: { userAgent: 'node-ssr-preview' },
    __random() { return 0; },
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
  const script = html.slice(scriptStart, scriptEnd) + `
    globalThis.__test = {
      setUser(u) { currentUser = u; },
      user() { return currentUser; },
      setSeries(s) { activeGachaSeries = s; },
      setFilter(f) { currentFilter = f; },
      shan: SHANHAIJING_BEASTS,
      star: STAR_TRAIL_BEASTS,
      seasons: SEASON_LIMITED_BEASTS,
      images: BEAST_IMAGES,
      motion: SSR_MOTION,
      runtime: getMonsterRuntimeData,
      rates: gachaRateTable,
      pick: pickWeightedGachaRow,
      pity: pickGuaranteedSr,
      portrait: teamPortraitHtml,
      art: renderMonsterElement,
      battleArt: renderBattleMonsterElement,
      render: renderMonsterCollection,
      open: openCardZoomModal,
      draw: drawGacha
    };
  `;
  vm.runInContext(script, sandbox, { filename: 'index.html' });
  sandbox.__els = els;
  return sandbox;
}

function cardHtml(game) {
  const el = game.__els['monster-collection-grid'];
  return (el.children || []).map(function (child) { return child._html || child.innerHTML || ''; }).join('\n');
}

const game = loadGame();
const api = game.__test;
const shan = api.shan;
const star = api.star;
const seasons = api.seasons;

assert(!shan.some(function (b) { return b.id === 'sh7' || b.id === 'sh8' || b.id === 'sh14'; }), 'retired sh7/sh8 and 狰 sh14 stay out');
assert(star.some(function (b) { return b.id === 'st_warwick' && b.element === 'fire' && b.rarity === 'SR'; }), '沃里克 is a fire SR in STAR_TRAIL_BEASTS');
assert(!shan.concat(star, seasons).some(function (b) { return b.name === '凱薩爾' || b.id === 'kaisar' || b.name === '狰'; }), '凱薩爾 and 狰 are not collectible');
assert(seasons.every(function (b) { return b.rarity !== 'SSR' && b.rarity !== 'SR'; }), 'season cards are not SR or SSR');

const sh1 = shan.find(function (b) { return b.id === 'sh1'; });
assert(sh1 && sh1.name === '青龍' && sh1.element === 'water' && sh1.rarity === 'SR', '青龍EX does not replace water 青龍');

OLD_SHAN.forEach(function (id) {
  const beast = shan.find(function (b) { return b.id === id; });
  assert(beast && beast.rarity === 'SR', id + ' is SR');
  assert((beast.hp + beast.atk + beast.def + beast.spd) <= 585, id + ' stays at or under the old ceiling');
});
OLD_STAR.forEach(function (id) {
  const beast = star.find(function (b) { return b.id === id; });
  assert(beast && beast.rarity === 'SR', id + ' is SR');
  assert((beast.hp + beast.atk + beast.def + beast.spd) <= 585, id + ' stays at or under the old ceiling');
});

Object.keys(SSR).forEach(function (id) {
  const spec = SSR[id];
  const pool = id.indexOf('st_') === 0 ? star : shan;
  const beast = pool.find(function (b) { return b.id === id; });
  assert(beast && beast.rarity === 'SSR', id + ' is SSR');
  assert(beast.name === spec.name, id + ' display name');
  assert(beast.element === spec.element, id + ' element');
  assert(beast.hp === spec.hp && beast.atk === spec.atk && beast.def === spec.def && beast.spd === spec.spd, id + ' stored stats');
  assert(beast.hp + beast.atk + beast.def + beast.spd === spec.total && spec.total > 585, id + ' level-1 total ' + spec.total);
  assert(beast.skillText === spec.skill, id + ' skill line');
  const runtime = api.runtime(id, 1);
  assert(runtime.rarity === 'SSR' && runtime.isMythic === true, id + ' runtime rarity');
  assert(runtime.hp + runtime.atk + runtime.def + runtime.spd === spec.total, id + ' runtime total');
  ['mp4', 'jpg', '-poster.jpg'].forEach(function (suffix) {
    const rel = 'assets/monsters/ssr/' + spec.file + (suffix === 'mp4' ? '.mp4' : suffix === 'jpg' ? '.jpg' : suffix);
    const hash = fileHash(rel);
    assert(html.includes(rel + '?v=' + hash), rel + ' cache-bust ' + hash);
    assert(fs.statSync(path.join(root, rel)).size < 3 * 1024 * 1024, rel + ' stays under 3MB');
  });
  assert(api.images[id].indexOf(spec.file + '.jpg?v=') !== -1, id + ' battle still is the jpg');
  assert(api.motion[id].video.indexOf(spec.file + '.mp4?v=') !== -1, id + ' motion video');
  assert(api.motion[id].poster.indexOf(spec.file + '-poster.jpg?v=') !== -1, id + ' team poster');
  const still = fs.readFileSync(path.join(root, 'assets/monsters/ssr/' + spec.file + '.jpg'));
  assert(still.readUInt16BE(still.indexOf(Buffer.from([0xff, 0xc0])) + 5) === 720, id + ' still is 720 square height');
  assert(still.readUInt16BE(still.indexOf(Buffer.from([0xff, 0xc0])) + 7) === 720, id + ' still is 720 square width');
});
assert(!html.includes('season-lore__portrait--contain'), 'SSR detail portrait does not letterbox');
assert(html.includes("ssrMotionTag(runtimeData.id, 'codex', 'monster-art monster-art--cover"), 'codex SSR clip covers the square');
assert(html.includes("ssrMotionTag(runtimeData.id, 'detail', 'monster-art monster-art--cover"), 'non-lore detail covers the square');
assert(html.includes("ssrMotionTag(runtimeData.id, 'detail', 'season-lore__portrait season-lore__portrait--cover"), 'lore detail covers the square');

['sh15', 'sh16', 'sh17', 'sh18'].forEach(function (id) {
  const beast = shan.find(function (b) { return b.id === id; });
  assert(beast.desc.indexOf('遊戲設計草稿') !== -1, id + ' copy stays a game-design draft');
  assert(!beast.lore, id + ' does not invent a shan-hai story');
});

const silvas = star.find(function (b) { return b.id === 'st_silvas'; });
assert(silvas.lore && silvas.lore.story.indexOf('精靈議會最古老的德魯伊導師') !== -1, 'silvas uses the supplied story');
assert(silvas.lore.creed.indexOf('草木知生亦知死') !== -1, 'silvas creed');
assert(silvas.lore.bonds.some(function (bond) { return bond.name === '菲雅' && bond.name !== '凱薩爾'; }), 'silvas bonds stay on the supplied partners');
const calista = star.find(function (b) { return b.id === 'st_calista'; });
assert(calista.lore.bonds.some(function (bond) { return bond.name === '凱薩爾'; }), 'calista lore may name 凱薩爾');
assert(calista.lore.story.indexOf('國王凱薩爾的王權') !== -1, 'calista story keeps the supplied line');
const baiqian = star.find(function (b) { return b.id === 'st_baiqian'; });
assert(baiqian.lore.bonds.some(function (bond) { return bond.name === '沃里克'; }) && star.some(function (b) { return b.id === 'st_warwick' && b.name === '沃里克'; }), '沃里克 appears in lore and star-trail SR roster');
const noctis = star.find(function (b) { return b.id === 'st_noctis'; });
assert(noctis.lore.bonds.some(function (bond) { return bond.name === '馬爾科斯'; }), 'noctis bond with 馬爾科斯');

function sumPpm(rows) {
  return rows.reduce(function (sum, row) { return sum + row.ppm; }, 0);
}
function rowsOf(series, rarity) {
  return api.rates(series).filter(function (row) { return row.rarity === rarity; });
}

['shanhaijing', 'star-trail'].forEach(function (series) {
  const table = api.rates(series);
  assert(sumPpm(table) === 1000000, series + ' probabilities sum to 100%');
  const ssr = rowsOf(series, 'SSR');
  const sr = rowsOf(series, 'SR');
  assert(ssr.length === 4 && ssr.every(function (row) { return row.ppm === 3000; }), series + ' SSR is 0.3% each');
  assert(sr.every(function (row) { return row.ppm === 5000; }), series + ' SR is 0.5% each');
  const bases = table.filter(function (row) { return row.rarity === 'R'; });
  assert(bases.length === 8, series + ' remainder is the 8 R lines');
  const basePpm = bases[0].ppm;
  assert(bases.every(function (row) { return row.ppm === basePpm; }), series + ' base cards split the remainder evenly');
  assert(!table.some(function (row) { return String(row.id).indexOf('season_') === 0; }), series + ' does not include season cards');
});
assert(rowsOf('shanhaijing', 'SR').length === 11, 'shan hai SR count');
assert(rowsOf('star-trail', 'SR').length === 10, 'star-trail SR count');
const shanBases = api.rates('shanhaijing').filter(function (row) { return row.rarity === 'R'; });
const starBases = api.rates('star-trail').filter(function (row) { return row.rarity === 'R'; });
const R_LINES = ['fire_base', 'water_base', 'grass_base', 'thunder_base', 'fight_base', 'rock_base', 'psy_base', 'holy_base'];
R_LINES.forEach(function (id) {
  [1, 10, 30].forEach(function (level) {
    const runtime = api.runtime(id, level);
    assert(runtime.rarity === 'R' && runtime.isMythic === false && runtime.id === id, id + ' Lv.' + level + ' stays R');
  });
});
assert(api.runtime('fire_base', 1).name === '火寶寶' && api.runtime('fire_base', 10).name === '火豬' && api.runtime('fire_base', 30).name === '火鳳凰', 'fire line stages stay the same card');
assert(html.includes('R 共 93.3%（8 條）') && html.includes('R 共 93.8%（8 條）'), 'rate copy names the R share');
assert(html.indexOf('基礎卡') === -1, 'rate copy no longer says only 基礎卡');
assert(shanBases[0].ppm === 116625 && sumPpm(shanBases) === 933000, 'shan hai base share is 93.3%');
assert(starBases[0].ppm === 117250 && sumPpm(starBases) === 938000, 'star-trail base share is 93.8%');

function ticketRand(ticket) {
  return function () { return (ticket + 0.5) / 1000000; };
}
assert(api.pick('shanhaijing', ticketRand(0)).id === 'sh1', 'first shan hai weight is still 青龍');
assert(api.pick('shanhaijing', ticketRand(55000)).id === 'sh15', 'shan hai SSR starts at 5.5%');
assert(api.pick('star-trail', ticketRand(0)).id === 'st_elden', 'first star weight is still 艾爾德');
assert(api.pick('star-trail', ticketRand(50000)).id === 'st_silvas', 'star SSR starts after the ten SR');
assert(api.pity('shanhaijing', function () { return 0; }).id === 'sh1', 'pity slot can be the first SR');
assert(api.pity('star-trail', function () { return 0.5; }).id === 'st_noah', 'pity slot at 0.5 is 諾亞 among ten SR');
['shanhaijing', 'star-trail'].forEach(function (series) {
  for (let i = 0; i < 20; i++) {
    const forced = api.pity(series, function () { return i / 20; });
    assert(forced.rarity !== 'SSR' && forced.rarity === 'SR', series + ' pity never awards SSR');
  }
});

const portrait = api.portrait(api.runtime('sh15', 1));
assert(portrait.indexOf('monster-art--cover') !== -1 && portrait.indexOf('sh15-qinglong-ex-poster.jpg?v=92c50edc') !== -1 && portrait.indexOf('.mp4') === -1, 'team pick covers the square poster');
const battle = api.art('sh15', '青龍EX');
assert(battle.indexOf('sh15-qinglong-ex.jpg?v=92c50edc') !== -1 && battle.indexOf('.mp4') === -1, 'battle portrait helper stays on the square jpg');
Object.keys(SSR).forEach(function (id) {
  const spec = SSR[id];
  const battleVid = api.battleArt(id, spec.name);
  assert(
    battleVid.indexOf('<video') !== -1 &&
    battleVid.indexOf('data-ssr-motion="battle"') !== -1 &&
    battleVid.indexOf(spec.file + '.mp4?v=') !== -1,
    id + ' battle circle helper emits muted motion video'
  );
});
const mainCssSrc = fs.readFileSync(path.join(root, 'main.css'), 'utf8');
assert(
  mainCssSrc.includes('#player-svg-container > video') &&
  mainCssSrc.includes('#enemy-svg-container > video') &&
  /\.neon-avatar-frame\s*>\s*#player-svg-container\s*>\s*img,\s*\.neon-avatar-frame\s*>\s*#enemy-svg-container\s*>\s*img,\s*\.neon-avatar-frame\s*>\s*#player-svg-container\s*>\s*video,\s*\.neon-avatar-frame\s*>\s*#enemy-svg-container\s*>\s*video\s*\{[^}]*object-fit:\s*cover[^}]*border-radius:\s*50%/.test(mainCssSrc),
  'main.css circular cover crop covers battle > video elements'
);

api.setUser({
  nickname: 'r-line',
  isAdmin: false,
  ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }]
});
api.setFilter('elemental');
api.render();
const baby = cardHtml(game);
assert(baby.indexOf('火寶寶') !== -1 && baby.indexOf('rarity-badge--r') !== -1 && baby.indexOf('>R<') !== -1, '火寶寶 card shows the R badge');
api.setUser({
  nickname: 'r-line',
  isAdmin: false,
  ownedMonsters: [{ id: 'fire_base', level: 35, exp: 0 }]
});
api.render();
const phoenix = cardHtml(game);
assert(phoenix.indexOf('火鳳凰') !== -1 && phoenix.indexOf('rarity-badge--r') !== -1 && phoenix.indexOf('rarity-badge--sr') === -1, '火鳳凰 stays R on the same card');

api.setUser({
  nickname: '訪客',
  isAdmin: false,
  ownedMonsters: [{ id: 'sh1', level: 1, exp: 0 }]
});
api.setFilter('all');
api.render();
const student = cardHtml(game);
assert(student.indexOf('青龍EX') === -1 && student.indexOf('.mp4') === -1, 'student collection hides unowned SSR clips');
assert(student.indexOf('rarity-badge--sr') !== -1, 'owned SR card shows an SR badge');

api.setUser({ nickname: 'mr to', isAdmin: true, ownedMonsters: [] });
api.setFilter('mythic');
api.render();
const adminShan = cardHtml(game);
assert(adminShan.indexOf('青龍EX') !== -1 && adminShan.indexOf('rarity-badge--ssr') !== -1, 'admin codex shows the SSR badge');
assert(adminShan.indexOf('data-ssr-motion="codex"') !== -1 && adminShan.indexOf('sh15-qinglong-ex.mp4?v=263bcb7b') !== -1, 'admin codex embeds the motion clip');
assert(adminShan.indexOf('凱薩爾') === -1, 'codex cards do not print 凱薩爾');

api.open('st_calista', 1);
const lore = game.__els['zoom-card-content']._html || '';
assert(lore.indexOf('data-ssr-motion="detail"') !== -1 && lore.indexOf('st-calista.mp4?v=d8191b2f') !== -1, 'card detail plays the motion art');
assert(lore.indexOf('國王凱薩爾的王權') !== -1, 'detail lore keeps the supplied calista story');

api.setUser({ nickname: 'student', isAdmin: false, gold: 5000, expPacks: 0, ownedMonsters: [] });
api.setSeries('shanhaijing');
game.__random = function () { return 0; };
api.draw(1);
assert(api.user().ownedMonsters.some(function (m) { return m.id === 'sh1'; }), 'a zero roll still grants SR 青龍, not SSR');
const gachaCards = (game.__els['gacha-results-grid'] && game.__els['gacha-results-grid'].children) || [];
assert(gachaCards.length === 1 && gachaCards[0].className.indexOf('gacha-result-card--sr') !== -1, 'SR gacha result card uses blue backlight class');
assert(html.indexOf('.gacha-result-card--sr {') !== -1 && html.indexOf('rgba(56, 189, 248, 0.34)') !== -1, 'SR card CSS uses blue radial backlight');
assert(html.indexOf('.gacha-result-card--ssr {') !== -1 && html.indexOf('rgba(239, 68, 68, 0.85)') !== -1, 'SSR card CSS uses red radial backlight');
assert(html.indexOf('#view-monsters #monster-collection-grid > .glass-card.codex-card--ssr {') !== -1 && html.indexOf('rgba(255, 236, 238, 0.96)') !== -1 && html.indexOf('animation: none;') !== -1, 'codex SSR card uses light red background without glow');

// SSR shard exchange: 100 matching element shards (with universal top-up) grants chosen SSR
assert(html.indexOf('id="gacha-shard-exchange"') !== -1 && html.indexOf('100 張對應屬性碎片換 1 張 SSR') !== -1, 'gacha shard exchange section exists');
api.setUser({
  nickname: 'shard_tester',
  isAdmin: false,
  gold: 0,
  expPacks: 0,
  ownedMonsters: [],
  ssrShards: { fire: 0, water: 0, grass: 90, rock: 0, holy: 0, fight: 0, psy: 0, universal: 15 }
});
const redeemed = game.redeemSsrWithShards('st_silvas');
assert(redeemed === true, 'redeemSsrWithShards succeeds with 90 grass + 15 universal');
assert(api.user().ownedMonsters.some(function (m) { return m.id === 'st_silvas'; }), 'redeemSsrWithShards grants chosen grass SSR st_silvas');
assert(api.user().ssrShards.grass === 0 && api.user().ssrShards.universal === 5, 'redeemSsrWithShards deducts element shards first then universal');

// Duplicate SSR (+10 universal shards), duplicate SR (+2 universal shards), duplicate R (+5 EXP packs)
api.setUser({
  nickname: 'dup_tester',
  isAdmin: false,
  gold: 2000,
  expPacks: 0,
  ownedMonsters: [
    { id: 'sh1', level: 1, exp: 0 },
    { id: 'sh15', level: 1, exp: 0 },
    { id: 'fire_base', level: 1, exp: 0 },
    { id: 'water_base', level: 1, exp: 0 },
    { id: 'grass_base', level: 1, exp: 0 },
    { id: 'thunder_base', level: 1, exp: 0 },
    { id: 'fight_base', level: 1, exp: 0 },
    { id: 'rock_base', level: 1, exp: 0 },
    { id: 'psy_base', level: 1, exp: 0 },
    { id: 'holy_base', level: 1, exp: 0 }
  ],
  ssrShards: { fire: 0, water: 0, grass: 0, rock: 0, holy: 0, fight: 0, psy: 0, universal: 0 }
});
api.setSeries('shanhaijing');
// 1) Duplicate SR (roll 0 -> sh1)
game.__random = function () { return 0; };
api.draw(1);
assert(api.user().ssrShards.universal === 2 && api.user().expPacks === 0, 'duplicate SR grants +2 universal shards and 0 EXP packs');
const dupSrCard = (game.__els['gacha-results-grid'] && game.__els['gacha-results-grid'].children[0]) || {};
assert((dupSrCard.innerHTML || '').indexOf('+2 萬用碎片') !== -1, 'duplicate SR result card displays +2 萬用碎片');

// 2) Duplicate SSR (roll 0.056 -> sh15, SSR starts at 5.5%)
game.__random = function () { return 0.056; };
api.draw(1);
assert(api.user().ssrShards.universal === 12 && api.user().expPacks === 0, 'duplicate SSR grants +10 universal shards (total 12) and 0 EXP packs');
const dupSsrCard = (game.__els['gacha-results-grid'] && game.__els['gacha-results-grid'].children[0]) || {};
assert((dupSsrCard.innerHTML || '').indexOf('+10 萬用碎片') !== -1, 'duplicate SSR result card displays +10 萬用碎片');

// 3) Duplicate R (roll 0.5 -> base elemental)
game.__random = function () { return 0.5; };
api.draw(1);
assert(api.user().ssrShards.universal === 12 && api.user().expPacks === 5, 'duplicate R still grants +5 EXP packs without universal shards');
const dupRCard = (game.__els['gacha-results-grid'] && game.__els['gacha-results-grid'].children[0]) || {};
assert((dupRCard.innerHTML || '').indexOf('+5 EXP包') !== -1, 'duplicate R result card displays +5 EXP包');

// 4) Codex large hero card stage (Option A: full-width square art with overlays, no front 4-stat grid)
assert(adminShan.indexOf('codex-art-stage') !== -1 && adminShan.indexOf('codex-art-stage__tl') !== -1 && adminShan.indexOf('codex-art-stage__lv') !== -1, 'codex card renders full-width hero stage with corner overlays');
assert(adminShan.indexOf('grid-cols-4') === -1, 'codex card omits front 4-stat grid (Option A)');

if (process.exitCode) {
  console.error('ssr preview checks failed');
  process.exit(process.exitCode);
}
console.log('ssr preview checks passed');
