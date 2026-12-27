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
const sgMsgIdx = indexHtml.indexOf("['sanguo:ready', 'sanguo:close', 'sanguo:sync', 'sanguo:quizCorrect']");
assert(sgMsgIdx !== -1, 'index.html has sanguo postMessage listener');
const sgMsgBlock = indexHtml.slice(sgMsgIdx, sgMsgIdx + 700);
assert(
  sgMsgBlock.includes('if (!sf || !sf.contentWindow) return;') &&
  sgMsgBlock.includes('ev.origin !== location.origin') &&
  sgMsgBlock.includes('ev.source !== sf.contentWindow'),
  'index.html sanguo listener checks sf.contentWindow, same-origin, and ev.source'
);
assert(indexHtml.includes('sanguoStateFingerprint(a) !== sanguoStateFingerprint(b)'), 'profilesProgressDiffer checks sanguoStateFingerprint');
assert(indexHtml.includes('p.sanguoState = normSanguo;'), 'profileForCloud includes normalized sanguoState');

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
  uAt: 1000
});
assert(cleaned.levels.liubei === 12 && !('fake_hero' in cleaned.levels) && !('guanyu' in cleaned.levels) && cleaned.levels.god_liubei === 40, 'sanitizeSanguoState_ strips invalid IDs, skips lv1, clamps max 40');
assert(cleaned.campaign['蜀'] === 11 && cleaned.campaign['魏'] === 1 && cleaned.campaign['吳'] === 3, 'sanitizeSanguoState_ clamps campaign routes to 1..11');
assert(cleaned.unlockedSSR.god_liubei === true && cleaned.unlockedSSR.god_caocao === true && !('fake_ssr' in cleaned.unlockedSSR), 'sanitizeSanguoState_ auto-unlocks route-10 SSR and strips fake SSR');

const merged = gsCtx.mergeSanguoState_(
  { merit: 300, levels: { liubei: 10 }, campaign: { '蜀': 5, '魏': 11, '吳': 2 }, unlockedSSR: { god_caocao: true }, uAt: 1000 },
  { merit: 999999, levels: { liubei: 4, guanyu: 7 }, campaign: { '蜀': 8, '魏': 2, '吳': 11 }, unlockedSSR: { god_sunquan: true }, uAt: 2000 }
);
assert(merged.merit === 5300, 'mergeSanguoState_ clamps merit gain to +5000 anti-tamper delta (got ' + merged.merit + ')');
assert(merged.levels.liubei === 10 && merged.levels.guanyu === 7, 'mergeSanguoState_ merges general levels monotonically');
assert(merged.campaign['蜀'] === 8 && merged.campaign['魏'] === 11 && merged.campaign['吳'] === 11, 'mergeSanguoState_ merges campaign progress monotonically');
assert(merged.unlockedSSR.god_caocao === true && merged.unlockedSSR.god_sunquan === true, 'mergeSanguoState_ unions unlocked SSRs');

const rec = gsCtx.reconcileSavedProfileDetailed_(
  { gold: 100, expPacks: 0, sanguoState: { merit: 200, campaign: { '蜀': 4, '魏': 1, '吳': 1 }, levels: {}, unlockedSSR: {}, uAt: 100 } },
  { gold: 100, expPacks: 0, sanguoState: { merit: 99999, campaign: { '蜀': 11, '魏': 1, '吳': 1 }, levels: { zhugeliang: 5 }, unlockedSSR: {}, uAt: 200 } },
  new Date('2026-12-27T00:00:00+08:00')
);
assert(rec.profile.sanguoState.merit === 5200 && rec.profile.sanguoState.unlockedSSR.god_liubei === true && rec.profile.sanguoState.levels.zhugeliang === 5, 'reconcileSavedProfileDetailed_ enforces sanguoState merge and merit clamp');

if (process.exitCode) {
  console.error('SANGUO INTEGRATION CHECKS FAILED');
} else {
  console.log('\nALL SANGUO INTEGRATION CHECKS PASSED!');
}
