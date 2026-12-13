/**
 * 聖光龍王動態立繪：只喺圖鑑卡、故事放大、大廳 S2 走馬燈播。
 * 戰鬥圓框仍然用 BEAST_IMAGES 嘅官方 JPG。組隊肖像用海報靜幀，未顯示唔下載 mp4。
 * node scripts/aurelion-motion-test.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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

function fileHash(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex').slice(0, 8);
}

assert(fileHash('assets/monsters/season_aurelion.mp4') === '982656ff', 'mp4 bytes stay the approved file');
assert(fileHash('assets/monsters/season_aurelion_poster.jpg') === '50ddf4a6', 'poster bytes stay the mid-loop still');
assert(fileHash('assets/bg/ui-lobby-s2-badge.png') === '6220ebd8', 'badge bytes stay the cut-out seal');

const renderFn = html.slice(html.indexOf('function renderMonsterElement'), html.indexOf('function lockAurelionMuted'));
assert(renderFn.includes('BEAST_IMAGES[imgKey]'), 'shared portrait helper reads BEAST_IMAGES');
assert(!renderFn.includes('.mp4'), 'shared portrait helper does not emit the video');

const motionReduced = { current: false };
function klass(names) {
  const set = new Set(names || []);
  return {
    contains(name) { return set.has(name); },
    add(name) { set.add(name); },
    remove(name) { set.delete(name); },
    toggle() {}
  };
}

function makeEl() {
  return {
    classList: klass(),
    className: '',
    style: {},
    hidden: false,
    dataset: {},
    setAttribute() {},
    getAttribute() { return null; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    appendChild() {},
    focus() {}
  };
}

function makeVideo(kind, opts) {
  opts = opts || {};
  const attrs = {
    'data-aurelion-motion': kind,
    'data-src': 'assets/monsters/season_aurelion.mp4?v=982656ff'
  };
  const video = {
    muted: false,
    defaultMuted: false,
    volume: 1,
    paused: true,
    played: 0,
    loaded: 0,
    dataset: {},
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    setAttribute(name, value) { attrs[name] = String(value); },
    removeAttribute(name) { delete attrs[name]; },
    addEventListener() {},
    pause() { this.paused = true; },
    play() { this.played += 1; this.paused = false; return { catch() {} }; },
    load() { this.loaded += 1; },
    closest(sel) {
      if (sel === '[inert]') return opts.inert ? { inert: true } : null;
      if (sel === '[data-lobby-slide]') return { classList: klass(opts.active ? ['is-active'] : []) };
      return null;
    }
  };
  Object.defineProperty(video, 'src', {
    configurable: true,
    get() { return attrs.src || ''; },
    set(value) { attrs.src = String(value); }
  });
  video._attrs = attrs;
  return video;
}

const views = {
  'view-home': { classList: klass([]) },
  'view-monsters': { classList: klass(['hidden']) },
  'view-battle': { classList: klass(['hidden']) },
  'view-pvp': { classList: klass(['hidden']) },
  'pvp-step-fight': { classList: klass(['hidden']) },
  'card-zoom-modal': { classList: klass(['hidden']) }
};

const sandbox = {
  console,
  setTimeout(fn) { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout() {},
  setInterval() { return 0; },
  clearInterval() {},
  Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  alert() {},
  confirm() { return false; },
  fetch: async function () { return { ok: false, status: 0, text: async function () { return '{"ok":false}'; } }; },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  performance: { now() { return 0; } },
  navigator: { userAgent: 'node' },
  matchMedia() { return { matches: motionReduced.current, addEventListener() {}, addListener() {} }; },
  document: {
    hidden: false,
    getElementById(id) { return views[id] || makeEl(); },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    createElement() { return makeEl(); },
    addEventListener() {},
    documentElement: makeEl(),
    body: Object.assign(makeEl(), { children: [], classList: klass() })
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const logicAt = html.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
const scriptStart = html.indexOf('<script>', logicAt) + '<script>'.length;
const scriptEnd = html.lastIndexOf('</script>');
vm.runInContext(html.slice(scriptStart, scriptEnd), sandbox, { filename: 'index.html' });

const still = sandbox.renderMonsterElement('season_aurelion', '聖光龍王・奧瑞利安');
assert(still.includes('assets/monsters/season_aurelion.jpg?v=14a637b1') && !still.includes('.mp4'), 'battle helper still returns the jpg');

const lore = sandbox.seasonLoreHtml(sandbox.getMonsterRuntimeData('season_aurelion', 1));
assert(lore.includes('data-aurelion-motion="lore"') && lore.includes('width="576"') && lore.includes('height="576"'), 'lore portrait is the square clip');
assert(!lore.includes('season_aurelion.jpg'), 'lore portrait does not use the battle jpg');
assert(!lore.includes('autoplay'), 'lore markup does not autoplay');

motionReduced.current = true;
const reducedCard = sandbox.aurelionMotionTag('codex', 'monster-art monster-art--cover', 576, 576, '聖光龍王・奧瑞利安');
assert(reducedCard.startsWith('<img') && reducedCard.includes('season_aurelion_poster.jpg') && !reducedCard.includes('<video'), 'reduced motion codex is the poster still');
motionReduced.current = false;

function sync(video) {
  sandbox.syncAurelionMotion({ querySelectorAll() { return [video]; } });
}

const lobby = makeVideo('lobby', { active: false });
sync(lobby);
assert(lobby.played === 0 && !lobby._attrs.src, 'inactive S2 slide does not fetch the mp4');

lobby.closest = function (sel) {
  if (sel === '[inert]') return null;
  if (sel === '[data-lobby-slide]') return { classList: klass(['is-active']) };
  return null;
};
sync(lobby);
assert(lobby.played === 1 && lobby.muted === true && lobby.volume === 0 && lobby._attrs.src.includes('season_aurelion.mp4?v=982656ff'), 'active S2 slide plays muted');

sandbox.document.hidden = true;
sync(lobby);
assert(lobby.paused === true && lobby._attrs.src.includes('.mp4'), 'hidden page pauses without dropping the file');
sandbox.document.hidden = false;

motionReduced.current = true;
sync(lobby);
assert(lobby.paused === true && !lobby._attrs.src && lobby.loaded === 1, 'reduced motion pauses and returns to the poster');
motionReduced.current = false;

const inertLobby = makeVideo('lobby', { active: true, inert: true });
sync(inertLobby);
assert(inertLobby.played === 0 && !inertLobby._attrs.src, 'inert lobby does not start the clip');

views['view-monsters'].classList.remove('hidden');
const codex = makeVideo('codex');
codex.dataset.inview = '0';
sync(codex);
assert(codex.played === 0 && !codex._attrs.src, 'offscreen codex card waits');
codex.dataset.inview = '1';
sync(codex);
assert(codex.played === 1 && codex._attrs.src.includes('.mp4'), 'visible codex card plays');
views['card-zoom-modal'].classList.remove('hidden');
sync(codex);
assert(codex.paused === true, 'opening lore pauses the card clip');

const loreVideo = makeVideo('lore');
sync(loreVideo);
assert(loreVideo.played === 1 && loreVideo.muted === true, 'open lore portrait plays muted');
views['card-zoom-modal'].classList.add('hidden');
sync(loreVideo);
assert(loreVideo.paused === true, 'closing lore pauses the portrait');

// S3 虎威將軍・趙雲：圖鑑卡、放大彈窗、組隊及戰鬥圓框均用動態影片，僅大廳走馬燈維持靜態圖
assert(fileHash('assets/monsters/season_zhaoyun.mp4') === '15fb26e7', 'zhaoyun mp4 bytes match');
const zyInline = sandbox.renderMonsterElement('season_zhaoyun', '虎威將軍・趙雲');
assert(zyInline.includes('<video') && zyInline.includes('season_zhaoyun.mp4?v=15fb26e7') && zyInline.includes('season_zhaoyun.jpg?v=99e03f4f') && zyInline.includes('data-aurelion-motion="inline"'), 'zhaoyun battle/inline helper uses muted lazy motion video');
const zyCodexTag = sandbox.zhaoyunMotionTag('codex', 'monster-art monster-art--cover', 576, 576, '虎威將軍・趙雲');
assert(zyCodexTag.includes('<video') && zyCodexTag.includes('season_zhaoyun.mp4?v=15fb26e7') && zyCodexTag.includes('season_zhaoyun.jpg?v=99e03f4f') && zyCodexTag.includes('data-aurelion-motion="codex"'), 'zhaoyun codex tag uses muted lazy motion video');
motionReduced.current = true;
const zyReducedTag = sandbox.renderMonsterElement('season_zhaoyun', '虎威將軍・趙雲');
assert(zyReducedTag.startsWith('<img') && zyReducedTag.includes('season_zhaoyun.jpg?v=99e03f4f') && !zyReducedTag.includes('<video'), 'reduced motion zhaoyun falls back to jpg poster');
motionReduced.current = false;
const zyDetailVideo = makeVideo('detail');
zyDetailVideo._attrs['data-src'] = 'assets/monsters/season_zhaoyun.mp4?v=15fb26e7';
views['card-zoom-modal'].classList.remove('hidden');
sync(zyDetailVideo);
assert(zyDetailVideo.played === 1 && zyDetailVideo.muted === true && zyDetailVideo._attrs.src.includes('season_zhaoyun.mp4?v=15fb26e7'), 'open detail modal plays zhaoyun mp4 muted');
views['card-zoom-modal'].classList.add('hidden');
sync(zyDetailVideo);
assert(zyDetailVideo.paused === true, 'closing detail modal pauses zhaoyun mp4');
const zyInlineVideo = makeVideo('inline');
zyInlineVideo._attrs['data-src'] = 'assets/monsters/season_zhaoyun.mp4?v=15fb26e7';
sync(zyInlineVideo);
assert(zyInlineVideo.played === 1 && zyInlineVideo.muted === true && zyInlineVideo._attrs.src.includes('season_zhaoyun.mp4?v=15fb26e7'), 'visible inline/battle portrait plays zhaoyun mp4 muted');

// 戰鬥圓框動態影片：8 隻 SSR ＋ S2 奧瑞利安 ＋ S3 趙雲
const auBattle = sandbox.renderBattleMonsterElement('season_aurelion', '聖光龍王・奧瑞利安');
assert(auBattle.includes('<video') && auBattle.includes('season_aurelion.mp4?v=982656ff') && auBattle.includes('data-aurelion-motion="battle"') && auBattle.includes('preload="none"'), 'battle circle helper emits aurelion motion video');
const zyBattle = sandbox.renderBattleMonsterElement('season_zhaoyun', '虎威將軍・趙雲');
assert(zyBattle.includes('<video') && zyBattle.includes('season_zhaoyun.mp4?v=15fb26e7') && zyBattle.includes('data-aurelion-motion="battle"'), 'battle circle helper emits zhaoyun motion video');
const ssrBattle = sandbox.renderBattleMonsterElement('sh15', '青龍EX');
assert(ssrBattle.includes('<video') && ssrBattle.includes('sh15-qinglong-ex.mp4?v=263bcb7b') && ssrBattle.includes('data-ssr-motion="battle"'), 'battle circle helper emits SSR motion video');
motionReduced.current = true;
assert(!sandbox.renderBattleMonsterElement('season_aurelion', '').includes('<video') && !sandbox.renderBattleMonsterElement('sh15', '').includes('<video'), 'reduced motion battle circle helper falls back to poster img');
motionReduced.current = false;

const battleVideo = makeVideo('battle');
sync(battleVideo);
assert(battleVideo.played === 0 && !battleVideo._attrs.src, 'battle video stays paused when #view-battle is hidden');
views['view-battle'].classList.remove('hidden');
sync(battleVideo);
assert(battleVideo.played === 1 && battleVideo.muted === true && battleVideo._attrs.src.includes('season_aurelion.mp4?v=982656ff'), 'visible #view-battle plays battle video muted');
views['view-battle'].classList.add('hidden');
sync(battleVideo);
assert(battleVideo.paused === true, 'leaving #view-battle pauses battle video');

const pvpVideo = makeVideo('pvp');
pvpVideo._attrs['data-ssr-motion'] = 'pvp';
delete pvpVideo._attrs['data-aurelion-motion'];
pvpVideo._attrs['data-src'] = 'assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b';
sync(pvpVideo);
assert(pvpVideo.played === 0, 'pvp video stays paused when #view-pvp is hidden');
views['view-pvp'].classList.remove('hidden');
sync(pvpVideo);
assert(pvpVideo.played === 0, 'pvp video stays paused when #pvp-step-fight is hidden');
views['pvp-step-fight'].classList.remove('hidden');
sync(pvpVideo);
assert(pvpVideo.played === 1 && pvpVideo._attrs.src.includes('sh15-qinglong-ex.mp4?v=263bcb7b'), 'visible #view-pvp + #pvp-step-fight plays pvp video muted');
views['pvp-step-fight'].classList.add('hidden');
sync(pvpVideo);
assert(pvpVideo.paused === true, 'leaving #pvp-step-fight pauses pvp video');

if (process.exitCode) process.exit(process.exitCode);
