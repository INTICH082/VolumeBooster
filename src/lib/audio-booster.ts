import { MAX_GAIN, MIN_GAIN } from "./types";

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
  private readonly gainNode: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly analyser: AnalyserNode;
  private readonly bypassGain: GainNode;
  private limiterEnabled: boolean;
  private meterBuffer: Float32Array<ArrayBuffer>;

  constructor(initialGain: number, limiterEnabled = true) {
    this.ctx = new AudioContext();
    this.limiterEnabled = limiterEnabled;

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

    this.rewireLimiterPath();
  }

  private rewireLimiterPath(): void {
    this.gainNode.disconnect();
    this.shaper.disconnect();
    this.compressor.disconnect();
    this.bypassGain.disconnect();

    if (this.limiterEnabled) {
      this.gainNode.connect(this.shaper);
      this.shaper.connect(this.compressor);
      this.compressor.connect(this.analyser);
    } else {
      this.gainNode.connect(this.bypassGain);
      this.bypassGain.connect(this.analyser);
    }
    this.analyser.connect(this.ctx.destination);
  }

  setLimiterEnabled(enabled: boolean): void {
    if (this.limiterEnabled === enabled) return;
    this.limiterEnabled = enabled;
    this.rewireLimiterPath();
  }

  attach(el: HTMLMediaElement): boolean {
    if (this.attached.has(el)) return false;
    try {
      const source = this.ctx.createMediaElementSource(el);
      source.connect(this.gainNode);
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
    this.gainNode.disconnect();
    this.shaper.disconnect();
    this.compressor.disconnect();
    this.bypassGain.disconnect();
    this.analyser.disconnect();
    void this.ctx.close();
  }
}

export function clampGain(value: number): number {
  if (Number.isNaN(value)) return 1;
  return Math.min(MAX_GAIN, Math.max(MIN_GAIN, value));
}