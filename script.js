/* ============================================================
   Silver Player — UI Controller
   ============================================================ */

(() => {
    'use strict';

    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    const engine = new AudioEngine();

    let songs = [];
    let currentIndex = -1;
    let isShuffling = false;
    let repeatMode = 'off'; // off | one | all
    let isInitialized = false;

    // ============ DOM ============
    const $ = id => document.getElementById(id);
    const playPauseBtn = $('playPauseBtn');
    const prevBtn = $('prevBtn');
    const nextBtn = $('nextBtn');
    const shuffleBtn = $('shuffleBtn');
    const repeatBtn = $('repeatBtn');
    const songTitle = $('songTitle');
    const songArtist = $('songArtist');
    const currentTimeEl = $('currentTime');
    const durationEl = $('duration');
    const playlistEl = $('playlist');
    const playlistCount = $('playlistCount');
    const volumeSlider = $('volumeSlider');
    const volumeValue = $('volumeValue');
    const visualizer = $('visualizer');
    const waveformCanvas = $('waveform');
    const playhead = $('playhead');
    const seekOverlay = $('seekOverlay');
    const lyricsLine = $('lyricsLine');
    const statusText = $('statusText');

    // ============ Init Audio Engine on first user gesture ============
    async function ensureAudio() {
        if (!engine.ctx) {
            engine.init(audio);
        }
        await engine.resume();
    }

    // ============ File loading ============
    $('fileInput').addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;

        for (const file of files) {
            const url = URL.createObjectURL(file);
            const duration = await probeDuration(url);
            songs.push({
                title: file.name.replace(/\.[^/.]+$/, ''),
                artist: 'Silver Mobile',
                src: url,
                duration: duration
            });
        }

        renderPlaylist();
        if (currentIndex === -1) {
            currentIndex = 0;
            loadSong(0);
        }
        statusText.textContent = `${songs.length} ملف جاهز`;
    });

    function probeDuration(url) {
        return new Promise((resolve) => {
            const probe = new Audio();
            probe.src = url;
            probe.addEventListener('loadedmetadata', () => resolve(isFinite(probe.duration) ? probe.duration : 0));
            probe.addEventListener('error', () => resolve(0));
        });
    }

    // ============ Playlist rendering ============
    function renderPlaylist() {
        if (!songs.length) {
            playlistEl.innerHTML = '<li class="playlist-empty">لا توجد أغانٍ بعد</li>';
            playlistCount.textContent = '0';
            return;
        }
        playlistEl.innerHTML = '';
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
            del.textContent = '×';
            del.title = 'حذف';
            del.addEventListener('click', (e) => {
                e.stopPropagation();
                removeSong(i);
            });

            li.append(num, title, dur, del);
            li.addEventListener('click', () => playSong(i));
            playlistEl.appendChild(li);
        });
        playlistCount.textContent = songs.length;
    }

    function removeSong(index) {
        const wasCurrent = index === currentIndex;
        const removed = songs.splice(index, 1)[0];
        if (removed?.src?.startsWith('blob:')) URL.revokeObjectURL(removed.src);

        if (songs.length === 0) {
            currentIndex = -1;
            audio.pause();
            audio.src = '';
            songTitle.textContent = 'اختر ملفاً صوتياً';
            songArtist.textContent = 'Silver Mobile Engine';
            playPauseBtn.textContent = 'تشغيل';
            resetWaveform();
        } else if (wasCurrent) {
            currentIndex = Math.min(index, songs.length - 1);
            loadSong(currentIndex);
        } else if (index < currentIndex) {
            currentIndex--;
        }
        renderPlaylist();
    }

    // ============ Load & play ============
    function loadSong(index) {
        if (!songs[index]) return;
        currentIndex = index;
        audio.src = songs[index].src;
        songTitle.textContent = songs[index].title;
        songArtist.textContent = songs[index].artist;
        updateMediaSession();
        drawWaveformFor(songs[index].src);
        renderPlaylist();
    }

    async function playSong(index) {
        await ensureAudio();
        loadSong(index);
        try {
            await audio.play();
            playPauseBtn.textContent = 'إيقاف';
            updateMediaSessionState();
        } catch (err) {
            console.warn('تعذر التشغيل:', err);
            statusText.textContent = 'تعذر التشغيل';
        }
    }

    // ============ Playback Controls ============
    playPauseBtn.addEventListener('click', async () => {
        await ensureAudio();
        if (audio.paused) {
            if (!audio.src && songs.length) loadSong(0);
            try {
                await audio.play();
                playPauseBtn.textContent = 'إيقاف';
            } catch (err) {
                console.warn(err);
            }
        } else {
            audio.pause();
            playPauseBtn.textContent = 'تشغيل';
        }
    });

    prevBtn.addEventListener('click', () => {
        if (!songs.length) return;
        const next = isShuffling ? randomIndex() : (currentIndex - 1 + songs.length) % songs.length;
        playSong(next);
    });

    nextBtn.addEventListener('click', () => {
        if (!songs.length) return;
        const next = isShuffling ? randomIndex() : (currentIndex + 1) % songs.length;
        playSong(next);
    });

    shuffleBtn.addEventListener('click', () => {
        isShuffling = !isShuffling;
        shuffleBtn.dataset.state = isShuffling ? 'on' : 'off';
    });

    repeatBtn.addEventListener('click', () => {
        const order = ['off', 'all', 'one'];
        repeatMode = order[(order.indexOf(repeatMode) + 1) % order.length];
        repeatBtn.dataset.state = repeatMode;
        repeatBtn.textContent = repeatMode === 'one' ? 'تكرار ١' : 'تكرار';
    });

    audio.addEventListener('ended', () => {
        if (repeatMode === 'one') {
            audio.currentTime = 0;
            audio.play();
        } else if (repeatMode === 'all' || currentIndex < songs.length - 1) {
            const next = isShuffling ? randomIndex() : (currentIndex + 1) % songs.length;
            playSong(next);
        } else {
            playPauseBtn.textContent = 'تشغيل';
        }
    });

    function randomIndex() {
        if (songs.length <= 1) return 0;
        let n;
        do { n = Math.floor(Math.random() * songs.length); }
        while (n === currentIndex);
        return n;
    }

    // ============ Volume ============
    volumeSlider.addEventListener('input', (e) => {
        const v = e.target.value / 100;
        audio.volume = v;
        volumeValue.textContent = e.target.value;
    });

    // ============ Waveform ============
    let waveformData = null;
    const waveCtx = waveformCanvas.getContext('2d');
    let rafId = null;

    function resizeCanvas() {
        const dpr = window.devicePixelRatio || 1;
        [visualizer, waveformCanvas].forEach(c => {
            const r = c.getBoundingClientRect();
            c.width = r.width * dpr;
            c.height = r.height * dpr;
            c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
        });
    }
    window.addEventListener('resize', resizeCanvas);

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
            paintWaveform();
        } catch (e) {
            console.warn('Waveform load failed', e);
            waveformData = null;
        }
    }

    function resetWaveform() {
        waveformData = null;
        waveCtx.clearRect(0, 0, waveformCanvas.width, waveformCanvas.height);
        playhead.style.transform = 'translateX(0%)';
    }

    function paintWaveform(progress = 0) {
        const dpr = window.devicePixelRatio || 1;
        const w = waveformCanvas.width / dpr;
        const h = waveformCanvas.height / dpr;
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

    function paintProgress() {
        if (!audio.duration) return;
        const p = audio.currentTime / audio.duration;
        playhead.style.transform = `translateX(${p * 100}%)`;
        paintWaveform(p);
        currentTimeEl.textContent = formatTime(audio.currentTime);
    }

    // Seek
    seekOverlay.addEventListener('click', (e) => {
        if (!audio.duration) return;
        const r = seekOverlay.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        audio.currentTime = ratio * audio.duration;
    });

    // ============ Visualizer ============
    function drawVisualizer() {
        rafId = requestAnimationFrame(drawVisualizer);
        if (!engine.ctx || audio.paused) return;
        const analyser = engine.getAnalyser();
        if (!analyser) return;
        const dpr = window.devicePixelRatio || 1;
        const w = visualizer.width / dpr;
        const h = visualizer.height / dpr;
        const ctx = visualizer.getContext('2d');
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

    // ============ Loop updater ============
    function tick() {
        if (audio.duration) paintProgress();
        requestAnimationFrame(tick);
    }

    audio.addEventListener('loadedmetadata', () => {
        durationEl.textContent = formatTime(audio.duration);
        currentIndex >= 0 && (songs[currentIndex].duration = audio.duration);
    });
    audio.addEventListener('play', () => {
        playPauseBtn.textContent = 'إيقاف';
        updateMediaSessionState();
    });
    audio.addEventListener('pause', () => {
        playPauseBtn.textContent = 'تشغيل';
        updateMediaSessionState();
    });

    // ============ Lyrics (SRT / LRC) ============
    let lyricsCues = [];
    let currentCueIdx = -1;

    $('lyricsInput').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const text = await file.text();
        lyricsCues = parseLyrics(text, file.name);
        currentCueIdx = -1;
        lyricsLine.textContent = lyricsCues.length
            ? 'تم تحميل الكلمات'
            : 'لم يتم التعرف على صيغة الملف';
    });

    function parseLyrics(text, name) {
        const lines = text.split(/\r?\n/);
        const out = [];
        const isLRC = /\.lrc$/i.test(name) || /^\[\d{2}:\d{2}/m.test(text);

        if (isLRC) {
            const re = /\[(\d+):(\d+)(?:[.:](\d+))?\](.*)/;
            for (const line of lines) {
                const m = line.match(re);
                if (m) {
                    const ms = parseInt(m[3] || '0', 10) * (m[3]?.length === 2 ? 10 : 1);
                    out.push({
                        time: +m[1] * 60 + +m[2] + ms / 1000,
                        text: m[4].trim()
                    });
                }
            }
        } else {
            // SRT
            const blocks = text.trim().split(/\n\s*\n/);
            for (const b of blocks) {
                const l = b.split(/\r?\n/);
                if (l.length < 2) continue;
                const t = l.find(x => x.includes('-->'));
                if (!t) continue;
                const [s, e] = t.split('-->').map(x => toSec(x.trim()));
                const txt = l.slice(l.indexOf(t) + 1).join(' ').replace(/<[^>]+>/g, '').trim();
                if (!isNaN(s) && txt) out.push({ time: s, end: e, text: txt });
            }
        }
        return out.sort((a, b) => a.time - b.time);
    }

    function toSec(t) {
        const [h, m, s] = t.replace(',', '.').split(':');
        return +h * 3600 + +m * 60 + +s;
    }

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
            lyricsLine.textContent = idx >= 0 ? lyricsCues[idx].text : '♪ ♪ ♪';
        }
    }

    // ============ Media Session ============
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
        navigator.mediaSession.setActionHandler('play', () => playPauseBtn.click());
        navigator.mediaSession.setActionHandler('pause', () => playPauseBtn.click());
        navigator.mediaSession.setActionHandler('previoustrack', () => prevBtn.click());
        navigator.mediaSession.setActionHandler('nexttrack', () => nextBtn.click());
    }

    function updateMediaSessionState() {
        if ('mediaSession' in navigator) {
            navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
        }
    }

    // ============ Keyboard Shortcuts ============
    document.addEventListener('keydown', (e) => {
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        switch (e.key) {
            case ' ': e.preventDefault(); playPauseBtn.click(); break;
            case 'ArrowRight': nextBtn.click(); break;
            case 'ArrowLeft': prevBtn.click(); break;
            case 'ArrowUp':
                e.preventDefault();
                audio.volume = Math.min(1, audio.volume + 0.05);
                volumeSlider.value = audio.volume * 100;
                volumeValue.textContent = Math.round(audio.volume * 100);
                break;
            case 'ArrowDown':
                e.preventDefault();
                audio.volume = Math.max(0, audio.volume - 0.05);
                volumeSlider.value = audio.volume * 100;
                volumeValue.textContent = Math.round(audio.volume * 100);
                break;
        }
    });

    // ============ Touch gestures ============
    let touchStartX = 0, touchStartY = 0;
    const player = document.querySelector('.player');
    player.addEventListener('touchstart', (e) => {
        if (e.target.closest('input, button, label, canvas, .playlist-item')) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
    }, { passive: true });
    player.addEventListener('touchend', (e) => {
        if (!touchStartX) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 80 && Math.abs(dy) < 60) {
            dx < 0 ? nextBtn.click() : prevBtn.click();
        }
        touchStartX = touchStartY = 0;
    });

    // ============ Drawer Logic ============
    const drawer = $('drawer');
    const overlay = $('drawerOverlay');
    $('openSettings').addEventListener('click', () => {
        drawer.classList.add('active');
        overlay.classList.add('active');
        drawer.setAttribute('aria-hidden', 'false');
    });
    function closeDrawer() {
        drawer.classList.remove('active');
        overlay.classList.remove('active');
        drawer.setAttribute('aria-hidden', 'true');
    }
    $('closeDrawer').addEventListener('click', closeDrawer);
    overlay.addEventListener('click', closeDrawer);

    // Tabs
    document.querySelectorAll('.tab').forEach(t => {
        t.addEventListener('click', () => {
            document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
            document.querySelectorAll('.tab-panel').forEach(x => x.classList.remove('active'));
            t.classList.add('active');
            document.querySelector(`[data-panel="${t.dataset.tab}"]`).classList.add('active');
        });
    });

    // ============ EQ Sliders ============
    const eqContainer = $('eqSliders');
    engine.eqFreqs.forEach((freq, i) => {
        const wrap = document.createElement('div');
        wrap.className = 'eq-band';
        wrap.innerHTML = `
            <input type="range" min="-12" max="12" value="0" step="1" data-index="${i}">
            <span>${freq >= 1000 ? (freq / 1000) + 'k' : freq}</span>
        `;
        eqContainer.appendChild(wrap);
    });

    const eqInputs = eqContainer.querySelectorAll('input');
    eqInputs.forEach(inp => {
        inp.addEventListener('input', () => {
            const vals = Array.from(eqInputs).map(x => +x.value);
            engine.setEQ(vals);
        });
    });

    const presets = {
        flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        bass: [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
        vocal: [-2, -1, 0, 1, 2, 3, 2, 1, 0, -1],
        rock: [4, 3, 2, 0, -1, 0, 2, 3, 4, 4],
        electronic: [5, 4, 3, 1, 0, -1, 0, 2, 3, 4]
    };
    document.querySelectorAll('.preset').forEach(p => {
        p.addEventListener('click', () => {
            document.querySelectorAll('.preset').forEach(x => x.classList.remove('active'));
            p.classList.add('active');
            const vals = presets[p.dataset.preset];
            eqInputs.forEach((inp, i) => inp.value = vals[i]);
            engine.setEQ(vals);
        });
    });

    // ============ Bind sliders ============
    const bind = (id, valId, suffix, cb) => {
        const s = $(id), v = $(valId);
        s.addEventListener('input', () => {
            v.textContent = s.value + suffix;
            cb(+s.value);
        });
    };
    bind('widenerSlider', 'widenerVal', '%', v => engine.setWidener(v));
    bind('haasLSlider', 'haasLVal', 'ms', v => engine.setHaas(v, +$('haasRSlider').value, +$('haasLPFSlider').value));
    bind('haasRSlider', 'haasRVal', 'ms', v => engine.setHaas(+$('haasLSlider').value, v, +$('haasLPFSlider').value));
    bind('haasLPFSlider', 'haasLPFVal', 'Hz', v => engine.setHaas(+$('haasLSlider').value, +$('haasRSlider').value, v));
    bind('crossfeedSlider', 'crossfeedVal', '%', v => engine.setCrossfeed(v));
    bind('bassSlider', 'bassVal', '%', v => engine.setBass(v));
    bind('crossoverSlider', 'crossVal', 'Hz', v => engine.setCrossover(v));
    bind('reverbSlider', 'reverbVal', '%', v => engine.setReverb(v));
    bind('boostSlider', 'boostVal', 'x', v => engine.setBoost(1 + v / 100));
    bind('balLSlider', 'balLVal', '%', v => engine.setBalance(v, +$('balRSlider').value));
    bind('balRSlider', 'balRVal', '%', v => engine.setBalance(+$('balLSlider').value, v));
    bind('speedSlider', 'speedVal', 'x', v => {
        audio.playbackRate = v / 100;
        $('speedVal').textContent = (v / 100).toFixed(2) + 'x';
    });

    $('normToggle').addEventListener('change', e => engine.setNormalization(e.target.checked));

    document.querySelectorAll('.limiter-btn').forEach(b => {
        b.addEventListener('click', () => {
            document.querySelectorAll('.limiter-btn').forEach(x => x.classList.remove('active'));
            b.classList.add('active');
            engine.setLimiter(b.dataset.mode);
        });
    });

    $('swapChannels').addEventListener('click', () => {
        const l = $('balLSlider').value, r = $('balRSlider').value;
        $('balLSlider').value = r; $('balRSlider').value = l;
        $('balLVal').textContent = r + '%';
        $('balRVal').textContent = l + '%';
        engine.setBalance(+r, +l);
    });

    $('resetAll').addEventListener('click', () => {
        eqInputs.forEach((inp, i) => { inp.value = 0; });
        engine.setEQ(new Array(10).fill(0));
        $('widenerSlider').value = 100; engine.setWidener(100);
        $('haasLSlider').value = 0; $('haasRSlider').value = 18; $('haasLPFSlider').value = 12000;
        engine.setHaas(0, 18, 12000);
        $('crossfeedSlider').value = 0; engine.setCrossfeed(0);
        $('bassSlider').value = 0; engine.setBass(0);
        $('crossoverSlider').value = 120; engine.setCrossover(120);
        $('reverbSlider').value = 0; engine.setReverb(0);
        $('boostSlider').value = 0; engine.setBoost(1);
        $('balLSlider').value = 100; $('balRSlider').value = 100;
        engine.setBalance(100, 100);
        engine.setNormalization(true);
        engine.setLimiter('safe');
        document.querySelectorAll('.limiter-btn').forEach(x => x.classList.remove('active'));
        document.querySelector('[data-mode="safe"]').classList.add('active');
        document.querySelectorAll('.preset').forEach(x => x.classList.remove('active'));
        document.querySelector('[data-preset="flat"]').classList.add('active');
        Object.entries({
            widenerVal: '100%', haasLVal: '0ms', haasRVal: '18ms', haasLPFVal: '12000Hz',
            crossfeedVal: '0%', bassVal: '0%', crossVal: '120Hz', reverbVal: '0%',
            boostVal: '1x', balLVal: '100%', balRVal: '100%'
        }).forEach(([k, v]) => { if ($(k)) $(k).textContent = v; });
    });

    // ============ Power Save ============
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) engine.suspend();
        else if (!audio.paused) engine.resume();
    });

    // ============ Utility ============
    function formatTime(s) {
        if (!isFinite(s) || s < 0) return '0:00';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, '0')}`;
    }

    // ============ Boot ============
    resizeCanvas();
    drawVisualizer();
    tick();
    renderPlaylist();
    setInterval(updateLyrics, 120);
})();
