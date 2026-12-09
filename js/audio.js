(function (global) {
  class SoundscapeEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.activeType = null;
      this.nodes = [];
      this.volume = 0.45;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return this.ctx;
    }

    stop() {
      this.nodes.forEach((n) => {
        try {
          if (typeof n.stop === 'function') n.stop();
          n.disconnect();
        } catch (_) {}
      });
      this.nodes = [];
      this.activeType = null;
    }

    setVolume(pct) {
      this.volume = Math.max(0, Math.min(1, pct / 100));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
      }
    }

    createNoiseBuffer(seconds, mode) {
      const sr = this.ctx.sampleRate;
      const len = sr * seconds;
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      let lastOut = 0;

      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        if (mode === 'brown') {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 3.2;
        } else {
          data[i] = white * 0.4;
        }
      }
      return buf;
    }

    toggle(type) {
      if (this.activeType === type) {
        this.stop();
        return null;
      }
      const ctx = this.ensureContext();
      if (!ctx) return null;

      this.stop();
      this.activeType = type;

      if (type === 'rain') {
        const src = ctx.createBufferSource();
        src.buffer = this.createNoiseBuffer(4, 'white');
        src.loop = true;

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 1350;

        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 220;

        src.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(this.masterGain);
        src.start();
        this.nodes.push(src, highpass, lowpass);
      } else if (type === 'brown') {
        const src = ctx.createBufferSource();
        src.buffer = this.createNoiseBuffer(4, 'brown');
        src.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 460;

        src.connect(lp);
        lp.connect(this.masterGain);
        src.start();
        this.nodes.push(src, lp);
      } else if (type === 'white') {
        const src = ctx.createBufferSource();
        src.buffer = this.createNoiseBuffer(4, 'white');
        src.loop = true;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 780;
        bp.Q.value = 0.7;

        src.connect(bp);
        bp.connect(this.masterGain);
        src.start();
        this.nodes.push(src, bp);
      } else if (type === 'binaural') {
        const oscL = ctx.createOscillator();
        const oscR = ctx.createOscillator();
        const panL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        const panR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        const subGain = ctx.createGain();
        subGain.gain.value = 0.18;

        oscL.type = 'sine';
        oscR.type = 'sine';
        oscL.frequency.value = 200;
        oscR.frequency.value = 240; // 40Hz gamma focus beat

        if (panL && panR) {
          panL.pan.value = -0.8;
          panR.pan.value = 0.8;
          oscL.connect(panL).connect(subGain);
          oscR.connect(panR).connect(subGain);
          this.nodes.push(panL, panR);
        } else {
          oscL.connect(subGain);
          oscR.connect(subGain);
        }
        subGain.connect(this.masterGain);
        oscL.start();
        oscR.start();
        this.nodes.push(oscL, oscR, subGain);
      }

      return this.activeType;
    }

    playChime() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.001, now + idx * 0.14);
        g.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.9);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.95);
      });
    }
  }

  global.LockItAudio = new SoundscapeEngine();
})(window);
