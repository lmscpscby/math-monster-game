/**
 * 教學工具列（讀題、審題放大鏡、草稿紙）、訓練區限定答錯詳解、及各項修復驗證。
 * node scripts/study-tools-and-fixes-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const rpgHtml = fs.readFileSync(path.join(root, 'rpg/index.html'), 'utf8');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log('ok:', msg);
}

// 1. 語法與載入順序檢查
['study-tools.js', 'wrong-note.js', 'achievements.js', 'battle-vfx.js'].forEach(function (file) {
  const res = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
  assert(res.status === 0, file + ' syntax ok: ' + (res.stderr || '').trim());
});

const studyScriptIdx = html.indexOf('<script src="study-tools.js"></script>');
const logicIdx = html.indexOf('<!-- JAVASCRIPT GAME LOGIC -->');
assert(studyScriptIdx !== -1 && logicIdx > studyScriptIdx, 'study-tools.js loads before JAVASCRIPT GAME LOGIC');

const gameStart = html.indexOf('<script>', logicIdx) + '<script>'.length;
const gameEnd = html.lastIndexOf('</script>');
const gameScript = html.slice(gameStart, gameEnd);
try {
  new vm.Script(gameScript, { filename: 'index.html' });
  console.log('ok: inline game script parses cleanly');
} catch (err) {
  assert(false, 'inline game script syntax error: ' + err.message);
}

// 2. 修補點靜態驗證
assert(!html.includes('updateHeaderUI('), 'no stale updateHeaderUI() calls remain in index.html');
assert(!html.includes('readDailyMissions'), 'no stale readDailyMissions reference remains in index.html');
const ssrFnMatches = html.match(/function redeemSsrWithShards\s*\(/g) || [];
assert(ssrFnMatches.length === 1, 'exactly 1 redeemSsrWithShards definition in index.html, got ' + ssrFnMatches.length);
const ssrBodyStart = html.indexOf('function redeemSsrWithShards');
const ssrBodyEnd = html.indexOf('let currentFilter', ssrBodyStart);
assert(html.slice(ssrBodyStart, ssrBodyEnd).includes('showGachaSsrShowcase'), 'active redeemSsrWithShards triggers showGachaSsrShowcase');

const initShardIdx = rpgHtml.indexOf("msg.type !== 'mmg_rpg_init_shards'");
assert(initShardIdx !== -1, 'rpg/index.html has mmg_rpg_init_shards listener');
const initShardSlice = rpgHtml.slice(initShardIdx, initShardIdx + 360);
assert(initShardSlice.includes('updateTopHUD()') && !/\bupdateHUD\s*\(/.test(initShardSlice), 'rpg/index.html calls updateTopHUD() on shard init');

// 3. 成就修復驗證 (achievements.js)
const achCtx = {
  console,
  localStorage: {
    getItem() { return null; },
    setItem() {},
    removeItem() {}
  }
};
achCtx.window = achCtx;
vm.createContext(achCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'achievements.js'), 'utf8'), achCtx, { filename: 'achievements.js' });
const achRes = achCtx.Achievements.evaluateAll({
  trainingUnitClears: { g1_u1: 1, g1_u2: 1, g1_u3: 1, g1_u4: 1, g1_u5: 1 },
  ownedMonsters: [{ id: 'fire_base', level: 1, exp: 0 }]
});
const train5 = achRes.find(function (a) { return a.id === 'train_5'; });
assert(train5 && train5.unlocked === true && train5.current === 5, 'train_5 unlocks using trainingUnitClears');

// 4. DOM VM 環境載入 study-tools.js + wrong-note.js + index.html 遊戲邏輯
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
    getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 180 }; },
    getContext() {
      return {
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1,
        lineWidth: 1,
        lineCap: 'round',
        lineJoin: 'round',
        globalCompositeOperation: 'source-over',
        save() {}, restore() {}, setTransform() {}, clearRect() {},
        translate() {}, rotate() {}, scale() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
        quadraticCurveTo() {}, arc() {}, fill() {}, stroke() {}, fillRect() {}
      };
    }
  };
  el.classList = {
    add() {
      Array.prototype.forEach.call(arguments, function (c) {
        classes.add(c);
        if (c === 'hidden') el.hidden = true;
      });
    },
    remove() {
      Array.prototype.forEach.call(arguments, function (c) {
        classes.delete(c);
        if (c === 'hidden') el.hidden = false;
      });
    },
    toggle(c, force) {
      const next = (force !== undefined) ? !!force : !classes.has(c);
      if (next) classes.add(c);
      else classes.delete(c);
      if (c === 'hidden') el.hidden = next;
      return next;
    },
    contains(c) { return classes.has(c); }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html || ''; },
    set(v) {
      this._html = String(v || '');
      if (this._html === '') this.children = [];
    }
  });
  return el;
}

const els = Object.create(null);
const storage = Object.create(null);
let nextTimerId = 1;
const pendingTimers = [];
const sandbox = {
  console,
  Date, Math, JSON, Number, String, Boolean, Object, Array, Promise, Error, RegExp, Set, Map,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  devicePixelRatio: 1,
  requestAnimationFrame() { return 0; },
  cancelAnimationFrame() {},
  alert() {},
  confirm() { return true; },
  setTimeout(fn, ms) {
    const id = nextTimerId++;
    pendingTimers.push({ id: id, fn: fn, ms: ms });
    return id;
  },
  clearTimeout(id) {
    for (let i = pendingTimers.length - 1; i >= 0; i--) {
      if (pendingTimers[i].id === id) pendingTimers.splice(i, 1);
    }
  },
  setInterval() { return 0; },
  clearInterval() {},
  fetch: async function () { return { ok: false, status: 0, text: async function () { return '{"ok":false}'; } }; },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem(k, v) { storage[k] = String(v); },
    removeItem(k) { delete storage[k]; }
  },
  performance: { now() { return 0; } },
  navigator: { userAgent: 'node' },
  document: {
    getElementById(id) {
      if (!els[id]) els[id] = makeEl(id);
      return els[id];
    },
    querySelector() { return makeEl(''); },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {},
    documentElement: makeEl('html'),
    body: makeEl('body')
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// Pre-hide elements that start with .hidden in index.html
['battle-wrong-explain', 'battle-wrong-explain-tip', 'study-scratchpad-modal', 'ranked-result-wrongs', 'training-result-wrongs'].forEach(function (id) {
  sandbox.document.getElementById(id).classList.add('hidden');
});

vm.runInContext(fs.readFileSync(path.join(root, 'wrong-note.js'), 'utf8'), sandbox, { filename: 'wrong-note.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'study-tools.js'), 'utf8'), sandbox, { filename: 'study-tools.js' });
vm.runInContext(gameScript + `
  globalThis.__t = {
    setUser(u) { currentUser = u; },
    setState(opts) {
      if ('isRankedMode' in opts) isRankedMode = !!opts.isRankedMode;
      if ('isClimbMode' in opts) isClimbMode = !!opts.isClimbMode;
      if ('adventureTowerId' in opts) adventureTowerId = opts.adventureTowerId;
      if ('selectedGrade' in opts) selectedGrade = opts.selectedGrade;
      if ('pendingStrandId' in opts) pendingStrandId = opts.pendingStrandId;
      if ('battleSettled' in opts) battleSettled = !!opts.battleSettled;
      if ('isAnswerLocked' in opts) isAnswerLocked = !!opts.isAnswerLocked;
      if ('currentQuizIndex' in opts) currentQuizIndex = opts.currentQuizIndex;
      if ('currentMonsterIndex' in opts) currentMonsterIndex = opts.currentMonsterIndex;
      if ('selectedBattleTeam' in opts) selectedBattleTeam = opts.selectedBattleTeam;
      if ('activePlayerMonster' in opts) activePlayerMonster = opts.activePlayerMonster;
      if ('activeEnemy' in opts) activeEnemy = opts.activeEnemy;
      if ('currentQuestionObj' in opts) currentQuestionObj = opts.currentQuestionObj;
    },
    getState() {
      return {
        battleTimerPaused,
        pendingNextQuestionTimer,
        isAnswerLocked,
        currentQuizIndex,
        studyHighlightOn,
        currentExplainSpeechText
      };
    },
    setBank(b) { WORD_QUESTION_BANK = b; },
    gen() { return generateDynamicQuestion(); },
    clearUsed() { usedQuestionsMap.clear(); usedWordQuestionIds.clear(); }
  };
`, sandbox, { filename: 'index.html' });

// 5. StudyTools 單元測試
const st = sandbox.StudyTools;
assert(st && typeof st.formatSpeechText === 'function', 'StudyTools loaded on window');

const spoken = st.formatSpeechText('【四則計算】計算：12 + 3 × 4 = ?');
assert(!spoken.includes('四則計算') && spoken.includes('加') && spoken.includes('乘') && spoken.includes('等於') && spoken.includes('幾多'), 'formatSpeechText normalizes math symbols: ' + spoken);
assert(st.formatSpeechText('體積是 20 cm³，餘數 7 r 2').includes('立方厘米') && st.formatSpeechText('7 r 2').includes('7 餘 2'), 'formatSpeechText expands units and remainder');

const xssHl = st.highlightQuestionHtml('<script>alert(1)</script>小明合共有 12 元，比小華多 4 元。');
assert(!xssHl.includes('<script>') && xssHl.includes('&lt;script&gt;'), 'highlightQuestionHtml escapes HTML tags');
assert(xssHl.includes('<mark class="study-hl-num">12 元</mark>') && xssHl.includes('<mark class="study-hl-key">合共</mark>') && xssHl.includes('<mark class="study-hl-key">比</mark>'), 'highlightQuestionHtml marks numbers/units and cue words');

const expBank = st.buildExplanation({
  question: '題目',
  correctAnswer: '百萬位',
  steps: ['從右至左數位為個十百千萬十萬百萬']
}, '十萬位', 'g5_u9');
assert(expBank.sourceType === 'steps' && expBank.steps[0].includes('百萬'), 'buildExplanation prioritizes bank steps');

const expArith = st.buildExplanation({
  question: '【整數四則】計算：12 + 3 × 4 = ?',
  correctAnswer: '24'
}, '60', 'g4_u1');
assert(expArith.sourceType === 'arithmetic' && expArith.steps[0].includes('3 × 4 = 12') && expArith.steps[1].includes('12 + 12 = 24'), 'buildExplanation computes accurate order-of-operations steps');

const expMismatch = st.buildExplanation({
  question: '長方形 12 + 3 其實題意另計 = ?',
  correctAnswer: '999'
}, '15', 'g4_u5');
assert(expMismatch.sourceType === 'unit' && expMismatch.steps[0].includes('周界'), 'buildExplanation refuses mismatched arithmetic and falls back to unit tip');

// 6. 訓練區 vs 積分賽 嚴格隔離測試
sandbox.__t.setUser({
  nickname: 'tester',
  school: '測試小學',
  className: '4A',
  classNo: 1,
  gold: 100,
  expPacks: 1,
  hpPotions: 0,
  rankScore: 0,
  ownedMonsters: [{ id: 'fire_base', level: 5, exp: 0 }],
  trainingRecentQuestions: []
});

// 6a. 訓練區答錯：顯示 #battle-wrong-explain、暫停倒數、記錄 steps、唔自動跳題
pendingTimers.length = 0;
sandbox.WrongNote.resetSession();
sandbox.__t.setState({
  isRankedMode: false,
  isClimbMode: false,
  adventureTowerId: null,
  selectedGrade: 'G4',
  pendingStrandId: 'g4_u1',
  battleSettled: false,
  isAnswerLocked: false,
  currentQuizIndex: 1,
  currentMonsterIndex: 0,
  selectedBattleTeam: ['fire_base'],
  activePlayerMonster: { name: '火寶寶', element: 'fire', level: 5, currentHp: 500, maxHp: 500, def: 10, atk: 30, skillText: '火球', imgKey: 'fire_baby' },
  activeEnemy: { name: '魔王', element: 'water', level: 5, hp: 500, maxHp: 500, atk: 10, imgKey: 'water' },
  currentQuestionObj: {
    question: '計算：5 + 3 × 2 = ?',
    options: ['11', '16', '13', '10'],
    correctAnswer: '11',
    unitId: 'g4_u1'
  }
});
sandbox.syncStudyToolbarForBattle();
assert(!sandbox.document.getElementById('btn-study-highlight').classList.contains('hidden'), 'training mode shows highlighter button');

sandbox.handleAnswerSubmit('16', null);
const expPanel = sandbox.document.getElementById('battle-wrong-explain');
assert(!expPanel.classList.contains('hidden'), 'training wrong answer reveals #battle-wrong-explain');
assert(sandbox.__t.getState().battleTimerPaused === true, 'training wrong answer pauses boss timer');
assert(sandbox.document.getElementById('boss-attack-timer-badge').classList.contains('is-paused'), 'boss timer badge gets is-paused');
assert(sandbox.document.getElementById('explain-correct-ans').textContent === '11', 'explanation shows correct answer 11');
assert(sandbox.document.getElementById('battle-wrong-explain-steps').children.length >= 2, 'explanation renders step list');
assert(sandbox.__t.getState().pendingNextQuestionTimer === null, 'training wrong answer schedules no next-question timer');
// Flush VFX/popup timers to confirm none of them advances the question
while (pendingTimers.length) pendingTimers.shift().fn();
assert(sandbox.__t.getState().currentQuizIndex === 1 && !expPanel.classList.contains('hidden'), 'flushing timers keeps training on Q1 with explanation open');
assert(sandbox.WrongNote.getSessionWrongs()[0].steps.length > 0, 'training WrongNote stores explanation steps');

sandbox.__t.setBank([{ id: 'T_G4_1', grade: 4, unitKey: 'mixed', topic: '四則', question: '1+1=?', options: ['2', '3', '4', '5'], answer: '2' }]);
sandbox.continueAfterTrainingExplain();
assert(expPanel.classList.contains('hidden'), 'continueAfterTrainingExplain hides #battle-wrong-explain');
assert(sandbox.__t.getState().battleTimerPaused === false, 'continueAfterTrainingExplain resumes boss timer');
assert(sandbox.__t.getState().currentQuizIndex === 2, 'continueAfterTrainingExplain advances to question 2');

// 6b. 積分賽答錯：絕對唔顯示詳解、唔記錄 steps、結果頁唔顯示 steps、850ms 自動換題
pendingTimers.length = 0;
sandbox.WrongNote.resetSession();
sandbox.__t.setState({
  isRankedMode: true,
  isClimbMode: false,
  adventureTowerId: null,
  selectedGrade: 'G4',
  battleSettled: false,
  isAnswerLocked: false,
  currentQuizIndex: 1,
  currentMonsterIndex: 0,
  selectedBattleTeam: ['fire_base'],
  activePlayerMonster: { name: '火寶寶', element: 'fire', level: 5, currentHp: 500, maxHp: 500, def: 10, atk: 30, skillText: '火球', imgKey: 'fire_baby' },
  activeEnemy: { name: '魔王', element: 'water', level: 5, hp: 500, maxHp: 500, atk: 10, imgKey: 'water' },
  currentQuestionObj: {
    question: '計算：5 + 3 × 2 = ?',
    options: ['11', '16', '13', '10'],
    correctAnswer: '11',
    steps: ['先乘除後加減'],
    unitId: 'g4_u1'
  }
});
sandbox.syncStudyToolbarForBattle();
assert(sandbox.document.getElementById('btn-study-highlight').classList.contains('hidden'), 'ranked mode hides highlighter button');

sandbox.handleAnswerSubmit('16', null);
assert(expPanel.classList.contains('hidden'), 'ranked wrong answer NEVER reveals #battle-wrong-explain');
assert(sandbox.WrongNote.getSessionWrongs()[0].steps.length === 0, 'ranked WrongNote never records steps');
const rankedAdvTimer = pendingTimers.find(function (t) { return t.ms === 850; });
assert(!!rankedAdvTimer && sandbox.__t.getState().pendingNextQuestionTimer !== null, 'ranked wrong answer queues 850ms feedback delay');

sandbox.WrongNote.renderSessionReview('ranked-result-wrongs', { showSteps: false });
assert(!sandbox.document.getElementById('ranked-result-wrongs').innerHTML.includes('wrong-review-steps'), 'ranked result review hides steps even with showSteps:false');

rankedAdvTimer.fn();
assert(sandbox.__t.getState().currentQuizIndex === 2, 'ranked timer advances to next question without explanation');
assert(expPanel.classList.contains('hidden'), '#battle-wrong-explain stays hidden after ranked advance');

// 7. 程式模板出題修復壓力測試 (200 次)
sandbox.__t.setBank([]);
sandbox.__t.setState({ isRankedMode: false, isClimbMode: false, battleSettled: false });

function isPrime(n) {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) {
    if (n % d === 0) return false;
  }
  return true;
}

const templateCases = [
  { grade: 'G1', unit: 'g1_u5' },
  { grade: 'G1', unit: 'g1_u6' },
  { grade: 'G2', unit: 'g2_u4' },
  { grade: 'G3', unit: 'g3_u1' },
  { grade: 'G3', unit: 'g3_u3' },
  { grade: 'G5', unit: 'g5_u1' }
];

templateCases.forEach(function (tc) {
  sandbox.__t.setState({ selectedGrade: tc.grade, pendingStrandId: tc.unit });
  for (let i = 0; i < 200; i++) {
    sandbox.__t.clearUsed();
    const q = sandbox.__t.gen();
    if (!Array.isArray(q.options) || q.options.length !== 4) throw new Error(tc.unit + ' did not return 4 options');
    if (new Set(q.options).size !== 4) throw new Error(tc.unit + ' duplicate options: ' + JSON.stringify(q.options));
    if (q.options.indexOf(q.correctAnswer) === -1) throw new Error(tc.unit + ' correctAnswer missing: ' + JSON.stringify(q));

    if (tc.unit === 'g1_u5') {
      const m = String(q.correctAnswer).match(/^(-?\d+)\s*厘米$/);
      if (!m || Number(m[1]) <= 0) throw new Error('g1_u5 non-positive cm: ' + q.correctAnswer);
    }
    if (tc.unit === 'g1_u6') {
      if (q.options.some(function (o) { return String(o).trim() === '0 時正'; })) {
        throw new Error('g1_u6 emitted 0 時正: ' + JSON.stringify(q.options));
      }
    }
    if (tc.unit === 'g2_u4') {
      if (!/^\$\d+ 元 [1-9] 角$/.test(q.correctAnswer) || /[1-8]0\s*角/.test(q.question)) {
        throw new Error('g2_u4 invalid currency: ' + JSON.stringify(q));
      }
    }
    if (tc.unit === 'g5_u1') {
      const primeCount = q.options.filter(function (o) { return isPrime(Number(o)); }).length;
      if (primeCount !== 1) throw new Error('g5_u1 prime count ' + primeCount + ': ' + JSON.stringify(q.options));
    }
  }
  console.log('ok: 200-iteration template fuzz passed for ' + tc.unit);
});

if (!process.exitCode) console.log('study-tools-and-fixes-test: ALL PASSED');
