import { DEFAULT_EQ, MAX_GAIN, MIN_GAIN, SPECTRUM_BAND_COUNT, type EqSettings } from "./types";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSoftClipCurve(threshold = 0.8): Float32Array<ArrayBuffer> {
  const sampleCount = 4096;
  const curve = new Float32Array(new ArrayBuffer(sampleCount * Float32Array.BYTES_PER_ELEMENT));
  for (let i = 0; i < sampleCount; i++) {
    const x = (i * 2) / sampleCount - 1;
    const ax = Math.abs(x);
    if (ax <= threshold) {
      curve[i] = x;
    } else {
      const sign = Math.sign(x);
      const over = (ax - threshold) / (1 - threshold);
      curve[i] = sign * (threshold + (1 - threshold) * Math.tanh(over));
    }
  }
  return curve;
}

export interface MeterReading {
  peak: number;
  rms: number;
  clipping: boolean;
}

const NORMALIZER_MAX_ADJUST_DB = 6;
const NORMALIZER_TIME_CONSTANT = 5;
const SILENCE_MEAN_SQUARE_FLOOR = 1e-5;

export class AudioBooster {
  private ctx: AudioContext;
  private readonly attached = new WeakSet<HTMLMediaElement>();
  private streamSources = new Set<MediaStreamAudioSourceNode>();

  private readonly eqLow: BiquadFilterNode;
  private readonly eqMid: BiquadFilterNode;
  private readonly eqHigh: BiquadFilterNode;
  private noiseGateNode: AudioWorkletNode | null = null;
  private noiseGateEnabled = false;
  private noiseGateModuleLoaded = false;
  private readonly panner: StereoPannerNode;
  private readonly normalizerGain: GainNode;
  private readonly gainNode: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly bypassGain: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly inputAnalyser: AnalyserNode;
  private readonly monoMerger: ChannelMergerNode;
  private readonly monoSplitter: ChannelSplitterNode;
  private readonly outputGain: GainNode;
  private monoEnabled = false;
  private limiterEnabled: boolean;
  private meterBuffer: Float32Array<ArrayBuffer>;
  private freqBuffer: Uint8Array<ArrayBuffer>;
  private rewireToken = 0;

  private normalizationEnabled = false;
  private normalizationModuleLoaded = false;
  private targetLufs = -16;
  private currentLufs: number | null = null;
  private kHighpass: BiquadFilterNode | null = null;
  private kShelf: BiquadFilterNode | null = null;
  private loudnessNode: AudioWorkletNode | null = null;

  constructor(initialGain: number, limiterEnabled = true, initialEq: EqSettings = DEFAULT_EQ) {
    this.ctx = new AudioContext();
    this.limiterEnabled = limiterEnabled;

    this.eqLow = this.ctx.createBiquadFilter();
    this.eqLow.type = "lowshelf";
    this.eqLow.frequency.value = 150;
    this.eqLow.gain.value = initialEq.bass;

    this.eqMid = this.ctx.createBiquadFilter();
    this.eqMid.type = "peaking";
    this.eqMid.frequency.value = 1000;
    this.eqMid.Q.value = 0.9;
    this.eqMid.gain.value = initialEq.mid;

    this.eqHigh = this.ctx.createBiquadFilter();
    this.eqHigh.type = "highshelf";
    this.eqHigh.frequency.value = 6000;
    this.eqHigh.gain.value = initialEq.treble;

    this.panner = this.ctx.createStereoPanner();

    this.normalizerGain = this.ctx.createGain();
    this.normalizerGain.gain.value = 1;

    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = clampGain(initialGain);

    this.shaper = this.ctx.createWaveShaper();
    this.shaper.curve = buildSoftClipCurve(0.8);
    this.shaper.oversample = "4x";

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -3;
    this.compressor.knee.value = 9;
    this.compressor.ratio.value = 5;
    this.compressor.attack.value = 0.01;
    this.compressor.release.value = 0.3;

    this.bypassGain = this.ctx.createGain();
    this.bypassGain.gain.value = 1;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.6;

    this.inputAnalyser = this.ctx.createAnalyser();
    this.inputAnalyser.fftSize = 512;
    this.inputAnalyser.smoothingTimeConstant = 0.6;

    this.meterBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * Float32Array.BYTES_PER_ELEMENT));
    this.freqBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    this.monoSplitter = this.ctx.createChannelSplitter(2);
    this.monoMerger = this.ctx.createChannelMerger(2);

    this.outputGain = this.ctx.createGain();
    this.outputGain.gain.value = 1;
    this.outputGain.connect(this.ctx.destination);

    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);

    this.rewireChain();
  }

  private rewireChain(): void {
    this.eqHigh.disconnect();
    this.panner.disconnect();
    this.normalizerGain.disconnect();
    this.gainNode.disconnect();
    this.shaper.disconnect();
    this.compressor.disconnect();
    this.bypassGain.disconnect();
    this.analyser.disconnect();
    this.inputAnalyser.disconnect();
    this.monoSplitter.disconnect();
    this.monoMerger.disconnect();
    if (this.noiseGateNode) this.noiseGateNode.disconnect();

    const postEq: AudioNode = this.noiseGateEnabled && this.noiseGateNode ? this.noiseGateNode : this.eqHigh;
    if (this.noiseGateEnabled && this.noiseGateNode) {
      this.eqHigh.connect(this.noiseGateNode);
    }

    postEq.connect(this.panner);
    this.panner.connect(this.normalizerGain);
    this.normalizerGain.connect(this.gainNode);

    if (this.limiterEnabled) {
      this.gainNode.connect(this.shaper);
      this.shaper.connect(this.compressor);
      this.compressor.connect(this.analyser);
    } else {
      this.gainNode.connect(this.bypassGain);
      this.bypassGain.connect(this.analyser);
    }

    if (this.monoEnabled) {
      this.analyser.connect(this.monoSplitter);
      this.monoSplitter.connect(this.monoMerger, 0, 0);
      this.monoSplitter.connect(this.monoMerger, 0, 1);
      this.monoSplitter.connect(this.monoMerger, 1, 0);
      this.monoSplitter.connect(this.monoMerger, 1, 1);
      this.monoMerger.connect(this.outputGain);
    } else {
      this.analyser.connect(this.outputGain);
    }

    if (this.normalizationEnabled && this.kHighpass) {
      this.eqHigh.connect(this.kHighpass);
    }
  }

  private async rewireChainWithFade(): Promise<void> {
    const token = ++this.rewireToken;
    const fadeSeconds = 0.012;

    const now = this.ctx.currentTime;
    this.outputGain.gain.cancelScheduledValues(now);
    this.outputGain.gain.setValueAtTime(this.outputGain.gain.value, now);
    this.outputGain.gain.linearRampToValueAtTime(0, now + fadeSeconds);

    await sleep(fadeSeconds * 1000 + 6);
    if (token !== this.rewireToken) return;

    this.rewireChain();

    const resumeAt = this.ctx.currentTime;
    this.outputGain.gain.cancelScheduledValues(resumeAt);
    this.outputGain.gain.setValueAtTime(0, resumeAt);
    this.outputGain.gain.linearRampToValueAtTime(1, resumeAt + fadeSeconds);
  }

  setLimiterEnabled(enabled: boolean): void {
    if (this.limiterEnabled === enabled) return;
    this.limiterEnabled = enabled;
    void this.rewireChainWithFade();
  }

  setMono(enabled: boolean): void {
    if (this.monoEnabled === enabled) return;
    this.monoEnabled = enabled;
    void this.rewireChainWithFade();
  }

  setPan(value: number): void {
    const clamped = Math.min(1, Math.max(-1, value));
    this.panner.pan.setTargetAtTime(clamped, this.ctx.currentTime, 0.03);
  }

  setEq(eq: EqSettings): void {
    const t = this.ctx.currentTime;
    this.eqLow.gain.setTargetAtTime(eq.bass, t, 0.03);
    this.eqMid.gain.setTargetAtTime(eq.mid, t, 0.03);
    this.eqHigh.gain.setTargetAtTime(eq.treble, t, 0.03);
  }

  async setNoiseGateEnabled(enabled: boolean, threshold: number): Promise<void> {
    if (this.noiseGateEnabled === enabled) {
      if (enabled) this.setNoiseGateThreshold(threshold);
      return;
    }

    if (enabled && !this.noiseGateNode) {
      await this.loadNoiseGateModule();
      this.noiseGateNode = new AudioWorkletNode(this.ctx, "noise-gate-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      this.setNoiseGateThreshold(threshold);
    }

    this.noiseGateEnabled = enabled;
    await this.rewireChainWithFade();
  }

  setNoiseGateThreshold(threshold: number): void {
    if (!this.noiseGateNode) return;
    const param = this.noiseGateNode.parameters.get("threshold");
    if (param) param.setValueAtTime(threshold, this.ctx.currentTime);
  }

  async setNormalizationEnabled(enabled: boolean, targetLufs: number): Promise<void> {
    this.targetLufs = targetLufs;

    if (this.normalizationEnabled === enabled) return;

    if (enabled && !this.loudnessNode) {
      await this.loadNormalizationModule();
      this.kHighpass = this.ctx.createBiquadFilter();
      this.kHighpass.type = "highpass";
      this.kHighpass.frequency.value = 38;
      this.kHighpass.Q.value = 0.5;

      this.kShelf = this.ctx.createBiquadFilter();
      this.kShelf.type = "highshelf";
      this.kShelf.frequency.value = 1500;
      this.kShelf.gain.value = 4;

      this.loudnessNode = new AudioWorkletNode(this.ctx, "loudness-meter-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 0,
      });
      this.loudnessNode.port.onmessage = (event: MessageEvent<{ meanSquare: number }>) => {
        this.handleLoudnessReading(event.data.meanSquare);
      };

      this.kHighpass.connect(this.kShelf);
      this.kShelf.connect(this.loudnessNode);
    }

    this.normalizationEnabled = enabled;
    if (!enabled) {
      this.currentLufs = null;
      this.normalizerGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.5);
    }
    await this.rewireChainWithFade();
  }

  setTargetLufs(targetLufs: number): void {
    this.targetLufs = targetLufs;
  }

  getCurrentLufs(): number | null {
    return this.currentLufs;
  }

  private handleLoudnessReading(meanSquare: number): void {
    if (meanSquare < SILENCE_MEAN_SQUARE_FLOOR) return;

    const lufs = -0.691 + 10 * Math.log10(meanSquare);
    this.currentLufs = lufs;

    if (!this.normalizationEnabled) return;

    const diffDb = this.targetLufs - lufs;
    const clampedDiffDb = Math.max(-NORMALIZER_MAX_ADJUST_DB, Math.min(NORMALIZER_MAX_ADJUST_DB, diffDb));
    const linearAdjust = Math.pow(10, clampedDiffDb / 20);
    this.normalizerGain.gain.setTargetAtTime(linearAdjust, this.ctx.currentTime, NORMALIZER_TIME_CONSTANT);
  }

  private async loadNoiseGateModule(): Promise<void> {
    if (this.noiseGateModuleLoaded) return;
    const url = chrome.runtime.getURL("worklet/noise-gate-processor.js");
    await this.ctx.audioWorklet.addModule(url);
    this.noiseGateModuleLoaded = true;
  }

  private async loadNormalizationModule(): Promise<void> {
    if (this.normalizationModuleLoaded) return;
    const url = chrome.runtime.getURL("worklet/loudness-meter-processor.js");
    await this.ctx.audioWorklet.addModule(url);
    this.normalizationModuleLoaded = true;
  }

  getContext(): AudioContext {
    return this.ctx;
  }

  getInputNode(): AudioNode {
    return this.eqLow;
  }

  attachStream(stream: MediaStream): boolean {
    try {
      const source = this.ctx.createMediaStreamSource(stream);
      source.connect(this.inputAnalyser);
      source.connect(this.eqLow);
      this.streamSources.add(source);
      return true;
    } catch (err) {
      console.warn("[SoundEnhancer] Could not attach MediaStream:", err);
      return false;
    }
  }

  attach(el: HTMLMediaElement): boolean {
    if (this.attached.has(el)) return false;
    try {
      const source = this.ctx.createMediaElementSource(el);
      source.connect(this.inputAnalyser);
      source.connect(this.eqLow);
      this.attached.add(el);
      el.dataset.soundEnhancerAttached = "true";
      return true;
    } catch (err) {
      console.warn("[SoundEnhancer] Could not attach element via Web Audio:", err);
      return false;
    }
  }

  async resume(): Promise<void> {
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
  }

  async suspend(): Promise<void> {
    if (this.ctx.state === "running") {
      await this.ctx.suspend();
    }
  }

  setGain(value: number): void {
    const clamped = clampGain(value);
    this.gainNode.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.04);
  }

  getGain(): number {
    return this.gainNode.gain.value;
  }

  readMeter(): MeterReading {
    this.analyser.getFloatTimeDomainData(this.meterBuffer);

    const inputBuffer = new Float32Array(new ArrayBuffer(this.inputAnalyser.fftSize * Float32Array.BYTES_PER_ELEMENT));
    this.inputAnalyser.getFloatTimeDomainData(inputBuffer);

    let peak = 0;
    let sumSquares = 0;
    let count = 0;
    for (const buffer of [this.meterBuffer, inputBuffer]) {
      for (let i = 0; i < buffer.length; i++) {
        const sample = buffer[i] ?? 0;
        const abs = Math.abs(sample);
        if (abs > peak) peak = abs;
        sumSquares += sample * sample;
        count++;
      }
    }
    const rms = Math.sqrt(sumSquares / Math.max(1, count));
    return { peak, rms, clipping: peak >= 0.995 };
  }

  readSpectrum(bandCount: number = SPECTRUM_BAND_COUNT): number[] {
    this.analyser.getByteFrequencyData(this.freqBuffer);

    const bands = new Array<number>(bandCount).fill(0);
    const binCount = this.freqBuffer.length;
    if (binCount < 2 || bandCount <= 0) return bands;

    const minBin = 1; // skip the DC bin (bin 0), it carries no perceptual signal
    const maxBin = binCount - 1;
    const logRange = Math.log(maxBin / minBin);

    for (let i = 0; i < bandCount; i++) {
      const startBin = Math.floor(minBin * Math.exp((logRange * i) / bandCount));
      const endBinRaw = Math.floor(minBin * Math.exp((logRange * (i + 1)) / bandCount));
      const endBin = Math.min(maxBin, Math.max(startBin + 1, endBinRaw));

      let sum = 0;
      let count = 0;
      for (let bin = startBin; bin < endBin; bin++) {
        sum += this.freqBuffer[bin] ?? 0;
        count++;
      }
      bands[i] = count > 0 ? sum / count / 255 : 0;
    }

    return bands;
  }

  destroy(): void {
    this.eqLow.disconnect();
    this.eqMid.disconnect();
    this.eqHigh.disconnect();
    this.noiseGateNode?.disconnect();
    this.panner.disconnect();
    this.normalizerGain.disconnect();
    this.gainNode.disconnect();
    this.shaper.disconnect();
    this.compressor.disconnect();
    this.bypassGain.disconnect();
    this.analyser.disconnect();
    this.inputAnalyser.disconnect();
    this.monoSplitter.disconnect();
    this.monoMerger.disconnect();
    this.outputGain.disconnect();
    this.kHighpass?.disconnect();
    this.kShelf?.disconnect();
    this.loudnessNode?.disconnect();
    for (const source of this.streamSources) source.disconnect();
    this.streamSources.clear();
    void this.ctx.close();
  }
}

export function clampGain(value: number): number {
  if (Number.isNaN(value)) return 1;
  return Math.min(MAX_GAIN, Math.max(MIN_GAIN, value));
}