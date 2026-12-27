/**
 * 1v1 怪獸對戰：傷害、同步、出題隔離、獸鑑。
 * node scripts/pvp-battle-test.js
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const peerSrc = fs.readFileSync(path.join(root, 'pvp-peer.js'), 'utf8');
const html = require('./read-site-source').readCombinedIndexHtml(root);

function assert(cond, msg) {
    if (!cond) {
        console.error('FAIL:', msg);
        process.exitCode = 1;
    }
}

function sliceBetween(src, startMark, endMark) {
    const start = src.indexOf(startMark);
    const end = src.indexOf(endMark);
    assert(start !== -1 && end > start, 'missing marker ' + startMark);
    return src.slice(start, end);
}

const peerContext = {
    console,
    Math,
    Date,
    Number,
    String,
    Object,
    Array,
    JSON,
    parseInt,
    isFinite,
    Uint32Array,
    setTimeout,
    clearTimeout,
    performance: { now: function () { return 0; } },
    document: {
        readyState: 'complete',
        getElementById: function () { return null; },
        querySelector: function () { return null; },
        addEventListener: function () {},
        createElement: function () { return {}; }
    }
};
peerContext.window = peerContext;
function getElementAdvantageMultiplier(atk, def) {
    const chart = {
        fire: { grass: 1.5, water: 0.7 },
        water: { fire: 1.5, grass: 0.7 },
        grass: { water: 1.5, fire: 0.7 }
    };
    const row = chart[atk];
    if (!row || row[def] == null) return 1;
    return row[def];
}
peerContext.getElementAdvantageMultiplier = getElementAdvantageMultiplier;
vm.createContext(peerContext);
vm.runInContext(peerSrc, peerContext, { filename: 'pvp-peer.js' });

const rules = peerContext.MmgPvp.rules;
assert(rules && typeof rules.damageHit === 'function', 'rules exported');

const tank = { element: 'fire', atk: 40, maxHp: 400 };
const mirror = { element: 'fire', atk: 40, maxHp: 400 };
const neutral = rules.damageHit(tank, mirror, 9000);
assert(neutral.dmg === 72 && neutral.speed === false && neutral.cap === 112, 'ATK×1.8 under 28% cap, got ' + JSON.stringify(neutral));
const speed = rules.damageHit(tank, mirror, 1000);
assert(speed.dmg === 82 && speed.speed === true, '8s speed bonus ×1.15, got ' + JSON.stringify(speed));
assert(rules.damageHit(tank, mirror, 8000).speed === true, 'exactly 8s still gets the bonus');
assert(rules.damageHit(tank, mirror, 8001).speed === false, 'just over 8s has no bonus');

const heavy = rules.damageHit({ element: 'fire', atk: 500, maxHp: 400 }, mirror, null);
assert(heavy.dmg === 112 && heavy.cap === 112, 'high ATK stops at 28% cap, got ' + heavy.dmg);
const heavyFast = rules.damageHit({ element: 'fire', atk: 500, maxHp: 400 }, mirror, 500);
assert(heavyFast.dmg === 128, 'speed bonus cannot pass floor(cap×1.15), got ' + heavyFast.dmg);

const adv = rules.damageHit({ element: 'fire', atk: 40, maxHp: 400 }, { element: 'grass', atk: 40, maxHp: 400 }, null);
assert(adv.dmg === 108 && adv.mult === 1.5, '克制 1.5, got ' + JSON.stringify(adv));
const weak = rules.damageHit({ element: 'fire', atk: 40, maxHp: 400 }, { element: 'water', atk: 40, maxHp: 400 }, null);
assert(weak.dmg === 50 && weak.mult === 0.7, '被克 0.7, got ' + JSON.stringify(weak));

assert(rules.selfChip({ maxHp: 400 }) === 48, '12% self chip');
assert(rules.selfChip({ maxHp: 60 }) === 8, 'chip floor is 8');
assert(rules.selfChip({ maxHp: 5 }) === 5, 'chip cannot exceed max HP');
assert(rules.cleanMs(0) === 0 && rules.cleanMs(8000) === 8000, 'cleanMs keeps fast answers');
assert(rules.cleanMs(-1) === null && rules.cleanMs(120001) === null && rules.cleanMs(null) === null, 'cleanMs rejects bad timings');

const onlyMe = { element: 'water', atk: 500, maxHp: 200 };
const onlyThem = { element: 'water', atk: 500, maxHp: 200 };
let myHp = 200;
let theirHp = 200;
let rounds = 0;
let ko = '';
while (!ko && rounds < 10) {
    rounds += 1;
    const step = rules.resolveRound(onlyMe, onlyThem, true, false, 9000, null, myHp, theirHp);
    myHp = step.myHp;
    theirHp = step.theirHp;
    ko = step.ko;
    if (rounds === 1) {
        assert(step.myDealt === 56 && step.theirChip === 24 && step.myChip === 0, 'correct hits, wrong side chips, got ' + JSON.stringify(step));
        assert(myHp === 200, 'a correct answer does not chip yourself');
    }
}
assert(ko === 'me', 'only the correct side wins, got ' + ko);
assert(rounds >= 2 && rounds <= 6, 'KO takes multiple rounds, got ' + rounds);
assert(myHp === 200 && theirHp === 0, 'winner kept HP and loser hit 0');

myHp = 200;
theirHp = 200;
rounds = 0;
ko = '';
while (!ko && rounds < 10) {
    rounds += 1;
    const step = rules.resolveRound(onlyMe, onlyThem, true, true, null, null, myHp, theirHp);
    myHp = step.myHp;
    theirHp = step.theirHp;
    ko = step.ko;
}
assert(ko === 'draw' && rounds === 4, 'both correct and same stats draw on round 4, got ' + ko + ' r' + rounds);
assert(myHp === 0 && theirHp === 0, 'simultaneous KO zeroes both');

const q = rules.adaptGenerated({
    question: '【小數】下圖的數是多少？',
    options: ['1', '2', '2', '3'],
    correctAnswer: '2',
    image: 'q-images/5A15N102b_12C_041N__num.webp'
}, 'r3');
assert(q && q.stem === '下圖的數是多少？' && q.answer === '2' && q.options.length === 3, 'adapt strips unit tag and duplicate options');
assert(q.image.indexOf('q-images/') === 0, 'local question image kept');
const badImg = rules.adaptGenerated({
    question: '1 + 1 = ?',
    options: ['2', '3'],
    correctAnswer: '2',
    image: 'https://evil.example/a.png'
}, 'r1');
assert(badImg && badImg.image === '' && badImg.stem === '1 + 1 = ?', 'remote image URL is dropped, question stays');
assert(rules.sanitizeQuestion({ t: 'question', roundId: 'r25', stem: '1+1', options: ['2', '3'], answer: '2' }) === null, 'round above 24 is rejected');
assert(rules.makeQuestion || peerContext.MmgPvp.makeQuestion, 'fallback question still exported');
const fb = peerContext.MmgPvp.makeQuestion();
const fbOk = rules.sanitizeQuestion({ t: 'question', roundId: 'r1', stem: fb.stem, options: fb.options, answer: fb.answer });
assert(fbOk && fbOk.answer === fb.answer, 'arithmetic fallback still passes the sanitizer');

const syncKo = rules.interpretSync({
    t: 'sync', roundId: 'r2', hostHp: 10, guestHp: 0, winner: 'guest', cap: 0,
    hostDealt: 50, guestDealt: 0, hostChip: 0, guestChip: 8, hostOk: 1, guestOk: 0
});
assert(syncKo && syncKo.winner === 'host', 'HP at 0 overrides a lying winner field');
const syncCap = rules.interpretSync({
    t: 'sync', roundId: 'r24', hostHp: 40, guestHp: 55, winner: 'guest', cap: 1
});
assert(syncCap && syncCap.winner === 'guest' && syncCap.cap === 1, 'round cap can name a winner while both still have HP');
const syncLive = rules.interpretSync({
    t: 'sync', roundId: 'r4', hostHp: 40, guestHp: 55, winner: 'guest', cap: 0
});
assert(syncLive && syncLive.winner === '', 'without cap or a KO the fight continues');
assert(rules.interpretSync({ t: 'sync', roundId: 'nope', hostHp: 1, guestHp: 1 }) === null, 'bad round id is ignored');

const calls = [];
const isoContext = {
    console,
    Set,
    document: { body: { classList: { contains: function () { return isoContext.battleOpen; } } } },
    usedQuestionsMap: new Set(['keep-me']),
    usedWordQuestionIds: new Set(['keep-w']),
    lastQuestionTypeIndex: 3,
    isRankedMode: false,
    pendingStrandId: 'g1_u1',
    battleOpen: false,
    generateDynamicQuestion: function () {
        calls.push({
            ranked: isoContext.isRankedMode,
            strand: isoContext.pendingStrandId,
            hasOld: isoContext.usedQuestionsMap.has('keep-me'),
            hasPvp: isoContext.usedQuestionsMap.has('pvp-stem-1')
        });
        const stem = 'pvp-stem-' + calls.length;
        isoContext.usedQuestionsMap.add(stem);
        isoContext.usedWordQuestionIds.add('w' + calls.length);
        return { question: stem, options: ['1', '2'], correctAnswer: '1' };
    }
};
vm.createContext(isoContext);
vm.runInContext(sliceBetween(html, '/* PVP_QUESTION_ISOLATION_START', '/* PVP_QUESTION_ISOLATION_END */'), isoContext);
const first = isoContext.generatePvpQuestion();
assert(first && first.question === 'pvp-stem-1', 'first isolated question');
assert(isoContext.isRankedMode === false && isoContext.pendingStrandId === 'g1_u1', 'ranked flag and strand restored');
assert(isoContext.usedQuestionsMap.has('keep-me') && isoContext.usedQuestionsMap.size === 1, 'single-player used-question set restored');
assert(isoContext.usedWordQuestionIds.has('keep-w') && isoContext.usedWordQuestionIds.size === 1, 'word-bank used set restored');
assert(isoContext.lastQuestionTypeIndex === 3, 'question type cursor restored');
const second = isoContext.generatePvpQuestion();
assert(second && second.question === 'pvp-stem-2', 'second question');
assert(calls.length === 2 && calls[0].hasPvp === false && calls[1].hasPvp === true, 'later rounds remember PvP stems only');
assert(calls[0].ranked === true && calls[0].strand === null && calls[0].hasOld === true, 'generator sees ranked variety plus the saved single-player set');
isoContext.battleOpen = true;
assert(isoContext.generatePvpQuestion() === null && calls.length === 2, 'open single-player battle is not touched');
isoContext.battleOpen = false;
isoContext.resetPvpQuestionMemory();
isoContext.generatePvpQuestion();
assert(calls[2].hasPvp === false, 'reset drops the PvP memory');

const rosterCalls = [];
const rosterContext = {
    console,
    Math,
    Number,
    String,
    Array,
    currentUser: {
        ownedMonsters: [
            { id: 'fire_base', level: 3 },
            { id: 'water_base', level: 1 },
            { id: 'nope', level: 9 },
            { id: 'fire_base', level: 3 }
        ]
    },
    selectedBattleTeam: ['water_base'],
    BEAST_IMAGES: {
        fire_baby: 'assets/monsters/classic/火寶寶.png',
        water_turtle: 'assets/monsters/classic/水滴龜.png',
        evil: 'https://evil.example/a.png',
        sneak: 'assets/monsters/../../secret.png',
        st_elden: 'assets/monsters/star-trail/ui-star-card-elden.png?v=bd04bdbb',
        badq: 'assets/monsters/star-trail/ui-star-card-elden.png?v=bd04bdbb&x=1'
    },
    getElementZh: function (el) { return el === 'fire' ? '火' : '水'; },
    getMonsterRuntimeData: function (id, level, rankedBoss) {
        rosterCalls.push({ id: id, level: level, rankedBoss: rankedBoss });
        if (id === 'nope') {
            return { id: id, name: '冒險怪獸', imgKey: 'fire_baby', element: 'fire', hp: 99999, atk: 99999, def: 1 };
        }
        if (id === 'fire_base') {
            return { id: id, name: '火寶寶', imgKey: 'fire_baby', element: 'fire', hp: 60 + level, atk: 35, def: 20 };
        }
        if (id === 'water_base') {
            return { id: id, name: '水滴龜', imgKey: 'water_turtle', element: 'water', hp: 70, atk: 25, def: 35 };
        }
        return null;
    }
};
rosterContext.window = rosterContext;
vm.createContext(rosterContext);
vm.runInContext(sliceBetween(html, '/* PVP_ROSTER_START', '/* PVP_ROSTER_END */'), rosterContext);
assert(rosterContext.resolvePvpBeast('nope', 40) === null, 'unknown id is not a free 99999 ATK beast');
const fire = rosterContext.resolvePvpBeast('fire_base', 3);
assert(fire && fire.maxHp === 63 && fire.atk === 35 && fire.name === '火寶寶', 'stats come from the catalog, got ' + JSON.stringify(fire));
assert(rosterCalls.some(function (c) { return c.rankedBoss === false; }), 'PvP resolve does not apply ranked-boss buffs');
assert(rosterContext.resolvePvpBeast('fire_base', 99) === null, 'level above 40 is rejected');
const owned = rosterContext.listOwnedBeastsForPvp();
assert(owned.length === 2 && owned[0].id === 'water_base' && owned[0].party === 1, 'party beast is listed first, dupes dropped');
assert(owned[1].id === 'fire_base' && !owned[1].party, 'other owned beast follows');
assert(rosterContext.pvpBeastImageSrc('fire_baby') === 'assets/monsters/classic/火寶寶.png', 'chinese monster art path allowed');
assert(rosterContext.pvpBeastImageSrc('evil') === '', 'external image rejected');
assert(rosterContext.pvpBeastImageSrc('sneak') === '', 'path traversal rejected');
assert(rosterContext.pvpBeastImageSrc('st_elden') === 'assets/monsters/star-trail/ui-star-card-elden.png?v=bd04bdbb', 'cache-bust query is allowed');
assert(rosterContext.pvpBeastImageSrc('badq') === '', 'extra query parameters are rejected');
assert(rosterContext.pvpElementLabel('fire') === '火', 'element label reused');

// Motion metadata & stage video playback tests
const motionRosterCtx = {
    console,
    Math,
    Number,
    String,
    Array,
    currentUser: {
        ownedMonsters: [{ id: 'sh15', level: 1 }, { id: 'fire_base', level: 1 }]
    },
    selectedBattleTeam: ['sh15'],
    BEAST_IMAGES: {
        fire_baby: 'assets/monsters/classic/火寶寶.png',
        sh15: 'assets/monsters/ssr/sh15-qinglong-ex.jpg?v=92c50edc',
        st_calista: 'assets/monsters/ssr/st-calista.jpg?v=4ba4cf3a'
    },
    AURELION_MOTION_SRC: 'assets/monsters/season_aurelion.mp4?v=982656ff',
    AURELION_MOTION_POSTER: 'assets/monsters/season_aurelion_poster.jpg?v=50ddf4a6',
    ZHAOYUN_MOTION_SRC: 'assets/monsters/season_zhaoyun.mp4?v=15fb26e7',
    ZHAOYUN_MOTION_POSTER: 'assets/monsters/season_zhaoyun.jpg?v=99e03f4f',
    SSR_MOTION: {
        sh15: { video: 'assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b', poster: 'assets/monsters/ssr/sh15-qinglong-ex-poster.jpg?v=92c50edc' },
        bad_trav: { video: 'assets/monsters/../secret.mp4', poster: 'assets/monsters/ssr/st-calista-poster.jpg?v=4ba4cf3a' },
        bad_ext: { video: 'https://evil.example/a.mp4', poster: '' },
        bad_ext2: { video: 'assets/monsters/ssr/sh15.png', poster: '' }
    },
    getElementZh: function () { return '草'; },
    getMonsterRuntimeData: function (id) {
        if (id === 'sh15') return { id: 'sh15', name: '青龍EX', imgKey: 'sh15', element: 'grass', hp: 272, atk: 134, def: 110 };
        return null;
    }
};
motionRosterCtx.window = motionRosterCtx;
vm.createContext(motionRosterCtx);
vm.runInContext(sliceBetween(html, '/* PVP_ROSTER_START', '/* PVP_ROSTER_END */'), motionRosterCtx);
const sh15Mot = motionRosterCtx.MmgPvpRoster.motionSrc('sh15');
assert(sh15Mot && sh15Mot.video === 'assets/monsters/ssr/sh15-qinglong-ex.mp4?v=263bcb7b' && sh15Mot.poster === 'assets/monsters/ssr/sh15-qinglong-ex-poster.jpg?v=92c50edc', 'motionSrc resolves SSR_MOTION video & poster');
assert(motionRosterCtx.MmgPvpRoster.motionSrc('season_aurelion').video === 'assets/monsters/season_aurelion.mp4?v=982656ff', 'motionSrc resolves season_aurelion video');
assert(motionRosterCtx.MmgPvpRoster.motionSrc('season_zhaoyun').video === 'assets/monsters/season_zhaoyun.mp4?v=15fb26e7', 'motionSrc resolves season_zhaoyun video');
assert(motionRosterCtx.MmgPvpRoster.motionSrc('fire_baby') === null, 'motionSrc returns null for static beast');
assert(motionRosterCtx.MmgPvpRoster.motionSrc('bad_trav') === null && motionRosterCtx.MmgPvpRoster.motionSrc('bad_ext') === null && motionRosterCtx.MmgPvpRoster.motionSrc('bad_ext2') === null, 'motionSrc rejects path traversal, remote URLs, and non-mp4');

// Verify PVP fight stage emits <video> while picker stays static <img>
(function testPvpStageVideo() {
    function mkEl(tag) {
        const cls = {};
        const el = {
            tagName: String(tag || 'DIV').toUpperCase(),
            className: '',
            textContent: '',
            disabled: false,
            style: {},
            dataset: {},
            attrs: {},
            childNodes: [],
            firstChild: null,
            paused: true,
            played: 0,
            classList: {
                add(c) { cls[c] = true; },
                remove(c) { cls[c] = false; },
                contains(c) { return !!cls[c]; },
                toggle(c, f) { cls[c] = (f === undefined) ? !cls[c] : !!f; return cls[c]; }
            },
            setAttribute(k, v) { el.attrs[k] = String(v); },
            getAttribute(k) { return el.attrs[k] || null; },
            appendChild(ch) { el.childNodes.push(ch); el.firstChild = el.childNodes[0] || null; return ch; },
            removeChild(ch) { el.childNodes = el.childNodes.filter(x => x !== ch); el.firstChild = el.childNodes[0] || null; },
            addEventListener() {},
            querySelectorAll(sel) {
                if (sel === 'video') return el.childNodes.filter(c => c.tagName === 'VIDEO');
                return [];
            },
            play() { el.played += 1; el.paused = false; return { catch() {} }; },
            pause() { el.paused = true; }
        };
        return el;
    }
    const stageEls = {};
    ['view-pvp', 'pvp-step-lobby', 'pvp-step-room', 'pvp-step-pick', 'pvp-step-fight', 'pvp-me-art', 'pvp-foe-art', 'pvp-roster'].forEach(id => {
        stageEls[id] = mkEl('div');
    });
    const pvpMotionCss = fs.readFileSync(path.join(root, 'pvp-peer.css'), 'utf8');
    assert(pvpMotionCss.includes('.pvp-beast__art video'), 'pvp-peer.css styles stage video inside .pvp-beast__art');

    const pvpStageCtx = {
        console, Math, Date, Number, String, Object, Array, JSON, parseInt, isFinite, Uint32Array, setTimeout, clearTimeout,
        performance: { now() { return 0; } },
        MmgPvpRoster: motionRosterCtx.MmgPvpRoster,
        document: {
            readyState: 'complete',
            getElementById(id) { return stageEls[id] || null; },
            querySelector() { return null; },
            addEventListener() {},
            createElement(tag) { return mkEl(tag); }
        }
    };
    pvpStageCtx.window = pvpStageCtx;
    vm.createContext(pvpStageCtx);
    const hookSrc = peerSrc.replace(
        'window.MmgPvp = {',
        'window.__pvpStageDebug = { showFight: showFight, showPick: showPick, paintCreatures: paintCreatures, showStep: showStep, state: state };\n    window.MmgPvp = {'
    );
    vm.runInContext(hookSrc, pvpStageCtx, { filename: 'pvp-peer.js' });

    const dbg = pvpStageCtx.__pvpStageDebug;
    dbg.state.phase = 'pick';
    dbg.showPick();
    const pickCards = stageEls['pvp-roster'].childNodes;
    const pickArtEl = pickCards.length && pickCards[0].childNodes.find(c => c.className === 'pvp-card__art');
    const pickHtmlTag = pickArtEl && pickArtEl.childNodes[0];
    assert(pickHtmlTag && pickHtmlTag.tagName === 'IMG', 'PVP picker grid keeps static <img> thumbnail');

    dbg.state.myBeast = { id: 'sh15', name: '青龍EX', imgKey: 'sh15', element: 'grass', level: 1, maxHp: 272, atk: 134 };
    dbg.state.theirBeast = { id: 'season_aurelion', name: '聖光龍王・奧瑞利安', imgKey: 'season_aurelion', element: 'holy', level: 1, maxHp: 230, atk: 118 };
    dbg.state.myHp = 272;
    dbg.state.theirHp = 230;
    dbg.showFight();
    const myVid = stageEls['pvp-me-art'].firstChild;
    const foeVid = stageEls['pvp-foe-art'].firstChild;
    assert(myVid && myVid.tagName === 'VIDEO' && myVid.attrs['data-ssr-motion'] === 'pvp' && myVid.played === 1, 'PVP fight stage renders and plays player SSR <video>');
    assert(foeVid && foeVid.tagName === 'VIDEO' && foeVid.attrs['data-src'].includes('season_aurelion.mp4'), 'PVP fight stage renders opponent Aurelion <video>');
    dbg.showStep('lobby');
    assert(myVid.paused === true && foeVid.paused === true, 'leaving fight step pauses PVP stage videos');
})();

assert(html.indexOf('id="pvp-step-pick"') !== -1 && html.indexOf('id="pvp-step-fight"') !== -1, 'pick and fight steps exist');

const cloudBtn = html.match(/<button[^>]*island-hotspot--cloudrealm[\s\S]*?<\/button>/);
assert(cloudBtn, 'cloudrealm hotspot exists');
if (cloudBtn) {
    assert(!cloudBtn[0].includes('island-hotspot--locked'), 'cloudrealm hotspot is unlocked');
    assert(!cloudBtn[0].includes('data-locked-tip'), 'cloudrealm hotspot has no locked tip');
    assert(!cloudBtn[0].includes('showIslandLockedTip'), 'cloudrealm hotspot does not use the pending tip');
    assert(cloudBtn[0].includes("openSanguoArena('duel')"), 'cloudrealm hotspot opens Three Kingdoms duel mode');
    assert(cloudBtn[0].includes('aria-label="雲霄決鬥場，三國攻速自由對決"'), 'cloudrealm aria keeps 雲霄決鬥場 name for Three Kingdoms duel mode');
    assert(cloudBtn[0].includes('ui-scroll-plate-blank-178.png?v=f22a2191'), 'hotspot img is the shared blank scroll');
    assert(!cloudBtn[0].includes('ui-label-cloudrealm'), 'cloudrealm no longer uses a baked or per-landmark plate');
    assert(cloudBtn[0].includes('class="island-hotspot__plate-label"') && cloudBtn[0].includes('>雲霄決鬥場<'), 'HTML label is 雲霄決鬥場');
    assert(!/island-hotspot__rename/.test(cloudBtn[0]), 'cloudrealm hotspot has no HTML rename overlay');
    assert(!cloudBtn[0].includes('雲端秘境'), 'cloudrealm control does not say 雲端秘境');
}
assert(!html.includes('island-hotspot__rename'), 'rename overlay markup and CSS are gone');
assert(!html.includes('island-cloudrealm-map'), 'rename map keyframes are gone');
assert(!html.includes('--rename-') && !html.includes('--map-x') && !html.includes('--map-y'), 'rename positioning variables are gone');
const playerCopy = html.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
assert(!playerCopy.includes('雲端秘境'), 'player-facing copy no longer says 雲端秘境');
assert(/<h2 class="pvp-title">雲霄決鬥場<\/h2>/.test(html), 'PvP title stays 雲霄決鬥場');
assert(html.includes('<p class="pvp-subtitle">1v1 怪獸對戰</p>'), 'PvP subtitle keeps the 1v1 mode');
assert(html.includes('<p class="pvp-kicker">雲霄決鬥場</p>'), 'PvP kicker stays 雲霄決鬥場');
assert(!html.includes('id="pvp-open-btn"'), 'lobby duplicate #pvp-open-btn is gone');
assert(!html.includes('pvp-entry'), 'lobby pvp-entry class is gone');
const peerCss = fs.readFileSync(path.join(root, 'pvp-peer.css'), 'utf8');
assert(!peerCss.includes('.pvp-entry') && !peerCss.includes('#view-home .island-admin-wrap'), 'lobby button layout CSS is gone');
const pvpOpens = html.match(/onclick="switchView\('pvp'\)"/g) || [];
assert(pvpOpens.length === 0 && html.includes('id="view-pvp"'), 'legacy #view-pvp is archived intact while cloudrealm opens sanguo');
const homeHtml = html.slice(html.indexOf('id="view-home"'), html.indexOf('id="view-pvp"'));
const homeNameHits = homeHtml.match(/雲霄決鬥場/g) || [];
assert(homeNameHits.length === 2, 'lobby shows 雲霄決鬥場 only on the plate label and its aria-label, got ' + homeNameHits.length);
const platePath = path.join(root, 'assets/bg/ui-scroll-plate-blank-178.png');
const plateHash = crypto.createHash('sha256').update(fs.readFileSync(platePath)).digest('hex');
assert(plateHash.startsWith('f22a2191'), 'live scroll plate is the 178×52 blank art, got ' + plateHash.slice(0, 8));
const mapPath = path.join(root, 'assets/bg/lobby-island-map-blank-nolabels.jpg');
const mapHash = crypto.createHash('sha256').update(fs.readFileSync(mapPath)).digest('hex');
assert(mapHash.startsWith('d0a912c6'), 'live island map hash, got ' + mapHash.slice(0, 8));
function jpegSize(buf) {
    let i = 2;
    while (i + 8 < buf.length) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        if (marker === 0xd8 || marker === 0xd9) { i += 2; continue; }
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xc3) {
            return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
    }
    return null;
}
const mapSize = jpegSize(fs.readFileSync(mapPath));
assert(mapSize && mapSize.w === 1600 && mapSize.h === 900, 'island map is 1600×900, got ' + JSON.stringify(mapSize));
const artNote = fs.readFileSync(path.join(root, 'assets/README.md'), 'utf8');
assert(artNote.includes('ui-scroll-plate-blank-178.png') && artNote.includes('178×52') && artNote.includes('雲霄決鬥場') && artNote.includes('1600×900') && artNote.includes('d0a912c6') && artNote.includes('island-hotspot__plate-label'), 'readme notes the shared blank scroll plus HTML title');
assert(!artNote.includes('@怪獸美術') && !artNote.includes('island-hotspot__rename') && !/please supply/i.test(artNote), 'readme no longer asks for a replacement plate');
const labelCss = html.slice(html.indexOf('.island-hotspot__plate-label {'), html.indexOf('.island-hotspot__bob img'));
assert(labelCss.indexOf('font-family: "Noto Sans TC", "Noto Sans CJK TC", sans-serif') !== -1, 'plate label font');
assert(labelCss.indexOf('font-weight: 700') !== -1, 'plate label weight');
assert(labelCss.indexOf('color: #fff8e6') !== -1, 'plate label color');
assert(labelCss.indexOf('text-shadow: 2px 3px 0 rgba(28, 16, 8, 0.86)') !== -1, 'plate label shadow');
assert(labelCss.indexOf('letter-spacing: 0;') !== -1, 'plate label tracking');
assert(labelCss.indexOf('pointer-events: none') !== -1, 'plate label ignores hits');
assert(labelCss.indexOf('calc(100cqh * 67 / 160)') !== -1, 'open plate label size');
assert(labelCss.indexOf('calc(100cqh * 41 / 160)') !== -1, 'locked plate label size');
assert(labelCss.indexOf('.island-hotspot--recreation') === -1 && labelCss.indexOf('calc(100cqh * 37 / 160)') === -1, 'unlocked recreation plate inherits open plate label size');
assert(html.includes('aspect-ratio: 1600 / 900'), 'island stage matches the 1600×900 map');
assert(html.includes('width: min(100%, calc(72vh * 1600 / 900))'), 'island stage width uses the map ratio');
assert(html.includes('height: calc(100% * 56 / 900)'), 'plaque height is 56/900 of the stage');
assert(!html.includes('island-codex-btn') && !html.includes('ui-btn-codex-small'), 'island codex icon is gone');
assert(!html.includes('小小遊憩'), 'old recreation spelling is gone');
assert(!html.includes('id="pvp-open-btn"'), 'lobby duplicate #pvp-open-btn stays gone');
function islandButton(cls) {
    const match = html.match(new RegExp('<button[^>]*island-hotspot--' + cls + '[\\s\\S]*?<\\/button>'));
    assert(match, 'island hotspot --' + cls);
    return match ? match[0] : '';
}
const islandLinks = {
    adventure: "enterAdventure()",
    arena: "switchView('ranked')",
    training: "enterTraining()",
    gacha: "switchView('gacha')",
    cloudrealm: "openSanguoArena('duel')",
    sanguo: "openSanguoArena('campaign')",
    spring: "switchView('monsters')",
    desert: "switchView('desert')",
    recreation: "switchView('ranch')"
};
Object.keys(islandLinks).forEach(function (cls) {
    const btn = islandButton(cls);
    assert(btn.includes(islandLinks[cls]), cls + ' opens ' + islandLinks[cls]);
    assert(!btn.includes('island-hotspot--locked') && !btn.includes('showIslandLockedTip'), cls + ' is open');
});
assert(islandButton('spring').includes('>星靈覺醒泉<'), 'spring plaque says 星靈覺醒泉');
assert(!islandButton('spring').includes('圖鑑'), 'spring control does not say 圖鑑');
assert(!islandButton('temple').includes("switchView('monsters')") && !islandButton('temple').includes('enterAdventure'), '知識聖殿 does not open the codex or adventure');
assert(islandButton('temple').includes("switchView('temple')"), '知識聖殿 opens the book hall');
assert(!islandButton('temple').includes('island-hotspot--locked') && !islandButton('temple').includes('showIslandLockedTip'), '知識聖殿 plate is open');
assert(islandButton('temple').includes('>知識聖殿<') && !islandButton('temple').includes('未開放'), 'temple plaque drops 未開放');
['sunkencity'].forEach(function (cls) {
    const btn = islandButton(cls);
    assert(btn.includes('island-hotspot--locked') && btn.includes('showIslandLockedTip(this)') && btn.includes('data-locked-tip="未開放"'), cls + ' is a locked no-op');
    assert(!btn.includes("switchView(") && !btn.includes('enterAdventure') && !btn.includes('enterTraining'), cls + ' does not navigate');
});
assert(islandButton('recreation').includes('>小小休憩區<') && !islandButton('recreation').includes('未開放'), 'recreation copy is 小小休憩區');
assert(islandButton('sanguo').includes('>三國演武場<') && !islandButton('sanguo').includes('未開放'), 'sanguo plaque is open');
assert(islandButton('desert').includes('>黃金荒漠<') && !islandButton('desert').includes('未開放'), 'desert plaque is open');
assert(islandButton('ocean').includes('>海上商人<') && islandButton('ocean').includes("switchView('shop')"), 'ocean plaque opens the sea merchant');
assert(!islandButton('ocean').includes('island-hotspot--locked'), 'ocean plaque is unlocked');
assert(islandButton('sunkencity').includes('>沉沒古城（未開放）<'), 'sunken plaque is present');
assert(html.includes('.island-hotspot--training { --x: 50%; --y: 65%;'), '訓練場 sits on the tents');
assert(html.includes('.island-hotspot--temple { --x: 85.5%; --y: 84%;'), '知識聖殿 sits on the book tower');
assert(!html.includes('data-locked-tip="待開發"') && !html.includes('data-locked-tip="即將開放"'), 'locked tips say 未開放');
assert(!/\.island-hotspot--locked\s*\{[^}]*opacity:\s*0\.55/.test(html), 'locked plaques are not dimmed');
assert(html.indexOf('const STAR_TRAIL_BEASTS = []') === -1, 'star-trail roster is populated');
assert(html.indexOf("'star-trail': { series: 'star-trail', open: true }") !== -1, 'star-trail pool is open');
assert(peerSrc.indexOf('floor(自己 ATK × 1.8)') !== -1, 'damage formula stays documented in pvp-peer.js');
assert(peerSrc.indexOf("var MMG_PVP_RELAY_URL = 'wss://math-monster-pvp-relay.ayaxysew.workers.dev';") !== -1, 'relay URL is the deployed wss origin');
assert(!/peerjs|new Peer\(|MMG_PVP_PEERJS|\bTURN\b|\bSTUN\b|WebRTC/i.test(peerSrc), '1v1 client no longer depends on PeerJS, STUN, or TURN');
assert(peerSrc.indexOf('new WebSocket(') !== -1, '1v1 client opens a WebSocket');
assert(peerSrc.indexOf('暫時開唔到房。請陣間再試。') !== -1, 'a missing relay stays a short player message');
assert(peerSrc.indexOf('連唔到對戰。請檢查網絡，陣間再試。') !== -1, 'a failed socket tells the player without the relay');
assert(peerSrc.indexOf('未設定對戰中繼網址') === -1, 'players are not told to edit the relay constant');
assert(peerSrc.indexOf('你部瀏覽器未支援 WebSocket') === -1, 'players are not shown the WebSocket name');
assert(!/peerjs|PeerJS|\bTURN\b|\bNAT\b/.test(html), 'page no longer names PeerJS, TURN, or NAT');
assert(!html.includes('unpkg.com/peerjs'), 'PeerJS CDN script is gone');
assert(html.includes('<script src="pvp-peer.js"></script>'), 'PvP client script stays on the page');
const foot = html.match(/<p class="pvp-footnote">([^<]*)<\/p>/);
assert(foot && foot[1].indexOf('同一間房') !== -1, 'footnote stays player-facing, got ' + (foot && foot[1]));
assert(foot && !/WebSocket|wss|中繼|伺服器|port/i.test(foot[1]), 'footnote hides connection details, got ' + (foot && foot[1]));

if (process.exitCode) {
    console.error('pvp battle tests failed');
    process.exit(process.exitCode);
}
console.log('pvp battle tests passed');
