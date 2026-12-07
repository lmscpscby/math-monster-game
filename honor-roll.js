/* 歷屆榮譽榜（連霸計算與徽章格式化）＋ 新手 3 步導覽狀態模組 */
(function (global) {
    'use strict';

    var GRADES = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6'];
    var ONBOARDING_CLAIMED_PREFIX = 'mmg_onboarding_claimed_v1_';

    function normNick(nickname) {
        return String(nickname || '').trim().toLowerCase();
    }

    function isBuiltInAdminEntry(entry) {
        if (!entry) return false;
        if (entry.isAdmin === true) return true;
        var nick = normNick(entry.nickname || entry.displayName || entry.alias);
        if (nick === 'mr to' || nick === 'yin') return true;
        var key = normNick(entry.key);
        if (key === 'user_mr to' || key === 'user_mrto' || key === 'user_yin') return true;
        return false;
    }

    function computeConsecutiveTop3Streaks(epochsList) {
        var list = Array.isArray(epochsList) ? epochsList.slice() : [];
        list = list.filter(function (item) {
            return item && Math.floor(Number(item.epoch) || 0) > 0;
        });
        list.sort(function (a, b) {
            return Math.floor(Number(a.epoch) || 0) - Math.floor(Number(b.epoch) || 0);
        });

        var byNick = {};
        var latestEpoch = 0;

        for (var i = 0; i < list.length; i++) {
            var epochObj = list[i];
            var ep = Math.floor(Number(epochObj.epoch) || 0);
            if (ep <= 0) continue;
            if (ep > latestEpoch) latestEpoch = ep;

            var gradesMap = (epochObj.grades && typeof epochObj.grades === 'object') ? epochObj.grades : {};
            var seenInEpoch = {};

            for (var gIdx = 0; gIdx < GRADES.length; gIdx++) {
                var g = GRADES[gIdx];
                var rows = Array.isArray(gradesMap[g]) ? gradesMap[g] : [];
                for (var rIdx = 0; rIdx < rows.length; rIdx++) {
                    var row = rows[rIdx];
                    if (!row || isBuiltInAdminEntry(row)) continue;
                    var rank = Math.floor(Number(row.rank) || 0);
                    if (rank < 1 || rank > 3) continue;
                    var nickDisplay = String(row.nickname || '').trim();
                    var nk = normNick(nickDisplay);
                    if (!nk || seenInEpoch[nk]) continue;
                    seenInEpoch[nk] = true;

                    if (!byNick[nk]) {
                        byNick[nk] = {
                            current: 0,
                            max: 0,
                            nickname: nickDisplay,
                            grade: String(row.grade || g),
                            lastEpoch: 0
                        };
                    }
                    var st = byNick[nk];
                    if (nickDisplay) st.nickname = nickDisplay;
                    st.grade = String(row.grade || g);
                    if (st.lastEpoch === ep - 1) {
                        st.current += 1;
                    } else if (st.lastEpoch !== ep) {
                        st.current = 1;
                    }
                    st.lastEpoch = ep;
                    if (st.current > st.max) st.max = st.current;
                }
            }
        }

        var currentByNick = {};
        var maxByNick = {};
        var keys = Object.keys(byNick);
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            var info = byNick[key];
            if (latestEpoch > 0 && info.lastEpoch !== latestEpoch) {
                info.current = 0;
            }
            currentByNick[key] = info.current;
            maxByNick[key] = info.max;
        }

        return {
            latestEpoch: latestEpoch,
            byNick: byNick,
            currentByNick: currentByNick,
            maxByNick: maxByNick
        };
    }

    function getStreakForUser(streaksData, nickOrUser) {
        var nick = (nickOrUser && typeof nickOrUser === 'object')
            ? nickOrUser.nickname
            : nickOrUser;
        var nk = normNick(nick);
        if (!nk || !streaksData || typeof streaksData !== 'object') {
            return { current: 0, max: 0, best: 0 };
        }
        var rec = null;
        if (streaksData.byNick && typeof streaksData.byNick === 'object') {
            rec = streaksData.byNick[nk] || null;
        } else {
            rec = streaksData[nk] || null;
        }
        if (!rec || typeof rec !== 'object') {
            var maxAlt = streaksData.maxByNick ? Math.floor(Number(streaksData.maxByNick[nk]) || 0) : 0;
            var curAlt = streaksData.currentByNick ? Math.floor(Number(streaksData.currentByNick[nk]) || 0) : 0;
            return { current: curAlt, max: maxAlt, best: Math.max(curAlt, maxAlt) };
        }
        var cur = Math.max(0, Math.floor(Number(rec.current) || 0));
        var mx = Math.max(0, Math.floor(Number(rec.max) || 0));
        return {
            current: cur,
            max: mx,
            best: Math.max(cur, mx)
        };
    }

    function formatStreakBadge(streakCount) {
        var n = Math.floor(Number(streakCount) || 0);
        if (n >= 3) {
            return {
                icon: '💎',
                label: '連霸 ' + n + ' 季',
                shortLabel: '💎×' + n,
                tier: 'diamond',
                count: n
            };
        }
        if (n === 2) {
            return {
                icon: '👑',
                label: '連霸 2 季',
                shortLabel: '👑×2',
                tier: 'crown',
                count: 2
            };
        }
        if (n === 1) {
            return {
                icon: '🏅',
                label: '曾登頭三',
                shortLabel: '🏅',
                tier: 'medal',
                count: 1
            };
        }
        return null;
    }

    function claimStorageKey(nick) {
        var safe = String(nick || '').trim();
        return safe ? (ONBOARDING_CLAIMED_PREFIX + safe) : '';
    }

    function isOnboardingClaimedLocally(nick) {
        try {
            var key = claimStorageKey(nick);
            if (!key || typeof localStorage === 'undefined') return false;
            return localStorage.getItem(key) === '1';
        } catch (e) {
            return false;
        }
    }

    function markOnboardingClaimedLocally(nick) {
        try {
            var key = claimStorageKey(nick);
            if (!key || typeof localStorage === 'undefined') return false;
            localStorage.setItem(key, '1');
            return true;
        } catch (e) {
            return false;
        }
    }

    function evaluateOnboarding(user, localClaimedOpt) {
        if (!user || typeof user !== 'object') {
            return {
                step1Done: false,
                step2Done: false,
                step3Done: false,
                claimed: false,
                completedCount: 0,
                totalSteps: 3,
                shouldShow: false,
                canClaimChest: false
            };
        }
        var owned = Array.isArray(user.ownedMonsters) ? user.ownedMonsters : [];
        var step1Done = owned.length > 4 || Math.floor(Number(user.gachaDraws) || 0) > 0;

        var clearsObj = user.trainingUnitClears || user.trainingClears || {};
        var step2Done = Object.keys(clearsObj).some(function (k) {
            return Number(clearsObj[k]) > 0;
        });

        var localFlag = localClaimedOpt !== undefined ? Boolean(localClaimedOpt) : isOnboardingClaimedLocally(user.nickname);
        var claimed = Boolean(user.starterChestClaimed || localFlag);
        var step3Done = claimed;
        var completedCount = (step1Done ? 1 : 0) + (step2Done ? 1 : 0) + (step3Done ? 1 : 0);
        var isAdmin = Boolean(user.isAdmin);
        var shouldShow = !isAdmin && !claimed;
        var canClaimChest = !isAdmin && step1Done && step2Done && !claimed;

        return {
            step1Done: step1Done,
            step2Done: step2Done,
            step3Done: step3Done,
            claimed: claimed,
            completedCount: completedCount,
            totalSteps: 3,
            shouldShow: shouldShow,
            canClaimChest: canClaimChest
        };
    }

    function buildFallbackHonorRoll(seasonInfo, gradeEntriesMap) {
        var ep = Math.max(1, Math.floor(Number(seasonInfo && seasonInfo.epoch) || 1));
        var map = (gradeEntriesMap && typeof gradeEntriesMap === 'object') ? gradeEntriesMap : {};
        var grades = {};
        for (var i = 0; i < GRADES.length; i++) {
            var g = GRADES[i];
            var raw = Array.isArray(map[g]) ? map[g] : [];
            var scored = raw.filter(function (entry) {
                return entry && !isBuiltInAdminEntry(entry) && Math.floor(Number(entry.rankScore) || 0) > 0;
            }).slice().sort(function (a, b) {
                return Math.floor(Number(b.rankScore) || 0) - Math.floor(Number(a.rankScore) || 0);
            }).slice(0, 3);

            grades[g] = scored.map(function (entry, idx) {
                return {
                    rank: idx + 1,
                    grade: g,
                    nickname: String(entry.nickname || '冒險者'),
                    school: String(entry.school || '個人學員'),
                    className: String(entry.className || ''),
                    rankScore: Math.max(0, Math.floor(Number(entry.rankScore) || 0)),
                    monsterId: String(entry.monsterId || '')
                };
            });
        }
        return {
            isFallback: true,
            epoch: ep,
            grades: grades
        };
    }

    global.HonorRoll = {
        GRADES: GRADES,
        computeConsecutiveTop3Streaks: computeConsecutiveTop3Streaks,
        getStreakForUser: getStreakForUser,
        formatStreakBadge: formatStreakBadge,
        evaluateOnboarding: evaluateOnboarding,
        isOnboardingClaimedLocally: isOnboardingClaimedLocally,
        markOnboardingClaimedLocally: markOnboardingClaimedLocally,
        buildFallbackHonorRoll: buildFallbackHonorRoll
    };
})(typeof window !== 'undefined' ? window : globalThis);
