/* 主站 ⇄ 小小休憩區（星靈像素牧場）橋接規格、ID 映射、壓縮存檔合併、純文字出題與班級合作目標模組 */
(function (global) {
    'use strict';

    var MAIN_TO_RANCH_MONSTER = {
        fire_base: 'fire',
        water_base: 'water',
        grass_base: 'grass',
        thunder_base: 'thunder',
        sh1: 'sh_qinglong',
        sh2: 'sh_dijiang',
        sh3: 'sh_zhulong',
        sh4: 'sh_taotie',
        sh5: 'sh_jiuwei',
        sh6: 'sh_qiongqi',
        sh9: 'sh_yinglong',
        sh10: 'sh_zhuyan',
        sh11: 'sh_bifang',
        sh12: 'sh_baize'
    };

    var MAIN_TO_RANCH_HERO = {
        st_elden: 'hero_elden',
        st_elijah: 'hero_elijah',
        st_fey: 'hero_fey',
        st_lucia: 'hero_lucia',
        st_malakor: 'hero_malakor'
    };

    function toHktShiftedDate(dateObj) {
        var ms = (dateObj instanceof Date && isFinite(dateObj.getTime()))
            ? dateObj.getTime()
            : Date.now();
        return new Date(ms + 8 * 3600 * 1000);
    }

    function getHktDateStr(dateObj) {
        var d = toHktShiftedDate(dateObj);
        var y = d.getUTCFullYear();
        var m = String(d.getUTCMonth() + 1).padStart(2, '0');
        var day = String(d.getUTCDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function getHktWeekKey(dateObj) {
        var d = toHktShiftedDate(dateObj);
        var dow = d.getUTCDay(); // 0=Sun..6=Sat
        var sinceMon = (dow + 6) % 7;
        var mon = new Date(d.getTime() - sinceMon * 86400 * 1000);
        var y = mon.getUTCFullYear();
        var m = String(mon.getUTCMonth() + 1).padStart(2, '0');
        var day = String(mon.getUTCDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function gradeNumberFromClass(className) {
        var s = String(className || '').trim().toUpperCase();
        if (s.indexOf('1') !== -1 || s.indexOf('一') !== -1) return 1;
        if (s.indexOf('2') !== -1 || s.indexOf('二') !== -1) return 2;
        if (s.indexOf('3') !== -1 || s.indexOf('三') !== -1) return 3;
        if (s.indexOf('4') !== -1 || s.indexOf('四') !== -1) return 4;
        if (s.indexOf('5') !== -1 || s.indexOf('五') !== -1) return 5;
        return 6;
    }

    function getOwnedRanchMonsterIds(user) {
        var owned = (user && Array.isArray(user.ownedMonsters)) ? user.ownedMonsters : [];
        var seen = {};
        var out = [];
        for (var i = 0; i < owned.length; i++) {
            var item = owned[i];
            if (!item || !item.id) continue;
            var mapped = MAIN_TO_RANCH_MONSTER[item.id];
            if (mapped && !seen[mapped]) {
                seen[mapped] = true;
                out.push(mapped);
            }
        }
        return out;
    }

    function getOwnedRanchHeroIds(user, opts) {
        var owned = (user && Array.isArray(user.ownedMonsters)) ? user.ownedMonsters : [];
        var seen = {};
        var out = [];
        for (var i = 0; i < owned.length; i++) {
            var item = owned[i];
            if (!item || !item.id) continue;
            var mapped = MAIN_TO_RANCH_HERO[item.id];
            if (mapped && !seen[mapped]) {
                seen[mapped] = true;
                out.push(mapped);
            }
        }
        var honorStreak = Math.max(0, Math.floor(Number((opts && opts.honorStreak) || (user && user.honorStreak) || 0)));
        var unlockedOutfits = (user && user.ranchState && Array.isArray(user.ranchState.unlockedOutfits))
            ? user.ranchState.unlockedOutfits
            : [];
        var hasCaesarUnlock = Boolean(
            user && (
                user.isAdmin === true ||
                honorStreak >= 2 ||
                Math.floor(Number(user.rankScore) || 0) >= 1500 ||
                unlockedOutfits.indexOf(3) !== -1
            )
        );
        if (hasCaesarUnlock && !seen.hero_caesar) {
            out.unshift('hero_caesar');
        }
        return out;
    }

    function uniqueStrings(arr, maxLen) {
        var list = Array.isArray(arr) ? arr : [];
        var seen = {};
        var out = [];
        for (var i = 0; i < list.length; i++) {
            var v = String(list[i] == null ? '' : list[i]).trim();
            if (!v || seen[v]) continue;
            seen[v] = true;
            out.push(v);
            if (maxLen && out.length >= maxLen) break;
        }
        return out;
    }

    function normalizeUnlockedOutfits(arr) {
        var list = Array.isArray(arr) ? arr : [];
        var seen = { 0: true };
        var out = [0];
        for (var i = 0; i < list.length; i++) {
            var n = Math.floor(Number(list[i]));
            if (!isFinite(n) || n < 0 || n > 99 || seen[n]) continue;
            seen[n] = true;
            out.push(n);
        }
        out.sort(function (a, b) { return a - b; });
        return out;
    }

    function compactPlots(rawPlots) {
        var arr = Array.isArray(rawPlots) ? rawPlots : [];
        var out = [];
        for (var i = 0; i < 16; i++) {
            var p = arr[i];
            if (!p || typeof p !== 'object') {
                out.push({ c: '', t: 0, w: 0 });
                continue;
            }
            var crop = String(p.c !== undefined ? p.c : (p.crop || '')).trim();
            if (crop !== 'wheat' && crop !== 'berry' && crop !== 'herb') crop = '';
            var t = crop ? Math.max(0, Math.floor(Number(p.t !== undefined ? p.t : p.plantedAt) || 0)) : 0;
            var w = (crop && (p.w === 1 || p.w === true || p.watered === true)) ? 1 : 0;
            out.push({ c: crop, t: t, w: w });
        }
        return out;
    }

    function normalizeDaily(rawDaily, todayStr) {
        var d = (rawDaily && typeof rawDaily === 'object') ? rawDaily : {};
        var day = String(d.day || todayStr || getHktDateStr()).slice(0, 10);
        if (todayStr && day !== todayStr) {
            day = todayStr;
            return {
                day: day,
                dewUsed: 0,
                waterCount: 0,
                petCount: 0,
                claimed: {},
                wateredFriends: [],
                catchupUsed: false
            };
        }
        var claimed = {};
        if (d.claimed && typeof d.claimed === 'object') {
            ['water', 'pet', 'dew'].forEach(function (k) {
                if (d.claimed[k]) claimed[k] = true;
            });
        }
        return {
            day: day,
            dewUsed: Math.max(0, Math.min(10, Math.floor(Number(d.dewUsed) || 0))),
            waterCount: Math.max(0, Math.min(999, Math.floor(Number(d.waterCount) || 0))),
            petCount: Math.max(0, Math.min(999, Math.floor(Number(d.petCount) || 0))),
            claimed: claimed,
            wateredFriends: uniqueStrings(d.wateredFriends, 10),
            catchupUsed: Boolean(d.catchupUsed)
        };
    }

    function normalizeCoopWeek(rawCoop, currentWeekKey) {
        var c = (rawCoop && typeof rawCoop === 'object') ? rawCoop : {};
        var wk = String(c.weekKey || currentWeekKey || getHktWeekKey()).slice(0, 10);
        if (currentWeekKey && wk !== currentWeekKey) {
            return {
                weekKey: currentWeekKey,
                harvests: 0,
                dews: 0,
                waters: 0,
                claimedTiers: []
            };
        }
        var tiers = [];
        var rawTiers = Array.isArray(c.claimedTiers) ? c.claimedTiers : [];
        for (var i = 0; i < rawTiers.length; i++) {
            var n = Math.floor(Number(rawTiers[i]) || 0);
            if ((n === 10 || n === 25 || n === 50) && tiers.indexOf(n) === -1) tiers.push(n);
        }
        tiers.sort(function (a, b) { return a - b; });
        return {
            weekKey: wk,
            harvests: Math.max(0, Math.floor(Number(c.harvests) || 0)),
            dews: Math.max(0, Math.floor(Number(c.dews) || 0)),
            waters: Math.max(0, Math.floor(Number(c.waters) || 0)),
            claimedTiers: tiers
        };
    }

    function normalizeMonsterStats(rawStats) {
        var src = (rawStats && typeof rawStats === 'object') ? rawStats : {};
        var out = {};
        var keys = Object.keys(src);
        for (var i = 0; i < keys.length; i++) {
            var id = String(keys[i] || '').trim();
            if (!id) continue;
            var rec = src[id];
            if (!rec || typeof rec !== 'object') continue;
            out[id] = {
                affection: Math.max(1, Math.floor(Number(rec.affection) || 1)),
                lastBonusDay: String(rec.lastBonusDay || '').slice(0, 10)
            };
        }
        return out;
    }

    function compactRanchState(raw, nowDate) {
        if (!raw || typeof raw !== 'object') return null;
        var today = getHktDateStr(nowDate);
        var weekKey = getHktWeekKey(nowDate);
        var gender = raw.gender === 'f' ? 'f' : 'm';
        var avatarMode = raw.avatarMode === 'hero' ? 'hero' : 'summoner';
        var heroId = String(raw.heroId || 'hero_elden').trim() || 'hero_elden';
        var outfitId = Math.max(0, Math.floor(Number(raw.outfitId) || 0));
        var updatedAt = Math.max(0, Math.floor(Number(raw.updatedAt) || Date.now()));
        return {
            gender: gender,
            avatarMode: avatarMode,
            heroId: heroId,
            outfitId: outfitId,
            unlockedOutfits: normalizeUnlockedOutfits(raw.unlockedOutfits),
            xmasStamps: uniqueStrings(raw.xmasStamps, 20),
            cnyStamps: uniqueStrings(raw.cnyStamps, 20),
            activeMonsterIds: uniqueStrings(raw.activeMonsterIds, 3),
            monsterStats: normalizeMonsterStats(raw.monsterStats),
            daily: normalizeDaily(raw.daily, today),
            coopWeek: normalizeCoopWeek(raw.coopWeek, weekKey),
            plots: compactPlots(raw.plots),
            updatedAt: updatedAt
        };
    }

    function mergeRanchStates(localRs, cloudRs, localNewer, nowDate) {
        var a = compactRanchState(localRs, nowDate);
        var b = compactRanchState(cloudRs, nowDate);
        if (!a && !b) return null;
        if (!a) return b;
        if (!b) return a;

        var useA = (a.updatedAt !== b.updatedAt) ? (a.updatedAt > b.updatedAt) : Boolean(localNewer);
        var winner = useA ? a : b;
        var mergedStats = normalizeMonsterStats(a.monsterStats);
        Object.keys(b.monsterStats).forEach(function (id) {
            var cur = mergedStats[id];
            var inc = b.monsterStats[id];
            if (!cur) {
                mergedStats[id] = inc;
            } else {
                mergedStats[id] = {
                    affection: Math.max(cur.affection, inc.affection),
                    lastBonusDay: cur.lastBonusDay >= inc.lastBonusDay ? cur.lastBonusDay : inc.lastBonusDay
                };
            }
        });

        var wk = getHktWeekKey(nowDate);
        var cwA = a.coopWeek;
        var cwB = b.coopWeek;
        var mergedCoop = {
            weekKey: wk,
            harvests: (cwA.weekKey === wk ? cwA.harvests : 0) > (cwB.weekKey === wk ? cwB.harvests : 0)
                ? (cwA.weekKey === wk ? cwA.harvests : 0)
                : (cwB.weekKey === wk ? cwB.harvests : 0),
            dews: Math.max(cwA.weekKey === wk ? cwA.dews : 0, cwB.weekKey === wk ? cwB.dews : 0),
            waters: Math.max(cwA.weekKey === wk ? cwA.waters : 0, cwB.weekKey === wk ? cwB.waters : 0),
            claimedTiers: []
        };
        [cwA, cwB].forEach(function (cw) {
            if (cw.weekKey !== wk) return;
            cw.claimedTiers.forEach(function (tier) {
                if (mergedCoop.claimedTiers.indexOf(tier) === -1) mergedCoop.claimedTiers.push(tier);
            });
        });
        mergedCoop.claimedTiers.sort(function (x, y) { return x - y; });

        var mergedDaily = winner.daily;
        if (a.daily.day === b.daily.day) {
            var mergedClaimed = Object.assign({}, a.daily.claimed, b.daily.claimed);
            mergedDaily = {
                day: winner.daily.day,
                dewUsed: Math.max(a.daily.dewUsed, b.daily.dewUsed),
                waterCount: Math.max(a.daily.waterCount, b.daily.waterCount),
                petCount: Math.max(a.daily.petCount, b.daily.petCount),
                claimed: mergedClaimed,
                wateredFriends: uniqueStrings(a.daily.wateredFriends.concat(b.daily.wateredFriends), 10),
                catchupUsed: Boolean(a.daily.catchupUsed || b.daily.catchupUsed)
            };
        }

        return {
            gender: winner.gender,
            avatarMode: winner.avatarMode,
            heroId: winner.heroId,
            outfitId: winner.outfitId,
            unlockedOutfits: normalizeUnlockedOutfits(a.unlockedOutfits.concat(b.unlockedOutfits)),
            xmasStamps: uniqueStrings(a.xmasStamps.concat(b.xmasStamps), 20),
            cnyStamps: uniqueStrings(a.cnyStamps.concat(b.cnyStamps), 20),
            activeMonsterIds: winner.activeMonsterIds.slice(0, 3),
            monsterStats: mergedStats,
            daily: mergedDaily,
            coopWeek: mergedCoop,
            plots: winner.plots,
            updatedAt: Math.max(a.updatedAt, b.updatedAt)
        };
    }

    function buildRanchQuestionPool(wordBank, blacklistSet) {
        var raw = [];
        if (Array.isArray(wordBank)) {
            raw = wordBank;
        } else if (wordBank && typeof wordBank === 'object') {
            Object.keys(wordBank).forEach(function (k) {
                if (Array.isArray(wordBank[k])) raw = raw.concat(wordBank[k]);
            });
        }

        var bl = null;
        if (blacklistSet && typeof blacklistSet.has === 'function') bl = blacklistSet;
        else if (Array.isArray(blacklistSet)) bl = new Set(blacklistSet);
        else if (blacklistSet && typeof blacklistSet === 'object') bl = { has: function (k) { return !!blacklistSet[k]; } };

        var byGrade = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
        for (var i = 0; i < raw.length; i++) {
            var q = raw[i];
            if (!q || typeof q !== 'object') continue;
            if (q.image || q.img || q.hasImage) continue;
            if (bl && q.id && bl.has(q.id)) continue;
            if (typeof q.question !== 'string' || !q.question.trim()) continue;
            if (!Array.isArray(q.options) || q.options.length < 2) continue;
            if (q.answer == null || String(q.answer).trim() === '') continue;
            var g = Math.floor(Number(q.grade) || 0);
            if (g < 1 || g > 6) continue;
            byGrade[g].push({
                id: String(q.id || ''),
                grade: g,
                unitName: String(q.topic || q.unitKey || ''),
                question: q.question.trim(),
                options: q.options.map(function (o) { return String(o); }),
                answer: String(q.answer).trim(),
                steps: Array.isArray(q.steps) ? q.steps.slice(0, 4).map(function (s) { return String(s); }) : []
            });
        }

        var pool = [];
        [1, 2, 3, 4, 5, 6].forEach(function (g) {
            var arr = byGrade[g];
            for (var j = arr.length - 1; j > 0; j--) {
                var r = Math.floor(Math.random() * (j + 1));
                var tmp = arr[j];
                arr[j] = arr[r];
                arr[r] = tmp;
            }
            pool = pool.concat(arr.slice(0, 25));
        });
        return pool;
    }

    function buildRanchPreview(user) {
        if (!user || typeof user !== 'object') return null;
        var rs = user.ranchState && typeof user.ranchState === 'object' ? user.ranchState : {};
        var wk = getHktWeekKey();
        var cw = normalizeCoopWeek(rs.coopWeek, wk);
        var active = Array.isArray(rs.activeMonsterIds) && rs.activeMonsterIds.length
            ? uniqueStrings(rs.activeMonsterIds, 3)
            : getOwnedRanchMonsterIds(user).slice(0, 3);
        return {
            avatarMode: rs.avatarMode === 'hero' ? 'hero' : 'summoner',
            heroId: String(rs.heroId || 'hero_elden'),
            outfitId: Math.max(0, Math.floor(Number(rs.outfitId) || 0)),
            gender: rs.gender === 'f' ? 'f' : 'm',
            activeMonsterIds: active,
            coopWeek: cw
        };
    }

    function aggregateClassCoop(className, ownUser, peers, weekKey) {
        var wk = String(weekKey || getHktWeekKey()).slice(0, 10);
        var seen = {};
        var harvests = 0;
        var dews = 0;
        var waters = 0;
        var memberCount = 0;

        function includeMember(nick, cw) {
            var nk = String(nick || '').trim().toLowerCase();
            if (!nk || seen[nk]) return;
            seen[nk] = true;
            memberCount += 1;
            var norm = normalizeCoopWeek(cw, wk);
            harvests += norm.harvests;
            dews += norm.dews;
            waters += norm.waters;
        }

        if (ownUser && ownUser.nickname && !ownUser.isAdmin) {
            includeMember(ownUser.nickname, ownUser.ranchState && ownUser.ranchState.coopWeek);
        }
        var peerList = Array.isArray(peers) ? peers : [];
        for (var i = 0; i < peerList.length; i++) {
            var p = peerList[i];
            if (!p || !p.nickname) continue;
            var pCw = (p.ranchPreview && p.ranchPreview.coopWeek) || p.coopWeek || (p.ranchState && p.ranchState.coopWeek);
            includeMember(p.nickname, pCw);
        }

        var totalActions = harvests + dews * 2 + waters;
        return {
            className: String(className || ''),
            weekKey: wk,
            harvests: harvests,
            dews: dews,
            waters: waters,
            totalActions: totalActions,
            memberCount: memberCount,
            tiers: [10, 25, 50]
        };
    }

    function buildRanchInitPayload(user, opts) {
        var u = user || {};
        var o = opts || {};
        var gradeNum = gradeNumberFromClass(u.className);
        var honorStreak = Math.max(0, Math.floor(Number(o.honorStreak !== undefined ? o.honorStreak : u.honorStreak) || 0));
        var ownedMonsters = getOwnedRanchMonsterIds(u);
        var ownedHeroes = getOwnedRanchHeroIds(u, { honorStreak: honorStreak });
        var questionPool = Array.isArray(o.questionPool)
            ? o.questionPool
            : buildRanchQuestionPool(o.wordBank, o.blacklistSet);

        var rawPeers = Array.isArray(o.classmates) ? o.classmates : [];
        var selfNick = String(u.nickname || '').trim().toLowerCase();
        var classmates = [];
        for (var i = 0; i < rawPeers.length; i++) {
            var p = rawPeers[i];
            if (!p || !p.nickname) continue;
            if (selfNick && String(p.nickname).trim().toLowerCase() === selfNick) continue;
            var prev = p.ranchPreview || buildRanchPreview(p) || {
                avatarMode: 'summoner',
                heroId: 'hero_elden',
                outfitId: 0,
                gender: 'm',
                activeMonsterIds: ['fire', 'water', 'grass']
            };
            classmates.push({
                nickname: String(p.nickname),
                school: String(p.school || ''),
                className: String(p.className || ''),
                rankScore: Math.max(0, Math.floor(Number(p.rankScore) || 0)),
                honorStreak: Math.max(0, Math.floor(Number(p.honorStreak) || 0)),
                ranchPreview: prev
            });
            if (classmates.length >= 24) break;
        }

        var classCoop = o.classCoop && typeof o.classCoop === 'object'
            ? o.classCoop
            : aggregateClassCoop(u.className || ('小' + gradeNum), u, classmates, getHktWeekKey());

        return {
            type: 'ranch:init',
            isAdmin: u.isAdmin === true,
            isDemoMode: Boolean(o.isDemoMode),
            coins: Math.max(0, Math.floor(Number(u.gold) || 0)),
            exp: Math.max(0, Math.floor(Number(u.expPacks) || 0)),
            pot: Math.max(0, Math.floor(Number(u.hpPotions) || 0)),
            grade: gradeNum,
            playerProfile: {
                nickname: String(u.nickname || '冒險者'),
                school: String(u.school || ''),
                className: String(u.className || ''),
                rankScore: Math.max(0, Math.floor(Number(u.rankScore) || 0)),
                honorStreak: honorStreak
            },
            ownedMonsterIds: ownedMonsters,
            ownedHeroIds: ownedHeroes,
            savedRanchState: compactRanchState(u.ranchState),
            questionPool: questionPool,
            classmates: classmates,
            classCoop: classCoop
        };
    }

    function clampDelta(val, min, max) {
        var n = Math.trunc(Number(val) || 0);
        if (!isFinite(n)) return 0;
        if (n < min) return min;
        if (n > max) return max;
        return n;
    }

    function applyRanchSyncToUser(user, msg) {
        if (!user || !msg || typeof msg !== 'object') {
            return { deltaCoins: 0, deltaExp: 0, deltaPot: 0 };
        }
        var dCoins = clampDelta(msg.deltaCoins, -5000, 1000);
        var dExp = clampDelta(msg.deltaExp, -50, 20);
        var dPot = clampDelta(msg.deltaPot, -20, 10);

        user.gold = Math.max(0, Math.floor(Number(user.gold) || 0) + dCoins);
        user.expPacks = Math.max(0, Math.floor(Number(user.expPacks) || 0) + dExp);
        user.hpPotions = Math.max(0, Math.floor(Number(user.hpPotions) || 0) + dPot);

        if (msg.ranchState && typeof msg.ranchState === 'object') {
            var nextRs = compactRanchState(msg.ranchState);
            if (nextRs) {
                nextRs.updatedAt = Date.now();
                user.ranchState = nextRs;
            }
        }
        return {
            deltaCoins: dCoins,
            deltaExp: dExp,
            deltaPot: dPot
        };
    }

    global.RanchBridge = {
        MAIN_TO_RANCH_MONSTER: MAIN_TO_RANCH_MONSTER,
        MAIN_TO_RANCH_HERO: MAIN_TO_RANCH_HERO,
        getHktDateStr: getHktDateStr,
        getHktWeekKey: getHktWeekKey,
        gradeNumberFromClass: gradeNumberFromClass,
        getOwnedRanchMonsterIds: getOwnedRanchMonsterIds,
        getOwnedRanchHeroIds: getOwnedRanchHeroIds,
        compactRanchState: compactRanchState,
        mergeRanchStates: mergeRanchStates,
        buildRanchQuestionPool: buildRanchQuestionPool,
        buildRanchPreview: buildRanchPreview,
        aggregateClassCoop: aggregateClassCoop,
        buildRanchInitPayload: buildRanchInitPayload,
        applyRanchSyncToUser: applyRanchSyncToUser
    };
})(typeof window !== 'undefined' ? window : globalThis);
