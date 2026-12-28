/**
 * 三國演武場獨立館（方案 3B）與「雲霄決鬥場」入口整合測試。
 * node scripts/sanguo-integration-test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const sanguoDir = path.join(root, 'sanguo');
const assetsDir = path.join(sanguoDir, 'assets');
const sanguoHtml = fs.readFileSync(path.join(sanguoDir, 'index.html'), 'utf8');
const indexHtml = require('./read-site-source').readCombinedIndexHtml(root);
const mainCss = fs.readFileSync(path.join(root, 'main.css'), 'utf8');
const gsSrc = fs.readFileSync(path.join(root, 'sheets-bridge-Code.gs'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('ok:', msg);
  }
}

function dirBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.name === '.git') continue;
    if (entry.isDirectory()) total += dirBytes(p);
    else total += fs.statSync(p).size;
  }
  return total;
}

// 1. Assets presence, clean formats, and budget checks
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).sort() : [];
assert(assetFiles.length === 40, 'sanguo/assets/ has 40 files (29 gens + 3 bgs + 2 results + 3 mp4 + 3 posters), got ' + assetFiles.length);
const badExt = assetFiles.filter(f => /\.(jpe?g|png|gif|bmp)$/i.test(f));
assert(badExt.length === 0, 'sanguo/assets/ has zero raw jpg/png/gif files');
['bg_1.webp', 'bg_2.webp', 'bg_3.webp', 'result_victory.webp', 'result_defeat.webp',
 'ssr_god_liubei.mp4', 'ssr_god_caocao.mp4', 'ssr_god_sunquan.mp4',
 'ssr_god_liubei_poster.webp', 'ssr_god_caocao_poster.webp', 'ssr_god_sunquan_poster.webp'].forEach(f => {
  assert(assetFiles.includes(f), 'asset exists: sanguo/assets/' + f);
});
const sanguoBytes = dirBytes(sanguoDir);
const repoBytes = dirBytes(root);
assert(sanguoBytes <= 6.5 * 1024 * 1024, 'sanguo/ size <= 6.5 MB (' + (sanguoBytes / 1048576).toFixed(2) + ' MB)');
assert(repoBytes < 98 * 1024 * 1024, 'total repo size (excl .git) < 98 MB (' + (repoBytes / 1048576).toFixed(2) + ' MB)');

// 2. Every assets/... ref in sanguo/index.html exists; zero legacy .jpeg/Chinese .mp4 refs
const assetRefs = [...new Set([...sanguoHtml.matchAll(/assets\/[a-z0-9_]+\.(?:webp|mp4)/gi)].map(m => m[0]))];
assert(assetRefs.length === 40, 'sanguo/index.html references all 40 assets, got ' + assetRefs.length);
assetRefs.forEach(ref => {
  assert(fs.existsSync(path.join(sanguoDir, ref)), 'referenced asset exists on disk: ' + ref);
});
assert(!/\.jpeg\b|神‧[^'"]+\.mp4/i.test(sanguoHtml), 'no legacy .jpeg or Chinese .mp4 refs remain in sanguo/index.html');

// 3. Inline script syntax & markup checks
const scriptMatch = sanguoHtml.match(/<script>([\s\S]*?)<\/script>/);
assert(scriptMatch && scriptMatch[1].trim().length > 1000, 'sanguo/index.html has main inline script');
const sanguoScript = scriptMatch ? scriptMatch[1] : '';
new vm.Script(sanguoScript, { filename: 'sanguo/index.html#script0' });
console.log('ok: sanguo/index.html inline script syntax valid');

assert(sanguoHtml.includes('id="admin-quick-tools" style="display:none"'), 'admin cheat bar hidden by default');
assert(sanguoHtml.includes('id="btn-back-lobby"'), 'back-to-lobby button exists');
assert(sanguoHtml.includes('pointer: coarse'), 'iPad Safari pointer:coarse touch rules exist');
assert(sanguoHtml.includes("let gameMode = 'campaign';"), 'default mode is campaign');
assert(sanguoHtml.includes("postToHost({ type: 'sanguo:ready' })"), 'sanguo posts ready signal on init');
assert(sanguoHtml.includes("ev.source !== window.parent"), 'sanguo checks ev.source === window.parent');
assert(sanguoHtml.includes("ev.origin !== location.origin"), 'sanguo checks same-origin');

// 4. Runtime VM test inside sanguo/index.html script (grade math, admin cheat lock, demo isolation)
function makeFakeEl() {
  return {
    innerText: '', textContent: '', innerHTML: '', value: '', disabled: false,
    dataset: {}, style: {}, firstElementChild: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, appendChild() {}, remove() {},
    querySelectorAll() { return []; }
  };
}
const posted = [];
const lsData = Object.create(null);
let lsWrites = 0;
const els = Object.create(null);
const getEl = (id) => (els[id] = els[id] || makeFakeEl());
const fakeWin = {
  parent: { postMessage(p) { posted.push(p); } },
  addEventListener(type, fn) { fakeWin['_on_' + type] = fn; },
  AudioContext: null,
  webkitAudioContext: null
};
const sanguoCtx = {
  console, Math, Number, String, Boolean, Array, Object, Date, JSON, Set,
  parseInt, parseFloat, isNaN, isFinite, encodeURIComponent,
  setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
  window: fakeWin,
  location: { origin: 'https://lmscpscby.github.io' },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(lsData, k) ? lsData[k] : null; },
    setItem(k, v) { lsWrites++; lsData[k] = String(v); },
    removeItem(k) { delete lsData[k]; }
  },
  document: {
    body: { classList: { add() {}, remove() {}, toggle() {} } },
    getElementById: getEl,
    createElement: makeFakeEl,
    querySelectorAll: () => []
  }
};
vm.createContext(sanguoCtx);
vm.runInContext(sanguoScript, sanguoCtx, { filename: 'sanguo-vm.js' });

// Verify student (embedded non-admin) cannot use cheats
assert(vm.runInContext('isAdminMode === false', sanguoCtx), 'embedded sanguo defaults isAdminMode=false');
const meritBefore = vm.runInContext('saveData.merit', sanguoCtx);
sanguoCtx.grantTestMerit();
sanguoCtx.unlockAllSSRForTest();
assert(vm.runInContext('saveData.merit', sanguoCtx) === meritBefore, 'non-admin grantTestMerit blocked');
assert(vm.runInContext('Object.keys(saveData.unlockedSSR).length', sanguoCtx) === 0, 'non-admin unlockAllSSRForTest blocked');
sanguoCtx.resetCollection();
assert(posted.every(p => p.type !== 'sanguo:sync'), 'non-admin cheats do not post sanguo:sync');

// Verify generateQForGrade G1-G6
['G1', 'G2', 'G3', 'G4', 'G5', 'G6'].forEach(g => {
  const opsSeen = new Set();
  for (let i = 0; i < 120; i++) {
    const q = sanguoCtx.generateQForGrade(g, i % 2 === 1);
    const m = q.text.match(/^(\d+)\s([+\-×÷])\s(\d+)\s=\s\?$/);
    assert(m !== null, g + ' question format valid: ' + q.text);
    const a = Number(m[1]), op = m[2], b = Number(m[3]);
    opsSeen.add(op);
    let expected = 0;
    if (op === '+') expected = a + b;
    else if (op === '-') expected = a - b;
    else if (op === '×') expected = a * b;
    else expected = a / b;
    assert(Number.isInteger(q.ans) && q.ans >= 0 && q.ans === expected, g + ' exact non-neg int: ' + q.text + ' => ' + q.ans);
  }
  if (g === 'G1') assert(!opsSeen.has('×') && !opsSeen.has('÷'), 'G1 excludes × and ÷');
  if (g === 'G2') assert(!opsSeen.has('÷'), 'G2 excludes ÷');
  if (['G3', 'G4', 'G5', 'G6'].includes(g)) assert(opsSeen.has('÷'), g + ' includes exact ÷');
});

// Verify demo isolation via sanguo:init
posted.length = 0;
lsWrites = 0;
fakeWin._on_message({
  source: fakeWin.parent,
  origin: 'https://lmscpscby.github.io',
  data: { type: 'sanguo:init', accountKey: 'demo', grade: 'G2', isAdmin: false, isDemoMode: true, sanguoState: null }
});
sanguoCtx.persistSaveData();
assert(lsWrites === 0, 'demo mode does not write localStorage');
assert(posted.filter(p => p.type === 'sanguo:sync').length === 0, 'demo mode does not emit sanguo:sync');
assert(vm.runInContext('playerGrade', sanguoCtx) === 'G2', 'sanguo:init updates playerGrade');

// Verify admin unlock works only after admin init
fakeWin._on_message({
  source: fakeWin.parent,
  origin: 'https://lmscpscby.github.io',
  data: { type: 'sanguo:init', accountKey: 'admin_yin', grade: 'G6', isAdmin: true, isDemoMode: false, sanguoState: null }
});
// Verify entryMode switching (campaign vs duel)
sanguoCtx.applyEntryMode('duel');
assert(vm.runInContext('currentEntryMode', sanguoCtx) === 'duel', 'applyEntryMode(duel) sets currentEntryMode=duel');
assert(vm.runInContext('gameMode', sanguoCtx) === 'ai', 'applyEntryMode(duel) switches gameMode to ai');
assert(getEl('arena-title').innerText.includes('雲霄決鬥場'), 'duel mode sets title to 雲霄決鬥場');
assert(getEl('mode-campaign').style.display === 'none' && getEl('mode-ai').style.display === 'inline-block' && getEl('mode-2p').style.display === 'inline-block', 'duel mode shows ai/2p and hides campaign button');

fakeWin._on_message({
  source: fakeWin.parent,
  origin: 'https://lmscpscby.github.io',
  data: { type: 'sanguo:init', entryMode: 'campaign', accountKey: 'admin_yin', grade: 'G6', isAdmin: true, isDemoMode: false, sanguoState: null }
});
assert(vm.runInContext('currentEntryMode', sanguoCtx) === 'campaign' && vm.runInContext('gameMode', sanguoCtx) === 'campaign', 'sanguo:init entryMode=campaign switches to campaign');
assert(getEl('arena-title').innerText.includes('三國演武場'), 'campaign mode sets title to 三國演武場');
assert(getEl('mode-campaign').style.display === 'inline-block' && getEl('mode-ai').style.display === 'none' && getEl('mode-2p').style.display === 'none', 'campaign mode shows campaign button and hides ai/2p');

sanguoCtx.grantTestMerit();
assert(vm.runInContext('saveData.merit', sanguoCtx) === 700, 'admin grantTestMerit adds 500');
assert(posted.some(p => p.type === 'sanguo:sync' && p.sanguoState.merit === 700), 'non-demo admin sync posts compact sanguoState');

// 5. Main site index.html + main.css checks
assert(indexHtml.includes('#view-sanguo.hidden,'), 'first-party-room-hide includes #view-sanguo.hidden');
assert(indexHtml.includes('id="view-sanguo"') && indexHtml.includes('id="sanguo-frame"'), 'index.html renders #view-sanguo and #sanguo-frame');
assert(indexHtml.includes("openSanguoArena('campaign')") && indexHtml.includes("openSanguoArena('duel')"), 'index.html wires both campaign and duel entry hotspots');
assert(indexHtml.includes('function openSanguoArena(entryMode)'), 'index.html defines openSanguoArena helper');
assert(indexHtml.includes('id="view-pvp"'), 'legacy #view-pvp remains preserved intact');
assert(mainCss.includes('body.sanguo-open #sanguo-frame'), 'main.css includes body.sanguo-open viewport rules');
const sgMsgIdx = indexHtml.indexOf("['sanguo:ready', 'sanguo:close', 'sanguo:sync', 'sanguo:quizCorrect', 'sanguo:rewardGold', 'sanguo:openGacha', 'sanguo:openCodex']");
assert(sgMsgIdx !== -1, 'index.html has extended sanguo postMessage listener');
const sgMsgBlock = indexHtml.slice(sgMsgIdx, sgMsgIdx + 700);
assert(
  sgMsgBlock.includes('if (!sf || !sf.contentWindow) return;') &&
  sgMsgBlock.includes('ev.origin !== location.origin') &&
  sgMsgBlock.includes('ev.source !== sf.contentWindow'),
  'index.html sanguo listener checks sf.contentWindow, same-origin, and ev.source'
);
assert(indexHtml.includes('sanguoStateFingerprint(a) !== sanguoStateFingerprint(b)'), 'profilesProgressDiffer checks sanguoStateFingerprint');
assert(indexHtml.includes('p.sanguoState = normSanguo;'), 'profileForCloud includes normalized sanguoState');
assert(!indexHtml.includes('saveCurrentUser();'), 'handleSanguoSyncState uses saveCurrentUserData instead of undefined saveCurrentUser');

// 5b. Batch 2 embedded sanguo/index.html faction lock + Option 6A trainee auto-fill VM test
fakeWin._on_message({
  source: fakeWin.parent,
  origin: 'https://lmscpscby.github.io',
  data: {
    type: 'sanguo:init',
    entryMode: 'campaign',
    accountKey: 'stu_01',
    grade: 'G4',
    isAdmin: false,
    isDemoMode: false,
    gold: 1200,
    dailyGoldCap: 600,
    dailyGoldEarned: 100,
    ownedGenerals: {},
    sanguoState: null
  }
});
assert(vm.runInContext('hostGold', sanguoCtx) === 1200 && vm.runInContext('hostDailyGoldEarned', sanguoCtx) === 100, 'sanguo:init syncs host gold and daily earned');
assert(getEl('merit-display').innerText.includes('金幣：1200'), 'embedded HUD shows main-site gold');
assert(getEl('btn-start-game').disabled === false && getEl('btn-start-game').innerText.includes('2 名'), 'Option 6A allows campaign start with 0 owned using 2 trainees');
sanguoCtx.startDuel();
const t0 = vm.runInContext('p1Team.map(u => u.isTrainee + ":" + u.faction)', sanguoCtx);
assert(t0.length === 2 && t0[0] === 'true:蜀' && t0[1] === 'true:蜀', '0 owned pads 2 Shu trainees');

// 1 owned Shu general -> cross-faction blocked, 1 trainee auto-filled
fakeWin._on_message({
  source: fakeWin.parent,
  origin: 'https://lmscpscby.github.io',
  data: {
    type: 'sanguo:hostState',
    gold: 1500,
    dailyGoldCap: 600,
    dailyGoldEarned: 150,
    ownedGenerals: { guanyu: 12, caocao: 8 }
  }
});
sanguoCtx.selectCampaignFaction('蜀');
const caocaoGen = vm.runInContext("GENERALS.find(g => g.id === 'caocao')", sanguoCtx);
const guanyuGen = vm.runInContext("GENERALS.find(g => g.id === 'guanyu')", sanguoCtx);
sanguoCtx.handleSelectRoster(caocaoGen);
assert(vm.runInContext("p1Selected.every(g => g.faction === '蜀')", sanguoCtx), 'campaign faction lock rejects cross-faction general');
sanguoCtx.startDuel();
const t1 = vm.runInContext('p1Team.map(u => u.id + ":" + u.lv + ":" + Boolean(u.isTrainee))', sanguoCtx);
assert(t1[0] === 'guanyu:12:false' && t1[1].startsWith('trainee_蜀_') && t1[1].endsWith(':1:true'), '1 owned pads 1 trainee and carries main-site Lv.12');

// 2 owned Shu generals -> 0 trainees
fakeWin._on_message({
  source: fakeWin.parent,
  origin: 'https://lmscpscby.github.io',
  data: {
    type: 'sanguo:hostState',
    gold: 1500,
    dailyGoldCap: 600,
    dailyGoldEarned: 150,
    ownedGenerals: { guanyu: 12, zhugeliang: 9 }
  }
});
sanguoCtx.selectCampaignFaction('蜀');
sanguoCtx.startDuel();
const t2 = vm.runInContext('p1Team.map(u => u.id + ":" + u.lv + ":" + Boolean(u.isTrainee))', sanguoCtx);
assert(t2[0] === 'guanyu:12:false' && t2[1] === 'zhugeliang:9:false', '2 owned uses 0 trainees with synced levels');

// Duel mode still allows picking from all 32 generals (including duel-only lvbu)
sanguoCtx.applyEntryMode('duel');
const lvbuGen = vm.runInContext("GENERALS.find(g => g.id === 'lvbu')", sanguoCtx);
sanguoCtx.handleSelectRoster(lvbuGen);
sanguoCtx.handleSelectRoster(guanyuGen);
assert(vm.runInContext('p1Selected.length', sanguoCtx) === 2, 'duel mode allows picking duel-only and owned generals together');

// Embedded showResultScreen emits sanguo:rewardGold
posted.length = 0;
sanguoCtx.showResultScreen(true);
assert(posted.some(p => p.type === 'sanguo:rewardGold' && p.amount > 0), 'embedded showResultScreen posts sanguo:rewardGold');

// 5c. Main-site Batch 2 banner + 15 SANGUO_BEASTS + gacha P2 + gold bridge VM test
const crypto = require('crypto');
const bannerRel = 'assets/bg/ui-gacha-banner-sanguo-1920.jpg';
const bannerBytes = fs.readFileSync(path.join(root, bannerRel));
const bannerHash = crypto.createHash('sha256').update(bannerBytes).digest('hex').slice(0, 8);
assert(bannerBytes.length < 250 * 1024, 'sanguo gacha banner < 250 KB (' + bannerBytes.length + ' bytes)');
assert(indexHtml.includes(bannerRel + '?v=' + bannerHash), 'index.html cache-busts sanguo banner ?v=' + bannerHash);
function jpegSize(buf) {
  let i = 2;
  while (i + 8 < buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0xd9) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}
const bSize = jpegSize(bannerBytes);
assert(bSize && bSize.w === 1920 && bSize.h === 1080, 'sanguo gacha banner is 1920x1080, got ' + JSON.stringify(bSize));

const msEls = Object.create(null);
const msLs = Object.create(null);
const msSandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Date,
  Math: Object.assign(Object.create(Math), { random() { return msSandbox.__rand(); } }),
  JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp, Set,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent, URL, URLSearchParams,
  alert() {}, confirm() { return false; },
  fetch: async () => ({ ok: false, status: 0, text: async () => '{"ok":false}' }),
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(msLs, k) ? msLs[k] : null; },
    setItem(k, v) { msLs[k] = String(v); },
    removeItem(k) { delete msLs[k]; }
  },
  performance: { now: () => Date.now() },
  navigator: { userAgent: 'node-sanguo-main-test' },
  __rand() { return 0.5; },
  document: {
    getElementById(id) {
      if (!msEls[id]) {
        msEls[id] = {
          hidden: false, innerText: '', textContent: '', innerHTML: '', className: '', title: '', src: '', value: '', disabled: false,
          style: {}, dataset: {}, children: [],
          classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
          setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
          appendChild(c) { this.children.push(c); return c; },
          addEventListener() {}, removeEventListener() {},
          querySelector() { return null; }, querySelectorAll() { return []; }, focus() {}, click() {}
        };
      }
      return msEls[id];
    },
    querySelector() { return null; }, querySelectorAll() { return []; },
    createElement() { return msSandbox.document.getElementById('_tmp_' + Math.random()); },
    addEventListener() {}, removeEventListener() {},
    documentElement: { classList: { add() {}, remove() {}, toggle() {} } },
    body: { classList: { add() {}, remove() {}, toggle() {} } }
  }
};
msSandbox.window = msSandbox;
msSandbox.globalThis = msSandbox;
vm.createContext(msSandbox);
const logicAt = indexHtml.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
const scriptStart = indexHtml.indexOf('<script>', logicAt) + '<script>'.length;
const scriptEnd = indexHtml.lastIndexOf('</script>');
vm.runInContext(indexHtml.slice(scriptStart, scriptEnd) + `
  globalThis.__sg = {
    beasts: SANGUO_BEASTS,
    images: BEAST_IMAGES,
    motion: SSR_MOTION,
    runtime: getMonsterRuntimeData,
    rateTable: gachaRateTable,
    pickSr: pickGuaranteedSr,
    draw: drawGacha,
    setSeries(s) { activeGachaSeries = s; },
    setUser(u) { currentUser = u; },
    setDemo(v) { isClassroomDemoMode = v; },
    user() { return currentUser; },
    rewardGold: handleSanguoRewardGold,
    syncSsrs: syncUnlockedSanguoSsrsToOwned,
    getSsrExchange: getSsrExchangeRoster,
    dupExp: DUPLICATE_MONSTER_EXP
  };
`, msSandbox, { filename: 'index.html' });
const sg = msSandbox.__sg;
assert(sg.beasts.length === 15, 'SANGUO_BEASTS has 15 cards (6 SR + 6 R + 3 SSR)');
sg.beasts.forEach(b => {
  const sum = b.hp + b.atk + b.def + b.spd;
  if (b.rarity === 'SSR') {
    assert(sum === 556 && b.gachaEligible === false, b.id + ' SSR total=556 and non-gacha');
    assert(sg.motion[b.id] && sg.motion[b.id].video.includes('sanguo/assets/ssr_god_'), b.id + ' wired into SSR_MOTION');
    const vf = sg.motion[b.id].video.split('?')[0];
    const pf = sg.motion[b.id].poster.split('?')[0];
    const vh = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, vf))).digest('hex').slice(0, 8);
    const ph = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, pf))).digest('hex').slice(0, 8);
    assert(sg.motion[b.id].video === vf + '?v=' + vh && sg.motion[b.id].poster === pf + '?v=' + ph, b.id + ' SSR_MOTION hashes verified');
  } else if (b.rarity === 'SR') {
    assert(sum >= 514 && sum <= 518 && b.gachaEligible === true, b.id + ' SR stat band ' + sum);
  } else {
    assert(sum === 400 && b.gachaEligible === true, b.id + ' R total=400');
  }
  assert(Boolean(sg.images[b.id]), b.id + ' exists in BEAST_IMAGES');
});
assert(!sg.getSsrExchange().some(b => String(b.id).startsWith('sg_')), 'Sanguo SSRs stay out of shard exchange');

const sgRates = sg.rateTable('sanguo');
const sgSrRows = sgRates.filter(r => r.rarity === 'SR');
const sgRRows = sgRates.filter(r => r.rarity === 'R');
assert(sgRates.reduce((a, r) => a + r.ppm, 0) === 1000000, 'sanguo rate table sums to 100%');
assert(sgSrRows.length === 6 && sgSrRows.every(r => r.ppm === 10000), 'sanguo P2: 6 SR at 1.0% (10000 ppm) each');
assert(sgRRows.length === 6 && sgRRows.reduce((a, r) => a + r.ppm, 0) === 940000 && sgRRows.every(r => r.id.startsWith('sg_')), 'sanguo P2: 6 pure Three Kingdoms R at 94.0% total');
assert(!sgRates.some(r => r.rarity === 'SSR'), 'sanguo gacha pool has 0 SSR');
for (let i = 0; i < 12; i++) {
  const picked = sg.pickSr('sanguo', () => i / 12);
  assert(picked && picked.rarity === 'SR' && picked.id.startsWith('sg_'), 'pickGuaranteedSr(sanguo) returns only Sanguo SR');
}

// 10-pull deducts 2000 gold + duplicate SR gives +2 universal shards + duplicate R gives +DUPLICATE_MONSTER_EXP
sg.setSeries('sanguo');
sg.setUser({ nickname: 'sgtest', gold: 5000, expPacks: 0, ssrShards: { universal: 0 }, ownedMonsters: [{ id: 'sg_simayi', level: 1, exp: 0 }, { id: 'sg_caocao', level: 1, exp: 0 }] });
msSandbox.__rand = () => 0.4; // guaranteed SR hits sg_simayi (duplicate SR), R rolls (ticket 400000) hit sg_caocao (duplicate R)
sg.draw(10);
assert(sg.user().gold === 3000, 'sanguo 10-pull deducts 2000 gold');
assert(sg.user().ssrShards.universal === 2, 'duplicate Sanguo SR grants +2 universal shards');
assert(sg.user().expPacks === 9 * sg.dupExp, '9 duplicate Sanguo R grants +' + (9 * sg.dupExp) + ' EXP packs');

// Host gold reward bridge: 300 single-call clamp, 600 daily cap, demo mode blocked
const stuGold = { nickname: 'sg_gold', gold: 100, expPacks: 0, ownedMonsters: [], sanguoState: { merit: 200, levels: {}, campaign: { '蜀': 11, '魏': 1, '吳': 1 }, unlockedSSR: {}, uAt: 10 } };
sg.setUser(stuGold);
sg.setDemo(true);
assert(sg.rewardGold({ amount: 150, source: 'campaign', stageNo: 1, faction: '蜀', won: true }, null).grantedGold === 0 && stuGold.gold === 100, 'demo mode blocks sanguo gold reward');
sg.setDemo(false);
assert(sg.rewardGold({ amount: 999 }, null).grantedGold === 300 && stuGold.gold === 400, 'single reward clamped to 300g');
assert(sg.rewardGold({ amount: 250 }, null).grantedGold === 250 && stuGold.gold === 650, 'second reward adds 250g (total 550/600)');
const capped = sg.rewardGold({ amount: 200 }, null);
assert(capped.grantedGold === 50 && capped.cappedGold === 150 && stuGold.gold === 700, 'daily 600g cap blocks excess 150g');
const synced = sg.syncSsrs(stuGold);
assert(synced.includes('sg_god_liubei') && stuGold.ownedMonsters.some(m => m.id === 'sg_god_liubei'), 'syncUnlockedSanguoSsrsToOwned grants sg_god_liubei');

// 6. Apps Script sheets-bridge-Code.gs VM tests for sanguoState
const gsCtx = {
  console, Math, Number, String, Boolean, Array, Object, Date, JSON, isFinite, parseInt, parseFloat,
  Utilities: {
    formatDate: () => '2026-12-27',
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest: () => [1, 2, 3]
  },
  ContentService: {
    MimeType: { JSON: 'JSON' },
    createTextOutput: (t) => ({ _text: t, setMimeType() { return this; } })
  },
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => null }) }
};
vm.createContext(gsCtx);
vm.runInContext(gsSrc, gsCtx, { filename: 'sheets-bridge-Code.gs' });

const cleaned = gsCtx.sanitizeSanguoState_({
  merit: 500,
  levels: { liubei: 12, fake_hero: 99, guanyu: 1, god_liubei: 80 },
  campaign: { '蜀': 11, '魏': 0, '吳': 3 },
  unlockedSSR: { fake_ssr: true, god_caocao: true },
  goldDate: '2026-12-27',
  goldToday: 950,
  uAt: 1000
});
assert(cleaned.levels.liubei === 12 && !('fake_hero' in cleaned.levels) && !('guanyu' in cleaned.levels) && cleaned.levels.god_liubei === 40, 'sanitizeSanguoState_ strips invalid IDs, skips lv1, clamps max 40');
assert(cleaned.campaign['蜀'] === 11 && cleaned.campaign['魏'] === 1 && cleaned.campaign['吳'] === 3, 'sanitizeSanguoState_ clamps campaign routes to 1..11');
assert(cleaned.unlockedSSR.god_liubei === true && cleaned.unlockedSSR.god_caocao === true && !('fake_ssr' in cleaned.unlockedSSR), 'sanitizeSanguoState_ auto-unlocks route-10 SSR and strips fake SSR');
assert(cleaned.goldDate === '2026-12-27' && cleaned.goldToday === 600, 'sanitizeSanguoState_ clamps goldToday to 600');

const merged = gsCtx.mergeSanguoState_(
  { merit: 300, levels: { liubei: 10 }, campaign: { '蜀': 5, '魏': 11, '吳': 2 }, unlockedSSR: { god_caocao: true }, goldDate: '2026-12-27', goldToday: 420, uAt: 1000 },
  { merit: 999999, levels: { liubei: 4, guanyu: 7 }, campaign: { '蜀': 8, '魏': 2, '吳': 11 }, unlockedSSR: { god_sunquan: true }, goldDate: '2026-12-27', goldToday: 200, uAt: 2000 }
);
assert(merged.merit === 5300, 'mergeSanguoState_ clamps merit gain to +5000 anti-tamper delta (got ' + merged.merit + ')');
assert(merged.levels.liubei === 10 && merged.levels.guanyu === 7, 'mergeSanguoState_ merges general levels monotonically');
assert(merged.campaign['蜀'] === 8 && merged.campaign['魏'] === 11 && merged.campaign['吳'] === 11, 'mergeSanguoState_ merges campaign progress monotonically');
assert(merged.unlockedSSR.god_caocao === true && merged.unlockedSSR.god_sunquan === true, 'mergeSanguoState_ unions unlocked SSRs');
assert(merged.goldDate === '2026-12-27' && merged.goldToday === 420, 'mergeSanguoState_ keeps max goldToday on same date');

const rec = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 100, expPacks: 0, ownedMonsters: [], sanguoState: { merit: 200, campaign: { '蜀': 4, '魏': 1, '吳': 1 }, levels: {}, unlockedSSR: {}, uAt: 100 } },
  { gold: 100, expPacks: 0, ownedMonsters: [], sanguoState: { merit: 99999, campaign: { '蜀': 11, '魏': 1, '吳': 1 }, levels: { zhugeliang: 5 }, unlockedSSR: {}, goldDate: '2026-12-28', goldToday: 900, uAt: 200 } },
  new Date('2026-12-27T00:00:00+08:00')
);
assert(rec.profile.sanguoState.merit === 5200 && rec.profile.sanguoState.unlockedSSR.god_liubei === true && rec.profile.sanguoState.levels.zhugeliang === 5, 'reconcileSavedProfileDetailed_ enforces sanguoState merge and merit clamp');
assert(rec.profile.sanguoState.goldDate === '2026-12-28' && rec.profile.sanguoState.goldToday === 600, 'reconcileSavedProfileDetailed_ clamps goldToday to 600');
assert(rec.profile.ownedMonsters.some(m => m && m.id === 'sg_god_liubei'), 'reconcileSavedProfileDetailed_ auto-grants sg_god_liubei into ownedMonsters');

if (process.exitCode) {
  console.error('SANGUO INTEGRATION CHECKS FAILED');
} else {
  console.log('\nALL SANGUO INTEGRATION CHECKS PASSED!');
}
