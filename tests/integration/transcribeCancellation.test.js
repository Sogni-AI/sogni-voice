import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Hapi from '@hapi/hapi';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';

vi.mock('node:child_process', () => ({ spawn: vi.fn(), execFile: vi.fn() }));
vi.mock('../../src/config/index.js', () => {
  const engine = {
    enabled: true, pythonPath: 'python3', timeout: 60000, daemonStartupTimeout: 60000, preWarmDaemon: false,
  };
  return { config: {
    auth: { enabled: false },
    upload: { transcribeMaxBytes: 25 * 1024 * 1024 },
    transcription: engine,
    qwenAsr: engine,
    mossTranscribeDiarize: engine,
    nemotron: { ...engine, backend: 'vllm' },
    diarization: { ...engine, enabled: false },
  } };
});

const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(64)]);

describe('transcription whose client is gone', () => {
  let server;
  let workers;
  let services;

  beforeEach(async () => {
    vi.resetModules();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    workers = [];
    const { spawn } = await import('node:child_process');
    spawn.mockImplementation(() => {
      const child = new EventEmitter();
      child.requests = [];
      child.stdout = new Readable({ read() {} });
      child.stderr = new Readable({ read() {} });
      child.stdin = new Writable({
        write(chunk, _encoding, callback) {
          const request = JSON.parse(chunk.toString());
          if (request.command === 'shutdown') setImmediate(() => child.emit('close', 0));
          else child.requests.push(request);
          callback();
        },
      });
      child.kill = vi.fn(() => { setImmediate(() => child.emit('close', null)); return true; });
      child.reply = (message) => child.stdout.push(`${JSON.stringify(message)}\n`);
      queueMicrotask(() => child.reply({ status: 'ready' }));
      workers.push(child);
      return child;
    });

    const { transcribeRoutes } = await import('../../src/routes/transcribe.js');
    const { qwenAsrRoutes } = await import('../../src/routes/qwenAsr.js');
    services = await Promise.all([
      ['transcription', 'transcriptionService'],
      ['qwenAsr', 'qwenAsrService'],
      ['mossTranscribeDiarize', 'mossTranscribeDiarizeService'],
      ['nemotron', 'nemotronService'],
    ].map(async ([module, name]) => (await import(`../../src/services/${module}.js`))[name]));
    server = Hapi.server({ host: '127.0.0.1', port: 0 });
    server.route([...transcribeRoutes, ...qwenAsrRoutes]);
    await server.start();
  });

  afterEach(async () => {
    await server.stop({ timeout: 0 });
    await Promise.all(services.map((service) => service.shutdown()));
  });

  const send = (path, fields) => {
    const body = new FormData();
    body.append('file', new Blob([wav]), 'recording.wav');
    for (const [name, value] of Object.entries(fields)) body.append(name, value);
    const client = new AbortController();
    const result = fetch(`${server.info.uri}${path}`, { method: 'POST', body, signal: client.signal })
      .then(async (response) => ({ status: response.status, body: await response.json() }))
      .catch((error) => error.name);
    return { client, result };
  };

  it.each([
    ['/transcribe', {}],
    ['/transcribe', { engine: 'qwen3' }],
    ['/transcribe', { engine: 'moss-td' }],
    ['/qwen-asr/align', { text: 'hello' }],
  ])('deletes the upload and keeps the engine for the others: %s %j', async (path, fields) => {
    const abandoned = send(path, fields);
    await vi.waitFor(() => expect(workers[0]?.requests).toHaveLength(1));
    const next = send(path, fields);
    await vi.waitFor(() => expect(workers[0].requests).toHaveLength(2));
    const [first, second] = workers[0].requests;
    expect(existsSync(first.audio_path)).toBe(true);

    abandoned.client.abort();
    expect(await abandoned.result).toBe('AbortError');
    await vi.waitFor(() => expect(existsSync(first.audio_path)).toBe(false));
    expect(existsSync(second.audio_path)).toBe(true);
    expect(workers[0].kill).not.toHaveBeenCalled();

    // What the engine still says about the first recording is of no use to anybody.
    workers[0].reply({ id: first.id, success: false, error: 'Audio file not found' });
    workers[0].reply({ id: second.id, success: true, text: 'hello', timestamps: [] });
    expect(await next.result).toMatchObject({ status: 200, body: { success: true } });
    expect(existsSync(second.audio_path)).toBe(false);
  });

  it('cancels a Nemotron request the way speech requests are cancelled', async () => {
    const { client, result } = send('/transcribe', { engine: 'nemotron' });
    await vi.waitFor(() => expect(workers[0]?.requests).toHaveLength(1));
    client.abort();
    expect(await result).toBe('AbortError');
    await vi.waitFor(() => expect(workers[0].kill).toHaveBeenCalledExactlyOnceWith('SIGKILL'));
  });
});
