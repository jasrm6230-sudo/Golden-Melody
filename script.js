class AudioEngine {
    constructor() {
        this.ctx = null;
        this.source = null;
        this.nodes = {};
        this.state = { bass: 0, crossover: 120, widener: 100, haas: 0, crossfeed: 0, reverb: 0, limiter: 'safe' };
        this.eqFreqs = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    }

    init(audioElement) {
        if (this.ctx) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.source = this.ctx.createMediaElementSource(audioElement);

        // 1. Master Gain
        this.nodes.mainGain = this.ctx.createGain();
        this.source.connect(this.nodes.mainGain);

        // 2. EQ Chain (10 Bands)
        this.nodes.eqFilters = this.eqFreqs.map(freq => {
            const filter = this.ctx.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = freq;
            filter.Q.value = 1;
            filter.gain.value = 0;
            return filter;
        });

        let currentNode = this.nodes.mainGain;
        this.nodes.eqFilters.forEach(filter => {
            currentNode.connect(filter);
            currentNode = filter;
        });
        this.nodes.eqOut = currentNode; // نهاية الـ EQ

        // 3. Psycho-Bass (Parallel)
        this.nodes.bassFilter = this.ctx.createBiquadFilter();
        this.nodes.bassFilter.type = 'lowpass';
        this.nodes.bassFilter.frequency.value = this.state.crossover;
        this.nodes.bassShaper = this.ctx.createWaveShaper();
        this.nodes.bassShaper.curve = this.makeDistortionCurve(5);
        this.nodes.bassGain = this.ctx.createGain();
        this.nodes.bassGain.gain.value = 0;

        this.nodes.eqOut.connect(this.nodes.bassFilter);
        this.nodes.bassFilter.connect(this.nodes.bassShaper);
        this.nodes.bassShaper.connect(this.nodes.bassGain);

        // 4. Reverb (Parallel)
        this.nodes.reverb = this.ctx.createConvolver();
        this.nodes.reverb.buffer = this.createImpulseResponse(2, 2.5);
        this.nodes.reverbGain = this.ctx.createGain();
        this.nodes.reverbGain.gain.value = 0;

        this.nodes.eqOut.connect(this.nodes.reverb);
        this.nodes.reverb.connect(this.nodes.reverbGain);

        // 5. Bus Mix
        this.nodes.busMix = this.ctx.createGain();
        this.nodes.eqOut.connect(this.nodes.busMix); // Dry
        this.nodes.bassGain.connect(this.nodes.busMix);
        this.nodes.reverbGain.connect(this.nodes.busMix);

        // 6. Stereo Widener (Mid/Side)
        this.nodes.splitter = this.ctx.createChannelSplitter(2);
        this.nodes.merger = this.ctx.createChannelMerger(2);

        this.nodes.midL = this.ctx.createGain(); this.nodes.midL.gain.value = 1;
        this.nodes.midR = this.ctx.createGain(); this.nodes.midR.gain.value = 1;
        this.nodes.sideL = this.ctx.createGain(); this.nodes.sideL.gain.value = 1;
        this.nodes.sideR = this.ctx.createGain(); this.nodes.sideR.gain.value = -1;

        this.nodes.midSum = this.ctx.createGain();
        this.nodes.sideSum = this.ctx.createGain();

        this.nodes.busMix.connect(this.nodes.splitter);
        this.nodes.splitter.connect(this.nodes.midL, 0);
        this.nodes.splitter.connect(this.nodes.sideL, 0);
        this.nodes.splitter.connect(this.nodes.midR, 1);
        this.nodes.splitter.connect(this.nodes.sideR, 1);

        this.nodes.midL.connect(this.nodes.midSum);
        this.nodes.midR.connect(this.nodes.midSum);
        this.nodes.sideL.connect(this.nodes.sideSum);
        this.nodes.sideR.connect(this.nodes.sideSum);

        // Reconstruct
        this.nodes.midToL = this.ctx.createGain(); this.nodes.midToL.gain.value = 0.5;
        this.nodes.midToR = this.ctx.createGain(); this.nodes.midToR.gain.value = 0.5;
        this.nodes.sideToL = this.ctx.createGain(); this.nodes.sideToL.gain.value = 0.5;
        this.nodes.sideToR = this.ctx.createGain(); this.nodes.sideToR.gain.value = -0.5;

        this.nodes.midSum.connect(this.nodes.midToL);
        this.nodes.midSum.connect(this.nodes.midToR);
        this.nodes.sideSum.connect(this.nodes.sideToL);
        this.nodes.sideSum.connect(this.nodes.sideToR);

        this.nodes.outL = this.ctx.createGain();
        this.nodes.outR = this.ctx.createGain();

        this.nodes.midToL.connect(this.nodes.outL);
        this.nodes.sideToL.connect(this.nodes.outL);
        this.nodes.midToR.connect(this.nodes.outR);
        this.nodes.sideToR.connect(this.nodes.outR);

        this.nodes.outL.connect(this.nodes.merger, 0, 0);
        this.nodes.outR.connect(this.nodes.merger, 0, 1);

        // 7. Haas Effect (Delay on Right Channel)
        this.nodes.haasSplitter = this.ctx.createChannelSplitter(2);
        this.nodes.haasMerger = this.ctx.createChannelMerger(2);
        this.nodes.haasDelay = this.ctx.createDelay();
        this.nodes.haasDelay.delayTime.value = 0;

        this.nodes.merger.connect(this.nodes.haasSplitter);
        this.nodes.haasSplitter.connect(this.nodes.haasMerger, 0, 0); // L
        this.nodes.haasSplitter.connect(this.nodes.haasDelay, 1); // R
        this.nodes.haasDelay.connect(this.nodes.haasMerger, 0, 1);

        // 8. Crossfeed
        this.nodes.crossSplitter = this.ctx.createChannelSplitter(2);
        this.nodes.crossMerger = this.ctx.createChannelMerger(2);
        
        this.nodes.crossDelayL = this.ctx.createDelay(); this.nodes.crossDelayL.delayTime.value = 0.0003;
        this.nodes.crossFilterL = this.ctx.createBiquadFilter(); this.nodes.crossFilterL.type = 'lowpass'; this.nodes.crossFilterL.frequency.value = 700;
        this.nodes.crossGainL = this.ctx.createGain(); this.nodes.crossGainL.gain.value = 0;
        
        this.nodes.crossDelayR = this.ctx.createDelay(); this.nodes.crossDelayR.delayTime.value = 0.0003;
        this.nodes.crossFilterR = this.ctx.createBiquadFilter(); this.nodes.crossFilterR.type = 'lowpass'; this.nodes.crossFilterR.frequency.value = 700;
        this.nodes.crossGainR = this.ctx.createGain(); this.nodes.crossGainR.gain.value = 0;

        this.nodes.haasMerger.connect(this.nodes.crossSplitter);
        
        this.nodes.crossSplitter.connect(this.nodes.crossMerger, 0, 0);
        this.nodes.crossSplitter.connect(this.nodes.crossMerger, 1, 1);
        
        this.nodes.crossSplitter.connect(this.nodes.crossDelayL, 0);
        this.nodes.crossDelayL.connect(this.nodes.crossFilterL);
        this.nodes.crossFilterL.connect(this.nodes.crossGainL);
        this.nodes.crossGainL.connect(this.nodes.crossMerger, 0, 1);
        
        this.nodes.crossSplitter.connect(this.nodes.crossDelayR, 1);
        this.nodes.crossDelayR.connect(this.nodes.crossFilterR);
        this.nodes.crossFilterR.connect(this.nodes.crossGainR);
        this.nodes.crossGainR.connect(this.nodes.crossMerger, 0, 0);

        // 9. Limiter & Analyser
        this.nodes.limiter = this.ctx.createDynamicsCompressor();
        this.nodes.analyser = this.ctx.createAnalyser();
        this.nodes.analyser.fftSize = 128;

        this.nodes.crossMerger.connect(this.nodes.limiter);
        this.nodes.limiter.connect(this.nodes.analyser);
        this.nodes.analyser.connect(this.ctx.destination);

        this.setLimiter('safe');
        this.setWidener(100);
    }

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

    setBass(val) {
        this.state.bass = val / 100;
        this.nodes.bassGain.gain.setTargetAtTime(this.state.bass, this.ctx.currentTime, 0.1);
    }
    setWidener(val) {
        this.state.widener = val / 100;
        const sideGain = 0.5 * this.state.widener;
        this.nodes.sideToL.gain.setTargetAtTime(sideGain, this.ctx.currentTime, 0.1);
        this.nodes.sideToR.gain.setTargetAtTime(-sideGain, this.ctx.currentTime, 0.1);
    }
    setHaas(ms) {
        this.state.haas = ms;
        this.nodes.haasDelay.delayTime.setTargetAtTime(ms / 1000, this.ctx.currentTime, 0.1);
    }
    setCrossfeed(val) {
        this.state.crossfeed = val / 100;
        const gain = this.state.crossfeed * 0.4;
        this.nodes.crossGainL.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.1);
        this.nodes.crossGainR.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.1);
    }
    setReverb(val) {
        this.state.reverb = val / 100;
        this.nodes.reverbGain.gain.setTargetAtTime(this.state.reverb * 0.8, this.ctx.currentTime, 0.1);
        this.nodes.busMix.gain.setTargetAtTime(1 - (this.state.reverb * 0.3), this.ctx.currentTime, 0.1);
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
            this.nodes.limiter.ratio.value = 1;
        }
    }
}

// ==========================================
// إدارة الواجهة
// ==========================================
const audio = new Audio();
const engine = new AudioEngine();
let songs = [], currentIndex = 0;

const playPauseBtn = document.getElementById('playPauseBtn');
const seekSlider = document.getElementById('seekSlider');
const playlistEl = document.getElementById('playlist');
const canvas = document.getElementById('visualizerCanvas');
const ctx = canvas.getContext('2d');

// 1. توليد أزرار الـ EQ
const eqContainer = document.getElementById('eqSliders');
engine.eqFreqs.forEach((freq, index) => {
    const div = document.createElement('div');
    div.className = 'eq-band';
    const label = freq >= 1000 ? (freq / 1000) + 'k' : freq;
    div.innerHTML = `
        <input type="range" min="-12" max="12" value="0" data-index="${index}">
        <span>${label}</span>
    `;
    eqContainer.appendChild(div);
});

eqContainer.addEventListener('input', (e) => {
    if (e.target.tagName === 'INPUT') {
        const index = e.target.dataset.index;
        if (engine.nodes.eqFilters) {
            engine.nodes.eqFilters[index].gain.setTargetAtTime(parseFloat(e.target.value), engine.ctx.currentTime, 0.05);
        }
    }
});

// 2. التشغيل والتهيئة
playPauseBtn.addEventListener('click', async () => {
    if (!engine.ctx) engine.init(audio);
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

// 3. إضافة الملفات
document.getElementById('fileInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files);
    files.forEach(file => {
        const url = URL.createObjectURL(file);
        songs.push({ name: file.name.replace(/\.[^/.]+$/, ""), src: url });
    });
    renderPlaylist();
});

function renderPlaylist() {
    playlistEl.innerHTML = songs.map((song, i) => 
        `<li class="${i === currentIndex ? 'active' : ''}" onclick="playSong(${i})">${i + 1}. ${song.name}</li>`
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

// 4. الفيجوالايزر
function drawVisualizer() {
    requestAnimationFrame(drawVisualizer);
    if (!engine.nodes.analyser || audio.paused) return;

    const dataArray = new Uint8Array(engine.nodes.analyser.frequencyBinCount);
    engine.nodes.analyser.getByteFrequencyData(dataArray);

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

// 5. التحديثات والتحكم
audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    seekSlider.value = (audio.currentTime / audio.duration) * 100;
    document.getElementById('currentTime').textContent = formatTime(audio.currentTime);
    document.getElementById('duration').textContent = formatTime(audio.duration);
});

seekSlider.addEventListener('input', (e) => {
    if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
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

// 6. ربط التابات والـ Sliders
document.getElementById('toggleAdvancedBtn').addEventListener('click', () => {
    document.getElementById('advancedPanel').classList.toggle('hidden');
});

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        e.target.classList.add('active');
        document.getElementById(e.target.dataset.target).classList.add('active');
    });
});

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

// 7. توفير الطاقة
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (engine.ctx && engine.ctx.state === 'running') engine.ctx.suspend();
    } else {
        if (engine.ctx && engine.ctx.state === 'suspended' && !audio.paused) engine.ctx.resume();
    }
});
