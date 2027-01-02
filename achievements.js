/* 成就勳章牆與個人稱號系統（純前端、零圖片依賴、localStorage 持久化） */
(function (global) {
    'use strict';

    var TITLE_STORAGE_PREFIX = 'mmg_equipped_title_v1_';

    var ACHIEVEMENT_DEFS = [
        {
            id: 'adv_stars_15',
            icon: '🌟',
            name: '道館初探',
            title: '道館見習生',
            desc: '元素道館累計獲得 15 顆星',
            goal: 15,
            measure: function (ctx) { return ctx.advStars; }
        },
        {
            id: 'adv_stars_60',
            icon: '👑',
            name: '元素征服者',
            title: '元素道館王者',
            desc: '元素道館累計獲得 60 顆星',
            goal: 60,
            measure: function (ctx) { return ctx.advStars; }
        },
        {
            id: 'endless_10',
            icon: '∞',
            name: '無盡極限勇者',
            title: '深淵破浪者',
            desc: '任一元素道館無限模式最佳紀錄達第 10 波',
            goal: 10,
            measure: function (ctx) { return ctx.bestEndless; }
        },
        {
            id: 'train_5',
            icon: '📚',
            name: '訓練場勤奮生',
            title: '數理學霸',
            desc: '訓練場累計通關 5 個不同單元',
            goal: 5,
            measure: function (ctx) { return ctx.trainingClears; }
        },
        {
            id: 'ranked_300',
            icon: '🏆',
            name: '排位賽新星',
            title: '爭霸新星',
            desc: '積分爭霸賽累計達 300 分',
            goal: 300,
            measure: function (ctx) { return ctx.rankScore; }
        },
        {
            id: 'ranked_1500',
            icon: '⚔️',
            name: '排位傳說強者',
            title: '數理宗師',
            desc: '積分爭霸賽累計達 1,500 分',
            goal: 1500,
            measure: function (ctx) { return ctx.rankScore; }
        },
        {
            id: 'mon_8',
            icon: '🐉',
            name: '神獸收藏家',
            title: '萬獸召喚師',
            desc: '擁有 8 隻或以上不同怪獸',
            goal: 8,
            measure: function (ctx) { return ctx.ownedCount; }
        },
        {
            id: 'mon_ssr',
            icon: '✨',
            name: '天命召喚師',
            title: '星軌天選者',
            desc: '擁有任一隻 SSR 傳說神獸',
            goal: 1,
            measure: function (ctx) { return ctx.ssrCount; }
        },
        {
            id: 'mon_lv30',
            icon: '🔥',
            name: '滿級培育大師',
            title: '覺醒宗師',
            desc: '將任一隻怪獸培育至 Lv.30',
            goal: 30,
            measure: function (ctx) { return ctx.maxMonsterLv; }
        },
        {
            id: 'gold_3000',
            icon: '🪙',
            name: '王國大富翁',
            title: '黃金大亨',
            desc: '持有金幣達 3,000 以上',
            goal: 3000,
            measure: function (ctx) { return ctx.gold; }
        },
        {
            id: 'streak_2',
            icon: '👑',
            name: '雙季連霸',
            title: '連霸王者',
            desc: '連續 2 個賽季打入同年級頭三名',
            goal: 2,
            measure: function (ctx) { return ctx.honorStreak; }
        },
        {
            id: 'streak_3',
            icon: '💎',
            name: '傳奇三連霸',
            title: '不朽傳奇',
            desc: '連續 3 個賽季打入同年級頭三名',
            goal: 3,
            measure: function (ctx) { return ctx.honorStreak; }
        }
    ];

    function storageKey(nick) {
        var safe = String(nick || 'guest').trim() || 'guest';
        return TITLE_STORAGE_PREFIX + safe;
    }

    function getEquippedTitleId(nick) {
        try {
            return localStorage.getItem(storageKey(nick)) || '';
        } catch (e) {
            return '';
        }
    }

    function setEquippedTitleId(nick, id) {
        try {
            if (!id) localStorage.removeItem(storageKey(nick));
            else localStorage.setItem(storageKey(nick), String(id));
        } catch (e) {}
    }

    function computeMetrics(user, helpers) {
        var u = user || {};
        var advStars = 0;
        var bestEndless = 0;
        var prog = u.adventureProgress || {};
        ['addition', 'subtraction', 'multiplication', 'division', 'mixed', 'compare', 'sequence', 'gradeMix'].forEach(function (k) {
            if (Array.isArray(prog[k])) {
                prog[k].forEach(function (s) { advStars += Math.max(0, Math.min(3, Math.floor(Number(s) || 0))); });
            }
            if (prog.endlessBest && prog.endlessBest[k]) {
                bestEndless = Math.max(bestEndless, Math.floor(Number(prog.endlessBest[k]) || 0));
            }
        });

        var clearsObj = u.trainingUnitClears || u.trainingClears || {};
        var trainingClears = Object.keys(clearsObj).filter(function (k) { return Number(clearsObj[k]) > 0; }).length;
        var owned = Array.isArray(u.ownedMonsters) ? u.ownedMonsters : [];
        var maxLv = 0;
        var ssrCount = 0;
        owned.forEach(function (m) {
            if (!m) return;
            var lv = Math.floor(Number(m.level) || 1);
            if (lv > maxLv) maxLv = lv;
            if (helpers && typeof helpers.isSsrId === 'function' && helpers.isSsrId(m.id)) {
                ssrCount += 1;
            }
        });
        var helperStreak = (helpers && typeof helpers.getHonorStreak === 'function')
            ? Math.floor(Number(helpers.getHonorStreak(u)) || 0)
            : 0;
        var honorStreak = Math.max(0, Math.floor(Number(u.honorStreak) || 0), helperStreak);

        return {
            advStars: advStars,
            bestEndless: bestEndless,
            trainingClears: trainingClears,
            rankScore: Math.max(0, Math.floor(Number(u.rankScore) || 0)),
            ownedCount: owned.length,
            ssrCount: ssrCount,
            maxMonsterLv: maxLv,
            gold: Math.max(0, Math.floor(Number(u.gold) || 0)),
            honorStreak: honorStreak
        };
    }

    function evaluateAll(user, helpers) {
        var ctx = computeMetrics(user, helpers);
        return ACHIEVEMENT_DEFS.map(function (def) {
            var cur = Math.max(0, Math.floor(Number(def.measure(ctx)) || 0));
            var unlocked = cur >= def.goal;
            var pct = Math.min(100, Math.round((cur / def.goal) * 100));
            return {
                id: def.id,
                icon: def.icon,
                name: def.name,
                title: def.title,
                desc: def.desc,
                goal: def.goal,
                current: Math.min(cur, def.goal),
                rawCurrent: cur,
                pct: pct,
                unlocked: unlocked
            };
        });
    }

    function getEquippedTitleText(user, helpers) {
        if (!user) return '';
        var eqId = getEquippedTitleId(user.nickname);
        if (!eqId) return '';
        var list = evaluateAll(user, helpers);
        for (var i = 0; i < list.length; i++) {
            if (list[i].id === eqId && list[i].unlocked) {
                return list[i].icon + ' ' + list[i].title;
            }
        }
        return '';
    }

    global.Achievements = {
        DEFS: ACHIEVEMENT_DEFS,
        evaluateAll: evaluateAll,
        getEquippedTitleId: getEquippedTitleId,
        setEquippedTitleId: setEquippedTitleId,
        getEquippedTitleText: getEquippedTitleText
    };
})(window);
