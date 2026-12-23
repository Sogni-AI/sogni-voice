import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Hapi from '@hapi/hapi';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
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
const pocket = vi.hoisted(() => ({
  pythonPath: 'python3', initialize: vi.fn(), createVoiceClone: vi.fn(),
  voiceCloneExists: async () => true, getVoiceClonePath: vi.fn(),
}));
const qwen = vi.hoisted(() => ({
  pythonPath: 'python3', initialize: vi.fn(), supportsFeature: () => true, createVoiceClone: vi.fn(),
  voiceCloneExists: async () => true, resolveVoiceClonePath: vi.fn(),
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
const available = exists('ffmpeg', '-version') && exists('zip', '-v') && exists('python3', '-V');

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
    // The NVIDIA image has no unzip program, so an import must not need one.
    mkdirSync(at('bin'));
    writeFileSync(at('bin/unzip'), '#!/bin/sh\nexit 127\n', { mode: 0o755 });
    vi.stubEnv('PATH', `${at('bin')}:${process.env.PATH}`);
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
    vi.unstubAllEnvs();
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
    await unpackZip(zip('voice.zip', 'reference.wav', 'metadata.json'), at('voice'), 'python3');
    expect(readdirSync(at('voice')).sort()).toEqual(['metadata.json', 'reference.wav']);
    expect(readFileSync(at('voice/reference.wav'))).toEqual(readFileSync(at('reference.wav')));

    writeFileSync(at('big.wav'), Buffer.alloc(61 * 1024 * 1024));
    await expect(unpackZip(zip('big.zip', 'big.wav'), at('big'), 'python3')).rejects.toMatchObject({
      message: 'Invalid ZIP file: it holds more than 60 MB', output: { statusCode: 400 },
    });
    expect(statSync(at('big/big.wav')).size).toBeLessThanOrEqual(60 * 1024 * 1024);
  });

  it.each([
    ['is damaged inside', (bytes) => { bytes[bytes.length >> 1] ^= 1; return bytes; }],
    ['is cut off', (bytes) => bytes.subarray(0, bytes.length - 100)],
    ['is no archive at all', () => Buffer.from('PK..not a zip')],
  ])('refuses an import that %s', async (_name, change) => {
    clip('reference.wav', 6);
    writeFileSync(at('bad.zip'), change(readFileSync(zip('voice.zip', 'reference.wav'))));
    expect(await send('/pocket-tts/voices/clone/import', 'file', at('bad.zip')))
      .toMatchObject({ status: 500, body: { message: 'An internal server error occurred' } });
    expect(created).toEqual([]);
  });

  it.each([
    ['a symbolic link', `link = zipfile.ZipInfo("reference.wav")
    link.external_attr = 0o120777 << 16
    archive.writestr(link, "other.wav")`, 400, 'Invalid ZIP file: symbolic links are not allowed'],
    ['a name that leads out of the folder', 'archive.writestr("../outside.wav", b"sound")', 500,
      'An internal server error occurred'],
  ])('refuses an import with %s', async (_name, entry, status, message) => {
    run('python3', ['-c', `import zipfile\nwith zipfile.ZipFile("odd.zip", "w") as archive:\n    ${entry}`]);
    expect(await send('/pocket-tts/voices/clone/import', 'file', at('odd.zip')))
      .toMatchObject({ status, body: { message } });
    await expect(unpackZip(at('odd.zip'), at('odd'), 'python3')).rejects.toThrow();
    expect(existsSync(at('outside.wav'))).toBe(false);
    expect(created).toEqual([]);
  });

  it('takes back the voices that its download routes export', async () => {
    const back = async (engine) => {
      const response = await fetch(`${server.info.uri}/${engine}/voices/clone/voice/download`, {
        headers: { 'x-api-key': 'test-key' },
      });
      expect(response.status).toBe(200);
      writeFileSync(at('export.zip'), Buffer.from(await response.arrayBuffer()));
      return send(`/${engine}/voices/clone/import`, 'file', at('export.zip'));
    };
    clip('reference.wav', 6);
    writeFileSync(at('metadata.json'), '{"clone_id":"voice"}');
    pocket.getVoiceClonePath.mockReturnValue(directory);
    expect(await back('pocket-tts')).toMatchObject({ status: 200, body: { cloneId: 'voice' } });
    expect(created).toEqual([6]);

    const voice = readFileSync(at('reference.wav'));
    writeFileSync(at('voice.safetensors'), voice);
    qwen.resolveVoiceClonePath.mockResolvedValue(at('voice.safetensors'));
    let imported;
    qwen.importVoiceClone.mockImplementation(async (path, cloneId) => {
      imported = readFileSync(path);
      return { cloneId };
    });
    expect(await back('qwen-tts')).toMatchObject({ status: 200, body: { cloneId: 'voice' } });
    expect(imported).toEqual(voice);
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
