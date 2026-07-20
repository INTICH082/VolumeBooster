import { DEFAULT_EQ, MAX_GAIN, MIN_GAIN, type EqSettings } from "./types";

function buildSoftClipCurve(amount = 6): Float32Array<ArrayBuffer> {
  const sampleCount = 2048;
  const curve = new Float32Array(new ArrayBuffer(sampleCount * Float32Array.BYTES_PER_ELEMENT));
  for (let i = 0; i < sampleCount; i++) {
    const x = (i * 2) / sampleCount - 1;
    curve[i] = Math.tanh(amount * x) / Math.tanh(amount);
  }
  return curve;
}

export interface MeterReading {
  peak: number;
  rms: number;
  clipping: boolean;
}

export class AudioBooster {
  private ctx: AudioContext;
  private readonly attached = new WeakSet<HTMLMediaElement>();

  private readonly eqLow: BiquadFilterNode;
  private readonly eqMid: BiquadFilterNode;
  private readonly eqHigh: BiquadFilterNode;
  private noiseGateNode: AudioWorkletNode | null = null;
  private noiseGateEnabled = false;
  private noiseGateModuleLoaded = false;
  private readonly panner: StereoPannerNode;
  private readonly gainNode: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly bypassGain: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly monoMerger: ChannelMergerNode;
  private readonly monoSplitter: ChannelSplitterNode;
  private monoEnabled = false;
  private limiterEnabled: boolean;
  private meterBuffer: Float32Array<ArrayBuffer>;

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

    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = clampGain(initialGain);

    this.shaper = this.ctx.createWaveShaper();
    this.shaper.curve = buildSoftClipCurve(4);
    this.shaper.oversample = "4x";

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -8;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 14;
    this.compressor.attack.value = 0.002;
    this.compressor.release.value = 0.15;

    this.bypassGain = this.ctx.createGain();
    this.bypassGain.gain.value = 1;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.6;
    this.meterBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * Float32Array.BYTES_PER_ELEMENT));

    this.monoSplitter = this.ctx.createChannelSplitter(2);
    this.monoMerger = this.ctx.createChannelMerger(2);

    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);

    this.rewireChain();
  }

  private rewireChain(): void {
    this.eqHigh.disconnect();
    this.gainNode.disconnect();
    this.shaper.disconnect();
    this.compressor.disconnect();
    this.bypassGain.disconnect();
    this.panner.disconnect();
    this.analyser.disconnect();
    this.monoSplitter.disconnect();
    this.monoMerger.disconnect();
    if (this.noiseGateNode) this.noiseGateNode.disconnect();

    const postEq: AudioNode = this.noiseGateEnabled && this.noiseGateNode ? this.noiseGateNode : this.eqHigh;
    if (this.noiseGateEnabled && this.noiseGateNode) {
      this.eqHigh.connect(this.noiseGateNode);
    }

    postEq.connect(this.panner);
    this.panner.connect(this.gainNode);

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
      this.monoMerger.connect(this.ctx.destination);
    } else {
      this.analyser.connect(this.ctx.destination);
    }
  }

  setLimiterEnabled(enabled: boolean): void {
    if (this.limiterEnabled === enabled) return;
    this.limiterEnabled = enabled;
    this.rewireChain();
  }

  setMono(enabled: boolean): void {
    if (this.monoEnabled === enabled) return;
    this.monoEnabled = enabled;
    this.rewireChain();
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
    this.rewireChain();
  }

  setNoiseGateThreshold(threshold: number): void {
    if (!this.noiseGateNode) return;
    const param = this.noiseGateNode.parameters.get("threshold");
    if (param) param.setValueAtTime(threshold, this.ctx.currentTime);
  }

  private async loadNoiseGateModule(): Promise<void> {
    if (this.noiseGateModuleLoaded) return;
    const url = chrome.runtime.getURL("worklet/noise-gate-processor.js");
    await this.ctx.audioWorklet.addModule(url);
    this.noiseGateModuleLoaded = true;
  }

  attach(el: HTMLMediaElement): boolean {
    if (this.attached.has(el)) return false;
    try {
      const source = this.ctx.createMediaElementSource(el);
      source.connect(this.eqLow);
      this.attached.add(el);
      return true;
    } catch (err) {
      console.warn("[VolumeBooster] Не удалось подключить элемент через Web Audio:", err);
      return false;
    }
  }

  async resume(): Promise<void> {
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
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
    let peak = 0;
    let sumSquares = 0;
    for (let i = 0; i < this.meterBuffer.length; i++) {
      const sample = this.meterBuffer[i] ?? 0;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      sumSquares += sample * sample;
    }
    const rms = Math.sqrt(sumSquares / this.meterBuffer.length);
    return { peak, rms, clipping: peak >= 0.995 };
  }

  destroy(): void {
    this.eqLow.disconnect();
    this.eqMid.disconnect();
    this.eqHigh.disconnect();
    this.noiseGateNode?.disconnect();
    this.panner.disconnect();
    this.gainNode.disconnect();
    this.shaper.disconnect();
    this.compressor.disconnect();
    this.bypassGain.disconnect();
    this.analyser.disconnect();
    this.monoSplitter.disconnect();
    this.monoMerger.disconnect();
    void this.ctx.close();
  }
}

export function clampGain(value: number): number {
  if (Number.isNaN(value)) return 1;
  return Math.min(MAX_GAIN, Math.max(MIN_GAIN, value));
}