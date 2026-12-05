/* 戰鬥介面進階特效引擎（8 大屬性 AI 生成精繪特效圖＋純 CSS GPU 混合，不用 Canvas，iPad Safari 60fps） */
(function (global) {
    'use strict';

    var ELEM_SPRITES = {
        fire:    { src: 'assets/vfx/vfx_fire.webp',    main: '#f97316', glow: '#fde047', spin: 42 },
        water:   { src: 'assets/vfx/vfx_water.webp',   main: '#0ea5e9', glow: '#bae6fd', spin: -55 },
        grass:   { src: 'assets/vfx/vfx_grass.webp',   main: '#22c55e', glow: '#bbf7d0', spin: 90 },
        thunder: { src: 'assets/vfx/vfx_thunder.webp', main: '#facc15', glow: '#fef9c3', spin: 12 },
        rock:    { src: 'assets/vfx/vfx_rock.webp',    main: '#a8a29e', glow: '#fde68a', spin: 22 },
        fight:   { src: 'assets/vfx/vfx_fight.webp',   main: '#ea580c', glow: '#fed7aa', spin: 18 },
        psy:     { src: 'assets/vfx/vfx_psy.webp',     main: '#a855f7', glow: '#f0abfc', spin: -65 },
        holy:    { src: 'assets/vfx/vfx_holy.webp',    main: '#fbbf24', glow: '#fef9c3', spin: 24 }
    };

    // Preload all 8 lightweight sprites (~293 KB total) once page is idle
    try {
        if (typeof Image !== 'undefined') {
            Object.keys(ELEM_SPRITES).forEach(function (k) {
                var im = new Image();
                im.decoding = 'async';
                im.src = ELEM_SPRITES[k].src;
            });
        }
    } catch (e) {}

    function reducedMotion() {
        try {
            return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
        } catch (e) {
            return false;
        }
    }

    function isMuted() {
        try { return !!global.isSfxMuted; } catch (e) { return false; }
    }

    function getAudioCtx() {
        try {
            if (typeof global.initAudio === 'function' && !global.audioCtx) global.initAudio();
            if (global.audioCtx) {
                if (global.audioCtx.state === 'suspended' && typeof global.audioCtx.resume === 'function') {
                    global.audioCtx.resume().catch(function () {});
                }
                return global.audioCtx;
            }
        } catch (e) {}
        return null;
    }

    function playSound(kind, combo) {
        if (isMuted()) return;
        var ctx = getAudioCtx();
        if (!ctx) return;
        try {
            var now = ctx.currentTime;
            var c = Math.max(0, Math.min(12, Math.floor(Number(combo) || 0)));
            var pitchMul = Math.pow(1.055, c);

            function oscTone(freq, endFreq, type, delay, dur, vol) {
                var o = ctx.createOscillator();
                var g = ctx.createGain();
                o.type = type || 'triangle';
                o.frequency.setValueAtTime(freq, now + delay);
                if (endFreq && endFreq !== freq) {
                    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + delay + dur);
                }
                g.gain.setValueAtTime(0.001, now + delay);
                g.gain.linearRampToValueAtTime(vol || 0.1, now + delay + 0.015);
                g.gain.exponentialRampToValueAtTime(0.0008, now + delay + dur);
                o.connect(g);
                g.connect(ctx.destination);
                o.start(now + delay);
                o.stop(now + delay + dur + 0.02);
            }

            if (kind === 'super') {
                oscTone(180, 75, 'sawtooth', 0, 0.14, 0.11);
                oscTone(523.25 * pitchMul, 523.25 * pitchMul, 'triangle', 0.03, 0.16, 0.1);
                oscTone(659.25 * pitchMul, 659.25 * pitchMul, 'triangle', 0.08, 0.18, 0.1);
                oscTone(1046.5 * pitchMul, 1046.5 * pitchMul, 'sine', 0.13, 0.24, 0.11);
            } else if (kind === 'hit') {
                oscTone(190, 85, 'triangle', 0, 0.1, 0.09);
                oscTone(587.33 * pitchMul, 783.99 * pitchMul, 'sine', 0.03, 0.15, 0.095);
            } else if (kind === 'hurt') {
                oscTone(165, 58, 'sawtooth', 0, 0.24, 0.12);
                oscTone(115, 48, 'square', 0.04, 0.22, 0.07);
            } else if (kind === 'heal') {
                [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
                    oscTone(f, f * 1.01, 'sine', i * 0.065, 0.22, 0.085);
                });
            } else if (kind === 'urgent') {
                oscTone(880, 660, 'sine', 0, 0.08, 0.055);
            }
        } catch (e) {}
    }

    function triggerArenaShake(heavy) {
        if (reducedMotion()) return;
        var arena = document.getElementById('pokemon-battle-arena');
        if (!arena || !arena.classList) return;
        var cls = heavy ? 'vfx-arena-shake-heavy' : 'vfx-arena-shake';
        arena.classList.remove('vfx-arena-shake', 'vfx-arena-shake-heavy');
        try { void arena.offsetWidth; } catch (e) {}
        arena.classList.add(cls);
        setTimeout(function () {
            arena.classList.remove('vfx-arena-shake', 'vfx-arena-shake-heavy');
        }, heavy ? 460 : 320);
    }

    function flashDamageVignette() {
        var vig = document.getElementById('battle-damage-vignette');
        if (!vig || !vig.classList) return;
        vig.classList.remove('is-flash');
        try { void vig.offsetWidth; } catch (e) {}
        vig.classList.add('is-flash');
        setTimeout(function () { vig.classList.remove('is-flash'); }, 420);
    }

    function spawnSpriteAttack(layer, sx, sy, tx, ty, elem, superEffective, onImpact) {
        var spec = ELEM_SPRITES[elem] || ELEM_SPRITES.fire;
        var dx = tx - sx;
        var dy = ty - sy;
        var flightMs = (elem === 'thunder' || elem === 'holy') ? 130 : 230;

        // Stage 2: Flying elemental sprite projectile
        var fly = document.createElement('img');
        fly.src = spec.src;
        fly.alt = '';
        fly.draggable = false;
        fly.className = 'vfx-sprite-fly' + (superEffective ? ' is-super' : '');
        fly.style.left = sx + 'px';
        fly.style.top = sy + 'px';
        fly.style.setProperty('--dx', dx + 'px');
        fly.style.setProperty('--dy', dy + 'px');
        fly.style.setProperty('--spin', (spec.spin * 1.4) + 'deg');
        fly.style.animationDuration = flightMs + 'ms';
        layer.appendChild(fly);
        setTimeout(function () { if (fly.parentNode) fly.parentNode.removeChild(fly); }, flightMs + 50);

        // Stage 3: Dual-layer illustrated elemental impact burst
        setTimeout(function () {
            if (onImpact) onImpact();

            var burst = document.createElement('img');
            burst.src = spec.src;
            burst.alt = '';
            burst.draggable = false;
            burst.className = 'vfx-sprite-burst' + (superEffective ? ' is-super' : '');
            burst.style.left = tx + 'px';
            burst.style.top = ty + 'px';
            burst.style.setProperty('--spin', spec.spin + 'deg');
            layer.appendChild(burst);
            setTimeout(function () { if (burst.parentNode) burst.parentNode.removeChild(burst); }, 640);

            var echo = document.createElement('img');
            echo.src = spec.src;
            echo.alt = '';
            echo.draggable = false;
            echo.className = 'vfx-sprite-echo' + (superEffective ? ' is-super' : '');
            echo.style.left = tx + 'px';
            echo.style.top = ty + 'px';
            echo.style.setProperty('--spin', (-spec.spin * 0.85) + 'deg');
            layer.appendChild(echo);
            setTimeout(function () { if (echo.parentNode) echo.parentNode.removeChild(echo); }, 720);
        }, Math.max(80, flightMs - 40));
    }

    function playAttackSequence(opts) {
        var o = opts || {};
        var elem = String(o.element || 'fire').toLowerCase();
        if (!ELEM_SPRITES[elem]) elem = 'fire';
        var targetSide = o.targetSide === 'player' ? 'player' : 'enemy';
        var superEffective = !!o.superEffective;
        var combo = Math.max(0, Math.floor(Number(o.combo) || 0));

        var attackerFrame = document.getElementById(targetSide === 'enemy' ? 'player-avatar-frame' : 'enemy-avatar-frame');
        var targetFrame = document.getElementById(targetSide === 'enemy' ? 'enemy-avatar-frame' : 'player-avatar-frame');
        var arena = document.getElementById('pokemon-battle-arena');
        var layer = document.getElementById('battle-vfx-layer');

        if (attackerFrame && attackerFrame.classList && !reducedMotion()) {
            var lungeCls = targetSide === 'enemy' ? 'vfx-lunge-player' : 'vfx-lunge-enemy';
            attackerFrame.classList.remove('vfx-lunge-player', 'vfx-lunge-enemy');
            try { void attackerFrame.offsetWidth; } catch (e) {}
            attackerFrame.classList.add(lungeCls);
            setTimeout(function () { attackerFrame.classList.remove(lungeCls); }, 340);
        }

        if (arena && layer && attackerFrame && targetFrame && typeof arena.getBoundingClientRect === 'function' && !reducedMotion()) {
            var ar = arena.getBoundingClientRect();
            var sr = attackerFrame.getBoundingClientRect();
            var tr = targetFrame.getBoundingClientRect();
            if (ar.width > 0 && ar.height > 0 && sr.width > 0 && tr.width > 0) {
                var sx = sr.left - ar.left + sr.width / 2;
                var sy = sr.top - ar.top + sr.height / 2;
                var tx = tr.left - ar.left + tr.width / 2;
                var ty = tr.top - ar.top + tr.height / 2;
                spawnSpriteAttack(layer, sx, sy, tx, ty, elem, superEffective, function () {
                    triggerArenaShake(superEffective || combo >= 5);
                    if (targetSide === 'player') flashDamageVignette();
                });
                return;
            }
        }
        if (targetSide === 'player') flashDamageVignette();
    }

    function playHealVfx(healAmount) {
        playSound('heal', 0);
        var frame = document.getElementById('player-avatar-frame');
        if (!frame || typeof frame.appendChild !== 'function') return;
        var ring = document.createElement('div');
        ring.className = 'vfx-heal-ring';
        frame.appendChild(ring);
        setTimeout(function () { if (ring.parentNode) ring.parentNode.removeChild(ring); }, 760);

        if (typeof global.spawnBattleFloatText === 'function' && healAmount > 0) {
            global.spawnBattleFloatText('player-avatar-frame', '+' + healAmount + ' HP 💚', 'super');
        }
    }

    function playKoDissolve(side) {
        var frame = document.getElementById(side === 'player' ? 'player-avatar-frame' : 'enemy-avatar-frame');
        if (!frame || !frame.classList || reducedMotion()) return;
        frame.classList.remove('vfx-ko-dissolve');
        try { void frame.offsetWidth; } catch (e) {}
        frame.classList.add('vfx-ko-dissolve');
        setTimeout(function () { frame.classList.remove('vfx-ko-dissolve'); }, 650);
    }

    function syncGhostHp(side, pct) {
        var clamped = Math.max(0, Math.min(100, Number(pct) || 0));
        var ghost = document.getElementById(side === 'player' ? 'player-hp-ghost' : 'enemy-hp-ghost');
        var bar = document.getElementById(side === 'player' ? 'player-hp-bar' : 'enemy-hp-bar');
        if (ghost && ghost.style) {
            var prev = parseFloat(ghost.style.width);
            if (isNaN(prev) || clamped > prev) {
                ghost.style.width = clamped + '%';
            } else {
                clearTimeout(ghost._trailTimer);
                ghost._trailTimer = setTimeout(function () {
                    ghost.style.width = clamped + '%';
                }, 320);
            }
        }
        if (bar && bar.parentElement && bar.parentElement.classList) {
            bar.parentElement.classList.toggle('is-low-hp', side === 'player' && clamped > 0 && clamped <= 30);
        }
    }

    function setAmbientElement(element) {
        var host = document.getElementById('battle-ambient-layer');
        if (!host) return;
        if (reducedMotion()) {
            host.innerHTML = '';
            return;
        }
        var el = String(element || 'fire').toLowerCase();
        if (!ELEM_SPRITES[el]) el = 'fire';
        if (host.dataset.ambientElem === el && host.childElementCount > 0) return;
        host.dataset.ambientElem = el;
        var meta = ELEM_SPRITES[el];
        var html = '';
        for (var i = 0; i < 10; i++) {
            var left = (6 + i * 9.5 + (i % 3) * 2).toFixed(1);
            var delay = ((i * 0.7) % 4.5).toFixed(2);
            var dur = (4.2 + (i % 4) * 1.1).toFixed(2);
            var size = (4 + (i % 3) * 2);
            html += '<span class="vfx-mote vfx-mote--' + el + '" style="left:' + left + '%;width:' + size + 'px;height:' + size + 'px;background:' + meta.glow + ';box-shadow:0 0 8px ' + meta.main + ';animation-delay:-' + delay + 's;animation-duration:' + dur + 's;"></span>';
        }
        host.innerHTML = html;
    }

    function highlightQuizButtons(clickedBtn, userAns, correctAns) {
        var grid = document.getElementById('quiz-options-grid');
        if (!grid) return;
        var buttons = grid.querySelectorAll('button');
        var isRight = String(userAns) === String(correctAns);
        buttons.forEach(function (b) {
            var txt = String(b.innerText || b.textContent || '').trim();
            if (b === clickedBtn) {
                b.classList.remove('opacity-60');
                b.classList.add(isRight ? 'is-correct-pick' : 'is-wrong-pick');
            } else if (!isRight && txt === String(correctAns).trim()) {
                b.classList.remove('opacity-60');
                b.classList.add('is-correct-reveal');
            }
        });
    }

    global.BattleVfx = {
        playAttackSequence: playAttackSequence,
        playHealVfx: playHealVfx,
        playKoDissolve: playKoDissolve,
        syncGhostHp: syncGhostHp,
        setAmbientElement: setAmbientElement,
        playSound: playSound,
        highlightQuizButtons: highlightQuizButtons,
        flashDamageVignette: flashDamageVignette
    };
})(window);
