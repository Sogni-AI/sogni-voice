import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';

const settings = { enabled: true, timeout: 60000, daemonStartupTimeout: 60000, preWarmDaemon: false };

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('../../../src/config/index.js', () => ({
  config: { transcription: settings, qwenAsr: { ...settings, pythonPath: 'python3' }, mossTranscribeDiarize: settings },
}));

describe.each([
  ['transcription', 'TranscriptionService'],
  ['qwenAsr', 'QwenASRService'],
  ['mossTranscribeDiarize', 'MossTranscribeDiarizeService'],
])('%s', (module, className) => {
  let service;
  let answer;

  beforeEach(async () => {
    vi.resetModules();
    const { spawn } = await import('node:child_process');
    spawn.mockImplementation(() => {
      const child = new EventEmitter();
      child.stdout = new Readable({ read() {} });
      child.stderr = new Readable({ read() {} });
      const reply = (message) => child.stdout.push(`${JSON.stringify(message)}\n`);
      child.stdin = new Writable({
        write(chunk, _encoding, callback) {
          reply({ id: JSON.parse(chunk).id, success: false, ...answer });
          callback();
        },
      });
      queueMicrotask(() => reply({ status: 'ready' }));
      return child;
    });
    service = new (await import(`../../../src/services/${module}.js`))[className]();
  });

  it('passes on why a recording was refused as a 400', async () => {
    answer = { error: 'This recording is longer than 4 hours.', invalid_input: true };
    await expect(service.transcribe('/tmp/a.wav')).rejects.toMatchObject({
      isBoom: true,
      message: 'This recording is longer than 4 hours.',
      output: { statusCode: 400 },
    });
  });

  it('keeps reporting a failed engine as before', async () => {
    answer = { error: 'out of memory' };
    const error = await service.transcribe('/tmp/a.wav').catch((reason) => reason);
    expect(error.message).toBe('out of memory');
    expect(error.isBoom).toBeUndefined();
  });
});
