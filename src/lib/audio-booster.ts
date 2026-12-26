import {
  DEFAULT_EQ,
  MAX_GAIN,
  MIN_GAIN,
  SPECTRUM_BAND_COUNT,
  type BassSaturatorSettings,
  type DeEsserSettings,
  type EqSettings,
  type MultibandCompressorSettings,
  type NotchFilterSettings,
  type SpatialAudioSettings,
} from "./types";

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

function buildBassHarmonicsCurve(): Float32Array<ArrayBuffer> {
  const sampleCount = 4096;
  const curve = new Float32Array(new ArrayBuffer(sampleCount * Float32Array.BYTES_PER_ELEMENT));
  for (let i = 0; i < sampleCount; i++) {
    const x = (i * 2) / (sampleCount - 1) - 1;
    // Asymmetric non-linear harmonic saturation (2nd and 3rd harmonics)
    const tanhPart = Math.tanh(2.0 * x);
    const secondHarmonic = 0.35 * Math.sin(Math.PI * x);
    const shaped = tanhPart * 0.7 + secondHarmonic;
    curve[i] = Math.max(-1, Math.min(1, shaped));
  }
  return curve;
}

/** Linkwitz-Riley (4th order / 24 dB-per-octave) crossover slope, expressed as the Q of each
 * of the two cascaded 2nd-order Butterworth sections that make it up. Matched lowpass/highpass
 * pairs built this way sum back to a flat, phase-coherent signal — the standard technique used
 * by multiband compressors and de-essers to split a signal without audible crossover artifacts. */
const CROSSOVER_Q = Math.SQRT1_2;

/** Maps a user-facing 0..100 "how much compression" amount to a compressor threshold in dB:
 * gentle (-6 dB, barely engages) at 0, aggressive (-32 dB, catches almost everything) at 100. */
function amountToThresholdDb(amount: number): number {
  const t = Math.min(100, Math.max(0, amount)) / 100;
  return -6 - t * 26;
}

/** Maps the same 0..100 amount to a compression ratio: mild (1.5:1) at 0, heavy (6:1) at 100. */
function amountToRatio(amount: number): number {
  const t = Math.min(100, Math.max(0, amount)) / 100;
  return 1.5 + t * 4.5;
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

  private readonly eqSub: BiquadFilterNode;
  private readonly eqBass: BiquadFilterNode;
  private readonly eqMid: BiquadFilterNode;
  private readonly eqPresence: BiquadFilterNode;
  private readonly eqTreble: BiquadFilterNode;
  private noiseGateNode: AudioWorkletNode | null = null;
  private noiseGateEnabled = false;
  private noiseGateModuleLoaded = false;

  // Notch filter — a single narrow-band cut (mains hum, a whistling tone, etc).
  private readonly notchFilter: BiquadFilterNode;
  private notchEnabled = false;

  // Psychoacoustic Bass Saturator — extracts sub-bass, synthesizes audible harmonic overtones
  // (2nd/3rd harmonics) via non-linear saturation, and mixes back in for small speakers.
  private readonly bassSatInput: GainNode;
  private readonly bassSatPreGain: GainNode;
  private readonly bassSatOutput: GainNode;
  private readonly bassSatLp: BiquadFilterNode;
  private readonly bassSatHp: BiquadFilterNode;
  private readonly bassSatShaper: WaveShaperNode;
  private readonly bassSatPostHp: BiquadFilterNode;
  private readonly bassSatPostLp: BiquadFilterNode;
  private readonly bassSatGain: GainNode;
  private bassSaturatorEnabled = false;

  // De-esser — splits off the sibilant band (default ~6 kHz and up) with a matched
  // Linkwitz-Riley crossover and compresses only that band, then sums back with the
  // untouched low band.
  private readonly deEsserInput: GainNode;
  private readonly deEsserOutput: GainNode;
  private readonly deEsserLowLp1: BiquadFilterNode;
  private readonly deEsserLowLp2: BiquadFilterNode;
  private readonly deEsserHighHp1: BiquadFilterNode;
  private readonly deEsserHighHp2: BiquadFilterNode;
  private readonly deEsserCompressor: DynamicsCompressorNode;
  private deEsserEnabled = false;

  // Multiband compressor — splits the signal into low / mid / high bands with two matched
  // Linkwitz-Riley crossovers (low|mid at ~200 Hz, mid|high at ~2 kHz), compresses each band
  // independently, then sums them back together.
  private readonly mbInput: GainNode;
  private readonly mbOutput: GainNode;
  private readonly mbLowLp1: BiquadFilterNode;
  private readonly mbLowLp2: BiquadFilterNode;
  private readonly mbSplit1Hp1: BiquadFilterNode;
  private readonly mbSplit1Hp2: BiquadFilterNode;
  private readonly mbMidLp1: BiquadFilterNode;
  private readonly mbMidLp2: BiquadFilterNode;
  private readonly mbHighHp1: BiquadFilterNode;
  private readonly mbHighHp2: BiquadFilterNode;
  private readonly mbLowComp: DynamicsCompressorNode;
  private readonly mbMidComp: DynamicsCompressorNode;
  private readonly mbHighComp: DynamicsCompressorNode;
  private mbCompressorEnabled = false;

  // 3D Spatial Audio — Mid/Side stereo widening matrix.
  private readonly spatialInput: GainNode;
  private readonly spatialOutput: GainNode;
  private readonly spatialSplitter: ChannelSplitterNode;
  private readonly spatialMerger: ChannelMergerNode;
  private readonly midSumGainL: GainNode;
  private readonly midSumGainR: GainNode;
  private readonly sideSumGainL: GainNode;
  private readonly sideInvertGainR: GainNode;
  private readonly sideWidthGain: GainNode;
  private readonly sideOutInvertR: GainNode;
  private spatialAudioEnabled = false;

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

  constructor(
    initialGain: number,
    limiterEnabled = true,
    initialEq: EqSettings = DEFAULT_EQ,
    initialMultiband?: MultibandCompressorSettings,
    initialDeEsser?: DeEsserSettings,
    initialNotch?: NotchFilterSettings,
    initialSpatial?: SpatialAudioSettings,
    initialBassSat?: BassSaturatorSettings,
  ) {
    this.ctx = new AudioContext();
    this.limiterEnabled = limiterEnabled;

    this.eqSub = this.ctx.createBiquadFilter();
    this.eqSub.type = "lowshelf";
    this.eqSub.frequency.value = 60;
    this.eqSub.gain.value = initialEq.subBass;

    this.eqBass = this.ctx.createBiquadFilter();
    this.eqBass.type = "peaking";
    this.eqBass.frequency.value = 250;
    this.eqBass.Q.value = 1;
    this.eqBass.gain.value = initialEq.bass;

    this.eqMid = this.ctx.createBiquadFilter();
    this.eqMid.type = "peaking";
    this.eqMid.frequency.value = 1000;
    this.eqMid.Q.value = 0.9;
    this.eqMid.gain.value = initialEq.mid;

    this.eqPresence = this.ctx.createBiquadFilter();
    this.eqPresence.type = "peaking";
    this.eqPresence.frequency.value = 4000;
    this.eqPresence.Q.value = 1;
    this.eqPresence.gain.value = initialEq.presence;

    this.eqTreble = this.ctx.createBiquadFilter();
    this.eqTreble.type = "highshelf";
    this.eqTreble.frequency.value = 12000;
    this.eqTreble.gain.value = initialEq.treble;

    // --- Notch filter ---
    this.notchFilter = this.ctx.createBiquadFilter();
    this.notchFilter.type = "notch";
    this.notchFilter.frequency.value = initialNotch?.frequency ?? 60;
    this.notchFilter.Q.value = 12;

    // --- De-esser ---
    this.deEsserInput = this.ctx.createGain();
    this.deEsserInput.gain.value = 1;
    this.deEsserOutput = this.ctx.createGain();
    this.deEsserOutput.gain.value = 1;

    this.deEsserLowLp1 = this.ctx.createBiquadFilter();
    this.deEsserLowLp1.type = "lowpass";
    this.deEsserLowLp1.Q.value = CROSSOVER_Q;
    this.deEsserLowLp2 = this.ctx.createBiquadFilter();
    this.deEsserLowLp2.type = "lowpass";
    this.deEsserLowLp2.Q.value = CROSSOVER_Q;
    this.deEsserLowLp1.connect(this.deEsserLowLp2);
    this.deEsserLowLp2.connect(this.deEsserOutput);

    this.deEsserHighHp1 = this.ctx.createBiquadFilter();
    this.deEsserHighHp1.type = "highpass";
    this.deEsserHighHp1.Q.value = CROSSOVER_Q;
    this.deEsserHighHp2 = this.ctx.createBiquadFilter();
    this.deEsserHighHp2.type = "highpass";
    this.deEsserHighHp2.Q.value = CROSSOVER_Q;

    this.deEsserCompressor = this.ctx.createDynamicsCompressor();
    this.deEsserCompressor.knee.value = 4;
    this.deEsserCompressor.attack.value = 0.001;
    this.deEsserCompressor.release.value = 0.05;

    this.deEsserHighHp1.connect(this.deEsserHighHp2);
    this.deEsserHighHp2.connect(this.deEsserCompressor);
    this.deEsserCompressor.connect(this.deEsserOutput);

    this.deEsserInput.connect(this.deEsserLowLp1);
    this.deEsserInput.connect(this.deEsserHighHp1);

    const deEsserFreq = initialDeEsser?.frequency ?? 6000;
    this.setCrossoverFrequency(
      deEsserFreq,
      this.deEsserLowLp1,
      this.deEsserLowLp2,
      this.deEsserHighHp1,
      this.deEsserHighHp2,
    );
    this.setDeEsserCompressorAmount(initialDeEsser?.amount ?? 50);

    // --- Multiband compressor ---
    this.mbInput = this.ctx.createGain();
    this.mbInput.gain.value = 1;
    this.mbOutput = this.ctx.createGain();
    this.mbOutput.gain.value = 1;

    this.mbLowLp1 = this.ctx.createBiquadFilter();
    this.mbLowLp1.type = "lowpass";
    this.mbLowLp1.Q.value = CROSSOVER_Q;
    this.mbLowLp2 = this.ctx.createBiquadFilter();
    this.mbLowLp2.type = "lowpass";
    this.mbLowLp2.Q.value = CROSSOVER_Q;
    this.mbLowLp1.connect(this.mbLowLp2);

    this.mbSplit1Hp1 = this.ctx.createBiquadFilter();
    this.mbSplit1Hp1.type = "highpass";
    this.mbSplit1Hp1.Q.value = CROSSOVER_Q;
    this.mbSplit1Hp2 = this.ctx.createBiquadFilter();
    this.mbSplit1Hp2.type = "highpass";
    this.mbSplit1Hp2.Q.value = CROSSOVER_Q;
    this.mbSplit1Hp1.connect(this.mbSplit1Hp2);

    this.mbMidLp1 = this.ctx.createBiquadFilter();
    this.mbMidLp1.type = "lowpass";
    this.mbMidLp1.Q.value = CROSSOVER_Q;
    this.mbMidLp2 = this.ctx.createBiquadFilter();
    this.mbMidLp2.type = "lowpass";
    this.mbMidLp2.Q.value = CROSSOVER_Q;
    this.mbMidLp1.connect(this.mbMidLp2);

    this.mbHighHp1 = this.ctx.createBiquadFilter();
    this.mbHighHp1.type = "highpass";
    this.mbHighHp1.Q.value = CROSSOVER_Q;
    this.mbHighHp2 = this.ctx.createBiquadFilter();
    this.mbHighHp2.type = "highpass";
    this.mbHighHp2.Q.value = CROSSOVER_Q;
    this.mbHighHp1.connect(this.mbHighHp2);

    this.mbLowComp = this.ctx.createDynamicsCompressor();
    this.mbLowComp.knee.value = 6;
    this.mbLowComp.attack.value = 0.02;
    this.mbLowComp.release.value = 0.25;

    this.mbMidComp = this.ctx.createDynamicsCompressor();
    this.mbMidComp.knee.value = 6;
    this.mbMidComp.attack.value = 0.01;
    this.mbMidComp.release.value = 0.15;

    this.mbHighComp = this.ctx.createDynamicsCompressor();
    this.mbHighComp.knee.value = 6;
    this.mbHighComp.attack.value = 0.003;
    this.mbHighComp.release.value = 0.08;

    this.mbInput.connect(this.mbLowLp1);
    this.mbInput.connect(this.mbSplit1Hp1);
    this.mbSplit1Hp2.connect(this.mbMidLp1);
    this.mbSplit1Hp2.connect(this.mbHighHp1);

    this.mbLowLp2.connect(this.mbLowComp);
    this.mbMidLp2.connect(this.mbMidComp);
    this.mbHighHp2.connect(this.mbHighComp);
    this.mbLowComp.connect(this.mbOutput);
    this.mbMidComp.connect(this.mbOutput);
    this.mbHighComp.connect(this.mbOutput);

    this.setCrossoverFrequency(200, this.mbLowLp1, this.mbLowLp2, this.mbSplit1Hp1, this.mbSplit1Hp2);
    this.setCrossoverFrequency(2000, this.mbMidLp1, this.mbMidLp2, this.mbHighHp1, this.mbHighHp2);
    this.setMultibandAmounts(
      initialMultiband?.low ?? 35,
      initialMultiband?.mid ?? 30,
      initialMultiband?.high ?? 25,
    );

    // --- Psychoacoustic Bass Saturator ---
    this.bassSatInput = this.ctx.createGain();
    this.bassSatInput.gain.value = 1;
    this.bassSatOutput = this.ctx.createGain();
    this.bassSatOutput.gain.value = 1;

    this.bassSatPreGain = this.ctx.createGain();
    this.bassSatPreGain.gain.value = 2.5;

    this.bassSatLp = this.ctx.createBiquadFilter();
    this.bassSatLp.type = "lowpass";
    this.bassSatLp.frequency.value = 180;
    this.bassSatLp.Q.value = 1.0;

    this.bassSatHp = this.ctx.createBiquadFilter();
    this.bassSatHp.type = "highpass";
    this.bassSatHp.frequency.value = 35;
    this.bassSatHp.Q.value = 0.7;

    this.bassSatShaper = this.ctx.createWaveShaper();
    this.bassSatShaper.curve = buildBassHarmonicsCurve();
    this.bassSatShaper.oversample = "4x";

    this.bassSatPostHp = this.ctx.createBiquadFilter();
    this.bassSatPostHp.type = "highpass";
    this.bassSatPostHp.frequency.value = 70;
    this.bassSatPostHp.Q.value = 0.7;

    this.bassSatPostLp = this.ctx.createBiquadFilter();
    this.bassSatPostLp.type = "lowpass";
    this.bassSatPostLp.frequency.value = 450;
    this.bassSatPostLp.Q.value = 1.0;

    this.bassSatGain = this.ctx.createGain();
    const initialBassAmount = initialBassSat?.amount ?? 40;
    this.bassSatGain.gain.value = (initialBassAmount / 100) * 1.5;
    this.bassSaturatorEnabled = initialBassSat?.enabled ?? false;

    this.bassSatInput.connect(this.bassSatOutput); // dry path
    this.bassSatInput.connect(this.bassSatPreGain);
    this.bassSatPreGain.connect(this.bassSatHp);
    this.bassSatHp.connect(this.bassSatLp);
    this.bassSatLp.connect(this.bassSatShaper);
    this.bassSatShaper.connect(this.bassSatPostHp);
    this.bassSatPostHp.connect(this.bassSatPostLp);
    this.bassSatPostLp.connect(this.bassSatGain);
    this.bassSatGain.connect(this.bassSatOutput); // wet path

    // --- 3D Spatial Audio (Mid-Side Expander) ---
    this.spatialInput = this.ctx.createGain();
    this.spatialInput.gain.value = 1;
    this.spatialOutput = this.ctx.createGain();
    this.spatialOutput.gain.value = 1;

    this.spatialSplitter = this.ctx.createChannelSplitter(2);
    this.spatialMerger = this.ctx.createChannelMerger(2);

    this.midSumGainL = this.ctx.createGain();
    this.midSumGainL.gain.value = 0.5;
    this.midSumGainR = this.ctx.createGain();
    this.midSumGainR.gain.value = 0.5;

    this.sideSumGainL = this.ctx.createGain();
    this.sideSumGainL.gain.value = 0.5;
    this.sideInvertGainR = this.ctx.createGain();
    this.sideInvertGainR.gain.value = -0.5;

    this.sideWidthGain = this.ctx.createGain();
    const initialWidth = initialSpatial?.width ?? 50;
    this.sideWidthGain.gain.value = 1.0 + (initialWidth / 100) * 1.8;
    this.spatialAudioEnabled = initialSpatial?.enabled ?? false;

    this.sideOutInvertR = this.ctx.createGain();
    this.sideOutInvertR.gain.value = -1;

    this.spatialInput.connect(this.spatialSplitter);
    this.spatialSplitter.connect(this.midSumGainL, 0);
    this.spatialSplitter.connect(this.midSumGainR, 1);

    this.spatialSplitter.connect(this.sideSumGainL, 0);
    this.spatialSplitter.connect(this.sideInvertGainR, 1);

    this.sideSumGainL.connect(this.sideWidthGain);
    this.sideInvertGainR.connect(this.sideWidthGain);

    // Left Out: Mid + Side * Width
    this.midSumGainL.connect(this.spatialMerger, 0, 0);
    this.midSumGainR.connect(this.spatialMerger, 0, 0);
    this.sideWidthGain.connect(this.spatialMerger, 0, 0);

    // Right Out: Mid - Side * Width
    this.midSumGainL.connect(this.spatialMerger, 0, 1);
    this.midSumGainR.connect(this.spatialMerger, 0, 1);
    this.sideWidthGain.connect(this.sideOutInvertR);
    this.sideOutInvertR.connect(this.spatialMerger, 0, 1);

    this.spatialMerger.connect(this.spatialOutput);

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

    this.eqSub.connect(this.eqBass);
    this.eqBass.connect(this.eqMid);
    this.eqMid.connect(this.eqPresence);
    this.eqPresence.connect(this.eqTreble);

    this.rewireChain();
  }

  /** Sets a matched Linkwitz-Riley crossover pair (two cascaded lowpass + two cascaded
   * highpass biquads sharing the same frequency and Q) to split cleanly at `freq`. */
  private setCrossoverFrequency(
    freq: number,
    lp1: BiquadFilterNode,
    lp2: BiquadFilterNode,
    hp1: BiquadFilterNode,
    hp2: BiquadFilterNode,
  ): void {
    const t = this.ctx.currentTime;
    lp1.frequency.setTargetAtTime(freq, t, 0.02);
    lp2.frequency.setTargetAtTime(freq, t, 0.02);
    hp1.frequency.setTargetAtTime(freq, t, 0.02);
    hp2.frequency.setTargetAtTime(freq, t, 0.02);
  }

  private rewireChain(): void {
    this.eqTreble.disconnect();
    this.notchFilter.disconnect();
    this.bassSatOutput.disconnect();
    this.deEsserOutput.disconnect();
    this.mbOutput.disconnect();
    this.spatialOutput.disconnect();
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

    let node: AudioNode = this.eqTreble;

    if (this.noiseGateEnabled && this.noiseGateNode) {
      node.connect(this.noiseGateNode);
      node = this.noiseGateNode;
    }

    if (this.notchEnabled) {
      node.connect(this.notchFilter);
      node = this.notchFilter;
    }

    if (this.bassSaturatorEnabled) {
      node.connect(this.bassSatInput);
      node = this.bassSatOutput;
    }

    if (this.deEsserEnabled) {
      node.connect(this.deEsserInput);
      node = this.deEsserOutput;
    }

    if (this.mbCompressorEnabled) {
      node.connect(this.mbInput);
      node = this.mbOutput;
    }

    if (this.spatialAudioEnabled) {
      node.connect(this.spatialInput);
      node = this.spatialOutput;
    }

    node.connect(this.panner);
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
      this.eqTreble.connect(this.kHighpass);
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
    this.eqSub.gain.setTargetAtTime(eq.subBass, t, 0.03);
    this.eqBass.gain.setTargetAtTime(eq.bass, t, 0.03);
    this.eqMid.gain.setTargetAtTime(eq.mid, t, 0.03);
    this.eqPresence.gain.setTargetAtTime(eq.presence, t, 0.03);
    this.eqTreble.gain.setTargetAtTime(eq.treble, t, 0.03);
  }

  setNotchFilter(settings: NotchFilterSettings): void {
    this.notchFilter.frequency.setTargetAtTime(settings.frequency, this.ctx.currentTime, 0.02);
    if (this.notchEnabled === settings.enabled) return;
    this.notchEnabled = settings.enabled;
    void this.rewireChainWithFade();
  }

  private setDeEsserCompressorAmount(amount: number): void {
    const t = this.ctx.currentTime;
    this.deEsserCompressor.threshold.setTargetAtTime(amountToThresholdDb(amount), t, 0.02);
    this.deEsserCompressor.ratio.setTargetAtTime(amountToRatio(amount), t, 0.02);
  }

  setDeEsser(settings: DeEsserSettings): void {
    this.setCrossoverFrequency(
      settings.frequency,
      this.deEsserLowLp1,
      this.deEsserLowLp2,
      this.deEsserHighHp1,
      this.deEsserHighHp2,
    );
    this.setDeEsserCompressorAmount(settings.amount);
    if (this.deEsserEnabled === settings.enabled) return;
    this.deEsserEnabled = settings.enabled;
    void this.rewireChainWithFade();
  }

  private setMultibandAmounts(low: number, mid: number, high: number): void {
    const t = this.ctx.currentTime;
    this.mbLowComp.threshold.setTargetAtTime(amountToThresholdDb(low), t, 0.05);
    this.mbLowComp.ratio.setTargetAtTime(amountToRatio(low), t, 0.05);
    this.mbMidComp.threshold.setTargetAtTime(amountToThresholdDb(mid), t, 0.05);
    this.mbMidComp.ratio.setTargetAtTime(amountToRatio(mid), t, 0.05);
    this.mbHighComp.threshold.setTargetAtTime(amountToThresholdDb(high), t, 0.05);
    this.mbHighComp.ratio.setTargetAtTime(amountToRatio(high), t, 0.05);
  }

  setMultibandCompressor(settings: MultibandCompressorSettings): void {
    this.setMultibandAmounts(settings.low, settings.mid, settings.high);
    if (this.mbCompressorEnabled === settings.enabled) return;
    this.mbCompressorEnabled = settings.enabled;
    void this.rewireChainWithFade();
  }

  setSpatialAudio(settings: SpatialAudioSettings): void {
    const t = this.ctx.currentTime;
    const multiplier = 1.0 + (Math.max(0, Math.min(100, settings.width)) / 100) * 1.8;
    this.sideWidthGain.gain.setTargetAtTime(multiplier, t, 0.03);

    if (this.spatialAudioEnabled === settings.enabled) return;
    this.spatialAudioEnabled = settings.enabled;
    void this.rewireChainWithFade();
  }

  setBassSaturator(settings: BassSaturatorSettings): void {
    const t = this.ctx.currentTime;
    const mixGain = (Math.max(0, Math.min(100, settings.amount)) / 100) * 1.5;
    this.bassSatGain.gain.setTargetAtTime(mixGain, t, 0.03);

    if (this.bassSaturatorEnabled === settings.enabled) return;
    this.bassSaturatorEnabled = settings.enabled;
    void this.rewireChainWithFade();
  }

  async setNoiseGateEnabled(enabled: boolean, threshold: number): Promise<void> {
    if (this.noiseGateEnabled === enabled) {
      if (enabled) this.setNoiseGateThreshold(threshold);
      return;
    }

    if (enabled && !this.noiseGateNode) {
      try {
        await this.loadNoiseGateModule();
        this.noiseGateNode = new AudioWorkletNode(this.ctx, "noise-gate-processor", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        this.setNoiseGateThreshold(threshold);
      } catch (err) {
        console.warn("[SoundEnhancer] Failed to enable noise gate AudioWorklet:", err);
        return;
      }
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
      try {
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
      } catch (err) {
        console.warn("[SoundEnhancer] Failed to enable loudness normalization AudioWorklet:", err);
        return;
      }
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
    return this.eqSub;
  }

  attachStream(stream: MediaStream): boolean {
    try {
      const source = this.ctx.createMediaStreamSource(stream);
      source.connect(this.inputAnalyser);
      source.connect(this.eqSub);
      this.streamSources.add(source);
      return true;
    } catch (err) {
      console.warn("[SoundEnhancer] Could not attach MediaStream:", err);
      return false;
    }
  }

  attach(el: HTMLMediaElement): boolean {
    // Already attached and part of the working graph — report success (not a failure) so
    // callers like attachAll() don't miscount a harmless no-op re-attach (e.g. after a
    // disable/re-enable cycle) as a genuine Web Audio failure and spuriously fall back to
    // tab capture.
    if (this.attached.has(el)) return true;
    try {
      const source = this.ctx.createMediaElementSource(el);
      source.connect(this.inputAnalyser);
      source.connect(this.eqSub);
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

  /**
   * Groups the post-processing analyser's frequency-domain data into `bandCount` bands on a
   * logarithmic scale (so low frequencies — which carry most of the perceptually relevant
   * detail — get proportionally more bands than the sparse high end). Returns values in the
   * 0..1 range, suitable for driving a bar-style spectrum visualizer.
   */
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
    this.eqSub.disconnect();
    this.eqBass.disconnect();
    this.eqMid.disconnect();
    this.eqPresence.disconnect();
    this.eqTreble.disconnect();
    this.noiseGateNode?.disconnect();
    this.notchFilter.disconnect();
    this.bassSatInput.disconnect();
    this.bassSatOutput.disconnect();
    this.bassSatLp.disconnect();
    this.bassSatHp.disconnect();
    this.bassSatShaper.disconnect();
    this.bassSatPostHp.disconnect();
    this.bassSatPostLp.disconnect();
    this.bassSatGain.disconnect();
    this.deEsserInput.disconnect();
    this.deEsserOutput.disconnect();
    this.deEsserLowLp1.disconnect();
    this.deEsserLowLp2.disconnect();
    this.deEsserHighHp1.disconnect();
    this.deEsserHighHp2.disconnect();
    this.deEsserCompressor.disconnect();
    this.mbInput.disconnect();
    this.mbOutput.disconnect();
    this.mbLowLp1.disconnect();
    this.mbLowLp2.disconnect();
    this.mbSplit1Hp1.disconnect();
    this.mbSplit1Hp2.disconnect();
    this.mbMidLp1.disconnect();
    this.mbMidLp2.disconnect();
    this.mbHighHp1.disconnect();
    this.mbHighHp2.disconnect();
    this.mbLowComp.disconnect();
    this.mbMidComp.disconnect();
    this.mbHighComp.disconnect();
    this.spatialInput.disconnect();
    this.spatialOutput.disconnect();
    this.spatialSplitter.disconnect();
    this.spatialMerger.disconnect();
    this.midSumGainL.disconnect();
    this.midSumGainR.disconnect();
    this.sideSumGainL.disconnect();
    this.sideInvertGainR.disconnect();
    this.sideWidthGain.disconnect();
    this.sideOutInvertR.disconnect();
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