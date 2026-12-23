import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { WebSocket } from 'ws';

const services = vi.hoisted(() => ({
  generateVoiceClone: vi.fn(),
  deleteVoiceClone: vi.fn(),
  transcribe: vi.fn(),
}));

vi.mock('../../src/config/index.js', async (importOriginal) => {
  const { config } = await importOriginal();
  return {
    config: {
      ...config,
      server: { port: 0, host: '127.0.0.1', corsOrigins: ['https://app.example.com'] },
      auth: { excludePaths: ['/health', '/auth/status'] },
      transcription: { ...config.transcription, enabled: true, realtimeEnabled: true },
      nemotron: { ...config.nemotron, enabled: true },
      diarization: { ...config.diarization, enabled: false },
      fishTts: { ...config.fishTts, enabled: true },
      drama3Tts: { ...config.drama3Tts, enabled: true },
      pocketTts: { ...config.pocketTts, enabled: true },
      qwenTts: { ...config.qwenTts, enabled: true },
      upload: { maxFileSizeBytes: 100 * 1024 * 1024, transcribeMaxBytes: 25 * 1024 * 1024 },
    },
  };
});

vi.mock('../../src/services/fishTts.js', () => ({ fishTtsService: services }));
vi.mock('../../src/services/drama3Tts.js', () => ({ drama3TtsService: services }));
vi.mock('../../src/services/pocketTts.js', () => ({
  pocketTtsService: { ...services, initialize: vi.fn() },
}));
vi.mock('../../src/services/qwenTts.js', () => ({
  qwenTtsBaseService: { ...services, initialize: vi.fn(), supportsFeature: () => true },
  qwenTtsCustomVoiceService: {},
  qwenTtsVoiceDesignService: {},
}));
vi.mock('../../src/services/transcription.js', () => ({ transcriptionService: services }));

import { config } from '../../src/config/index.js';
import { initServer } from '../../src/server.js';

const SPEECH = '/fish-tts/voices/clone/narrator/generate';
const MAIN = { 'x-api-key': 'main-key' };
const LIMITED = { 'x-api-key': 'limited-key' };
const from = (address, headers = LIMITED) => ({ ...headers, 'x-client-ip': address });

const wav = (bytes = 64) => {
  const buffer = Buffer.alloc(bytes);
  buffer.write('RIFF', 0);
  buffer.write('WAVE', 8);
  return buffer;
};

describe('Limited API key', () => {
  let server;

  const start = async (auth = {}) => {
    await server?.stop();
    Object.assign(config.auth, {
      enabled: true,
      apiKey: 'main-key',
      dangerouslyAllowImports: false,
      dangerouslyAllowVoiceCloning: false,
      limitedApiKey: 'limited-key',
      limitedVoices: ['fish-tts/narrator', 'pocket-tts/narrator', 'qwen-tts/narrator'],
      limitedDailyCharacters: 1000,
      limitedDailyUploadBytes: 1024 * 1024,
      clientIpHeader: 'x-client-ip',
      ...auth,
    });
    server = await initServer();
  };

  const speak = (headers, { url = SPEECH, text = 'Hello there.' } = {}) => (
    server.inject({ method: 'POST', url, headers, payload: { text } })
  );

  const upload = (url, headers, { bytes, fields = {}, encode = (body) => body } = {}) => {
    const body = Buffer.concat([
      ...Object.entries(fields).map(([name, value]) => Buffer.from(
        `--limited\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )),
      Buffer.from('--limited\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\n'
        + 'Content-Type: audio/wav\r\n\r\n'),
      wav(bytes),
      Buffer.from('\r\n--limited--\r\n'),
    ]);
    return server.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'multipart/form-data; boundary=limited', ...headers },
      payload: encode(body),
    });
  };
  const transcribe = (headers, options) => upload('/transcribe', headers, options);

  beforeEach(async () => {
    services.generateVoiceClone.mockReset().mockImplementation(async (text, { outputPath }) => {
      writeFileSync(outputPath, wav());
      return { outputPath, duration: 1 };
    });
    services.deleteVoiceClone.mockReset().mockResolvedValue({ cloneId: 'narrator' });
    services.transcribe.mockReset().mockResolvedValue({ text: 'Hello there.' });
    await start();
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await server?.stop();
    server = null;
  });

  describe('access', () => {
    it.each([
      ['X-API-Key', LIMITED],
      ['Authorization', { authorization: 'Bearer limited-key' }],
    ])('transcribes and speaks with a listed voice through %s', async (_name, headers) => {
      expect((await transcribe(headers)).result).toMatchObject({ transcript: 'Hello there.' });
      expect((await transcribe(headers, { fields: { engine: 'parakeet' } })).statusCode).toBe(200);

      const speech = await speak(headers);
      expect(speech.statusCode).toBe(200);
      expect(speech.headers['content-type']).toBe('audio/wav');
    });

    it.each(['pocket-tts', 'qwen-tts'])('speaks with a listed %s voice', async (engine) => {
      const response = await speak(LIMITED, { url: `/${engine}/voices/clone/narrator/generate` });
      expect(response.statusCode).toBe(200);
    });

    it.each([
      ['another voice', '/fish-tts/voices/clone/somebody/generate'],
      ['another engine', '/drama3-tts/voices/clone/narrator/generate'],
    ])('does not speak with %s', async (_name, url) => {
      expect((await speak(LIMITED, { url })).statusCode).toBe(403);
      expect(services.generateVoiceClone).not.toHaveBeenCalled();
      expect((await speak(MAIN, { url })).statusCode).toBe(200);
    });

    it('transcribes with the default engine only', async () => {
      const response = await transcribe(LIMITED, { fields: { engine: 'nemotron' } });
      expect(response.statusCode).toBe(403);
    });

    it.each([false, true])(
      'is refused on every other route when public voice cloning is %s',
      async (dangerouslyAllowVoiceCloning) => {
        await start({ dangerouslyAllowVoiceCloning });
        const allowed = [
          'post /transcribe',
          ...config.auth.limitedVoices.map((entry) => `post /${entry.replace('/', '/voices/clone/')}/generate`),
        ];
        const others = server.table()
          .filter((route) => server.auth.lookup(route))
          .map(({ method, path }) => `${method} ${path.replace(/\{\w+\}/g, 'narrator')}`)
          .filter((route) => !allowed.includes(route));

        expect(others).toContain('delete /fish-tts/voices/clone/narrator');
        expect(others).toContain('get /fish-tts/voices');

        for (const route of others) {
          const [method, url] = route.split(' ');
          const { statusCode } = await server.inject({ method, url, headers: LIMITED });
          expect(`${route}: ${statusCode}`).toBe(`${route}: 403`);
        }
        expect(services.deleteVoiceClone).not.toHaveBeenCalled();
      },
    );

    it('is refused on another method of an allowed path', async () => {
      server.route({ method: 'DELETE', path: '/transcribe', handler: () => 'deleted' });
      const remove = (headers) => server.inject({ method: 'DELETE', url: '/transcribe', headers });
      expect((await remove(LIMITED)).statusCode).toBe(403);
      expect((await remove(MAIN)).statusCode).toBe(200);
    });

    it.each(['/pocket-tts/voices/clone/import', '/qwen-tts/voices/clone/import'])(
      'does not import voices through %s',
      async (url) => {
        expect((await upload(url, LIMITED)).statusCode).toBe(401);
      },
    );

    it('does not open live transcription', async () => {
      await server.start();
      const url = `ws://127.0.0.1:${server.info.port}/v1/realtime/transcription`;
      const connect = (headers) => new Promise((resolve) => {
        const socket = new WebSocket(url, { headers });
        socket.on('error', () => {});
        socket.once('open', () => { socket.close(); resolve('open'); });
        socket.once('unexpected-response', (_request, response) => { response.resume(); resolve(response.statusCode); });
      });
      expect(await connect(LIMITED)).toBe(401);
      expect(await connect(MAIN)).toBe('open');
    });

    it('leaves the main key and unknown keys as they were', async () => {
      const remove = (headers) => server.inject({
        method: 'DELETE', url: '/fish-tts/voices/clone/narrator', headers,
      });
      expect((await remove(MAIN)).statusCode).toBe(200);
      expect((await remove({})).result.message).toMatch(/^Missing API key/);
      expect((await remove({ 'x-api-key': 'other-key' })).result.message).toBe('Invalid API key');
    });

    it('does not exist until it is configured', async () => {
      await start({ limitedApiKey: null, limitedVoices: [] });
      expect((await speak(LIMITED)).statusCode).toBe(401);
      expect((await transcribe(LIMITED)).statusCode).toBe(401);
      expect((await speak(MAIN)).statusCode).toBe(200);
    });
  });

  describe('daily amounts', () => {
    it('stops speech at the character limit, per client', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const text = 'a'.repeat(400);
      expect((await speak(from('192.0.2.1'), { text })).statusCode).toBe(200);
      expect((await speak(from('192.0.2.1'), { text })).statusCode).toBe(200);

      const refused = await speak(
        { ...from('192.0.2.1'), origin: 'https://app.example.com' },
        { text },
      );
      expect(refused.statusCode).toBe(429);
      expect(refused.result.message).toBe('Daily limit reached. Please try again later.');
      expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(86400);
      expect(refused.headers['access-control-allow-origin']).toBe('https://app.example.com');
      expect(services.generateVoiceClone).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls).toEqual([[`Daily limit reached for 192.0.2.1 on ${SPEECH}`]]);

      expect((await speak(from('192.0.2.1'), { text: 'a'.repeat(200) })).statusCode).toBe(200);
      expect((await speak(from('192.0.2.2'), { text })).statusCode).toBe(200);
      expect((await transcribe(from('192.0.2.1'))).statusCode).toBe(200);
      expect((await speak(from('192.0.2.1', MAIN), { text: 'a'.repeat(5000) })).statusCode).toBe(200);
    });

    it('counts a short text as 100 characters and a small file as 100 KB', async () => {
      for (let count = 0; count < 10; count += 1) {
        expect((await speak(from('192.0.2.1'), { text: 'Hi' })).statusCode).toBe(200);
        expect((await transcribe(from('192.0.2.1'))).statusCode).toBe(200);
      }
      expect((await speak(from('192.0.2.1'), { text: 'Hi' })).statusCode).toBe(429);
      expect((await transcribe(from('192.0.2.1'))).statusCode).toBe(429);
    });

    it('stops uploads at the size limit, per client', async () => {
      const bytes = 600 * 1024;
      expect((await transcribe(from('192.0.2.1'), { bytes })).statusCode).toBe(200);
      expect((await transcribe(from('192.0.2.1'), { bytes })).statusCode).toBe(429);
      expect(services.transcribe).toHaveBeenCalledTimes(1);

      expect((await transcribe(from('192.0.2.2'), { bytes })).statusCode).toBe(200);
      expect((await transcribe(from('192.0.2.1', MAIN), { bytes })).statusCode).toBe(200);
    });

    it.each([
      ['has no declared size', { headers: { 'transfer-encoding': 'chunked', 'content-length': undefined } }],
      ['is compressed', { headers: { 'content-encoding': 'gzip' }, encode: gzipSync }],
    ])('counts an upload that %s as the largest one', async (_name, { headers, encode }) => {
      const send = () => transcribe({ ...from('192.0.2.1'), ...headers }, { encode });
      expect((await send()).statusCode).toBe(429);

      await start({ limitedDailyUploadBytes: 25 * 1024 * 1024 });
      expect((await send()).statusCode).toBe(200);
      expect((await send()).statusCode).toBe(429);
    });

    it('does not count refused or invalid requests', async () => {
      await speak(from('192.0.2.1'), { text: 'a'.repeat(5001) });
      await speak(from('192.0.2.1'), { url: '/fish-tts/voices/clone/somebody/generate', text: 'a'.repeat(900) });
      await speak(from('192.0.2.1'), { text: 'a'.repeat(1001) });
      expect(services.generateVoiceClone).not.toHaveBeenCalled();
      expect((await speak(from('192.0.2.1'), { text: 'a'.repeat(1000) })).statusCode).toBe(200);
    });

    it('starts again the next day', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-01T23:59:00Z') });
      const text = 'a'.repeat(1000);
      expect((await speak(from('192.0.2.1'), { text })).statusCode).toBe(200);

      const refused = await speak(from('192.0.2.1'), { text });
      expect(refused.statusCode).toBe(429);
      expect(Number(refused.headers['retry-after'])).toBe(60);

      vi.setSystemTime(new Date('2026-03-02T00:00:00Z'));
      expect((await speak(from('192.0.2.1'), { text })).statusCode).toBe(200);
    });

    it('counts by connection when no address header is configured', async () => {
      await start({ clientIpHeader: null });
      const text = 'a'.repeat(1000);
      expect((await speak(from('192.0.2.1'), { text })).statusCode).toBe(200);
      expect((await speak(from('192.0.2.2'), { text })).statusCode).toBe(429);
    });
  });

  describe('startup', () => {
    it('refuses the same value for both keys', async () => {
      await expect(start({ limitedApiKey: 'main-key' }))
        .rejects.toThrow('AUTH_LIMITED_API_KEY must be different from AUTH_API_KEY');
    });

    it.each(['narrator', 'fish/narrator', 'fish-tts/'])('refuses the voice entry "%s"', async (entry) => {
      await expect(start({ limitedVoices: [entry] }))
        .rejects.toThrow('AUTH_LIMITED_VOICES has no matching route');
    });
  });

  it('keeps running after a damaged compressed upload', async () => {
    const damaged = (url) => server.inject({
      method: 'POST',
      url,
      headers: { ...MAIN, 'content-type': 'multipart/form-data; boundary=limited', 'content-encoding': 'gzip' },
      payload: 'not compressed',
    });
    expect((await damaged(SPEECH)).statusCode).toBe(415);
    expect((await damaged('/transcribe')).statusCode).toBe(400);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect((await speak(MAIN)).statusCode).toBe(200);
  });
});
