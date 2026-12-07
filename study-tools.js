/* 數學教學工具列與訓練區答錯詳解模組（粵語讀題 TTS、審題放大鏡、手寫/打字草稿紙、階梯解題詳解；零外部依賴） */
(function (global) {
    'use strict';

    function escHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function cleanQuestionText(raw) {
        return String(raw == null ? '' : raw)
            .replace(/^【[^】]{0,80}】\s*/, '')
            .trim();
    }

    /* =========================================================================
       1. 粵語 / 繁中語音讀題（Web Speech API）
       ========================================================================= */
    var speechState = {
        active: false,
        text: '',
        utterance: null,
        onStateChange: null
    };

    function isSpeechSupported() {
        return typeof global !== 'undefined'
            && typeof global.speechSynthesis !== 'undefined'
            && typeof global.SpeechSynthesisUtterance === 'function';
    }

    function isSpeaking() {
        if (!isSpeechSupported()) return false;
        try {
            return !!(speechState.active || global.speechSynthesis.speaking);
        } catch (e) {
            return false;
        }
    }

    function formatSpeechText(raw) {
        var text = cleanQuestionText(raw);
        if (!text) return '';

        text = text.replace(/_{2,}/g, ' 空格 ');
        text = text.replace(/(\d+)\s*r\s*(\d+)/gi, '$1 餘 $2');
        text = text.replace(/\$(\d+(?:\.\d+)?)/g, '$1 元');
        text = text.replace(/cm²/gi, ' 平方厘米');
        text = text.replace(/m²/gi, ' 平方米');
        text = text.replace(/cm³/gi, ' 立方厘米');
        text = text.replace(/m³/gi, ' 立方米');
        text = text.replace(/(\d)\s*cm\b/gi, '$1 厘米');
        text = text.replace(/(\d)\s*mm\b/gi, '$1 毫米');
        text = text.replace(/(\d)\s*km\b/gi, '$1 公里');
        text = text.replace(/(\d)\s*mL\b/gi, '$1 毫升');
        text = text.replace(/(\d)\s*kg\b/gi, '$1 千克');
        text = text.replace(/(\d)\s*%/g, ' 百分之 $1');
        text = text.replace(/%/g, ' 百分之');
        text = text.replace(/×|\*/g, ' 乘 ');
        text = text.replace(/÷/g, ' 除以 ');
        text = text.replace(/\+/g, ' 加 ');
        text = text.replace(/−/g, ' 減 ');
        text = text.replace(/(\s|^)-(\s|$)/g, ' 減 ');
        text = text.replace(/(\d)\s*-\s*(\d)/g, '$1 減 $2');
        text = text.replace(/=/g, ' 等於 ');
        text = text.replace(/[?？]\s*$/g, ' 幾多？');
        text = text.replace(/\s+/g, ' ').trim();
        return text;
    }

    function pickCantoneseVoice(voices) {
        if (!Array.isArray(voices) || !voices.length) return null;
        var exactHk = voices.find(function (v) {
            return v && /zh[-_]hk/i.test(String(v.lang || ''));
        });
        if (exactHk) return exactHk;
        var yue = voices.find(function (v) {
            return v && (/yue/i.test(String(v.lang || '')) || /cantonese|hong kong|粵語|廣東話/i.test(String(v.name || '')));
        });
        if (yue) return yue;
        var exactTw = voices.find(function (v) {
            return v && /zh[-_]tw/i.test(String(v.lang || ''));
        });
        if (exactTw) return exactTw;
        var anyZh = voices.find(function (v) {
            return v && /^zh/i.test(String(v.lang || ''));
        });
        return anyZh || null;
    }

    function resetSpeechButtons() {
        if (typeof document === 'undefined') return;
        var btnMain = document.getElementById('btn-study-tts');
        var lblMain = document.getElementById('btn-study-tts-label');
        if (btnMain && btnMain.classList) btnMain.classList.remove('is-speaking');
        if (lblMain) lblMain.textContent = '讀題';
        var btnExp = document.getElementById('btn-explain-tts');
        var lblExp = document.getElementById('btn-explain-tts-label');
        if (btnExp && btnExp.classList) btnExp.classList.remove('is-speaking');
        if (lblExp) lblExp.textContent = '讀詳解';
    }

    function notifySpeechCallback(active) {
        if (typeof speechState.onStateChange === 'function') {
            try { speechState.onStateChange(active); } catch (e) {}
        }
    }

    function stopSpeech() {
        var wasActive = speechState.active;
        speechState.active = false;
        speechState.text = '';
        speechState.utterance = null;
        if (isSpeechSupported()) {
            try { global.speechSynthesis.cancel(); } catch (e) {}
        }
        resetSpeechButtons();
        if (wasActive) notifySpeechCallback(false);
        speechState.onStateChange = null;
    }

    function speakText(raw, onStateChange) {
        if (!isSpeechSupported()) return false;
        var spoken = formatSpeechText(raw);
        if (!spoken) return false;

        if (isSpeaking() && speechState.text === spoken) {
            stopSpeech();
            return false;
        }

        stopSpeech();
        speechState.onStateChange = typeof onStateChange === 'function' ? onStateChange : null;

        try {
            var utt = new global.SpeechSynthesisUtterance(spoken);
            utt.lang = 'zh-HK';
            utt.rate = 0.92;
            utt.pitch = 1.0;

            var voices = [];
            try {
                voices = global.speechSynthesis.getVoices() || [];
            } catch (e) {}
            var chosen = pickCantoneseVoice(voices);
            if (chosen) utt.voice = chosen;

            speechState.active = true;
            speechState.text = spoken;
            speechState.utterance = utt;

            utt.onstart = function () {
                if (speechState.utterance !== utt) return;
                speechState.active = true;
                notifySpeechCallback(true);
            };
            utt.onend = function () {
                if (speechState.utterance !== utt) return;
                speechState.active = false;
                speechState.text = '';
                speechState.utterance = null;
                resetSpeechButtons();
                notifySpeechCallback(false);
                speechState.onStateChange = null;
            };
            utt.onerror = function () {
                if (speechState.utterance !== utt) return;
                speechState.active = false;
                speechState.text = '';
                speechState.utterance = null;
                resetSpeechButtons();
                notifySpeechCallback(false);
                speechState.onStateChange = null;
            };

            notifySpeechCallback(true);
            global.speechSynthesis.speak(utt);
            return true;
        } catch (e) {
            speechState.active = false;
            speechState.text = '';
            speechState.utterance = null;
            resetSpeechButtons();
            notifySpeechCallback(false);
            speechState.onStateChange = null;
            return false;
        }
    }

    /* =========================================================================
       2. 審題放大鏡（安全單趟分詞：標記數字／單位＋關鍵審題詞）
       ========================================================================= */
    var NUM_UNIT_RE_SRC = '\\$?\\d+(?:\\.\\d+)?(?:\\s*\\/\\s*\\d+)?(?:\\s*(?:%|元|角|厘米|米|毫米|公里|克|千克|升|毫升|小時制|小時|時|分鐘|分|秒|日|天|個|塊|張|盒|本|人|次|倍|cm²|m²|cm³|m³|cm|mm|km|kg|mL|g|m|L))?';
    var KEYWORD_RE_SRC = '合共|一共|共有|總共|總和|相差|多多少|少多少|比|剩下|餘下|還剩|平均|平分|每[個張盒人排天小時分鐘次份塊元角米]|幾分之幾|百分率|百分數|百分之|折扣|周界|周長|面積|體積|容量|最大公因數|最小公倍數|H\\.C\\.F\\.|L\\.C\\.M\\.|質數|合數|奇數|偶數|順數|倒數|四捨五入|不超過|最少|最多|大約|估算|原本|原來|後來|哪一個|不是|錯誤|正確';
    var HIGHLIGHT_TOKEN_RE = new RegExp('(' + KEYWORD_RE_SRC + ')|(' + NUM_UNIT_RE_SRC + ')', 'g');

    function highlightQuestionHtml(rawText) {
        var clean = cleanQuestionText(rawText);
        if (!clean) return '';

        var out = '';
        var lastIdx = 0;
        HIGHLIGHT_TOKEN_RE.lastIndex = 0;
        var match;
        while ((match = HIGHLIGHT_TOKEN_RE.exec(clean)) !== null) {
            if (match.index > lastIdx) {
                out += escHtml(clean.slice(lastIdx, match.index));
            }
            if (match[1]) {
                out += '<mark class="study-hl-key">' + escHtml(match[1]) + '</mark>';
            } else if (match[2]) {
                out += '<mark class="study-hl-num">' + escHtml(match[2]) + '</mark>';
            }
            lastIdx = HIGHLIGHT_TOKEN_RE.lastIndex;
        }
        if (lastIdx < clean.length) {
            out += escHtml(clean.slice(lastIdx));
        }
        return out;
    }

    /* =========================================================================
       3. 訓練區答錯詳解生成器（優先題庫 steps → 算式拆解 → 單元知識點）
       ========================================================================= */
    var UNIT_TIPS = {
        g1_u1: '數數小貼士：順數係每次加 1（例：5 後面係 6）；倒數係每次減 1（例：5 前面係 4）。',
        g1_u2: '20 以內加減：加法可以「用大數記心，向上數」或「湊十法」；減法可以用「想加算減」。',
        g1_u3: '兩位數概念：左邊係十位（表示幾個十），右邊係個位（表示幾個一）。',
        g1_u4: '硬幣換算：1 元 = 10 角，把所有硬幣由大面額到小面額逐個相加就唔會計漏。',
        g1_u5: '比較長度：計算「長多少／短多少」，要用較長嘅長度減去較短嘅長度。',
        g1_u6: '認讀時鐘：分針指住 12 係「整點」；分針指住 6、時針喺兩個數中間，係前面嗰個數「半（30分）」。',
        g2_u1: '加減混合：未有括號時由左至右順次序計算，進位同退位記住對齊數位。',
        g2_u2: '乘法概念：乘法係「相同數連加」，記得用乘數表口訣快速核對。',
        g2_u3: '基本除法：「平分」代表將總數平均分成幾份，可以用「想乘法口訣」反推商數。',
        g2_u4: '香港貨幣：1 元 = 10 角，元同元加、角同角加；滿 10 角要進位成 1 元。',
        g2_u5: '長度（米）：合計兩段長度用加法，比較相差用減法，記得留意單位（米 m）。',
        g2_u6: '重量換算：1 千克 (kg) = 1000 克 (g)，大單位轉小單位要乘 1000。',
        g2_u7: '時間間隔：鐘面上每相鄰兩個數字之間相隔 5 分鐘，由 12 數起每格加 5。',
        g3_u1: '五位數數位：由右至左依次係「個、十、百、千、萬」位，逐位數清楚唔好跳位。',
        g3_u2: '四則混合運算口訣：「先乘除，後加減」，有括號要先計括號入面。',
        g3_u3: '分數概念：分母（下面）係總共分成幾多等份，分子（上面）係取咗／剩下幾多份。',
        g3_u4: '長度換算：1 公里 (km) = 1000 米 (m)；1 厘米 (cm) = 10 毫米 (mm)。',
        g3_u5: '容量換算：1 升 (L) = 1000 毫升 (mL)，由升轉毫升要乘 1000。',
        g3_u6: '24 小時制：下午時間加 12 就變成 24 小時制；24 小時制大於 12 時，減 12 就變下午時間。',
        g4_u1: '混合運算規則：「有括號先計括號；無括號先乘除、後加減；同級由左至右」。',
        g4_u2: '直式乘除：多位數乘法要將十位部分積向左移一位對齊；除法每步餘數必須細過除數。',
        g4_u3: 'H.C.F. 同 L.C.M.：最大公因數搵兩個數共同最大嘅因數；最小公倍數搵共同最細嘅倍數，可用短除法。',
        g4_u4: '同分母分數加減：分母保持不變，只將分子相加或相減，最後約成最簡分數或帶分數。',
        g4_u5: '圖形周界：周界係圍繞圖形一圈邊長總和；長方形周界 = (長 + 闊) × 2，正方形周界 = 邊長 × 4。',
        g4_u6: '圖形面積：正方形面積 = 邊長 × 邊長；長方形面積 = 長 × 闊，單位係平方（cm² / m²）。',
        g5_u9: '大數數位：四位一級，萬（4 個 0）、千萬（7 個 0）、億（8 個 0），讀寫時先分級再對位。',
        g5_u1: '質數與合數：質數只有 1 和自己兩個因數（如 2、3、5、7、11…）；1 既唔係質數亦唔係合數。',
        g5_u2: '異分母分數加減：先通分（搵分母嘅 L.C.M. 變成同分母），再將分子相加減並約簡。',
        g5_u3: '分數乘除法：分數乘法「分子乘分子、分母乘分母」，可以先約簡後乘；除法等於乘以倒數。',
        g5_u4: '小數運算：小數加減對齊小數點；乘法先按整數乘再數總小數位；四捨五入睇下一位數字是否 ≥ 5。',
        g5_u5: '平面圖形面積：平行四邊形 = 底 × 高；三角形 = 底 × 高 ÷ 2；梯形 = (上底 + 下底) × 高 ÷ 2。',
        g5_u6: '柱體體積：長方體體積 = 長 × 寬 × 高；正方體體積 = 邊長 × 邊長 × 邊長。',
        g5_u7: '立體截面：平行於底面切開柱體，所得截面形狀同底面完全一樣；錐體愈近頂尖截面愈細。',
        g5_u8: '簡易代數式：數字同字母相乘可省略乘號並將數字放前面（例：3 × y 寫成 3y）。',
        g6_l04: '小數分數互化：小數化分數可寫成十分之幾／百分之幾再約簡；分數化小數用「分子 ÷ 分母」。',
        g6_l03: '小數除法：將除數的小數點向右移成整數，被除數的小數點亦要向右移相同位數。',
        g6_l02: '分數四則混合：先將帶分數化假分數、除法轉乘倒數，再依「先括號、先乘除後加減」約簡計算。',
        g6_l01: '分數除法口訣：「除以一個數，等於乘以佢嘅倒數」，先約分再相乘更唔易計錯。',
        g6_l05: '百分數：「百分之幾」即係佔 100 份之中幾多份（% = ÷100），求部分量用「總量 × 百分數」。',
        g6_l06: '圓周公式：圓周 = 直徑 × π（或 2 × 半徑 × π），先分清題目畀嘅係半徑定直徑。',
        g6_l07: '圓面積公式：圓面積 = 半徑 × 半徑 × π；如果題目畀直徑，記住要先除以 2 搵出半徑！',
        g6_l09: '簡易方程：等號兩邊要保持平衡，移項時加變減、減變加、乘變除、除變乘，計完代返原式驗算。',
        g6_l08: '體積與容量：1 升 (L) = 1000 毫升 (mL) = 1000 cm³，計算容器裝水體積用內部嘅長 × 寬 × 水深。'
    };

    function fmtNum(n) {
        if (!isFinite(n)) return '';
        var rounded = Math.round(n * 1000000) / 1000000;
        return String(rounded);
    }

    function parseNumericAnswer(ans) {
        var s = String(ans == null ? '' : ans).trim();
        var m = s.match(/^-?\d+(?:\.\d+)?/);
        if (!m) return NaN;
        if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
        // Handle answers with units like "12 cm" / "15 個" / "120 厘米"
        if (/^-?\d+(?:\.\d+)?\s*(?:cm²|m²|cm³|m³|cm|mm|km|kg|mL|g|m|L|元|角|厘米|米|毫米|公里|克|千克|升|毫升|個|塊|分鐘|時|秒|%)$/i.test(s)) {
            return Number(m[0]);
        }
        return NaN;
    }

    function tryArithmeticBreakdown(cleanPrompt, correctAnswer) {
        var targetNum = parseNumericAnswer(correctAnswer);
        if (!isFinite(targetNum)) return null;

        // Match pure expression segments like "(12 + 3) × 4" or "12 + 3 × 4" or "25 − 3 × 4"
        // Deliberately excludes "/" so fractions like 1/2 + 1/3 aren't treated as integer division.
        var exprMatch = cleanPrompt.match(/([（(]?\s*\d+(?:\.\d+)?\s*[）)]?(?:\s*[+\-−×÷]\s*[（(]?\s*\d+(?:\.\d+)?\s*[）)]?)+)(?=\s*(?:[=＝?？]|$))/);
        if (!exprMatch) return null;

        var expr = exprMatch[1].replace(/（/g, '(').replace(/）/g, ')').trim();
        var steps = [];
        var computed = NaN;

        // 1. (a op1 b) op2 c
        var parenLeft = expr.match(/^\(\s*(\d+(?:\.\d+)?)\s*([+\-−×÷])\s*(\d+(?:\.\d+)?)\s*\)\s*([+\-−×÷])\s*(\d+(?:\.\d+)?)$/);
        if (parenLeft) {
            var a1 = Number(parenLeft[1]);
            var op1 = parenLeft[2];
            var b1 = Number(parenLeft[3]);
            var op2 = parenLeft[4];
            var c1 = Number(parenLeft[5]);
            var inner = applyOp(a1, op1, b1);
            var out = applyOp(inner, op2, c1);
            if (isFinite(inner) && isFinite(out)) {
                computed = out;
                steps.push('先計括號入面：' + fmtNum(a1) + ' ' + op1 + ' ' + fmtNum(b1) + ' = ' + fmtNum(inner));
                steps.push('再按算式計算：' + fmtNum(inner) + ' ' + op2 + ' ' + fmtNum(c1) + ' = ' + fmtNum(out));
            }
        }

        // 2. a op1 b op2 c (three terms without parentheses)
        if (!steps.length) {
            var tri = expr.match(/^(\d+(?:\.\d+)?)\s*([+\-−×÷])\s*(\d+(?:\.\d+)?)\s*([+\-−×÷])\s*(\d+(?:\.\d+)?)$/);
            if (tri) {
                var tA = Number(tri[1]);
                var tOp1 = tri[2];
                var tB = Number(tri[3]);
                var tOp2 = tri[4];
                var tC = Number(tri[5]);
                var op1High = (tOp1 === '×' || tOp1 === '÷');
                var op2High = (tOp2 === '×' || tOp2 === '÷');
                if (!op1High && op2High) {
                    var mid2 = applyOp(tB, tOp2, tC);
                    var res2 = applyOp(tA, tOp1, mid2);
                    if (isFinite(mid2) && isFinite(res2)) {
                        computed = res2;
                        steps.push('先乘除：' + fmtNum(tB) + ' ' + tOp2 + ' ' + fmtNum(tC) + ' = ' + fmtNum(mid2));
                        steps.push('後加減：' + fmtNum(tA) + ' ' + tOp1 + ' ' + fmtNum(mid2) + ' = ' + fmtNum(res2));
                    }
                } else {
                    var mid1 = applyOp(tA, tOp1, tB);
                    var res1 = applyOp(mid1, tOp2, tC);
                    if (isFinite(mid1) && isFinite(res1)) {
                        computed = res1;
                        steps.push('由左至右先計：' + fmtNum(tA) + ' ' + tOp1 + ' ' + fmtNum(tB) + ' = ' + fmtNum(mid1));
                        steps.push('再繼續計算：' + fmtNum(mid1) + ' ' + tOp2 + ' ' + fmtNum(tC) + ' = ' + fmtNum(res1));
                    }
                }
            }
        }

        // 3. a op b (two terms)
        if (!steps.length) {
            var bin = expr.match(/^(\d+(?:\.\d+)?)\s*([+\-−×÷])\s*(\d+(?:\.\d+)?)$/);
            if (bin) {
                var x = Number(bin[1]);
                var op = bin[2];
                var y = Number(bin[3]);
                var r = applyOp(x, op, y);
                if (isFinite(r)) {
                    computed = r;
                    if (op === '×' && x >= 10 && y >= 10 && Number.isInteger(x) && Number.isInteger(y)) {
                        var tens = Math.floor(y / 10) * 10;
                        var ones = y % 10;
                        if (ones > 0) {
                            steps.push('拆分直式乘法：先計 ' + x + ' × ' + tens + ' = ' + (x * tens) + '，再計 ' + x + ' × ' + ones + ' = ' + (x * ones));
                            steps.push('將兩部分相加：' + (x * tens) + ' + ' + (x * ones) + ' = ' + fmtNum(r));
                        } else {
                            steps.push('直接計算：' + fmtNum(x) + ' × ' + fmtNum(y) + ' = ' + fmtNum(r));
                        }
                    } else if (op === '÷') {
                        steps.push('除法計算：' + fmtNum(x) + ' ÷ ' + fmtNum(y) + ' = ' + fmtNum(r) + '（驗算：' + fmtNum(r) + ' × ' + fmtNum(y) + ' = ' + fmtNum(x) + '）');
                    } else {
                        steps.push('計算算式：' + fmtNum(x) + ' ' + op + ' ' + fmtNum(y) + ' = ' + fmtNum(r));
                    }
                }
            }
        }

        if (!steps.length || !isFinite(computed) || Math.abs(computed - targetNum) > 1e-6) {
            return null;
        }
        return steps;
    }

    function applyOp(a, op, b) {
        if (op === '+') return a + b;
        if (op === '-' || op === '−') return a - b;
        if (op === '×') return a * b;
        if (op === '÷') return b === 0 ? NaN : (a / b);
        return NaN;
    }

    function buildExplanation(questionObj, userAns, unitId) {
        var q = questionObj || {};
        var cleanPrompt = cleanQuestionText(q.question || '');
        var correctStr = String(q.correctAnswer == null ? '' : q.correctAnswer).trim();
        var userStr = String(userAns == null ? '' : userAns).trim() || '（未作答）';
        var effectiveUnitId = unitId || q.unitId || (q._bankMeta && q._bankMeta.unitId) || '';
        var unitTip = UNIT_TIPS[effectiveUnitId] || '解題建議：先圈出題目入面嘅數字同關鍵字，再檢查單位係咪一致。';

        var bankSteps = Array.isArray(q.steps)
            ? q.steps.map(function (s) { return String(s == null ? '' : s).trim(); }).filter(Boolean)
            : [];

        if (bankSteps.length) {
            return {
                sourceType: 'steps',
                heading: '📖 題庫解題步驟',
                steps: bankSteps,
                tip: UNIT_TIPS[effectiveUnitId] || '',
                correctAnswer: correctStr,
                userAnswer: userStr
            };
        }

        var arithSteps = tryArithmeticBreakdown(cleanPrompt, correctStr);
        if (arithSteps && arithSteps.length) {
            return {
                sourceType: 'arithmetic',
                heading: '🧮 算式逐步拆解',
                steps: arithSteps,
                tip: unitTip,
                correctAnswer: correctStr,
                userAnswer: userStr
            };
        }

        return {
            sourceType: 'unit',
            heading: '💡 單元解題貼士',
            steps: [
                unitTip,
                '核對正確答案「' + correctStr + '」，再對比題目條件驗算一次。'
            ],
            tip: '',
            correctAnswer: correctStr,
            userAnswer: userStr
        };
    }

    /* =========================================================================
       4. 互動草稿紙（手寫畫布 + 打字試算）
       ========================================================================= */
    var padState = {
        initialized: false,
        mode: 'draw',
        color: '#2b1a0c',
        eraser: false,
        drawing: false,
        activeStroke: null,
        strokes: [],
        cssWidth: 640,
        cssHeight: 280
    };

    function getCanvasEls() {
        if (typeof document === 'undefined') return {};
        return {
            modal: document.getElementById('study-scratchpad-modal'),
            preview: document.getElementById('scratchpad-question-preview'),
            tabDraw: document.getElementById('scratchpad-tab-draw'),
            tabType: document.getElementById('scratchpad-tab-type'),
            drawPane: document.getElementById('scratchpad-draw-pane'),
            typePane: document.getElementById('scratchpad-type-pane'),
            canvas: document.getElementById('study-scratchpad-canvas'),
            textarea: document.getElementById('study-scratchpad-textarea'),
            eraserBtn: document.getElementById('scratchpad-eraser-btn')
        };
    }

    function syncCanvasSizeAndRedraw() {
        var els = getCanvasEls();
        var canvas = els.canvas;
        if (!canvas || typeof canvas.getContext !== 'function') return;
        var rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
        var w = (rect && rect.width > 40) ? Math.floor(rect.width) : (canvas.clientWidth || padState.cssWidth || 640);
        var h = (rect && rect.height > 40) ? Math.floor(rect.height) : (canvas.clientHeight || padState.cssHeight || 280);
        var dpr = Math.max(1, Math.min(2, Number(global.devicePixelRatio) || 1));

        padState.cssWidth = w;
        padState.cssHeight = h;

        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
            canvas.width = Math.floor(w * dpr);
            canvas.height = Math.floor(h * dpr);
        }

        var ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        padState.strokes.forEach(function (st) {
            if (!st || !st.points || !st.points.length) return;
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.lineWidth = st.width || 3;
            if (st.eraser) {
                ctx.globalCompositeOperation = 'destination-out';
                ctx.strokeStyle = 'rgba(0,0,0,1)';
            } else {
                ctx.globalCompositeOperation = 'source-over';
                ctx.strokeStyle = st.color || '#2b1a0c';
            }
            ctx.beginPath();
            ctx.moveTo(st.points[0].x, st.points[0].y);
            if (st.points.length === 1) {
                ctx.lineTo(st.points[0].x + 0.1, st.points[0].y + 0.1);
            } else {
                for (var i = 1; i < st.points.length; i++) {
                    ctx.lineTo(st.points[i].x, st.points[i].y);
                }
            }
            ctx.stroke();
            ctx.restore();
        });
        ctx.restore();
    }

    function canvasPointFromEvent(canvas, e) {
        var rect = canvas.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(rect.width || padState.cssWidth, e.clientX - rect.left)),
            y: Math.max(0, Math.min(rect.height || padState.cssHeight, e.clientY - rect.top))
        };
    }

    function initScratchpad() {
        if (padState.initialized) return;
        var els = getCanvasEls();
        var canvas = els.canvas;
        if (!canvas || typeof canvas.addEventListener !== 'function') return;
        padState.initialized = true;

        canvas.addEventListener('pointerdown', function (e) {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            e.preventDefault();
            try { if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); } catch (err) {}
            var pt = canvasPointFromEvent(canvas, e);
            var st = {
                color: padState.color,
                width: padState.eraser ? 18 : 3.2,
                eraser: padState.eraser,
                points: [pt]
            };
            padState.drawing = true;
            padState.activeStroke = st;
            padState.strokes.push(st);
            syncCanvasSizeAndRedraw();
        });

        canvas.addEventListener('pointermove', function (e) {
            if (!padState.drawing || !padState.activeStroke) return;
            e.preventDefault();
            var pt = canvasPointFromEvent(canvas, e);
            padState.activeStroke.points.push(pt);
            syncCanvasSizeAndRedraw();
        });

        function finishStroke(e) {
            if (!padState.drawing) return;
            padState.drawing = false;
            padState.activeStroke = null;
            try { if (e && canvas.releasePointerCapture) canvas.releasePointerCapture(e.pointerId); } catch (err) {}
        }

        canvas.addEventListener('pointerup', finishStroke);
        canvas.addEventListener('pointercancel', finishStroke);
    }

    function setScratchpadMode(mode) {
        padState.mode = mode === 'type' ? 'type' : 'draw';
        var els = getCanvasEls();
        if (els.drawPane && els.drawPane.classList) els.drawPane.classList.toggle('hidden', padState.mode !== 'draw');
        if (els.typePane && els.typePane.classList) els.typePane.classList.toggle('hidden', padState.mode !== 'type');
        if (els.tabDraw && els.tabDraw.classList) {
            els.tabDraw.classList.toggle('is-active', padState.mode === 'draw');
            els.tabDraw.setAttribute('aria-selected', padState.mode === 'draw' ? 'true' : 'false');
        }
        if (els.tabType && els.tabType.classList) {
            els.tabType.classList.toggle('is-active', padState.mode === 'type');
            els.tabType.setAttribute('aria-selected', padState.mode === 'type' ? 'true' : 'false');
        }
        if (padState.mode === 'draw') {
            setTimeout(syncCanvasSizeAndRedraw, 20);
        } else if (els.textarea && typeof els.textarea.focus === 'function') {
            try { els.textarea.focus(); } catch (e) {}
        }
    }

    function setPenColor(color) {
        padState.color = String(color || '#2b1a0c');
        padState.eraser = false;
        var els = getCanvasEls();
        if (els.eraserBtn && els.eraserBtn.classList) {
            els.eraserBtn.classList.remove('is-active');
            els.eraserBtn.setAttribute('aria-pressed', 'false');
        }
        if (typeof document !== 'undefined') {
            document.querySelectorAll('[data-pen-color]').forEach(function (btn) {
                if (btn.classList) btn.classList.toggle('is-active', btn.getAttribute('data-pen-color') === padState.color);
            });
        }
    }

    function toggleEraser() {
        padState.eraser = !padState.eraser;
        var els = getCanvasEls();
        if (els.eraserBtn && els.eraserBtn.classList) {
            els.eraserBtn.classList.toggle('is-active', padState.eraser);
            els.eraserBtn.setAttribute('aria-pressed', padState.eraser ? 'true' : 'false');
        }
        if (typeof document !== 'undefined') {
            document.querySelectorAll('[data-pen-color]').forEach(function (btn) {
                if (btn.classList) btn.classList.toggle('is-active', !padState.eraser && btn.getAttribute('data-pen-color') === padState.color);
            });
        }
    }

    function undoStroke() {
        if (!padState.strokes.length) return;
        padState.strokes.pop();
        syncCanvasSizeAndRedraw();
    }

    function clearScratchpad() {
        padState.strokes = [];
        padState.activeStroke = null;
        padState.drawing = false;
        syncCanvasSizeAndRedraw();
        var els = getCanvasEls();
        if (els.textarea) els.textarea.value = '';
    }

    function insertCalcSymbol(sym) {
        var els = getCanvasEls();
        var ta = els.textarea;
        if (!ta) return;
        var val = String(ta.value || '');
        var s = String(sym || '');
        if (typeof ta.selectionStart === 'number' && typeof ta.selectionEnd === 'number') {
            var start = ta.selectionStart;
            var end = ta.selectionEnd;
            ta.value = val.slice(0, start) + s + val.slice(end);
            ta.selectionStart = ta.selectionEnd = start + s.length;
        } else {
            ta.value = val + s;
        }
        try { ta.focus(); } catch (e) {}
    }

    function openScratchpad(promptText) {
        initScratchpad();
        var els = getCanvasEls();
        if (els.preview) {
            var clean = cleanQuestionText(promptText);
            els.preview.textContent = clean ? ('題目：' + clean) : '自由試算草稿紙';
        }
        if (els.modal && els.modal.classList) els.modal.classList.remove('hidden');
        setScratchpadMode(padState.mode || 'draw');
        setTimeout(syncCanvasSizeAndRedraw, 30);
    }

    function closeScratchpad() {
        var els = getCanvasEls();
        if (els.modal && els.modal.classList) els.modal.classList.add('hidden');
    }

    global.StudyTools = {
        escHtml: escHtml,
        cleanQuestionText: cleanQuestionText,
        isSpeechSupported: isSpeechSupported,
        isSpeaking: isSpeaking,
        formatSpeechText: formatSpeechText,
        speakText: speakText,
        stopSpeech: stopSpeech,
        highlightQuestionHtml: highlightQuestionHtml,
        buildExplanation: buildExplanation,
        initScratchpad: initScratchpad,
        openScratchpad: openScratchpad,
        closeScratchpad: closeScratchpad,
        clearScratchpad: clearScratchpad,
        setScratchpadMode: setScratchpadMode,
        setPenColor: setPenColor,
        toggleEraser: toggleEraser,
        undoStroke: undoStroke,
        insertCalcSymbol: insertCalcSymbol
    };
})(window);
