class AudioEngine {
    constructor() {
        this.ctx = null;
        this.source = null;
        this.nodes = {};
        this.state = {
            bass: 0,
            crossover: 120,
            widener: 1,
            haas: 0,
            crossfeed: 0,
            reverb: 0,
            limiter: 'safe'
        };
    }

    init(audioElement) {
        if (this.ctx) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        
        // 1. المصدر
        this.source = this.ctx.createMediaElementSource(audioElement);

        // 2. سلسلة الصوت (Audio Chain)
        this.nodes.gain = this.ctx.createGain();
        
        // Psycho-Bass
        this.nodes.bassLowpass = this.ctx.createBiquadFilter();
        this.nodes.bassLowpass.type = 'lowpass';
        this.nodes.bassLowpass.frequency.value = this.state.crossover;
        this.nodes.bassShaper = this.ctx.createWaveShaper();
        this.nodes.bassShaper.curve = this.makeDistortionCurve(5);
        this.nodes.bassGain = this.ctx.createGain();
        this.nodes.bassGain.gain.value = 0; // يبدأ مقفول

        // Reverb (بسيط جداً للموبايل)
        this.nodes.reverb = this.ctx.createConvolver();
        this.nodes.reverb.buffer = this.createImpulseResponse(2, 2.5);
        this.nodes.reverbGain = this.ctx.createGain();
        this.nodes.reverbGain.gain.value = 0;
        this.nodes.dryGain = this.ctx.createGain();

        // Widener (Mid/Side)
        this.nodes.splitter = this.ctx.createChannelSplitter(2);
        this.nodes.merger = this.ctx.createChannelMerger(2);
        this.nodes.sideGainL = this.ctx.createGain();
        this.nodes.sideGainR = this.ctx.createGain();

        // Haas
        this.nodes.haasDelay = this.ctx.createDelay();
        this.nodes.haasDelay.delayTime.value = 0;

        // Crossfeed
        this.nodes.crossGain = this.ctx.createGain();
        this.nodes.crossGain.gain.value = 0;

        // Limiter
        this.nodes.limiter = this.ctx.createDynamicsCompressor();
        this.setLimiter('safe');

        // Analyser (للفيجوالايزر)
        this.nodes.analyser = this.ctx.createAnalyser();
        this.nodes.analyser.fftSize = 128; // صغير جداً للموبايل

        // --- التوصيلات (Routing) ---
        // Source -> Gain
        this.source.connect(this.nodes.gain);

        // Gain -> (Dry + Bass + Reverb) -> Widener
        this.nodes.gain.connect(this.nodes.dryGain);
        this.nodes.gain.connect(this.nodes.bassLowpass);
        this.nodes.gain.connect(this.nodes.reverb);
        
        this.nodes.bassLowpass.connect(this.nodes.bassShaper);
        this.nodes.bassShaper.connect(this.nodes.bassGain);
        
        this.nodes.reverb.connect(this.nodes.reverbGain);

        // تجميعهم في Widener
        this.nodes.dryGain.connect(this.nodes.splitter);
        this.nodes.bassGain.connect(this.nodes.splitter);
        this.nodes.reverbGain.connect(this.nodes.splitter);

        // Widener Logic
        this.nodes.splitter.connect(this.nodes.sideGainL, 0);
        this.nodes.splitter.connect(this.nodes.sideGainR, 1);
        // (تبسيط: بنعكس الطور للقناة اليمين)
        this.nodes.sideGainR.gain.value = -1;
        
        this.nodes.sideGainL.connect(this.nodes.merger, 0, 0);
        this.nodes.sideGainR.connect(this.nodes.merger, 0, 1);

        // Widener -> Haas -> Crossfeed -> Limiter -> Analyser -> Speakers
        this.nodes.merger.connect(this.nodes.haasDelay);
        this.nodes.haasDelay.connect(this.nodes.crossGain);
        this.nodes.crossGain.connect(this.nodes.limiter);
        this.nodes.limiter.connect(this.nodes.analyser);
        this.nodes.analyser.connect(this.ctx.destination);
    }

    // دوال مساعدة للـ DSP
    makeDistortionCurve(amount) {
        let k = amount, n = 44100, curve = new Float32Array(n), deg = Math.PI / 180;
        for (let i = 0; i < n; ++i) {
            let x = i * 2 / n - 1;
            curve[i] = (3 + k) * x * 20 * deg / (Math.PI + k * Math.abs(x));
        }
        return curve;
    }

    createImpulseResponse(duration, decay) {
        let rate = this.ctx.sampleRate, length = rate * duration;
        let impulse = this.ctx.createBuffer(2, length, rate);
        for (let c = 0; c < 2; c++) {
            let channel = impulse.getChannelData(c);
            for (let i = 0; i < length; i++) {
                channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
            }
        }
        return impulse;
    }

    // دوال التحكم
    setBass(val) {
        this.state.bass = val / 100;
        this.nodes.bassGain.gain.setTargetAtTime(this.state.bass, this.ctx.currentTime, 0.1);
    }

    setWidener(val) {
        this.state.widener = val / 100;
        // 100% = 1.0 (عادي), 200% = 2.0 (واسع), 0% = مونو
        this.nodes.sideGainL.gain.setTargetAtTime(this.state.widener, this.ctx.currentTime, 0.1);
        this.nodes.sideGainR.gain.setTargetAtTime(-this.state.widener, this.ctx.currentTime, 0.1);
    }

    setHaas(ms) {
        this.state.haas = ms;
        this.nodes.haasDelay.delayTime.setTargetAtTime(ms / 1000, this.ctx.currentTime, 0.1);
    }

    setCrossfeed(val) {
        this.state.crossfeed = val / 100;
        this.nodes.crossGain.gain.setTargetAtTime(this.state.crossfeed * 0.4, this.ctx.currentTime, 0.1);
    }

    setReverb(val) {
        this.state.reverb = val / 100;
        this.nodes.reverbGain.gain.setTargetAtTime(this.state.reverb * 0.8, this.ctx.currentTime, 0.1);
        this.nodes.dryGain.gain.setTargetAtTime(1 - (this.state.reverb * 0.5), this.ctx.currentTime, 0.1);
    }

    setLimiter(mode) {
        this.state.limiter = mode;
        if (mode === 'safe') {
            this.nodes.limiter.threshold.value = -1;
            this.nodes.limiter.ratio.value = 20;
        } else if (mode === 'medium') {
            this.nodes.limiter.threshold.value = 0;
            this.nodes.limiter.ratio.value = 8;
        } else if (mode === 'raw') {
            this.nodes.limiter.threshold.value = 0;
            this.nodes.limiter.ratio.value = 1; // Bypass
        }
    }
}

// ==========================================
// إدارة الواجهة والمشغل (Player UI)
// ==========================================
const audio = new Audio();
const engine = new AudioEngine();
let songs = [];
let currentIndex = 0;

// عناصر DOM
const playPauseBtn = document.getElementById('playPauseBtn');
const seekSlider = document.getElementById('seekSlider');
const playlistEl = document.getElementById('playlist');
const canvas = document.getElementById('visualizerCanvas');
const ctx = canvas.getContext('2d');

// 1. تشغيل الصوت وتهيئة الـ Engine
playPauseBtn.addEventListener('click', async () => {
    if (!engine.ctx) engine.init(audio); // التهيئة عند أول ضغطة
    if (engine.ctx.state === 'suspended') await engine.ctx.resume();
    
    if (audio.paused) {
        if (!audio.src && songs.length > 0) loadSong(0);
        audio.play();
        playPauseBtn.textContent = '⏸️';
    } else {
        audio.pause();
        playPauseBtn.textContent = '▶️';
    }
});

// 2. إضافة الملفات
document.getElementById('fileInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files);
    files.forEach(file => {
        const url = URL.createObjectURL(file);
        songs.push({ name: file.name, src: url });
    });
    renderPlaylist();
});

function renderPlaylist() {
    playlistEl.innerHTML = songs.map((song, i) => 
        `<li class="${i === currentIndex ? 'active' : ''}" onclick="playSong(${i})">
            ${i + 1}. ${song.name}
        </li>`
    ).join('');
}

window.playSong = (index) => {
    currentIndex = index;
    loadSong(index);
    audio.play();
    playPauseBtn.textContent = '⏸️';
    renderPlaylist();
};

function loadSong(index) {
    audio.src = songs[index].src;
    document.getElementById('songTitle').textContent = songs[index].name;
    document.getElementById('statusText').textContent = 'جاري التشغيل...';
    if (!engine.ctx) engine.init(audio);
}

// 3. التحديث المستمر (Progress + Visualizer)
function drawVisualizer() {
    requestAnimationFrame(drawVisualizer);
    if (!engine.nodes.analyser || audio.paused) return;

    const dataArray = new Uint8Array(engine.nodes.analyser.frequencyBinCount);
    engine.nodes.analyser.getByteFrequencyData(dataArray);

    // رسم خفيف جداً (الموبايل)
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const barWidth = (canvas.width / dataArray.length) * 2.5;
    let x = 0;
    for (let i = 0; i < dataArray.length; i++) {
        const barHeight = dataArray[i] / 2;
        ctx.fillStyle = `rgb(232, 232, 242)`;
        ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);
        x += barWidth + 1;
    }
}
drawVisualizer();

// تحديث شريط التقدم
audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    const percent = (audio.currentTime / audio.duration) * 100;
    seekSlider.value = percent;
    
    // تحديث الوقت
    document.getElementById('currentTime').textContent = formatTime(audio.currentTime);
    document.getElementById('duration').textContent = formatTime(audio.duration);
});

seekSlider.addEventListener('input', (e) => {
    if (audio.duration) {
        audio.currentTime = (e.target.value / 100) * audio.duration;
    }
});

audio.addEventListener('ended', () => {
    if (currentIndex < songs.length - 1) playSong(currentIndex + 1);
    else playPauseBtn.textContent = '▶️';
});

function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// 4. ربط أزرار التحكم المتقدم
document.getElementById('toggleAdvancedBtn').addEventListener('click', () => {
    document.getElementById('advancedPanel').classList.toggle('hidden');
});

// التابات
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        e.target.classList.add('active');
        document.getElementById(e.target.dataset.target).classList.add('active');
    });
});

// ربط الـ Sliders بالمحرك
document.getElementById('psychoBass').addEventListener('input', (e) => {
    document.getElementById('bassVal').textContent = e.target.value + '%';
    engine.setBass(e.target.value);
});

document.getElementById('widener').addEventListener('input', (e) => {
    document.getElementById('widenerVal').textContent = e.target.value + '%';
    engine.setWidener(e.target.value);
});

document.getElementById('haasDelay').addEventListener('input', (e) => {
    document.getElementById('haasVal').textContent = e.target.value + 'ms';
    engine.setHaas(e.target.value);
});

document.getElementById('crossfeed').addEventListener('input', (e) => {
    document.getElementById('crossfeedVal').textContent = e.target.value + '%';
    engine.setCrossfeed(e.target.value);
});

document.getElementById('reverb').addEventListener('input', (e) => {
    document.getElementById('reverbVal').textContent = e.target.value + '%';
    engine.setReverb(e.target.value);
});

document.getElementById('limiterMode').addEventListener('change', (e) => {
    engine.setLimiter(e.target.value);
});

// 5. توفير الطاقة عند الخروج من التطبيق
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (engine.ctx && engine.ctx.state === 'running') {
            engine.ctx.suspend(); // إيقاف معالجة الصوت مؤقتاً
        }
    } else {
        if (engine.ctx && engine.ctx.state === 'suspended' && !audio.paused) {
            engine.ctx.resume();
        }
    }
});
