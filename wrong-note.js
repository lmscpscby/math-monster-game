/* 錯題回顧與錯題特訓本模組（純前端、零外部依賴、iPad Safari 友善） */
(function (global) {
    'use strict';

    var MAX_NOTES = 20;
    var STORAGE_PREFIX = 'mmg_wrong_notes_v1_';
    var sessionWrongs = [];

    function escHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function cleanPrompt(raw) {
        return String(raw || '').replace(/^【[^】]{0,80}】\s*/, '').trim();
    }

    function storageKey(nick) {
        var safe = String(nick || 'guest').trim() || 'guest';
        return STORAGE_PREFIX + safe;
    }

    function loadNotebook(nick) {
        try {
            var raw = localStorage.getItem(storageKey(nick));
            if (!raw) return [];
            var arr = JSON.parse(raw);
            return Array.isArray(arr) ? arr.filter(function (x) { return x && x.prompt && x.correctAnswer != null; }) : [];
        } catch (e) {
            return [];
        }
    }

    function saveNotebook(nick, list) {
        try {
            localStorage.setItem(storageKey(nick), JSON.stringify((list || []).slice(0, MAX_NOTES)));
        } catch (e) {}
    }

    function resetSession() {
        sessionWrongs = [];
    }

    function recordWrong(entry, nick) {
        if (!entry) return;
        var prompt = cleanPrompt(entry.prompt);
        var correctAnswer = String(entry.correctAnswer == null ? '' : entry.correctAnswer).trim();
        var userAnswer = String(entry.userAnswer == null ? '' : entry.userAnswer).trim();
        if (!prompt || !correctAnswer) return;
        var opts = Array.isArray(entry.options)
            ? entry.options.map(function (o) { return String(o == null ? '' : o).trim(); }).filter(Boolean)
            : [];
        var source = String(entry.source || '訓練場');

        var steps = Array.isArray(entry.steps)
            ? entry.steps.map(function (s) { return String(s == null ? '' : s).trim(); }).filter(Boolean)
            : [];

        var item = {
            id: 'wn_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            prompt: prompt,
            userAnswer: userAnswer || '（未作答）',
            correctAnswer: correctAnswer,
            options: opts,
            steps: steps,
            source: source,
            ts: Date.now()
        };
        sessionWrongs.push(item);

        var list = loadNotebook(nick);
        var filtered = list.filter(function (x) { return x.prompt !== prompt; });
        filtered.unshift(item);
        saveNotebook(nick, filtered.slice(0, MAX_NOTES));
    }

    function removeNote(nick, id) {
        var list = loadNotebook(nick).filter(function (x) { return x.id !== id; });
        saveNotebook(nick, list);
        return list;
    }

    function clearNotebook(nick) {
        saveNotebook(nick, []);
    }

    function getSessionWrongs() {
        return sessionWrongs.slice();
    }

    function renderSessionReview(containerId, opts) {
        var el = document.getElementById(containerId);
        if (!el) return;
        if (!sessionWrongs.length) {
            el.classList.add('hidden');
            el.innerHTML = '';
            return;
        }
        var showSteps = !(opts && opts.showSteps === false);
        el.classList.remove('hidden');
        var rows = sessionWrongs.map(function (w, idx) {
            var stepsHtml = '';
            if (showSteps && Array.isArray(w.steps) && w.steps.length) {
                stepsHtml = '<div class="wrong-review-steps">💡 解題：' + escHtml(w.steps.join(' ')) + '</div>';
            }
            return (
                '<li class="wrong-review-item">' +
                    '<div class="wrong-review-q">' + (idx + 1) + '. ' + escHtml(w.prompt) + '</div>' +
                    '<div class="wrong-review-ans">' +
                        '<span class="wrong-review-yours">你的答案：' + escHtml(w.userAnswer) + '</span>' +
                        '<span class="wrong-review-correct">正確答案：' + escHtml(w.correctAnswer) + '</span>' +
                    '</div>' +
                    stepsHtml +
                '</li>'
            );
        }).join('');
        el.innerHTML =
            '<details class="wrong-review-box">' +
                '<summary class="wrong-review-summary">📝 本場錯題回顧（共 ' + sessionWrongs.length + ' 題，已自動收入錯題本）</summary>' +
                '<ul class="wrong-review-list">' + rows + '</ul>' +
            '</details>';
    }

    global.WrongNote = {
        resetSession: resetSession,
        recordWrong: recordWrong,
        getSessionWrongs: getSessionWrongs,
        loadNotebook: loadNotebook,
        removeNote: removeNote,
        clearNotebook: clearNotebook,
        renderSessionReview: renderSessionReview,
        escHtml: escHtml
    };
})(window);
