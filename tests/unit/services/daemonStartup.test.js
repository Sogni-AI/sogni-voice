import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';

const settings = {
  enabled: true, pythonPath: 'python3', timeout: 60000, daemonStartupTimeout: 60000, preWarmDaemon: false,
};

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('../../../src/config/index.js', () => ({
  config: { transcription: settings, qwenAsr: settings, mossTranscribeDiarize: settings, diarization: settings },
}));

describe.each([
  ['transcription', 'TranscriptionService', 'transcribe'],
  ['qwenAsr', 'QwenASRService', 'transcribe'],
  ['mossTranscribeDiarize', 'MossTranscribeDiarizeService', 'transcribe'],
  ['diarization', 'DiarizationService', 'diarize'],
])('%s requests while the engine starts', (module, className, method) => {
  let service;
  let engines;

  beforeEach(async () => {
    vi.resetModules();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    engines = [];
    const { spawn } = await import('node:child_process');
    spawn.mockImplementation(() => {
      const engine = new EventEmitter();
      engine.stdout = new Readable({ read() {} });
      engine.stderr = new Readable({ read() {} });
      engine.reply = (message) => engine.stdout.push(`${JSON.stringify(message)}\n`);
      engine.stdin = new Writable({
        write(chunk, _encoding, callback) {
          engine.reply({ id: JSON.parse(chunk).id, success: true, text: 'hello', turns: [] });
          callback();
        },
      });
      engine.kill = vi.fn();
      engines.push(engine);
      return engine;
    });
    service = new (await import(`../../../src/services/${module}.js`))[className]();
  });

  it('share one engine', async () => {
    const answers = [service.initialize(), service[method]('/tmp/a.wav'), service[method]('/tmp/b.wav')];
    await new Promise((resolve) => setImmediate(resolve));
    expect(engines).toHaveLength(1);
    engines[0].reply({ status: 'ready' });
    await expect(Promise.all(answers)).resolves.toHaveLength(3);
    expect(engines).toHaveLength(1);
  });

  it('get a new engine after one failed to start or stopped', async () => {
    const failed = service[method]('/tmp/a.wav');
    await new Promise((resolve) => setImmediate(resolve));
    engines[0].reply({ status: 'error', error: 'no memory' });
    await expect(failed).rejects.toThrow('no memory');
    engines[0].emit('close', 1);

    const answered = service[method]('/tmp/b.wav');
    await new Promise((resolve) => setImmediate(resolve));
    engines[1].reply({ status: 'ready' });
    await answered;
    engines[1].emit('close', 1);

    const again = service[method]('/tmp/c.wav');
    await new Promise((resolve) => setImmediate(resolve));
    engines[2].reply({ status: 'ready' });
    await again;
    expect(engines).toHaveLength(3);
  });

  it('get an engine after a start that created no process', async () => {
    const { spawn } = await import('node:child_process');
    spawn.mockImplementationOnce(() => { throw new Error('spawn ENOMEM'); });
    await expect(service[method]('/tmp/a.wav')).rejects.toThrow('ENOMEM');

    const answers = [service[method]('/tmp/b.wav'), service[method]('/tmp/c.wav')];
    await new Promise((resolve) => setImmediate(resolve));
    expect(engines).toHaveLength(1);
    engines[0].reply({ status: 'ready' });
    await expect(Promise.all(answers)).resolves.toHaveLength(2);
    expect(engines).toHaveLength(1);
  });

  it('are answered when the engine dies as one is sent, and the server stays up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const request = service[method]('/tmp/a.wav');
    await new Promise((resolve) => setImmediate(resolve));
    expect(engines[0].stdin.listenerCount('error')).toBeGreaterThan(0);
    engines[0].stdin._write = (_chunk, _encoding, callback) => callback(new Error('write EPIPE'));
    engines[0].reply({ status: 'ready' });
    const failed = expect(request).rejects.toThrow(/terminated/);
    await vi.waitFor(() => expect(engines[0].stdin.errored).toBeTruthy());
    engines[0].emit('close', null);
    await failed;
  });

  it('share one engine even when the last one failed and has not exited yet', async () => {
    const failed = service[method]('/tmp/a.wav');
    await new Promise((resolve) => setImmediate(resolve));
    engines[0].reply({ status: 'error', error: 'no memory' });
    await expect(failed).rejects.toThrow('no memory');

    const early = service[method]('/tmp/b.wav').catch((error) => error);
    await new Promise((resolve) => setImmediate(resolve));
    engines[0].emit('close', 1);
    const late = service[method]('/tmp/c.wav');
    await new Promise((resolve) => setImmediate(resolve));
    expect(engines).toHaveLength(2);
    engines[1].reply({ status: 'ready' });
    await Promise.all([early, late]);
  });
});
