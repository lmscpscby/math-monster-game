/**
 * 積分爭霸賽屬性戰場：檔案 SHA-256、cache-bust、stage key / element id 對應。
 * node scripts/ranked-stage-bg-test.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = require('./read-site-source').readCombinedIndexHtml(root);

const EXPECTED = {
  water: {
    file: 'assets/bg/ui-battle-stage-bg-water-1920.jpg',
    sha256: 'b1e1a36f61a51b55a3400cf396f9a6950bf0cd67ad54cfe072612db1ca16124b'
  },
  fire: {
    file: 'assets/bg/ui-battle-stage-bg-fire-1920.webp',
    sha256: '7d1d43d75ee790bb7d2bb970b2f4915cc8ff7b051fac416018f29a2c361954c4'
  },
  grass: {
    file: 'assets/bg/ui-battle-stage-bg-grass-1920.webp',
    sha256: '28eda4ce3b016806e9631bad91574535c1776f93653a706e0787629204ece4ac'
  },
  thunder: {
    file: 'assets/bg/ui-battle-stage-bg-thunder-1920.webp',
    sha256: '7240c4497431ddc17af4666f92efe2c6d0e765664e30cec8e737f791f28889fb'
  },
  fight: {
    file: 'assets/bg/ui-battle-stage-bg-fight-1920.webp',
    sha256: 'fa9831742ceecd4944b2f3b6caed9b69666c58f49d6466031c0c91955a83e3d1'
  },
  rock: {
    file: 'assets/bg/ui-battle-stage-bg-rock-1920.webp',
    sha256: '401210f3f2c04310c4a657137a06ff93e818b6a33f6755cb933a53eb6dada544'
  },
  psy: {
    file: 'assets/bg/ui-battle-stage-bg-psy-1920.webp',
    sha256: '2627e416948d7a94aec288c212984cfcd94dfd02fb707268a5bd1588b9f634af'
  },
  holy: {
    file: 'assets/bg/ui-battle-stage-bg-holy-1920.webp',
    sha256: 'd3ded2a4e9686ba83fcd9fbb5c41f0d84d26ea1d4ddd9c4feb29e0a4d4e14912'
  }
};

const NEW_BOSS_IMAGES = {
  boss_fight_ape: 'assets/monsters/fight/boss_fight_ape.webp',
  boss_fight_bull: 'assets/monsters/fight/boss_fight_bull.webp',
  boss_rock_wyrm: 'assets/monsters/rock/boss_rock_wyrm.webp',
  boss_psy_eye: 'assets/monsters/psy/boss_psy_eye.webp',
  boss_psy_sphinx: 'assets/monsters/psy/boss_psy_sphinx.webp',
  boss_holy_griffin: 'assets/monsters/holy/boss_holy_griffin.webp',
  boss_holy_seraph: 'assets/monsters/holy/boss_holy_seraph.webp'
};

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

Object.keys(EXPECTED).forEach(function (elementId) {
  const spec = EXPECTED[elementId];
  const bytes = fs.readFileSync(path.join(root, spec.file));
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  assert(sha === spec.sha256, elementId + ' SHA-256 ' + sha);
  assert(sha.slice(0, 8) === spec.sha256.slice(0, 8), elementId + ' cache key ' + sha.slice(0, 8));
  assert(html.includes("'" + spec.file + "'") || html.includes('"' + spec.file + '"'), 'index.html references ' + spec.file);
  assert(html.includes("v: '" + sha.slice(0, 8) + "'"), 'index.html cache-busts ' + elementId + ' with ?v=' + sha.slice(0, 8));
});

Object.keys(NEW_BOSS_IMAGES).forEach(function (bossKey) {
  const file = NEW_BOSS_IMAGES[bossKey];
  const bytes = fs.readFileSync(path.join(root, file));
  const sha8 = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  assert(html.includes(bossKey + ": '" + file + "?v=" + sha8 + "'"), 'BEAST_IMAGES registers ' + bossKey + ' with ?v=' + sha8);
});

const mainCss = fs.readFileSync(path.join(root, 'main.css'), 'utf8');
['fight', 'rock', 'psy', 'holy'].forEach(function (el) {
  const cardFile = 'assets/bg/ui-ranked-card-' + el + '-scenic-wide.webp';
  assert(fs.existsSync(path.join(root, cardFile)), 'scenic wide card exists: ' + cardFile);
  assert(mainCss.includes("url('" + cardFile + "')"), 'main.css references ' + cardFile);
  assert(html.includes('ranked-card--' + el), 'index.html renders ranked-card--' + el);
  assert(html.includes("startRankedBattle(") && html.includes("'" + el + "')"), 'index.html starts ranked battle for ' + el);
});
assert(html.includes('const RANKED_STAGE_BOSSES_BY_ELEMENT = {'), 'RANKED_STAGE_BOSSES_BY_ELEMENT is defined');

const poolStart = html.indexOf('const BATTLE_STAGE_BACKGROUNDS = [');
const poolEnd = html.indexOf('];', poolStart);
const pool = html.slice(poolStart, poolEnd);
Object.keys(EXPECTED).forEach(function (elementId) {
  assert(!pool.includes(path.basename(EXPECTED[elementId].file)), 'random pool excludes ' + elementId);
});
assert(pool.includes('ui-battle-stage-bg-1920.jpg'), 'random pool keeps parchment');
assert(!pool.includes('ui-battle-stage-bg-1920.png'), 'random pool drops the parchment png');
const parchmentFile = 'assets/bg/ui-battle-stage-bg-1920.jpg';
const parchmentSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, parchmentFile))).digest('hex');
const parchmentUrl = parchmentFile + '?v=' + parchmentSha.slice(0, 8);
assert(html.includes("background-image: url('" + parchmentUrl + "')"), '#pokemon-battle-arena.neon-stage uses ' + parchmentUrl);
assert(html.includes('poster="' + parchmentUrl + '"'), '#battle-bg-video poster uses ' + parchmentUrl);
assert(html.includes("const BATTLE_STAGE_PARCHMENT_VERSION = '" + parchmentSha.slice(0, 8) + "'"), 'parchment cache key matches sha256');
assert(html.includes("const BATTLE_STAGE_BG_VERSION = '20261110'"), 'thematic plates keep the shared cache key');
assert(!html.includes('ui-battle-stage-bg-1920.png'), 'parchment png is no longer referenced');
assert(pool.includes('ui-battle-stage-bg-forest-1920.webp'), 'random pool keeps forest');
assert(pool.includes('ui-battle-stage-bg-beach-1920.webp'), 'random pool keeps beach');
assert(pool.includes('ui-battle-stage-bg-volcano-1920.webp'), 'random pool keeps volcano');
assert(pool.includes('ui-battle-stage-bg-arena-1920.webp'), 'random pool keeps arena');

const markerA = 'const RANKED_STAGE_ELEMENT = {';
const markerB = '/* RANKED_ATTRIBUTE_STAGE_BG_END */';
const start = html.indexOf(markerA);
const end = html.indexOf(markerB);
assert(start >= 0 && end > start, 'ranked stage block markers');
const block = html.slice(start, end);

const context = { console, Number, String, Object };
vm.createContext(context);
vm.runInContext(block, context);

const cases = [
  [10, 'water'],
  ['10', 'water'],
  [20, 'fire'],
  [30, 'grass'],
  [40, 'thunder'],
  ['water', 'water'],
  ['fire', 'fire'],
  ['grass', 'grass'],
  ['thunder', 'thunder'],
  ['fight', 'fight'],
  ['rock', 'rock'],
  ['psy', 'psy'],
  ['holy', 'holy'],
  ['水', 'water'],
  ['火', 'fire'],
  ['草', 'grass'],
  ['雷', 'thunder'],
  ['格', 'fight'],
  ['格鬥', 'fight'],
  ['岩', 'rock'],
  ['岩石', 'rock'],
  ['念', 'psy'],
  ['念力', 'psy'],
  ['光', 'holy'],
  ['聖光', 'holy'],
  ['水系', 'water'],
  ['火系', 'fire'],
  ['草系', 'grass'],
  ['雷系', 'thunder'],
  ['格鬥系', 'fight'],
  ['岩石系', 'rock'],
  ['念力系', 'psy'],
  ['聖光系', 'holy'],
  ['WATER', 'water'],
  ['Thunder', 'thunder'],
  ['FIGHT', 'fight'],
  ['Rock', 'rock'],
  ['PSY', 'psy'],
  ['Holy', 'holy']
];

cases.forEach(function (pair) {
  const elementId = context.rankedElementId(pair[0]);
  const url = context.rankedAttributeStageUrl(pair[0]);
  const spec = EXPECTED[pair[1]];
  assert(elementId === pair[1], 'key ' + pair[0] + ' → ' + elementId);
  assert(url === spec.file + '?v=' + spec.sha256.slice(0, 8), 'url for ' + pair[0] + ' is ' + url);
});

[15, '', null, '雷電', 'dark'].forEach(function (key) {
  assert(context.rankedElementId(key) === '', 'non-attribute key ' + key + ' is unmapped');
  assert(context.rankedAttributeStageUrl(key) === '', 'non-attribute key ' + key + ' has no plate');
});

const entryFn = html.slice(html.indexOf('function applyBattleStageForEntry'), html.indexOf('function prefersReducedMotion'));
const beforeRandom = entryFn.slice(0, entryFn.indexOf('applyRandomBattleStage()'));
assert(entryFn.includes('const elementId = fromBoss || fromStage;'), 'ranked entry resolves boss element before stage tier');
assert(entryFn.includes('applyRankedAttributeBattleStage(elementId)'), 'ranked entry applies the attribute plate');
assert(beforeRandom.includes('if (elementId)') && beforeRandom.includes('return;'), 'ranked attribute entry returns before the random pool');
assert(entryFn.trim().endsWith('applyRandomBattleStage();\n        }'), 'random pool is only the non-attribute fallback');

const startBattle = html.slice(html.indexOf('function startBattleWithSelectedTeam'), html.indexOf('function setupRankedBossEnemy'));
assert(startBattle.includes('applyBattleStageForEntry()'), 'battle entry uses applyBattleStageForEntry');
assert(!startBattle.includes('applyRandomBattleStage()'), 'battle entry does not call applyRandomBattleStage directly');

if (process.exitCode) {
  console.error('ranked stage background checks failed');
} else {
  console.log('ranked stage background checks passed');
}
