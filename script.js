class AudioEngine {
    constructor() {
        this.ctx = null;
        this.source = null;
        this.nodes = {};
        this.eqFreqs = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
        this.presets = {
            flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            bass: [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
            vocal: [-2, -1, 0, 1, 2, 3, 2, 1, 0, -1],
            rock: [4, 3, 2, 0, -1, 0, 2, 3, 4, 4],
            electronic: [5, 4, 3, 1, 0, -1, 0, 2, 3, 4]
        };
        this.initChain();
    }

    initChain() {
        if (this.ctx) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        
        // --- Nodes ---
        this.nodes.mainGain = this.ctx.createGain();
        this.nodes.eqFilters = this.eqFreqs.map(freq => {
            const f = this.ctx.createBiquadFilter();
            f.type = 'peaking'; f.frequency.value = freq; f.Q.value = 1; f.gain.value = 0;
            return f;
        });
        
        // Bass
        this.nodes.bassFilter = this.ctx.createBiquadFilter(); this.nodes.bassFilter.type = 'lowpass'; this.nodes.bassFilter.frequency.value = 120;
        this.nodes.bassShaper = this.ctx.createWaveShaper(); this.nodes.bassShaper.curve = this.makeDistortionCurve(5);
        this.nodes.bassGain = this.ctx.createGain(); this.nodes.bassGain.gain.value = 0;

        // Reverb
        this.nodes.reverb = this.ctx.createConvolver(); this.nodes.reverb.buffer = this.createImpulseResponse(2, 2.5);
        this.nodes.reverbGain = this.ctx.createGain(); this.nodes.reverbGain.gain.value = 0;

        // Bus
        this.nodes.busMix = this.ctx.createGain();

        // Spatial (Widener)
        this.nodes.splitter = this.ctx.createChannelSplitter(2);
        this.nodes.merger = this.ctx.createChannelMerger(2);
        this.nodes.midL = this.ctx.createGain(); this.nodes.midR = this.ctx.createGain();
        this.nodes.sideL = this.ctx.createGain(); this.nodes.sideR = this.ctx.createGain();
        this.nodes.midSum = this.ctx.createGain(); this.nodes.sideSum = this.ctx.createGain();
        this.nodes.midToL = this.ctx.createGain(); this.nodes.midToR = this.ctx.createGain();
        this.nodes.sideToL = this.ctx.createGain(); this.nodes.sideToR = this.ctx.createGain();
        this.nodes.outL = this.ctx.createGain(); this.nodes.outR = this.ctx.createGain();

        // Haas
        this.nodes.haasSplitter = this.ctx.createChannelSplitter(2);
        this.nodes.haasMerger = this.ctx.createChannelMerger(2);
        this.nodes.haasDelayL = this.ctx.createDelay(); this.nodes.haasDelayR = this.ctx.createDelay();
        this.nodes.haasLPF = this.ctx.createBiquadFilter(); this.nodes.haasLPF.type = 'lowpass'; this.nodes.haasLPF.frequency.value = 20000;
        this.nodes.haasSumL = this.ctx.createGain(); this.nodes.haasSumR = this.ctx.createGain();

        // Crossfeed
        this.nodes.crossSplitter = this.ctx.createChannelSplitter(2);
        this.nodes.crossMerger = this.ctx.createChannelMerger(2);
        this.nodes.crossDelayL = this.ctx.createDelay(); this.nodes.crossDelayL.delayTime.value = 0.0003;
        this.nodes.crossFilterL = this.ctx.createBiquadFilter(); this.nodes.crossFilterL.type = 'lowpass'; this.nodes.crossFilterL.frequency.value = 700;
        this.nodes.crossGainL = this.ctx.createGain(); this.nodes.crossGainL.gain.value = 0;
        this.nodes.crossDelayR = this.ctx.createDelay(); this.nodes.crossDelayR.delayTime.value = 0.0003;
        this.nodes.crossFilterR = this.ctx.createBiquadFilter(); this.nodes.crossFilterR.type = 'lowpass'; this.nodes.crossFilterR.frequency.value = 700;
        this.nodes.crossGainR = this.ctx.createGain(); this.nodes.crossGainR.gain.value = 0;

        // Balance
        this.nodes.balSplitter = this.ctx.createChannelSplitter(2);
        this.nodes.balMerger = this.ctx.createChannelMerger(2);
        this.nodes.balL_fromL = this.ctx.createGain();
        this.nodes.balL_fromR = this.ctx.createGain();
        this.nodes.balR_fromL = this.ctx.createGain();
        this.nodes.balR_fromR = this.ctx.createGain();

        // Normalization
        this.nodes.normGain = this.ctx.createGain();

        // Limiter & Analyser
        this.nodes.limiter = this.ctx.createDynamicsCompressor();
        this.nodes.analyser = this.ctx.createAnalyser(); this.nodes.analyser.fftSize = 128;

        this.routeNodes();
        this.setLimiter('safe');
    }

    routeNodes() {
        // 1. Main -> EQ
        let curr = this.nodes.mainGain;
        this.nodes.eqFilters.forEach(f => { curr.connect(f); curr = f; });
        
        // 2. EQ -> (Dry + Bass + Reverb) -> Bus
        curr.connect(this.nodes.busMix);
        curr.connect(this.nodes.bassFilter);
        curr.connect(this.nodes.reverb);

        this.nodes.bassFilter.connect(this.nodes.bassShaper);
        this.nodes.bassShaper.connect(this.nodes.bassGain);
        this.nodes.bassGain.connect(this.nodes.busMix);

        this.nodes.reverb.connect(this.nodes.reverbGain);
        this.nodes.reverbGain.connect(this.nodes.busMix);

        // 3. Bus -> Widener (Mid/Side)
        this.nodes.busMix.connect(this.nodes.splitter);
        this.nodes.splitter.connect(this.nodes.midL, 0);
        this.nodes.splitter.connect(this.nodes.sideL, 0);
        this.nodes.splitter.connect(this.nodes.midR, 1);
        this.nodes.splitter.connect(this.nodes.sideR, 1);
        
        this.nodes.midL.connect(this.nodes.midSum);
        this.nodes.midR.connect(this.nodes.midSum);
        this.nodes.sideL.connect(this.nodes.sideSum);
        this.nodes.sideR.connect(this.nodes.sideSum);

        this.nodes.midSum.connect(this.nodes.midToL);
        this.nodes.midSum.connect(this.nodes.midToR);
        this.nodes.sideSum.connect(this.nodes.sideToL);
        this.nodes.sideSum.connect(this.nodes.sideToR);

        this.nodes.midToL.connect(this.nodes.outL);
        this.nodes.sideToL.connect(this.nodes.outL);
        this.nodes.midToR.connect(this.nodes.outR);
        this.nodes.sideToR.connect(this.nodes.outR);

        this.nodes.outL.connect(this.nodes.merger, 0, 0);
        this.nodes.outR.connect(this.nodes.merger, 0, 1);

        // 4. Widener -> Haas
        this.nodes.merger.connect(this.nodes.haasSplitter);
        
        // Left Channel (Dry)
        this.nodes.haasSplitter.connect(this.nodes.haasSumL, 0);
        // Right Channel (Dry + Delayed)
        this.nodes.haasSplitter.connect(this.nodes.haasSumR, 1);
        this.nodes.haasSplitter.connect(this.nodes.haasDelayR, 1);
        this.nodes.haasDelayR.connect(this.nodes.haasLPF);
        this.nodes.haasLPF.connect(this.nodes.haasSumR);

        this.nodes.haasSumL.connect(this.nodes.haasMerger, 0, 0);
        this.nodes.haasSumR.connect(this.nodes.haasMerger, 0, 1);

        // 5. Haas -> Crossfeed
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

        // 6. Crossfeed -> Balance
        this.nodes.crossMerger.connect(this.nodes.balSplitter);
        this.nodes.balSplitter.connect(this.nodes.balL_fromL, 0);
        this.nodes.balSplitter.connect(this.nodes.balR_fromL, 0);
        this.nodes.balSplitter.connect(this.nodes.balL_fromR, 1);
        this.nodes.balSplitter.connect(this.nodes.balR_fromR, 1);

        this.nodes.balL_fromL.connect(this.nodes.balMerger, 0, 0);
        this.nodes.balL_fromR.connect(this.nodes.balMerger, 0, 0);
        this.nodes.balR_fromL.connect(this.nodes.balMerger, 0, 1);
        this.nodes.balR_fromR.connect(this.nodes.balMerger, 0, 1);

        // 7. Balance -> Norm -> Limiter -> Output
        this.nodes.balMerger.connect(this.nodes.normGain);
        this.nodes.normGain.connect(this.nodes.limiter);
        this.nodes.limiter.connect(this.nodes.analyser);
        this.nodes.analyser.connect(this.ctx.destination);
    }

    // --- Helper Functions ---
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

    // --- Setters ---
    connectAudio(audioEl) {
        this.source = this.ctx.createMediaElementSource(audioEl);
        this.source.connect(this.nodes.mainGain);
    }
    
    setEQ(index, val) { this.nodes.eqFilters[index].gain.setTargetAtTime(val, this.ctx.currentTime, 0.05); }
    setBass(val) { this.nodes.bassGain.gain.setTargetAtTime(val / 100, this.ctx.currentTime, 0.1); }
    setCrossover(val) { this.nodes.bassFilter.frequency.setTargetAtTime(val, this.ctx.currentTime, 0.1); }
    setWidener(val) {
        const sideGain = 0.5 * (val / 100);
        this.nodes.sideToL.gain.setTargetAtTime(sideGain, this.ctx.currentTime, 0.1);
        this.nodes.sideToR.gain.setTargetAtTime(-sideGain, this.ctx.currentTime, 0.1);
    }
    setHaas(leftMs, rightMs, lpf) {
        this.nodes.haasDelayR.delayTime.setTargetAtTime(rightMs / 1000, this.ctx.currentTime, 0.1);
        this.nodes.haasLPF.frequency.setTargetAtTime(lpf, this.ctx.currentTime, 0.1);
    }
    setCrossfeed(val) {
        const g = (val / 100) * 0.4;
        this.nodes.crossGainL.gain.setTargetAtTime(g, this.ctx.currentTime, 0.1);
        this.nodes.crossGainR.gain.setTargetAtTime(g, this.ctx.currentTime, 0.1);
    }
    setReverb(val) { this.nodes.reverbGain.gain.setTargetAtTime((val / 100) * 0.8, this.ctx.currentTime, 0.1); }
    
    setBalance(left, right) {
        this.nodes.balL_fromL.gain.setTargetAtTime(left/100, this.ctx.currentTime, 0.05);
        this.nodes.balR_fromR.gain.setTargetAtTime(right/100, this.ctx.currentTime, 0.05);
        this.nodes.balL_fromR.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
        this.nodes.balR_fromL.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
    
    setNorm(enabled) {
        this.nodes.normGain.gain.setTargetAtTime(enabled ? 1.2 : 1.0, this.ctx.currentTime, 0.1);
    }

    setLimiter(mode) {
        if (mode === 'safe') { this.nodes.limiter.threshold.value = -1; this.nodes.limiter.ratio.value = 20; }
        else if (mode === 'medium') { this.nodes.limiter.threshold.value = 0; this.nodes.limiter.ratio.value = 8; }
        else if (mode === 'raw') { this.nodes.limiter.threshold.value = 0; this.nodes.limiter.ratio.value = 1; }
    }
}

// ==========================================
// UI Controller
// ==========================================
const audio = new Audio();
const engine = new AudioEngine();
let songs = [], currentIndex = 0;

// DOM Elements
const playPauseBtn = document.getElementById('playPauseBtn');
const drawer = document.getElementById('settingsDrawer');
const overlay = document.getElementById('drawerOverlay');
const eqContainer = document.getElementById('eqSliders');

// 1. Drawer Logic
document.getElementById('openSettingsBtn').addEventListener('click', () => {
    drawer.classList.add('active'); overlay.classList.add('active');
});
const closeDrawer = () => { drawer.classList.remove('active'); overlay.classList.remove('active'); };
document.getElementById('closeSettingsBtn').addEventListener('click', closeDrawer);
overlay.addEventListener('click', closeDrawer);

// 2. EQ Generation & Presets
engine.eqFreqs.forEach((freq, i) => {
    const div = document.createElement('div');
    div.className = 'eq-band';
    const label = freq >= 1000 ? (freq / 1000) + 'k' : freq;
    div.innerHTML = `<input type="range" min="-12" max="12" value="0" data-index="${i}"><span>${label}</span>`;
    eqContainer.appendChild(div);
});

eqContainer.addEventListener('input', (e) => {
    if (e.target.tagName === 'INPUT') engine.setEQ(e.target.dataset.index, parseFloat(e.target.value));
});

document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        const preset = engine.presets[e.target.dataset.preset];
        const inputs = eqContainer.querySelectorAll('input');
        inputs.forEach((input, i) => {
            input.value = preset[i];
            engine.setEQ(i, preset[i]);
        });
    });
});

// 3. Audio Controls Binding
const bindSlider = (id, valId, suffix, callback) => {
    const slider = document.getElementById(id);
    const label = document.getElementById(valId);
    slider.addEventListener('input', (e) => {
        label.textContent = e.target.value + suffix;
        callback(e.target.value);
    });
};

bindSlider('widener', 'widenerVal', '%', v => engine.setWidener(v));
bindSlider('crossfeed', 'crossfeedVal', '%', v => engine.setCrossfeed(v));
bindSlider('psychoBass', 'bassVal', '%', v => engine.setBass(v));
bindSlider('crossover', 'crossVal', 'Hz', v => engine.setCrossover(v));
bindSlider('reverb', 'reverbVal', '%', v => engine.setReverb(v));

// Haas (Custom Logic)
const updateHaas = () => {
    const l = document.getElementById('haasL').value;
    const r = document.getElementById('haasR').value;
    const lpf = document.getElementById('haasLPF').value;
    document.getElementById('haasLVal').textContent = l + 'ms';
    document.getElementById('haasRVal').textContent = r + 'ms';
    document.getElementById('haasLPFVal').textContent = lpf + 'Hz';
    engine.setHaas(l, r, lpf);
};
['haasL', 'haasR', 'haasLPF'].forEach(id => document.getElementById(id).addEventListener('input', updateHaas));

// Balance
const updateBalance = () => {
    const l = document.getElementById('balL').value;
    const r = document.getElementById('balR').value;
    document.getElementById('balLVal').textContent = l + '%';
    document.getElementById('balRVal').textContent = r + '%';
    engine.setBalance(l, r);
};
['balL', 'balR'].forEach(id => document.getElementById(id).addEventListener('input', updateBalance));

// Misc
document.getElementById('limiterMode').addEventListener('change', e => engine.setLimiter(e.target.value));
document.getElementById('normToggle').addEventListener('change', e => engine.setNorm(e.target.checked));
document.getElementById('speed').addEventListener('input', e => {
    document.getElementById('speedVal').textContent = (e.target.value / 100).toFixed(1) + 'x';
    audio.playbackRate = e.target.value / 100;
});

// 4. Playback Logic
playPauseBtn.addEventListener('click', async () => {
    if (!engine.source) engine.connectAudio(audio);
    if (engine.ctx.state === 'suspended') await engine.ctx.resume();
    
    if (audio.paused) {
        if (!audio.src && songs.length > 0) loadSong(0);
        audio.play();
        playPauseBtn.textContent = 'إيقاف';
    } else {
        audio.pause();
        playPauseBtn.textContent = 'تشغيل';
    }
});

document.getElementById('fileInput').addEventListener('change', (e) => {
    Array.from(e.target.files).forEach(file => {
        songs.push({ name: file.name.replace(/\.[^/.]+$/, ""), src: URL.createObjectURL(file) });
    });
    renderPlaylist();
});

function renderPlaylist() {
    document.getElementById('playlist').innerHTML = songs.map((s, i) => 
        `<li class="${i === currentIndex ? 'active' : ''}" onclick="playSong(${i})">${i + 1}. ${s.name}</li>`
    ).join('');
}

window.playSong = (index) => {
    currentIndex = index;
    audio.src = songs[index].src;
    document.getElementById('songTitle').textContent = songs[index].name;
    audio.play();
    playPauseBtn.textContent = 'إيقاف';
    if (!engine.source) engine.connectAudio(audio);
    renderPlaylist();
};

document.getElementById('nextBtn').addEventListener('click', () => {
    if (songs.length > 0) playSong((currentIndex + 1) % songs.length);
});
document.getElementById('prevBtn').addEventListener('click', () => {
    if (songs.length > 0) playSong((currentIndex - 1 + songs.length) % songs.length);
});

// 5. UI Updates (Visualizer & Progress)
const canvas = document.getElementById('visualizerCanvas');
const ctx = canvas.getContext('2d');
function draw() {
    requestAnimationFrame(draw);
    if (!engine.nodes.analyser || audio.paused) return;
    const data = new Uint8Array(engine.nodes.analyser.frequencyBinCount);
    engine.nodes.analyser.getByteFrequencyData(data);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let x = 0;
    const barWidth = (canvas.width / data.length) * 2.5;
    for (let i = 0; i < data.length; i++) {
        ctx.fillStyle = '#E8E8F2';
        ctx.fillRect(x, canvas.height - (data[i] / 2), barWidth, data[i] / 2);
        x += barWidth + 1;
    }
}
draw();

audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    document.getElementById('seekSlider').value = (audio.currentTime / audio.duration) * 100;
    document.getElementById('currentTime').textContent = formatTime(audio.currentTime);
    document.getElementById('duration').textContent = formatTime(audio.duration);
});
document.getElementById('seekSlider').addEventListener('input', (e) => {
    if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
});
audio.addEventListener('ended', () => {
    if (songs.length > 0) playSong((currentIndex + 1) % songs.length);
});

function formatTime(sec) {
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// 6. Power Save
document.addEventListener('visibilitychange', () => {
    if (document.hidden && engine.ctx && engine.ctx.state === 'running') engine.ctx.suspend();
    else if (!document.hidden && engine.ctx && engine.ctx.state === 'suspended' && !audio.paused) engine.ctx.resume();
});
