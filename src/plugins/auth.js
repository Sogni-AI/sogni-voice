import Boom from '@hapi/boom';
import { config } from '../config/index.js';
import { apiKeysMatch, extractApiKeyFromHeaders } from '../utils/apiKey.js';
import { clientAddress } from '../utils/clientAddress.js';
import { createDailyLimit, secondsUntilDailyReset } from '../utils/dailyLimit.js';

// Get auth config with defaults for safety
const getAuthConfig = () => ({
  enabled: config.auth?.enabled ?? false,
  apiKey: config.auth?.apiKey ?? null,
  excludePaths: config.auth?.excludePaths ?? ['/health', '/auth/status'],
  limitedApiKey: config.auth?.limitedApiKey ?? null,
  limitedVoices: config.auth?.limitedVoices ?? [],
});

const TRANSCRIBE_PATH = '/transcribe';

// Every path the limited key may POST to. These are exact, so any other route,
// including one added later, needs the main key.
const limitedKeyPaths = (voices) => [
  TRANSCRIBE_PATH,
  ...voices.map((entry) => {
    const [engine, voice] = entry.split('/');
    return `/${engine}/voices/clone/${voice}/generate`;
  }),
];

// The least a request counts for, so many tiny requests reach the limit too.
const MIN_CHARACTERS = 100;
const MIN_UPLOAD_BYTES = 100 * 1024;

// A missing length, or that of a compressed body, hides the real size: assume the largest.
const uploadBytes = ({ headers }) => (
  (!headers['content-encoding'] && Number(headers['content-length'])) || config.upload.transcribeMaxBytes
);

/**
 * Keep the limited key to its daily amounts per client address
 */
const limitDailyUse = (server) => {
  const { limitedDailyCharacters, limitedDailyUploadBytes, clientIpHeader } = config.auth;
  const allowCharacters = createDailyLimit(limitedDailyCharacters);
  const allowUpload = createDailyLimit(limitedDailyUploadBytes);

  server.ext('onPreHandler', (request, h) => {
    if (!request.auth.credentials?.limitedApiKey) return h.continue;

    const client = clientAddress(request, clientIpHeader);
    let allowed;

    if (request.path === TRANSCRIBE_PATH) {
      // Some engines follow free-form instructions, so their cost is not tied to upload size.
      if ((request.payload.engine ?? 'parakeet') !== 'parakeet') {
        throw Boom.forbidden('This API key can only transcribe with the default engine');
      }
      allowed = allowUpload(client, Math.max(uploadBytes(request), MIN_UPLOAD_BYTES));
    } else {
      allowed = allowCharacters(client, Math.max(request.payload.text.length, MIN_CHARACTERS));
    }

    if (!allowed) {
      console.warn(`Daily limit reached for ${client} on ${request.path}`);
      const error = Boom.tooManyRequests('Daily limit reached. Please try again later.');
      error.output.headers['Retry-After'] = secondsUntilDailyReset();
      throw error;
    }

    return h.continue;
  });
};

/**
 * API Key authentication scheme for Hapi
 */
const apiKeyScheme = () => {
  return {
    authenticate: (request, h) => {
      const authConfig = getAuthConfig();

      // Allow CORS preflight requests through without authentication
      if (request.method === 'options') {
        return h.authenticated({ credentials: { preflight: true } });
      }

      // Check for API key in X-API-Key header or Authorization Bearer header
      const providedKey = extractApiKeyFromHeaders(request.headers);

      if (!providedKey) {
        throw Boom.unauthorized('Missing API key. Provide X-API-Key header or Authorization: Bearer <key>');
      }

      if (apiKeysMatch(providedKey, authConfig.limitedApiKey)) {
        if (request.method !== 'post' || !limitedKeyPaths(authConfig.limitedVoices).includes(request.path)) {
          throw Boom.forbidden('This API key is limited to transcription and speech with selected voices');
        }

        return h.authenticated({ credentials: { limitedApiKey: true } });
      }

      if (!apiKeysMatch(providedKey, authConfig.apiKey)) {
        throw Boom.unauthorized('Invalid API key');
      }

      // Authentication successful
      return h.authenticated({ credentials: { apiKey: true } });
    },
  };
};

/**
 * Register the authentication plugin
 */
export const authPlugin = {
  name: 'auth',
  version: '1.0.0',
  register: async (server) => {
    const authConfig = getAuthConfig();

    // Register the API key authentication scheme
    server.auth.scheme('api-key', apiKeyScheme);

    // Only set up strategy and default if auth is enabled
    if (authConfig.enabled) {
      if (!authConfig.apiKey) {
        console.warn('WARNING: AUTH_ENABLED is 1 but AUTH_API_KEY is not set. Authentication will fail for all requests.');
      }

      // Create the strategy
      server.auth.strategy('api-key-strategy', 'api-key');

      // Set as default authentication for all routes
      server.auth.default('api-key-strategy');

      console.log('API key authentication enabled');

      if (authConfig.limitedApiKey) {
        if (authConfig.limitedApiKey === authConfig.apiKey) {
          throw new Error('AUTH_LIMITED_API_KEY must be different from AUTH_API_KEY');
        }

        const paths = limitedKeyPaths(authConfig.limitedVoices);
        limitDailyUse(server);

        server.ext('onPreStart', () => {
          const unknown = paths.filter((path) => !server.match('post', path));
          if (unknown.length > 0) {
            throw new Error(`AUTH_LIMITED_VOICES has no matching route for ${unknown.join(', ')}`);
          }
        });

        console.log(`Limited API key enabled for POST ${paths.join(', ')}`);
      }
    } else {
      console.log('API key authentication disabled (set AUTH_ENABLED=1 to enable)');
    }
  },
};
