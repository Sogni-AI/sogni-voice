import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Hapi from '@hapi/hapi';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../../src/config/index.js', () => ({
  config: {
    auth: { enabled: true, apiKey: 'test-key' },
    upload: { maxFileSizeBytes: 30 * 1024 * 1024 },
    pocketTts: { enabled: true, defaultVoice: 'alba' },
    qwenTts: { enabled: true, defaultVoice: 'Ryan', defaultLanguage: 'English' },
  },
}));
const pocket = vi.hoisted(() => ({ initialize: vi.fn(), createVoiceClone: vi.fn() }));
const qwen = vi.hoisted(() => ({
  initialize: vi.fn(), supportsFeature: () => true, createVoiceClone: vi.fn(),
  validateVoiceClone: vi.fn(async () => ({ valid: true })), importVoiceClone: vi.fn(),
}));
vi.mock('../../src/services/pocketTts.js', () => ({ pocketTtsService: pocket }));
vi.mock('../../src/services/qwenTts.js', () => ({
  qwenTtsBaseService: qwen, qwenTtsCustomVoiceService: {}, qwenTtsVoiceDesignService: {},
}));

import { pocketTtsRoutes } from '../../src/routes/pocketTts.js';
import { qwenTtsRoutes } from '../../src/routes/qwenTts.js';
import { convertReferenceAudio, unpackZip } from '../../src/utils/cloneUploads.js';

const exists = (command, ...args) => spawnSync(command, args).status === 0;
const available = exists('ffmpeg', '-version') && exists('zip', '-v') && exists('unzip', '-v');

describe.skipIf(!available)('uploads for a voice clone', () => {
  let directory;
  let server;
  let created;
  const at = (name) => join(directory, name);
  const run = (command, args) => {
    const { status, stderr } = spawnSync(command, args, { cwd: directory, encoding: 'utf8' });
    if (status !== 0) throw new Error(stderr);
  };
  const clip = (name, seconds, timestamps = 'TS') => {
    run('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `anoisesrc=r=24000:a=0.1:d=${seconds}`,
      '-c:a', name.endsWith('.wav') ? 'pcm_s16le' : 'flac', '-bsf:a', `setts=ts='${timestamps}'`, at(name)]);
    return at(name);
  };
  const zip = (name, ...files) => { run('zip', ['-q', name, ...files]); return at(name); };
  const wavSeconds = (path) => (statSync(path).size - 78) / 48000;
  const send = async (path, field, file, fields = {}) => {
    const body = new FormData();
    body.append(field, new Blob([readFileSync(file)]), 'upload');
    for (const [name, value] of Object.entries(fields)) body.append(name, value);
    const response = await fetch(`${server.info.uri}${path}`, {
      method: 'POST', body, headers: { 'x-api-key': 'test-key' },
    });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'clone-uploads-'));
    server = Hapi.server({ host: '127.0.0.1', port: 0 });
    server.route([...pocketTtsRoutes, ...qwenTtsRoutes]);
    await server.start();
  });

  beforeEach(() => {
    created = [];
    const create = async (wavPath, ...rest) => {
      created.push(wavSeconds(wavPath));
      return { cloneId: rest.at(-1) };
    };
    pocket.createVoiceClone.mockImplementation(create);
    qwen.createVoiceClone.mockImplementation(create);
    qwen.importVoiceClone.mockImplementation(async (_path, cloneId) => ({ cloneId }));
  });

  afterAll(async () => {
    await server?.stop({ timeout: 0 });
    rmSync(directory, { recursive: true, force: true });
  });

  it('keeps every second of a reference of up to five minutes', async () => {
    for (const seconds of [6, 300]) {
      await convertReferenceAudio(clip('fits.flac', seconds), at('fits-24k.wav'), 24000);
      expect(wavSeconds(at('fits-24k.wav'))).toBe(seconds);
    }
  });

  it.each([
    ['ordinary timestamps', 'TS'],
    ['timestamps that never advance', '0'],
  ])('stops soon after five minutes, with %s', async (_name, timestamps) => {
    const upload = clip('long.mka', 1200, timestamps);
    await expect(convertReferenceAudio(upload, at('long.wav'), 24000)).rejects.toMatchObject({
      message: 'Reference audio must be 5 minutes or shorter', output: { statusCode: 400 },
    });
    expect(wavSeconds(at('long.wav'))).toBeLessThan(320);
  });

  it('unpacks an archive by what it holds, not by how small it is packed', async () => {
    writeFileSync(at('metadata.json'), '{"clone_id":"voice"}');
    clip('reference.wav', 6);
    await unpackZip(zip('voice.zip', 'reference.wav', 'metadata.json'), at('voice'));
    expect(readdirSync(at('voice')).sort()).toEqual(['metadata.json', 'reference.wav']);

    writeFileSync(at('big.wav'), Buffer.alloc(61 * 1024 * 1024));
    await expect(unpackZip(zip('big.zip', 'big.wav'), at('big'))).rejects.toMatchObject({
      message: 'Invalid ZIP file: it holds more than 60 MB', output: { statusCode: 400 },
    });
    expect(() => readdirSync(at('big'))).toThrow(/ENOENT/);
  });

  it.each([
    ['/pocket-tts/voices/clone', 'audio', { cloneId: 'voice' }],
    ['/qwen-tts/voices/clone', 'audio', { cloneId: 'voice', transcript: 'hello' }],
  ])('%s takes an ordinary clip and refuses one over five minutes', async (path, field, fields) => {
    expect(await send(path, field, clip('short.flac', 6), fields))
      .toMatchObject({ status: 200, body: { success: true, cloneId: 'voice' } });
    expect(await send(path, field, clip('long.flac', 330), fields))
      .toMatchObject({ status: 400, body: { message: 'Reference audio must be 5 minutes or shorter' } });
    expect(created).toEqual([6]);
  });

  it('imports a Pocket voice and refuses one that is too long or too large', async () => {
    const path = '/pocket-tts/voices/clone/import';
    clip('reference.wav', 6);
    expect(await send(path, 'file', zip('voice-ok.zip', 'reference.wav'), { cloneId: 'voice' }))
      .toMatchObject({ status: 200, body: { cloneId: 'voice' } });
    clip('reference.wav', 330);
    expect(await send(path, 'file', zip('voice-long.zip', 'reference.wav')))
      .toMatchObject({ status: 400, body: { message: 'Reference audio must be 5 minutes or shorter' } });
    writeFileSync(at('reference.wav'), Buffer.alloc(61 * 1024 * 1024));
    expect(await send(path, 'file', zip('voice-big.zip', 'reference.wav')))
      .toMatchObject({ status: 400, body: { message: 'Invalid ZIP file: it holds more than 60 MB' } });
    expect(created).toEqual([6]);
  });

  it('imports a Qwen voice and refuses an archive that is too large', async () => {
    const path = '/qwen-tts/voices/clone/import';
    writeFileSync(at('voice.safetensors'), Buffer.alloc(1024 * 1024));
    expect(await send(path, 'file', zip('qwen-ok.zip', 'voice.safetensors')))
      .toMatchObject({ status: 200, body: { cloneId: 'voice' } });
    writeFileSync(at('voice.safetensors'), Buffer.alloc(61 * 1024 * 1024));
    expect(await send(path, 'file', zip('qwen-big.zip', 'voice.safetensors')))
      .toMatchObject({ status: 400, body: { message: 'Invalid ZIP file: it holds more than 60 MB' } });
    expect(qwen.importVoiceClone).toHaveBeenCalledTimes(1);
  });
});
