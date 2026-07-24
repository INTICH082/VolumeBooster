class LoudnessMeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.blockSize = Math.round(sampleRate * 0.4);
    this.sumSquares = 0;
    this.count = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    const channelCount = input.length;
    const frameCount = input[0].length;

    for (let i = 0; i < frameCount; i++) {
      let sumAcrossChannels = 0;
      for (let ch = 0; ch < channelCount; ch++) {
        const s = input[ch][i];
        sumAcrossChannels += s * s;
      }
      this.sumSquares += sumAcrossChannels / channelCount;
      this.count++;

      if (this.count >= this.blockSize) {
        const meanSquare = this.sumSquares / this.count;
        this.port.postMessage({ meanSquare });
        this.sumSquares = 0;
        this.count = 0;
      }
    }
    return true;
  }
}

registerProcessor("loudness-meter-processor", LoudnessMeterProcessor);