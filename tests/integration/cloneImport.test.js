import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Hapi from '@hapi/hapi';
import { request as httpRequest } from 'node:http';

vi.mock('../../src/config/index.js', () => ({
  config: {
    auth: { enabled: true, apiKey: 'test-key' },
    upload: { maxFileSizeBytes: 100 * 1024 * 1024 },
    pocketTts: { enabled: true, defaultVoice: 'alba' },
    qwenTts: { enabled: true, defaultVoice: 'Ryan', defaultLanguage: 'English' },
  },
}));
vi.mock('../../src/services/pocketTts.js', () => ({ pocketTtsService: {} }));
vi.mock('../../src/services/qwenTts.js', () => ({
  qwenTtsBaseService: {},
  qwenTtsCustomVoiceService: {},
  qwenTtsVoiceDesignService: {},
}));

import { config } from '../../src/config/index.js';
import { pocketTtsRoutes } from '../../src/routes/pocketTts.js';
import { qwenTtsRoutes } from '../../src/routes/qwenTts.js';

const engines = [
  ['/pocket-tts/voices/clone/import', 'pocketTts'],
  ['/qwen-tts/voices/clone/import', 'qwenTts'],
];

describe('voice clone import', () => {
  let server;
  let client;

  beforeEach(async () => {
    config.auth.apiKey = 'test-key';
    config.pocketTts.enabled = true;
    config.qwenTts.enabled = true;
    server = Hapi.server({
      host: '127.0.0.1',
      port: 0,
      routes: { validate: { failAction: (request, h, error) => { throw error; } } },
    });
    server.route([...pocketTtsRoutes, ...qwenTtsRoutes]);
    await server.start();
  });

  afterEach(async () => {
    client?.destroy();
    await server.stop({ timeout: 0 });
  });

  // Announces an upload and sends only its first bytes, so any answer was
  // decided without the rest of the body.
  const startUpload = (path, headers = {}) => new Promise((resolve, reject) => {
    client = httpRequest(`${server.info.uri}${path}`, {
      method: 'POST',
      agent: false,
      headers: {
        'content-type': 'multipart/form-data; boundary=part',
        'content-length': 1024 * 1024,
        ...headers,
      },
    }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(body) }));
    });
    client.on('error', reject);
    client.write('--part\r\n');
  });

  it.each(engines)('answers %s without a key before the upload arrives', async (path) => {
    const { status, body } = await startUpload(path);
    expect(status).toBe(401);
    expect(body.message).toContain('Voice clone import requires a valid API key');
  }, 3000);

  it.each(engines)('answers %s with a wrong key before the upload arrives', async (path) => {
    const { status } = await startUpload(path, { 'x-api-key': 'other-key' });
    expect(status).toBe(401);
  }, 3000);

  it.each(engines)('answers %s before the upload arrives when imports are off', async (path) => {
    config.auth.apiKey = null;
    const { status, body } = await startUpload(path);
    expect(status).toBe(403);
    expect(body.message).toContain('Voice clone import is disabled');
  }, 3000);

  it.each(engines)('answers %s before the upload arrives when the engine is off', async (path, engine) => {
    config[engine].enabled = false;
    const { status, body } = await startUpload(path, { 'x-api-key': 'test-key' });
    expect(status).toBe(404);
    expect(body.message).toContain('is not enabled');
  }, 3000);

  it.each(engines)('reads the upload to %s when the key is right', async (path) => {
    const response = await server.inject({
      method: 'POST',
      url: path,
      headers: { 'content-type': 'multipart/form-data; boundary=part', authorization: 'Bearer test-key' },
      payload: '--part\r\ncontent-disposition: form-data; name="cloneId"\r\n\r\nnarrator\r\n--part--\r\n',
    });
    expect(response.statusCode).toBe(400);
    expect(response.result.message).toContain('"file" is required');
  });
});
