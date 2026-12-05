/* ============================================================
   Silver Player v3 — UI Controller (Complete)
   ============================================================ */

(() => {
    'use strict';

    // ============ 1. العناصر الأساسية ============
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    
    // تأكد من وجود المحرك (لو ملف audio-engine.js محمل صح)
    if (typeof AudioEngine === 'undefined') {
        console.error('AudioEngine is not defined. Make sure audio-engine.js is loaded before script.js');
        return;
    }
    const engine = new AudioEngine();

    let songs = [];
    let currentIndex = -1;
    let isShuffling = false;
    let repeatMode = 'off'; // off | all | one
    let lyricsCues = [];
    let currentCueIdx = -1;
    let waveformData = null;
    let touchStartX = 0;
    let touchStartY = 0;

    // ============ 2. اختصارات DOM ============
    const $ = id => document.getElementById(id);
    
    const ui = {
        playPauseBtn: $('playPauseBtn'),
        playIcon: $('playIcon'),
        prevBtn: $('prevBtn'),
        nextBtn: $('nextBtn'),
        shuffleBtn: $('shuffleBtn'),
        repeatBtn: $('repeatBtn'),
        songTitle: $('songTitle'),
        songArtist: $('songArtist'),
        currentTime: $('currentTime'),
        duration: $('duration'),
        volumeSlider: $('volumeSlider'),
        volumeValue: $('volumeValue'),
        visualizer: $('visualizer'),
        waveform: $('waveform'),
        playhead: $('playhead'),
        seekTap: $('seekTap'),
        lyricsLine: $('lyricsLine'),
        playlist: $('playlist'),
        playlistCount: $('playlistCount'),
        albumArea: document.querySelector('.album-area'),
        drawer: $('drawer'),
        drawerOverlay: $('drawerOverlay'),
        openDrawer: $('openDrawer'),
        closeDrawer: $('closeDrawer'),
        fileInput: $('fileInput')
    };

    // ============ 3. تهيئة المحرك الصوتي ============
    async function ensureAudio() {
        if (!engine.ctx) {
            engine.init(audio);
        }
        await engine.resume();
    }

    // ============ 4. إدارة الملفات والمكتبة ============
    ui.fileInput.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;

        for (const file of files) {
            const url = URL.createObjectURL(file);
            const duration = await probeDuration(url);
            songs.push({
                title: file.name.replace(/\.[^/.]+$/, ''),
                artist: 'Silver Mobile',
                src: url,
                duration: duration || 0
            });
        }

        renderPlaylist();
        if (currentIndex === -1 && songs.length > 0) {
            currentIndex = 0;
            loadSong(0);
        }
        ui.fileInput.value = ''; // تفريغ الحقل عشان تقدر ترفع نفس الملف تاني
    });

    function probeDuration(url) {
        return new Promise((resolve) => {
            const probe = new Audio();
            probe.src = url;
            probe.addEventListener('loadedmetadata', () => {
                resolve(isFinite(probe.duration) ? probe.duration : 0);
            });
            probe.addEventListener('error', () => resolve(0));
        });
    }

    // ============ 5. رسم قائمة التشغيل ============
    function renderPlaylist() {
        if (!songs.length) {
            ui.playlist.innerHTML = '<li class="playlist-empty">لم تُضف أغانٍ بعد</li>';
            ui.playlistCount.textContent = '0';
            return;
        }
        ui.playlist.innerHTML = '';
        songs.forEach((song, i) => {
            const li = document.createElement('li');
            li.className = 'playlist-item' + (i === currentIndex ? ' active' : '');
            li.dataset.index = i;

            const num = document.createElement('span');
            num.className = 'pl-num';
            num.textContent = String(i + 1).padStart(2, '0');

            const title = document.createElement('span');
            title.className = 'pl-title';
            title.textContent = song.title;

            const dur = document.createElement('span');
            dur.className = 'pl-dur';
            dur.textContent = formatTime(song.duration);

            const del = document.createElement('button');
            del.className = 'pl-del';
            del.innerHTML = '&times;';
            del.title = 'حذف';
            del.addEventListener('click', (e) => {
                e.stopPropagation();
                removeSong(i);
            });

            li.append(num, title, dur, del);
            li.addEventListener('click', () => playSong(i));
            ui.playlist.appendChild(li);
        });
        ui.playlistCount.textContent = songs.length;
    }

    function removeSong(index) {
        const wasCurrent = index === currentIndex;
        const removed = songs.splice(index, 1)[0];
        if (removed?.src?.startsWith('blob:')) URL.revokeObjectURL(removed.src);

        if (songs.length === 0) {
            currentIndex = -1;
            audio.pause();
            audio.src = '';
            ui.songTitle.textContent = 'Silver Player';
            ui.songArtist.textContent = 'ارفع ملفاً صوتياً للبدء';
            updatePlayIcon(false);
            resetWaveform();
            ui.albumArea.classList.remove('playing');
        } else if (wasCurrent) {
            currentIndex = Math.min(index, songs.length - 1);
            loadSong(currentIndex);
        } else if (index < currentIndex) {
            currentIndex--;
        }
        renderPlaylist();
    }

    // ============ 6. التشغيل والتحميل ============
    function loadSong(index) {
        if (!songs[index]) return;
        currentIndex = index;
        audio.src = songs[index].src;
        ui.songTitle.textContent = songs[index].title;
        ui.songArtist.textContent = songs[index].artist;
        
        updateMediaSession();
        drawWaveformFor(songs[index].src);
        renderPlaylist();
    }

    async function playSong(index) {
        await ensureAudio();
        loadSong(index);
        try {
            await audio.play();
        } catch (err) {
            console.warn('تعذر التشغيل:', err);
        }
    }

    // ============ 7. أزرار التحكم ============
    ui.playPauseBtn.addEventListener('click', async () => {
        await ensureAudio();
        if (audio.paused) {
            if (!audio.src && songs.length) loadSong(0);
            try {
                await audio.play();
            } catch (err) {
                console.warn(err);
            }
        } else {
            audio.pause();
        }
    });

    ui.prevBtn.addEventListener('click', () => {
        if (!songs.length) return;
        const next = isShuffling ? randomIndex() : (currentIndex - 1 + songs.length) % songs.length;
        playSong(next);
    });

    ui.nextBtn.addEventListener('click', () => {
        if (!songs.length) return;
        const next = isShuffling ? randomIndex() : (currentIndex + 1) % songs.length;
        playSong(next);
    });

    ui.shuffleBtn.addEventListener('click', () => {
        isShuffling = !isShuffling;
        ui.shuffleBtn.classList.toggle('active', isShuffling);
    });

    ui.repeatBtn.addEventListener('click', () => {
        const order = ['off', 'all', 'one'];
        repeatMode = order[(order.indexOf(repeatMode) + 1) % order.length];
        ui.repeatBtn.classList.toggle('active', repeatMode !== 'off');
        
        // تغيير الأيقونة بناءً على الوضع
        if (repeatMode === 'one') {
            ui.repeatBtn.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                    <polyline points="17 1 21 5 17 9"/>
                    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
                    <polyline points="7 23 3 19 7 15"/>
                    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
                    <text x="12" y="16" font-size="8" fill="currentColor" stroke="none" text-anchor="middle" font-weight="bold">1</text>
                </svg>`;
        } else {
            ui.repeatBtn.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                    <polyline points="17 1 21 5 17 9"/>
                    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
                    <polyline points="7 23 3 19 7 15"/>
                    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
                </svg>`;
        }
    });

    audio.addEventListener('ended', () => {
        if (repeatMode === 'one') {
            audio.currentTime = 0;
            audio.play();
        } else if (repeatMode === 'all' || currentIndex < songs.length - 1) {
            const next = isShuffling ? randomIndex() : (currentIndex + 1) % songs.length;
            playSong(next);
        } else {
            updatePlayIcon(false);
        }
    });

    function randomIndex() {
        if (songs.length <= 1) return 0;
        let n;
        do { n = Math.floor(Math.random() * songs.length); } while (n === currentIndex);
        return n;
    }

    // ============ 8. الصوت ============
    ui.volumeSlider.addEventListener('input', (e) => {
        const v = e.target.value / 100;
        audio.volume = v;
        ui.volumeValue.textContent = e.target.value;
    });

    // ============ 9. الفيجوالايزر ============
    function drawVisualizer() {
        requestAnimationFrame(drawVisualizer);
        if (!engine.ctx || audio.paused || !engine.getAnalyser()) return;
        
        const analyser = engine.getAnalyser();
        const dpr = window.devicePixelRatio || 1;
        const w = ui.visualizer.width / dpr;
        const h = ui.visualizer.height / dpr;
        const ctx = ui.visualizer.getContext('2d');
        
        // ضبط أبعاد الكانفاس لو لسه متظبطش
        if (ui.visualizer.width !== ui.visualizer.clientWidth * dpr) {
            ui.visualizer.width = ui.visualizer.clientWidth * dpr;
            ui.visualizer.height = ui.visualizer.clientHeight * dpr;
        }

        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        ctx.clearRect(0, 0, w, h);
        
        const bars = 40;
        const barW = w / bars;
        for (let i = 0; i < bars; i++) {
            const v = data[i] / 255;
            const bh = v * h * 0.9;
            const grd = ctx.createLinearGradient(0, h - bh, 0, h);
            grd.addColorStop(0, 'rgba(232,232,242,0.95)');
            grd.addColorStop(1, 'rgba(120,120,140,0.15)');
            ctx.fillStyle = grd;
            ctx.fillRect(i * barW + 1, h - bh, barW - 2, bh);
        }
    }

    // ============ 10. الموجة الصوتية ============
    const waveCtx = ui.waveform.getContext('2d');

    function resizeCanvases() {
        const dpr = window.devicePixelRatio || 1;
        [ui.visualizer, ui.waveform].forEach(c => {
            const r = c.getBoundingClientRect();
            c.width = r.width * dpr;
            c.height = r.height * dpr;
            c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
        });
        paintWaveform(audio.duration ? audio.currentTime / audio.duration : 0);
    }
    window.addEventListener('resize', resizeCanvases);

    async function drawWaveformFor(url) {
        resetWaveform();
        try {
            const ctx = engine.ctx || new (window.AudioContext || window.webkitAudioContext)();
            const res = await fetch(url);
            const buf = await res.arrayBuffer();
            const decoded = await ctx.decodeAudioData(buf.slice(0));
            const data = decoded.getChannelData(0);
            const points = 200;
            const step = Math.floor(data.length / points);
            const peaks = new Array(points);
            
            for (let i = 0; i < points; i++) {
                let max = 0;
                const start = i * step;
                for (let j = 0; j < step; j++) {
                    const v = Math.abs(data[start + j] || 0);
                    if (v > max) max = v;
                }
                peaks[i] = max;
            }
            const gMax = Math.max(0.001, ...peaks);
            waveformData = peaks.map(p => p / gMax);
            paintWaveform(0);
        } catch (e) {
            console.warn('فشل تحميل الموجة:', e);
            waveformData = null;
        }
    }

    function resetWaveform() {
        waveformData = null;
        const dpr = window.devicePixelRatio || 1;
        waveCtx.clearRect(0, 0, ui.waveform.width / dpr, ui.waveform.height / dpr);
        ui.playhead.style.transform = 'translateX(0%)';
    }

    function paintWaveform(progress = 0) {
        const dpr = window.devicePixelRatio || 1;
        const w = ui.waveform.width / dpr;
        const h = ui.waveform.height / dpr;
        waveCtx.clearRect(0, 0, w, h);
        
        if (!waveformData) return;
        
        const barW = w / waveformData.length;
        const cy = h / 2;
        const progX = progress * w;
        
        waveformData.forEach((peak, i) => {
            const x = i * barW;
            const bh = peak * (h * 0.85);
            waveCtx.fillStyle = x < progX ? 'rgba(232,232,242,1)' : 'rgba(120,120,140,0.4)';
            waveCtx.fillRect(x, cy - bh / 2, barW - 1, bh);
        });
    }

    // ============ 11. التحديث المستمر ============
    function tick() {
        if (audio.duration && !isNaN(audio.duration)) {
            const p = audio.currentTime / audio.duration;
            ui.playhead.style.transform = `translateX(${p * 100}%)`;
            ui.currentTime.textContent = formatTime(audio.currentTime);
            ui.duration.textContent = formatTime(audio.duration);
            paintWaveform(p);
            updateLyrics();
        }
        requestAnimationFrame(tick);
    }

    // ============ 12. أحداث الصوت ============
    audio.addEventListener('loadedmetadata', () => {
        if (isFinite(audio.duration)) {
            ui.duration.textContent = formatTime(audio.duration);
            if (currentIndex >= 0 && songs[currentIndex]) {
                songs[currentIndex].duration = audio.duration;
                renderPlaylist();
            }
        }
    });

    audio.addEventListener('play', () => {
        updatePlayIcon(true);
        ui.albumArea.classList.add('playing');
        updateMediaSessionState();
    });

    audio.addEventListener('pause', () => {
        updatePlayIcon(false);
        ui.albumArea.classList.remove('playing');
        updateMediaSessionState();
    });

    // ============ 13. شريط التقدم ============
    ui.seekTap.addEventListener('click', (e) => {
        if (!audio.duration) return;
        const r = ui.seekTap.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        audio.currentTime = ratio * audio.duration;
    });

    // ============ 14. الكلمات (SRT / LRC) ============
    // ملاحظة: في الـ HTML اللي فات مفيش input للكلمات، هضيفه ديناميكياً أو نستخدم الملفات
    // لو عايز تضيف زر للكلمات، ممكن نضيفه في الـ HTML. بس هنا هنفترض إنه موجود كـ label مخفي
    // (أو نضيفه في الـ HTML بعدين). للتبسيط، هنخلي الكلمات تتحمل من نفس زرار الملفات لو كان .srt أو .lrc
    
    // (هنا ممكن تضيف منطق تحميل الكلمات لو حبيت)

    function updateLyrics() {
        if (!lyricsCues.length) return;
        const t = audio.currentTime;
        let idx = -1;
        for (let i = 0; i < lyricsCues.length; i++) {
            if (lyricsCues[i].time <= t) idx = i;
            else break;
        }
        if (idx !== currentCueIdx) {
            currentCueIdx = idx;
            ui.lyricsLine.textContent = idx >= 0 ? lyricsCues[idx].text : '♪ ♪ ♪';
        }
    }

    // ============ 15. Media Session ============
    function updateMediaSession() {
        if (!('mediaSession' in navigator)) return;
        const song = songs[currentIndex];
        if (!song) return;
        navigator.mediaSession.metadata = new MediaMetadata({
            title: song.title,
            artist: song.artist,
            album: 'Silver Player',
            artwork: []
        });
        navigator.mediaSession.setActionHandler('play', () => ui.playPauseBtn.click());
        navigator.mediaSession.setActionHandler('pause', () => ui.playPauseBtn.click());
        navigator.mediaSession.setActionHandler('previoustrack', () => ui.prevBtn.click());
        navigator.mediaSession.setActionHandler('nexttrack', () => ui.nextBtn.click());
    }

    function updateMediaSessionState() {
        if ('mediaSession' in navigator) {
            navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
        }
    }

    // ============ 16. أيقونة التشغيل ============
    function updatePlayIcon(isPlaying) {
        if (isPlaying) {
            ui.playIcon.innerHTML = '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>';
        } else {
            ui.playIcon.innerHTML = '<path d="M8 5v14l11-7z"/>';
        }
    }

    // ============ 17. اختصارات لوحة المفاتيح ============
    document.addEventListener('keydown', (e) => {
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        switch (e.key) {
            case ' ': e.preventDefault(); ui.playPauseBtn.click(); break;
            case 'ArrowRight': ui.nextBtn.click(); break;
            case 'ArrowLeft': ui.prevBtn.click(); break;
            case 'ArrowUp':
                e.preventDefault();
                audio.volume = Math.min(1, audio.volume + 0.05);
                ui.volumeSlider.value = audio.volume * 100;
                ui.volumeValue.textContent = Math.round(audio.volume * 100);
                break;
            case 'ArrowDown':
                e.preventDefault();
                audio.volume = Math.max(0, audio.volume - 0.05);
                ui.volumeSlider.value = audio.volume * 100;
                ui.volumeValue.textContent = Math.round(audio.volume * 100);
                break;
        }
    });

    // ============ 18. إيماءات اللمس (سحب لليسار/اليمين) ============
    const appEl = document.querySelector('.app');
    appEl.addEventListener('touchstart', (e) => {
        if (e.target.closest('input, button, label, canvas, .playlist-item, .pill')) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
    }, { passive: true });

    appEl.addEventListener('touchend', (e) => {
        if (!touchStartX) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 80 && Math.abs(dy) < 60) {
            dx < 0 ? ui.nextBtn.click() : ui.prevBtn.click();
        }
        touchStartX = touchStartY = 0;
    });

    // ============ 19. فتح وإغلاق الإعدادات (Drawer) ============
    function openDrawer(tabName = null) {
        ui.drawer.classList.add('active');
        ui.drawerOverlay.classList.add('active');
        ui.drawer.setAttribute('aria-hidden', 'false');
        if (tabName) switchTab(tabName);
    }

    function closeDrawer() {
        ui.drawer.classList.remove('active');
        ui.drawerOverlay.classList.remove('active');
        ui.drawer.setAttribute('aria-hidden', 'true');
    }

    function switchTab(tabName) {
        document.querySelectorAll('.dtab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
        const dtab = document.querySelector(`.dtab[data-tab="${tabName}"]`);
        const panel = document.querySelector(`.panel[data-panel="${tabName}"]`);
        if (dtab) dtab.classList.add('active');
        if (panel) panel.classList.add('active');
    }

    ui.openDrawer.addEventListener('click', () => openDrawer());
    ui.closeDrawer.addEventListener('click', closeDrawer);
    ui.drawerOverlay.addEventListener('click', closeDrawer);

    // أزرار الـ Quick Pills
    document.querySelectorAll('.pill[data-tab]').forEach(pill => {
        pill.addEventListener('click', () => openDrawer(pill.dataset.tab));
    });

    // التابات جوه الـ Drawer
    document.querySelectorAll('.dtab').forEach(tab => {
        tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });

    // ============ 20. ربط إعدادات الصوت (Sliders & Toggles) ============
    
    // دالة مساعدة لربط السلايدر
    const bindSlider = (id, valId, suffix, callback) => {
        const slider = $(id), valEl = $(valId);
        if (!slider || !valEl) return;
        slider.addEventListener('input', () => {
            valEl.textContent = slider.value + suffix;
            callback(+slider.value);
        });
    };

    // Spatial Tab
    bindSlider('widenerSlider', 'widenerVal', '%', v => engine.setWidener(v));
    bindSlider('haasLSlider', 'haasLVal', 'ms', v => engine.setHaas(v, +$('haasRSlider').value, +$('haasLPFSlider').value));
    bindSlider('haasRSlider', 'haasRVal', 'ms', v => engine.setHaas(+$('haasLSlider').value, v, +$('haasLPFSlider').value));
    bindSlider('haasLPFSlider', 'haasLPFVal', 'Hz', v => engine.setHaas(+$('haasLSlider').value, +$('haasRSlider').value, v));
    bindSlider('crossfeedSlider', 'crossfeedVal', '%', v => engine.setCrossfeed(v));

    // Enhance Tab
    bindSlider('bassSlider', 'bassVal', '%', v => engine.setBass(v));
    bindSlider('crossoverSlider', 'crossVal', 'Hz', v => engine.setCrossover(v));
    bindSlider('reverbSlider', 'reverbVal', '%', v => engine.setReverb(v));
    bindSlider('boostSlider', 'boostVal', 'x', v => {
        const multiplier = 1 + (v / 100);
        engine.setBoost(multiplier);
        // تفعيل زر التضخيم في الـ Quick Pills
        const boostPill = document.querySelector('.pill[data-tab="enhance"]');
        if (boostPill) boostPill.classList.toggle('active', v > 0);
    });

    // Dynamics Tab
    document.getElementById('normToggle')?.addEventListener('change', e => engine.setNormalization(e.target.checked));
    bindSlider('speedSlider', 'speedVal', 'x', v => {
        audio.playbackRate = v / 100;
        document.getElementById('speedVal').textContent = (v / 100).toFixed(2) + 'x';
    });

    document.querySelectorAll('.limiter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.limiter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            engine.setLimiter(btn.dataset.mode);
        });
    });

    // Balance Tab
    bindSlider('balLSlider', 'balLVal', '%', v => engine.setBalance(v, +$('balRSlider').value));
    bindSlider('balRSlider', 'balRVal', '%', v => engine.setBalance(+$('balLSlider').value, v));

    document.getElementById('swapChannels')?.addEventListener('click', () => {
        const l = $('balLSlider').value, r = $('balRSlider').value;
        $('balLSlider').value = r; 
        $('balRSlider').value = l;
        $('balLVal').textContent = r + '%';
        $('balRVal').textContent = l + '%';
        engine.setBalance(+r, +l);
    });

    document.getElementById('resetAll')?.addEventListener('click', () => {
        // إعادة تعيين كل القيم
        $('widenerSlider').value = 100; engine.setWidener(100); $('widenerVal').textContent = '100%';
        $('haasLSlider').value = 0; $('haasRSlider').value = 18; $('haasLPFSlider').value = 12000;
        engine.setHaas(0, 18, 12000);
        $('haasLVal').textContent = '0.0ms'; $('haasRVal').textContent = '18.0ms'; $('haasLPFVal').textContent = '12000Hz';
        $('crossfeedSlider').value = 0; engine.setCrossfeed(0); $('crossfeedVal').textContent = '0%';
        $('bassSlider').value = 0; engine.setBass(0); $('bassVal').textContent = '0%';
        $('crossoverSlider').value = 120; engine.setCrossover(120); $('crossVal').textContent = '120Hz';
        $('reverbSlider').value = 0; engine.setReverb(0); $('reverbVal').textContent = '0%';
        $('boostSlider').value = 0; engine.setBoost(1); $('boostVal').textContent = '1.0x';
        document.querySelector('.pill[data-tab="enhance"]')?.classList.remove('active');
        
        $('balLSlider').value = 100; $('balRSlider').value = 100;
        engine.setBalance(100, 100);
        $('balLVal').textContent = '100%'; $('balRVal').textContent = '100%';
        
        $('normToggle').checked = true; engine.setNormalization(true);
        $('speedSlider').value = 100; audio.playbackRate = 1; $('speedVal').textContent = '1.00x';
        
        document.querySelectorAll('.limiter-btn').forEach(b => b.classList.remove('active'));
        document.querySelector('.limiter-btn[data-mode="safe"]')?.classList.add('active');
        engine.setLimiter('safe');

        // إعادة تعيين الـ EQ
        document.querySelectorAll('.preset').forEach(b => b.classList.remove('active'));
        document.querySelector('.preset[data-preset="flat"]')?.classList.add('active');
        eqInputs.forEach(inp => inp.value = 0);
        engine.setEQ(new Array(10).fill(0));
    });

    // ============ 21. إعدادات الـ EQ ============
    const eqContainer = $('eqSliders');
    const eqInputs = [];

    if (eqContainer && engine.eqFreqs) {
        engine.eqFreqs.forEach((freq, i) => {
            const wrap = document.createElement('div');
            wrap.className = 'eq-band';
            const label = freq >= 1000 ? (freq / 1000) + 'k' : freq;
            wrap.innerHTML = `
                <input type="range" min="-12" max="12" value="0" step="1" data-index="${i}">
                <span>${label}</span>
            `;
            eqContainer.appendChild(wrap);
            eqInputs.push(wrap.querySelector('input'));
        });

        eqInputs.forEach(inp => {
            inp.addEventListener('input', () => {
                const vals = eqInputs.map(x => +x.value);
                engine.setEQ(vals);
                // إلغاء تفعيل الـ presets لو المستخدم عدل يدوياً
                document.querySelectorAll('.preset').forEach(b => b.classList.remove('active'));
            });
        });

        const presets = {
            flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            bass: [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
            vocal: [-2, -1, 0, 1, 2, 3, 2, 1, 0, -1],
            rock: [4, 3, 2, 0, -1, 0, 2, 3, 4, 4],
            electronic: [5, 4, 3, 1, 0, -1, 0, 2, 3, 4]
        };

        document.querySelectorAll('.preset').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.preset').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const vals = presets[btn.dataset.preset];
                if (vals) {
                    eqInputs.forEach((inp, i) => inp.value = vals[i]);
                    engine.setEQ(vals);
                }
            });
        });
    }

    // ============ 22. توفير الطاقة ============
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            engine.suspend();
        } else if (!audio.paused) {
            engine.resume();
        }
    });

    // ============ 23. دوال مساعدة ============
    function formatTime(s) {
        if (!isFinite(s) || s < 0) return '0:00';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, '0')}`;
    }

    // ============ 24. التشغيل الأولي ============
    resizeCanvases();
    drawVisualizer();
    tick();
    renderPlaylist();

})();
