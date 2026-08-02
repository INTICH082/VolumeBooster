class NoiseGateProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "threshold", defaultValue: 0.02, minValue: 0.0001, maxValue: 1, automationRate: "k-rate" },
      { name: "floor", defaultValue: 0.22, minValue: 0, maxValue: 1, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    this.envelope = 0;
    this.gateGain = 1;
    this.attackCoeff = Math.exp(-1 / (sampleRate * 0.003));
    this.releaseCoeff = Math.exp(-1 / (sampleRate * 0.12));
    this.gateSmoothCoeff = Math.exp(-1 / (sampleRate * 0.015));
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;

    const thresholdVal = parameters.threshold[0];
    const floorVal = parameters.floor[0];
    const channelCount = input.length;
    const frameCount = input[0].length;

    for (let i = 0; i < frameCount; i++) {
      let sumSquares = 0;
      for (let ch = 0; ch < channelCount; ch++) {
        const s = input[ch][i];
        sumSquares += s * s;
      }
      const rms = Math.sqrt(sumSquares / channelCount);

      const coeff = rms > this.envelope ? this.attackCoeff : this.releaseCoeff;
      this.envelope = coeff * this.envelope + (1 - coeff) * rms;

      const targetGain = this.envelope < thresholdVal ? floorVal : 1;
      this.gateGain = this.gateSmoothCoeff * this.gateGain + (1 - this.gateSmoothCoeff) * targetGain;

      for (let ch = 0; ch < channelCount; ch++) {
        output[ch][i] = input[ch][i] * this.gateGain;
      }
    }
    return true;
  }
}

registerProcessor("noise-gate-processor", NoiseGateProcessor);