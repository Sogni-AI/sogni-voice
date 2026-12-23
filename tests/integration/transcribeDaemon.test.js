import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Hapi from '@hapi/hapi';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const python = spawnSync('python3', ['-c', 'import sys, numpy; print(sys.executable)'], { encoding: 'utf8' });
const available = python.status === 0 && spawnSync('ffmpeg', ['-version']).status === 0;

vi.mock('../../src/config/index.js', () => {
  const engine = { enabled: true, timeout: 60000, daemonStartupTimeout: 60000, preWarmDaemon: false };
  return { config: {
    server: { corsOrigins: [] },
    auth: { enabled: false },
    upload: { transcribeMaxBytes: 25 * 1024 * 1024 },
    transcription: {
      ...engine,
      backend: 'transformers',
      pythonPath: python.stdout.trim(),
      modelId: 'test-model',
      modelRevision: 'test-revision',
      realtimeEnabled: false,
      realtimeMaxSeconds: 300,
      realtimeMaxChunkBytes: 256 * 1024,
      realtimeContextLeft: 256,
      realtimeContextRight: 256,
      realtimeDepth: 1,
    },
    qwenAsr: { ...engine, enabled: false },
    diarization: { ...engine, enabled: false },
  } };
});

// The real route, service and daemon script; only torch and transformers are stand-ins.
describe.skipIf(!available)('POST /transcribe with the NVIDIA Parakeet daemon', { timeout: 20000 }, () => {
  const SECONDS_PER_WINDOW = 1;
  let directory;
  let log;
  let server;
  let service;
  let short;
  let long;

  const record = (name, seconds) => {
    const path = join(directory, name);
    const made = spawnSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', `anoisesrc=r=16000:a=0.1:d=${seconds}`, path,
    ], { encoding: 'utf8' });
    if (made.status !== 0) throw new Error(made.stderr);
    return new Blob([readFileSync(path)]);
  };
  const windows = (kind = '') => (existsSync(log) ? readFileSync(log, 'utf8') : '')
    .split('\n').filter((line) => line.startsWith(kind || 'text')).length;
  const send = async (recording, fields = {}, options = {}) => {
    const body = new FormData();
    body.append('file', recording, 'recording.wav');
    for (const [name, value] of Object.entries(fields)) body.append(name, value);
    const response = await fetch(`${server.info.uri}/transcribe`, { method: 'POST', body, ...options });
    return { status: response.status, body: await response.json() };
  };
  const samples = (transcript) => transcript.split(' ').reduce((sum, count) => sum + Number(count), 0);

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'transcribe-daemon-'));
    log = join(directory, 'windows.log');
    vi.stubEnv('PYTHONPATH', fileURLToPath(new URL('../fixtures/fake_models', import.meta.url)));
    vi.stubEnv('PARAKEET_CHUNK_DURATION', String(SECONDS_PER_WINDOW));
    vi.stubEnv('TRANSCRIBE_MAX_AUDIO_SECONDS', '60');
    vi.stubEnv('FAKE_MODEL_SECONDS', '0.03');
    vi.stubEnv('FAKE_MODEL_LOG', log);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    short = record('short.wav', 0.5);
    long = record('long.wav', 20);
    const { transcribeRoutes } = await import('../../src/routes/transcribe.js');
    ({ transcriptionService: service } = await import('../../src/services/transcription.js'));
    server = Hapi.server({ host: '127.0.0.1', port: 0 });
    server.route(transcribeRoutes);
    await server.start();
  });

  beforeEach(() => rmSync(log, { force: true }));

  afterAll(async () => {
    await server?.stop({ timeout: 0 });
    await service?.shutdown();
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });

  it('transcribes a long recording in full, with and without timestamps', async () => {
    const plain = await send(long);
    expect(plain.status).toBe(200);
    expect(samples(plain.body.transcript)).toBe(20 * 16000);

    const timed = await send(long, { wordTimestamps: 'true' });
    expect(timed.status).toBe(200);
    expect(samples(timed.body.timestamps.map(({ text }) => text).join(' '))).toBe(20 * 16000);
    expect(timed.body.timestamps.at(-1).end).toBe(20);
  });

  it('answers a recording over the limit with 400 and keeps serving', async () => {
    expect(await send(record('too-long.wav', 90))).toEqual({
      status: 400,
      body: {
        statusCode: 400,
        error: 'Bad Request',
        message: 'This recording is longer than 1 minutes. Split it into shorter parts.',
      },
    });
    expect(windows()).toBe(0);
    expect((await send(short)).body.transcript).toBe('8000');
  });

  it.each([
    ['the text', {}, 'text'],
    ['the timestamps', { timestamps: 'true' }, 'timestamps'],
  ])('stops working on %s of a long recording once its client is gone', async (_name, fields, kind) => {
    const client = new AbortController();
    const abandoned = send(long, fields, { signal: client.signal }).catch((error) => error.name);
    await vi.waitFor(() => expect(windows(kind)).toBeGreaterThan(0), { timeout: 10000 });
    client.abort();
    expect(await abandoned).toBe('AbortError');
    expect((await send(short)).status).toBe(200);
    expect(windows(kind)).toBeLessThan(15);
  });

  it.each([
    ['the text', {}, 'text'],
    ['the timestamps', { timestamps: 'true' }, 'timestamps'],
  ])('answers short recordings while it works on %s of a long one', async (_name, fields, kind) => {
    const answered = [];
    const track = (name, answer) => answer.then((value) => { answered.push(name); return value; });
    const first = track('long', send(long, fields));
    await vi.waitFor(() => expect(windows(kind)).toBeGreaterThan(0), { timeout: 10000 });
    const second = track('next long', send(record('next-long.wav', 5)));
    const quick = track('short', send(short));

    expect((await quick).body.transcript).toBe('8000');
    const { body } = await first;
    const text = body.transcript ?? body.timestamps.map((segment) => segment.text).join(' ');
    expect(samples(text)).toBe(20 * 16000);
    expect(samples((await second).body.transcript)).toBe(5 * 16000);
    expect(answered).toEqual(['short', 'long', 'next long']);
  });
});
