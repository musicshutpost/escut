import { utilityProcess } from 'electron';
import path from 'node:path';

/** One recognition at a time. Every request waits for the worker's answer, which also keeps memory use flat. */
export class Speech {
  constructor(modelsDir, onProgress) { Object.assign(this, { modelsDir, onProgress }); }

  ask(message) {
    return new Promise((resolve, reject) => {
      if (!this.worker) { reject(new Error('Speech recognition is not running.')); return; }
      this.pending = { resolve, reject };
      this.worker.postMessage(message);
    });
  }

  settle(how, value) { const p = this.pending; this.pending = null; p?.[how](value); }

  open(language) {
    if (!['ru', 'auto'].includes(language)) throw new Error('Unknown language');
    this.cancel();
    const worker = this.worker = utilityProcess.fork(path.join(import.meta.dirname, 'speech-worker.cjs'), [], { serviceName: 'ESCUT speech' });
    worker.on('message', m => {
      if (worker !== this.worker) return;
      if (m.type === 'progress') this.onProgress(m);
      else if (m.type === 'error') this.settle('reject', new Error(m.message));
      else this.settle('resolve', m.segments);
    });
    worker.on('exit', () => {
      if (worker !== this.worker) return;
      this.worker = null;
      this.settle('reject', new Error('Speech recognition stopped unexpectedly. The computer may be short of memory.'));
    });
    return this.ask({ type: 'open', language, root: this.modelsDir });
  }

  hear(samples) { return this.ask({ type: 'audio', samples }); }

  async finish() {
    try { return await this.ask({ type: 'finish' }); } finally { this.cancel(); }
  }

  cancel() {
    const worker = this.worker;
    this.worker = null;
    this.settle('reject', new Error('Cancelled'));
    worker?.kill();
  }
}
