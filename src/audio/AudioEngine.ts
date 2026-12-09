import type { AudioSourceMode, AudioSpectralData, TrackPreset } from '../types/visualizer';

export const TRACK_PRESETS: TrackPreset[] = [
  {
    id: 'nordic-horizon',
    title: 'Fjord Resonance',
    composer: 'Generative Synth · 86 BPM',
    bpm: 86,
    durationSeconds: 240,
    moodDescription: 'Warm analog fifth pads, sub-bass swells, and crystalline fjord chimes',
    rootMidi: 45, // A2
    scaleIntervals: [0, 2, 3, 7, 10, 12, 14, 15, 19],
  },
  {
    id: 'subterranean-drift',
    title: 'Subterranean Drift',
    composer: 'Generative Synth · 108 BPM',
    bpm: 108,
    durationSeconds: 240,
    moodDescription: 'Resonant cavern pulse, echoing plucked harmonics, and deep filtered bass',
    rootMidi: 40, // E2
    scaleIntervals: [0, 3, 5, 7, 10, 12, 15, 17, 19],
  },
  {
    id: 'solar-monolith',
    title: 'Solar Monolith',
    composer: 'Generative Synth · 124 BPM',
    bpm: 124,
    durationSeconds: 240,
    moodDescription: 'Kinetic rhythmic bassline, wide horizon chord stabs, and crisp shimmer',
    rootMidi: 38, // D2
    scaleIntervals: [0, 2, 5, 7, 9, 12, 14, 17, 21],
  },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private freqBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(512));
  private timeBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(512));
  private spectrumBins = new Float32Array(64);
  private waveform = new Float32Array(64);

  private mode: AudioSourceMode = 'synth';
  private isPlaying = false;
  private volume = 0.8;

  // Synth sequencer state
  private currentPreset: TrackPreset = TRACK_PRESETS[0];
  private stepTimer: number | null = null;
  private stepIndex = 0;
  private synthElapsed = 0;
  private lastTickTime = 0;
  private synthDelay: DelayNode | null = null;
  private synthDelayFeedback: GainNode | null = null;
  private padOscs: OscillatorNode[] = [];
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // File audio state
  private audioEl: HTMLAudioElement | null = null;
  private mediaElSource: MediaElementAudioSourceNode | null = null;
  private fileObjectUrl: string | null = null;
  private fileTitle = '';

  // Microphone state
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  // Beat / onset tracking
  private energyHistory: number[] = [];
  private beatImpulse = 0;
  private smoothedBass = 0;
  private smoothedLowMid = 0;
  private smoothedHighMid = 0;
  private smoothedTreble = 0;
  private smoothedSubBass = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.8;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.analyser.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.freqBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.timeBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      // Create reusable stereo-ish feedback delay for synth tracks
      this.synthDelay = this.ctx.createDelay(1.0);
      this.synthDelay.delayTime.value = 0.375;
      this.synthDelayFeedback = this.ctx.createGain();
      this.synthDelayFeedback.gain.value = 0.34;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 2600;

      this.synthDelay.connect(delayFilter);
      delayFilter.connect(this.synthDelayFeedback);
      this.synthDelayFeedback.connect(this.synthDelay);
      delayFilter.connect(this.analyser);

      // Pre-build 1.5s white noise buffer for hats/air
      const sampleRate = this.ctx.sampleRate;
      const buffer = this.ctx.createBuffer(1, Math.floor(sampleRate * 1.5), sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public getMode(): AudioSourceMode {
    return this.mode;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getCurrentPreset(): TrackPreset {
    return this.currentPreset;
  }

  public getFileTitle(): string {
    return this.fileTitle;
  }

  public getPlaybackTime(): { current: number; duration: number } {
    if (this.mode === 'file' && this.audioEl) {
      return {
        current: this.audioEl.currentTime || 0,
        duration: Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0,
      };
    }
    if (this.mode === 'microphone') {
      return { current: 0, duration: 0 };
    }
    return {
      current: this.synthElapsed % this.currentPreset.durationSeconds,
      duration: this.currentPreset.durationSeconds,
    };
  }

  public seek(seconds: number) {
    if (this.mode === 'file' && this.audioEl && Number.isFinite(this.audioEl.duration)) {
      this.audioEl.currentTime = Math.max(0, Math.min(this.audioEl.duration, seconds));
    } else if (this.mode === 'synth') {
      this.synthElapsed = Math.max(0, seconds);
    }
  }

  public async selectPreset(preset: TrackPreset, autoplay = true) {
    this.stopAllSources();
    this.mode = 'synth';
    this.currentPreset = preset;
    this.stepIndex = 0;
    this.synthElapsed = 0;
    if (autoplay) {
      await this.play();
    }
  }

  public async loadAudioFile(file: File): Promise<string> {
    const ctx = this.ensureContext();
    this.stopAllSources();
    this.mode = 'file';
    this.fileTitle = file.name.replace(/\.[^/.]+$/, '');

    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
    }
    this.fileObjectUrl = URL.createObjectURL(file);

    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.crossOrigin = 'anonymous';
      this.audioEl.loop = true;
      this.mediaElSource = ctx.createMediaElementSource(this.audioEl);
    }

    // Reconnect mediaElSource -> analyser
    this.mediaElSource?.disconnect();
    this.mediaElSource?.connect(this.analyser!);
    // Ensure masterGain is connected for file mode
    this.compressor?.disconnect();
    this.compressor?.connect(this.masterGain!);

    this.audioEl.src = this.fileObjectUrl;
    await this.audioEl.play();
    this.isPlaying = true;
    return this.fileTitle;
  }

  public async startMicrophone(): Promise<void> {
    const ctx = this.ensureContext();
    this.stopAllSources();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    this.micStream = stream;
    this.micSource = ctx.createMediaStreamSource(stream);
    // Disconnect output to speakers in mic mode to prevent feedback
    this.compressor?.disconnect();
    this.micSource.connect(this.analyser!);

    this.mode = 'microphone';
    this.isPlaying = true;
  }

  public async play(): Promise<void> {
    const ctx = this.ensureContext();
    if (this.mode === 'file' && this.audioEl) {
      this.compressor?.disconnect();
      this.compressor?.connect(this.masterGain!);
      await this.audioEl.play();
      this.isPlaying = true;
      return;
    }

    if (this.mode === 'microphone') {
      if (!this.micStream) {
        await this.startMicrophone();
      }
      this.isPlaying = true;
      return;
    }

    // Synth mode
    this.compressor?.disconnect();
    this.compressor?.connect(this.masterGain!);
    this.startSynthLoop(ctx);
    this.isPlaying = true;
  }

  public pause(): void {
    this.isPlaying = false;
    if (this.mode === 'file' && this.audioEl) {
      this.audioEl.pause();
    } else if (this.mode === 'synth') {
      this.stopSynthLoop();
    } else if (this.mode === 'microphone') {
      this.stopMicrophone();
    }
  }

  public async togglePlay(): Promise<boolean> {
    if (this.isPlaying) {
      this.pause();
      return false;
    } else {
      await this.play();
      return true;
    }
  }

  private stopAllSources() {
    this.isPlaying = false;
    this.stopSynthLoop();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    this.stopMicrophone();
  }

  private stopMicrophone() {
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  private startSynthLoop(ctx: AudioContext) {
    this.stopSynthLoop();
    this.lastTickTime = performance.now();

    // Start warm continuous harmonic pad
    this.padGain = ctx.createGain();
    this.padGain.gain.setValueAtTime(0.001, ctx.currentTime);
    this.padGain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 1.4);

    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 680;
    this.padFilter.Q.value = 1.8;

    const root = this.currentPreset.rootMidi + 12;
    const padRatios = [0, 7, 12, 15];
    this.padOscs = padRatios.map((interval, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.value = midiToFreq(root + interval);
      osc.detune.value = (idx - 1.5) * 6.5;
      osc.connect(this.padFilter!);
      osc.start();
      return osc;
    });

    this.padFilter.connect(this.padGain);
    this.padGain.connect(this.analyser!);

    // 16th note scheduler
    const stepMs = (60 / this.currentPreset.bpm / 4) * 1000;
    this.triggerSynthStep(ctx);
    this.stepTimer = window.setInterval(() => {
      if (!this.isPlaying || this.mode !== 'synth') return;
      const nowMs = performance.now();
      this.synthElapsed += (nowMs - this.lastTickTime) / 1000;
      this.lastTickTime = nowMs;
      this.triggerSynthStep(ctx);
    }, stepMs);
  }

  private stopSynthLoop() {
    if (this.stepTimer !== null) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    if (this.padGain && this.ctx) {
      const g = this.padGain;
      const oscs = this.padOscs;
      try {
        g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      } catch {
        // ignore audio teardown errors
      }
      setTimeout(() => {
        oscs.forEach((o) => {
          try {
            o.stop();
            o.disconnect();
          } catch {
            // ignore
          }
        });
        try {
          g.disconnect();
        } catch {
          // ignore
        }
      }, 220);
      this.padOscs = [];
      this.padGain = null;
    }
  }

  private triggerSynthStep(ctx: AudioContext) {
    const step = this.stepIndex % 32;
    const bar = Math.floor(this.stepIndex / 32) % 4;
    const now = ctx.currentTime;
    const preset = this.currentPreset;
    const chordProgression = [0, 5, 3, 7];
    const chordShift = chordProgression[bar];

    // Shift pad harmonic center subtly every 2 bars
    if (step === 0 && this.padOscs.length === 4) {
      const root = preset.rootMidi + 12 + chordShift;
      const intervals = [0, 7, 12, 15];
      this.padOscs.forEach((osc, i) => {
        osc.frequency.setTargetAtTime(midiToFreq(root + intervals[i]), now, 0.45);
      });
    }

    // Swell pad filter gently
    if (this.padFilter) {
      const cutoff = 420 + Math.sin(this.stepIndex * 0.18) * 280 + (step % 8 === 0 ? 220 : 0);
      this.padFilter.frequency.setTargetAtTime(cutoff, now, 0.12);
    }

    // Kick drum pattern
    const kickSteps =
      preset.id === 'solar-monolith'
        ? [0, 4, 8, 12, 16, 20, 24, 28]
        : preset.id === 'subterranean-drift'
          ? [0, 6, 8, 16, 22, 24, 30]
          : [0, 8, 16, 22, 24];

    if (kickSteps.includes(step)) {
      this.playKick(ctx, now, preset.id === 'nordic-horizon' ? 0.55 : 0.72);
    }

    // Sub / rhythmic bassline
    if (step % 2 === 0) {
      const bassStep = (step / 2) % 8;
      const bassPattern = preset.id === 'solar-monolith' ? [0, 0, 12, 0, 7, 0, 10, 7] : [0, 0, 0, 7, 0, 0, 5, 7];
      const bassNote = preset.rootMidi + chordShift + bassPattern[bassStep];
      const accent = step % 4 === 0 ? 0.24 : 0.14;
      this.playBass(ctx, now, midiToFreq(bassNote), accent);
    }

    // Crystalline arpeggio / bell melody
    const arpSteps = preset.id === 'nordic-horizon' ? [0, 3, 6, 10, 14, 16, 19, 24, 27] : [0, 2, 4, 7, 9, 12, 16, 18, 21, 24, 28];
    if (arpSteps.includes(step)) {
      const intervalIdx = (this.stepIndex + bar * 2) % preset.scaleIntervals.length;
      const midi = preset.rootMidi + 24 + chordShift + preset.scaleIntervals[intervalIdx];
      this.playChime(ctx, now, midiToFreq(midi), 0.11);
    }

    // Crisp filtered hi-hat shimmer
    if (this.noiseBuffer && (step % 4 === 2 || (preset.bpm > 100 && step % 2 === 1))) {
      this.playHat(ctx, now, step % 4 === 2 ? 0.055 : 0.025);
    }

    this.stepIndex++;
  }

  private playKick(ctx: AudioContext, time: number, gainLevel: number) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.14);

    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.32);

    osc.connect(gain);
    gain.connect(this.analyser!);
    osc.start(time);
    osc.stop(time + 0.35);
  }

  private playBass(ctx: AudioContext, time: number, freq: number, gainLevel: number) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(560, time);
    filter.frequency.exponentialRampToValueAtTime(140, time + 0.22);
    filter.Q.value = 3.0;

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainLevel, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.26);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.analyser!);
    osc.start(time);
    osc.stop(time + 0.28);
  }

  private playChime(ctx: AudioContext, time: number, freq: number, gainLevel: number) {
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 2, time);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.28;

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(gainLevel, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.65);

    osc.connect(gain);
    sub.connect(subGain);
    subGain.connect(gain);

    gain.connect(this.analyser!);
    if (this.synthDelay) {
      gain.connect(this.synthDelay);
    }

    osc.start(time);
    sub.start(time);
    osc.stop(time + 0.7);
    sub.stop(time + 0.7);
  }

  private playHat(ctx: AudioContext, time: number, gainLevel: number) {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6800;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.0005, time + 0.065);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.analyser!);
    src.start(time);
    src.stop(time + 0.08);
  }

  public sampleSpectralData(): AudioSpectralData {
    if (!this.analyser || !this.isPlaying) {
      // Gentle resting decay when paused
      this.smoothedSubBass *= 0.92;
      this.smoothedBass *= 0.92;
      this.smoothedLowMid *= 0.92;
      this.smoothedHighMid *= 0.92;
      this.smoothedTreble *= 0.92;
      this.beatImpulse *= 0.88;
      for (let i = 0; i < 64; i++) {
        this.spectrumBins[i] *= 0.9;
        this.waveform[i] *= 0.9;
      }
      return {
        subBass: this.smoothedSubBass,
        bass: this.smoothedBass,
        lowMid: this.smoothedLowMid,
        highMid: this.smoothedHighMid,
        treble: this.smoothedTreble,
        energy: (this.smoothedBass + this.smoothedLowMid + this.smoothedTreble) * 0.33,
        beatImpulse: this.beatImpulse,
        centroid: 0.35,
        spectrumBins: this.spectrumBins,
        waveform: this.waveform,
      };
    }

    this.analyser.getByteFrequencyData(this.freqBuffer);
    this.analyser.getByteTimeDomainData(this.timeBuffer);

    const binCount = this.freqBuffer.length; // 512
    const avgRange = (start: number, end: number) => {
      let sum = 0;
      const clampedEnd = Math.min(binCount, end);
      for (let i = start; i < clampedEnd; i++) {
        sum += this.freqBuffer[i];
      }
      return sum / Math.max(1, clampedEnd - start) / 255;
    };

    const rawSubBass = avgRange(0, 3);
    const rawBass = avgRange(2, 10);
    const rawLowMid = avgRange(10, 32);
    const rawHighMid = avgRange(32, 110);
    const rawTreble = avgRange(110, 280);

    // Smooth with fast attack, smooth release
    const smooth = (prev: number, next: number) => (next > prev ? prev * 0.35 + next * 0.65 : prev * 0.86 + next * 0.14);
    this.smoothedSubBass = smooth(this.smoothedSubBass, rawSubBass);
    this.smoothedBass = smooth(this.smoothedBass, rawBass);
    this.smoothedLowMid = smooth(this.smoothedLowMid, rawLowMid);
    this.smoothedHighMid = smooth(this.smoothedHighMid, rawHighMid);
    this.smoothedTreble = smooth(this.smoothedTreble, rawTreble);

    // Adaptive beat / onset detection
    const instantLow = rawSubBass * 0.55 + rawBass * 0.45;
    this.energyHistory.push(instantLow);
    if (this.energyHistory.length > 42) {
      this.energyHistory.shift();
    }
    const avgHist = this.energyHistory.reduce((a, b) => a + b, 0) / Math.max(1, this.energyHistory.length);
    if (instantLow > avgHist * 1.24 && instantLow > 0.16) {
      this.beatImpulse = Math.min(1.0, Math.max(this.beatImpulse, (instantLow - avgHist) * 3.2));
    } else {
      this.beatImpulse *= 0.89;
    }

    // 64 logarithmically spaced spectrum bins for clean UI & shader sync
    for (let i = 0; i < 64; i++) {
      const t0 = Math.pow(i / 64, 1.55);
      const t1 = Math.pow((i + 1) / 64, 1.55);
      const sIdx = Math.floor(t0 * (binCount * 0.72));
      const eIdx = Math.max(sIdx + 1, Math.floor(t1 * (binCount * 0.72)));
      this.spectrumBins[i] = avgRange(sIdx, eIdx);
    }

    for (let i = 0; i < 64; i++) {
      const idx = Math.floor((i / 64) * this.timeBuffer.length);
      this.waveform[i] = (this.timeBuffer[idx] - 128) / 128;
    }

    // Compute rough spectral centroid (0..1)
    let weightedSum = 0;
    let totalMag = 0;
    for (let i = 0; i < 256; i++) {
      const mag = this.freqBuffer[i] / 255;
      weightedSum += i * mag;
      totalMag += mag;
    }
    const centroid = totalMag > 0.001 ? Math.min(1, weightedSum / (totalMag * 120)) : 0.3;
    const energy = Math.min(1, this.smoothedBass * 0.42 + this.smoothedLowMid * 0.32 + this.smoothedTreble * 0.26);

    return {
      subBass: this.smoothedSubBass,
      bass: this.smoothedBass,
      lowMid: this.smoothedLowMid,
      highMid: this.smoothedHighMid,
      treble: this.smoothedTreble,
      energy,
      beatImpulse: this.beatImpulse,
      centroid,
      spectrumBins: this.spectrumBins,
      waveform: this.waveform,
    };
  }

  public dispose() {
    this.stopAllSources();
    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
