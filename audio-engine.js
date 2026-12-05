/* ============================================================
   Silver Player — Audio Engine v2
   سلسلة صوت احترافية كاملة، معالجة DSP دقيقة
   ============================================================ */

class AudioEngine {
    constructor() {
        this.ctx = null;
        this.source = null;
        this.nodes = {};
        this.state = {
            eq: new Array(10).fill(0),
            widener: 100,
            haasL: 0, haasR: 18, haasLPF: 12000,
            crossfeed: 0,
            bass: 0, crossover: 120,
            reverb: 0,
            boost: 1.0,
            balL: 1.0, balR: 1.0,
            norm: true,
            limiter: 'safe',
            speed: 1.0
        };
        this.eqFreqs = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    }

    /** إنشاء الـ context وسلسلة المعالجة كاملة */
    init(audioEl) {
        if (this.ctx) return;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx({ latencyHint: 'playback' });

        this.source = this.ctx.createMediaElementSource(audioEl);
        this._buildChain();
        this._applyAllState();
    }

    resume() {
        if (this.ctx && this.ctx.state === 'suspended') return this.ctx.resume();
        return Promise.resolve();
    }

    suspend() {
        if (this.ctx && this.ctx.state === 'running') return this.ctx.suspend();
        return Promise.resolve();
    }

    _buildChain() {
        const ctx = this.ctx;
        const n = this.nodes;

        // ============ Basic Nodes ============
        n.inputGain = ctx.createGain();
        n.boostGain = ctx.createGain();
        n.eq = this.eqFreqs.map(freq => {
            const f = ctx.createBiquadFilter();
            f.type = 'peaking';
            f.frequency.value = freq;
            f.Q.value = 1.0;
            f.gain.value = 0;
            return f;
        });

        // PsychoBass
        n.bassLowpass = ctx.createBiquadFilter();
        n.bassLowpass.type = 'lowpass';
        n.bassLowpass.frequency.value = this.state.crossover;
        n.bassLowpass.Q.value = 0.9;
        n.bassShaper = ctx.createWaveShaper();
        n.bassShaper.curve = this._makeTanhCurve(5);
        n.bassShaper.oversample = 'none';
        n.bassHP1 = ctx.createBiquadFilter();
        n.bassHP1.type = 'highpass'; n.bassHP1.frequency.value = 110;
        n.bassHP2 = ctx.createBiquadFilter();
        n.bassHP2.type = 'highpass'; n.bassHP2.frequency.value = 180;
        n.bassGain = ctx.createGain();
        n.bassGain.gain.value = 0;

        // Reverb
        n.convolver = ctx.createConvolver();
        n.convolver.buffer = this._makeImpulse(2.4, 3.0);
        n.dryGain = ctx.createGain();
        n.wetGain = ctx.createGain();
        n.wetGain.gain.value = 0;

        // Bus
        n.bus = ctx.createGain();

        // Stereo Widener (Mid/Side)
        n.widSplit = ctx.createChannelSplitter(2);
        n.widMerge = ctx.createChannelMerger(2);
        n.widMidL = ctx.createGain(); n.widMidL.gain.value = 0.5;
        n.widMidR = ctx.createGain(); n.widMidR.gain.value = 0.5;
        n.widMidSum = ctx.createGain();
        n.widSideL = ctx.createGain(); n.widSideL.gain.value = 0.5;
        n.widSideR = ctx.createGain(); n.widSideR.gain.value = -0.5;
        n.widSideSum = ctx.createGain();
        n.widOutL = ctx.createGain();
        n.widOutR = ctx.createGain();
        n.widToSideL = ctx.createGain(); n.widToSideL.gain.value = 1;
        n.widToSideR = ctx.createGain(); n.widToSideR.gain.value = 1;

        // Haas
        n.haasSplit = ctx.createChannelSplitter(2);
        n.haasMerge = ctx.createChannelMerger(2);
        n.haasDryL = ctx.createGain();
        n.haasDryR = ctx.createGain();
        n.haasWetL = ctx.createGain(); n.haasWetL.gain.value = 0;
        n.haasWetR = ctx.createGain(); n.haasWetR.gain.value = 1;
        n.haasDelayL = ctx.createDelay(0.1); n.haasDelayL.delayTime.value = 0;
        n.haasDelayR = ctx.createDelay(0.1); n.haasDelayR.delayTime.value = 0.018;
        n.haasLPF = ctx.createBiquadFilter();
        n.haasLPF.type = 'lowpass';
        n.haasLPF.frequency.value = this.state.haasLPF;
        n.haasLPF.Q.value = 0.7;
        n.haasSumL = ctx.createGain();
        n.haasSumR = ctx.createGain();

        // Crossfeed
        n.cfSplit = ctx.createChannelSplitter(2);
        n.cfMerge = ctx.createChannelMerger(2);
        n.cfGainL = ctx.createGain(); n.cfGainL.gain.value = 0;
        n.cfGainR = ctx.createGain(); n.cfGainR.gain.value = 0;
        n.cfDelayL = ctx.createDelay(0.01); n.cfDelayL.delayTime.value = 0.0003;
        n.cfDelayR = ctx.createDelay(0.01); n.cfDelayR.delayTime.value = 0.0003;
        n.cfLPFL = ctx.createBiquadFilter(); n.cfLPFL.type = 'lowpass'; n.cfLPFL.frequency.value = 700;
        n.cfLPFR = ctx.createBiquadFilter(); n.cfLPFR.type = 'lowpass'; n.cfLPFR.frequency.value = 700;

        // Balance
        n.balSplit = ctx.createChannelSplitter(2);
        n.balMerge = ctx.createChannelMerger(2);
        n.balLfromL = ctx.createGain();
        n.balLfromR = ctx.createGain(); n.balLfromR.gain.value = 0;
        n.balRfromL = ctx.createGain(); n.balRfromL.gain.value = 0;
        n.balRfromR = ctx.createGain();

        // Normalization
        n.normGain = ctx.createGain();
        n.normGain.gain.value = 1;

        // Limiter
        n.limiter = ctx.createDynamicsCompressor();

        // Analyser
        n.analyser = ctx.createAnalyser();
        n.analyser.fftSize = 256;
        n.analyser.smoothingTimeConstant = 0.75;

        this._routeChain();
        this.setLimiter('safe');
    }

    _routeChain() {
        const n = this.nodes;

        // Source → input → boost → EQ chain
        this.source.connect(n.inputGain);
        n.inputGain.connect(n.boostGain);

        let curr = n.boostGain;
        n.eq.forEach(f => { curr.connect(f); curr = f; });
        const eqOut = curr;

        // Bus mixes: dry + bass + reverb
        eqOut.connect(n.dryGain);
        n.dryGain.connect(n.bus);

        eqOut.connect(n.bassLowpass);
        n.bassLowpass.connect(n.bassShaper);
        n.bassShaper.connect(n.bassHP1);
        n.bassShaper.connect(n.bassHP2);
        n.bassHP1.connect(n.bassGain);
        n.bassHP2.connect(n.bassGain);
        n.bassGain.connect(n.bus);

        eqOut.connect(n.convolver);
        n.convolver.connect(n.wetGain);
        n.wetGain.connect(n.bus);

        // Widener
        n.bus.connect(n.widSplit);
        n.widSplit.connect(n.widMidL, 0);
        n.widSplit.connect(n.widMidR, 1);
        n.widMidL.connect(n.widMidSum);
        n.widMidR.connect(n.widMidSum);

        n.widSplit.connect(n.widSideL, 0);
        n.widSplit.connect(n.widSideR, 1);
        n.widSideL.connect(n.widSideSum);
        n.widSideR.connect(n.widSideSum);

        // L = mid + side*w, R = mid - side*w
        n.widMidSum.connect(n.widOutL);
        n.widMidSum.connect(n.widOutR);
        n.widSideSum.connect(n.widToSideL);
        n.widToSideL.connect(n.widOutL);
        n.widSideSum.connect(n.widToSideR);
        n.widToSideR.connect(n.widOutR);

        n.widOutL.connect(n.widMerge, 0, 0);
        n.widOutR.connect(n.widMerge, 0, 1);

        // Haas
        n.widMerge.connect(n.haasSplit);
        // Left path: dry + (delayed → LPF → wet)
        n.haasSplit.connect(n.haasDryL, 0);
        n.haasDryL.connect(n.haasSumL);
        n.haasSplit.connect(n.haasDelayL, 0);
        n.haasDelayL.connect(n.haasLPF);
        // Note: we need per-channel LPF. Use one shared but apply to both delays.
        // For simplicity, one LPF per delay branch:
        n.haasLPF.disconnect && (() => {})();
        // Create dedicated LPF for L
        if (!n.haasLPFL) {
            n.haasLPFL = this.ctx.createBiquadFilter();
            n.haasLPFL.type = 'lowpass';
            n.haasLPFL.frequency.value = this.state.haasLPF;
            n.haasLPFL.Q.value = 0.7;
        }
        if (!n.haasLPFR) {
            n.haasLPFR = this.ctx.createBiquadFilter();
            n.haasLPFR.type = 'lowpass';
            n.haasLPFR.frequency.value = this.state.haasLPF;
            n.haasLPFR.Q.value = 0.7;
        }
        // Re-wire L delay → LPF → wet
        n.haasDelayL.connect(n.haasLPFL);
        n.haasLPFL.connect(n.haasWetL);
        n.haasWetL.connect(n.haasSumL);
        n.haasSumL.connect(n.haasMerge, 0, 0);

        // Right path
        n.haasSplit.connect(n.haasDryR, 1);
        n.haasDryR.connect(n.haasSumR);
        n.haasSplit.connect(n.haasDelayR, 1);
        n.haasDelayR.connect(n.haasLPFR);
        n.haasLPFR.connect(n.haasWetR);
        n.haasWetR.connect(n.haasSumR);
        n.haasSumR.connect(n.haasMerge, 0, 1);

        // Crossfeed
        n.haasMerge.connect(n.cfSplit);
        n.cfSplit.connect(n.cfMerge, 0, 0);
        n.cfSplit.connect(n.cfMerge, 1, 1);
        n.cfSplit.connect(n.cfDelayL, 0);
        n.cfDelayL.connect(n.cfLPFL);
        n.cfLPFL.connect(n.cfGainL);
        n.cfGainL.connect(n.cfMerge, 0, 1);
        n.cfSplit.connect(n.cfDelayR, 1);
        n.cfDelayR.connect(n.cfLPFR);
        n.cfLPFR.connect(n.cfGainR);
        n.cfGainR.connect(n.cfMerge, 0, 0);

        // Balance
        n.cfMerge.connect(n.balSplit);
        n.balSplit.connect(n.balLfromL, 0);
        n.balSplit.connect(n.balLfromR, 1);
        n.balSplit.connect(n.balRfromL, 0);
        n.balSplit.connect(n.balRfromR, 1);
        n.balLfromL.connect(n.balMerge, 0, 0);
        n.balLfromR.connect(n.balMerge, 0, 0);
        n.balRfromL.connect(n.balMerge, 0, 1);
        n.balRfromR.connect(n.balMerge, 0, 1);

        // Norm → Limiter → Analyser → Destination
        n.balMerge.connect(n.normGain);
        n.normGain.connect(n.limiter);
        n.limiter.connect(n.analyser);
        n.analyser.connect(this.ctx.destination);
    }

    _makeTanhCurve(amount) {
        const n = 4096;
        const curve = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const x = (i / (n - 1)) * 2 - 1;
            curve[i] = Math.tanh(x * amount);
        }
        return curve;
    }

    _makeImpulse(duration, decay) {
        const rate = this.ctx.sampleRate;
        const len = Math.floor(rate * duration);
        const buf = this.ctx.createBuffer(2, len, rate);
        for (let c = 0; c < 2; c++) {
            const d = buf.getChannelData(c);
            for (let i = 0; i < len; i++) {
                const t = i / rate;
                const env = Math.exp(-t * decay);
                d[i] = (Math.random() * 2 - 1) * env;
            }
        }
        return buf;
    }

    _applyAllState() {
        this.setEQ(this.state.eq);
        this.setWidener(this.state.widener);
        this.setHaas(this.state.haasL, this.state.haasR, this.state.haasLPF);
        this.setCrossfeed(this.state.crossfeed);
        this.setBass(this.state.bass);
        this.setCrossover(this.state.crossover);
        this.setReverb(this.state.reverb);
        this.setBoost(this.state.boost);
        this.setBalance(this.state.balL * 100, this.state.balR * 100);
        this.setNormalization(this.state.norm);
        this.setLimiter(this.state.limiter);
        this.setSpeed(this.state.speed);
    }

    // ========== Setters ==========
    setEQ(values) {
        if (!this.nodes.eq) return;
        const now = this.ctx.currentTime;
        values.forEach((v, i) => {
            this.state.eq[i] = v;
            this.nodes.eq[i].gain.setTargetAtTime(v, now, 0.05);
        });
    }

    setWidener(percent) {
        this.state.widener = percent;
        const w = percent / 100;
        const now = this.ctx.currentTime;
        this.nodes.widToSideL.gain.setTargetAtTime(w, now, 0.05);
        this.nodes.widToSideR.gain.setTargetAtTime(w, now, 0.05);
    }

    setHaas(lMs, rMs, lpf) {
        this.state.haasL = lMs;
        this.state.haasR = rMs;
        this.state.haasLPF = lpf;
        const now = this.ctx.currentTime;
        this.nodes.haasDelayL.delayTime.setTargetAtTime(lMs / 1000, now, 0.05);
        this.nodes.haasDelayR.delayTime.setTargetAtTime(rMs / 1000, now, 0.05);
        if (this.nodes.haasLPFL) this.nodes.haasLPFL.frequency.setTargetAtTime(lpf, now, 0.05);
        if (this.nodes.haasLPFR) this.nodes.haasLPFR.frequency.setTargetAtTime(lpf, now, 0.05);
    }

    setCrossfeed(percent) {
        this.state.crossfeed = percent;
        const g = (percent / 100) * 0.4;
        const now = this.ctx.currentTime;
        this.nodes.cfGainL.gain.setTargetAtTime(g, now, 0.05);
        this.nodes.cfGainR.gain.setTargetAtTime(g, now, 0.05);
    }

    setBass(percent) {
        this.state.bass = percent;
        const g = (percent / 100) * 0.9;
        this.nodes.bassGain.gain.setTargetAtTime(g, this.ctx.currentTime, 0.05);
    }

    setCrossover(hz) {
        this.state.crossover = hz;
        this.nodes.bassLowpass.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.05);
    }

    setReverb(percent) {
        this.state.reverb = percent;
        const wet = percent / 100;
        const now = this.ctx.currentTime;
        this.nodes.wetGain.gain.setTargetAtTime(wet * 0.8, now, 0.05);
        this.nodes.dryGain.gain.setTargetAtTime(1 - wet * 0.4, now, 0.05);
    }

    setBoost(multiplier) {
        this.state.boost = multiplier;
        this.nodes.boostGain.gain.setTargetAtTime(multiplier, this.ctx.currentTime, 0.05);
    }

    setBalance(leftP, rightP) {
        this.state.balL = leftP / 100;
        this.state.balR = rightP / 100;
        const now = this.ctx.currentTime;
        this.nodes.balLfromL.gain.setTargetAtTime(this.state.balL, now, 0.05);
        this.nodes.balRfromR.gain.setTargetAtTime(this.state.balR, now, 0.05);
    }

    setNormalization(enabled) {
        this.state.norm = enabled;
        this.nodes.normGain.gain.setTargetAtTime(enabled ? 1.2 : 1.0, this.ctx.currentTime, 0.05);
    }

    setLimiter(mode) {
        this.state.limiter = mode;
        const l = this.nodes.limiter;
        if (mode === 'safe') {
            l.threshold.value = -1; l.knee.value = 0; l.ratio.value = 20;
            l.attack.value = 0.001; l.release.value = 0.1;
        } else if (mode === 'medium') {
            l.threshold.value = 0; l.knee.value = 3; l.ratio.value = 8;
            l.attack.value = 0.003; l.release.value = 0.15;
        } else {
            l.threshold.value = 0; l.knee.value = 0; l.ratio.value = 1;
            l.attack.value = 0.003; l.release.value = 0.1;
        }
    }

    setSpeed(percent) {
        this.state.speed = percent / 100;
        if (this.source && this.source.mediaElement) {
            this.source.mediaElement.playbackRate = this.state.speed;
        }
    }

    getAnalyser() {
        return this.nodes.analyser;
    }
}
