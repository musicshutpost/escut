// Hands microphone sound to the page in blocks, each with its exact place on the audio clock.
const SIZE = 2048;
registerProcessor('escut-recorder', class extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(SIZE); this.n = 0; }
  process([input]) {
    const samples = input[0];
    // A microphone that is just starting has no channels yet; that time still counts.
    for (let i = 0; i < 128; i++) {
      if (this.n === 0) this.frame = currentFrame + i;
      this.block[this.n++] = samples ? samples[i] : 0;
      if (this.n === SIZE) {
        this.port.postMessage({ frame: this.frame, samples: this.block }, [this.block.buffer]);
        this.block = new Float32Array(SIZE);
        this.n = 0;
      }
    }
    return true;
  }
});
