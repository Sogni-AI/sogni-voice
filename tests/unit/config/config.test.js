import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { localCorsOrigins } from '../../../src/utils/cors.js';

describe('config', () => {
  const originalEnv = { ...process.env };
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });

  beforeEach(() => {
    vi.resetModules();
    // Engine backends default by platform; the MLX defaults are the baseline.
    setPlatform('darwin');
    process.env.PARAKEET_BACKEND = '';
    process.env.FISH_TTS_BACKEND = '';
    process.env.FISH_TTS_OMNI_URL = '';
    process.env.FISH_TTS_OMNI_MODEL = '';
    process.env.FISH_TTS_MODEL_ID = '';
    process.env.DRAMA3_TTS_BACKEND = '';
    process.env.DRAMA3_TTS_OMNI_URL = '';
    process.env.DRAMA3_TTS_OMNI_MODEL = '';
    // Use empty strings so dotenv does not repopulate these from .env during import.
    process.env.PORT = '';
    process.env.HOST = '';
    process.env.CORS_ORIGINS = '';
    process.env.DANGEROUSLY_ALLOW_VOICE_CLONING = '';
    process.env.AUTH_LIMITED_API_KEY = '';
    process.env.AUTH_LIMITED_VOICES = '';
    process.env.AUTH_LIMITED_DAILY_CHARACTERS = '';
    process.env.AUTH_LIMITED_DAILY_UPLOAD_MB = '';
    process.env.CLIENT_IP_HEADER = '';
    process.env.TTS_MODEL_ID = '';
    process.env.TTS_DEFAULT_VOICE = '';
    process.env.TTS_DEFAULT_SPEED = '';
    process.env.TTS_TIMEOUT = '';
    process.env.TTS_DAEMON_STARTUP_TIMEOUT = '';
    process.env.PREWARM_TTS = '';
    process.env.PARAKEET_MODEL_ID = '';
    process.env.PARAKEET_MODEL_REVISION = '';
    process.env.PARAKEET_PYTHON_PATH = '';
    process.env.TRANSCRIBE_TIMEOUT = '';
    process.env.PARAKEET_REALTIME_ENABLED = '';
    process.env.PARAKEET_REALTIME_MAX_SECONDS = '';
    process.env.PARAKEET_REALTIME_IDLE_TIMEOUT_MS = '';
    process.env.PARAKEET_REALTIME_CHUNK_TIMEOUT_MS = '';
    process.env.PARAKEET_REALTIME_MAX_CHUNK_BYTES = '';
    process.env.PARAKEET_REALTIME_CONTEXT_LEFT = '';
    process.env.PARAKEET_REALTIME_CONTEXT_RIGHT = '';
    process.env.PARAKEET_REALTIME_DEPTH = '';
    process.env.DIARIZATION_MODEL_ID = '';
    process.env.QWEN_TTS_ENABLED = '';
    process.env.QWEN_TTS_MODEL_VARIANT = '';
    process.env.QWEN_TTS_BASE_MODEL = '';
    process.env.QWEN_TTS_CUSTOM_VOICE_MODEL = '';
    process.env.QWEN_TTS_VOICE_DESIGN_MODEL = '';
    process.env.QWEN_TTS_PYTHON_PATH = '';
    process.env.QWEN_TTS_MLX_PRECISION = '';
    process.env.QWEN_TTS_DEFAULT_VOICE = '';
    process.env.QWEN_TTS_DEFAULT_LANGUAGE = '';
    process.env.QWEN_TTS_TIMEOUT = '';
    process.env.QWEN_TTS_TIMEOUT_PER_CHAR_MS = '';
    process.env.QWEN_TTS_TIMEOUT_MAX = '';
    process.env.QWEN_TTS_DAEMON_STARTUP_TIMEOUT = '';
    process.env.PREWARM_QWEN_TTS = '';
    process.env.PREWARM_QWEN_TTS_VOICE_DESIGN = '';
    process.env.QWEN_TTS_VOICE_CLONES_DIR = '';
    process.env.QWEN_ASR_ENABLED = '';
    process.env.QWEN_ASR_MODEL_ID = '';
    process.env.QWEN_ASR_ALIGNER_MODEL_ID = '';
    process.env.QWEN_ASR_PYTHON_PATH = '';
    process.env.QWEN_ASR_DEFAULT_LANGUAGE = '';
    process.env.QWEN_ASR_TIMEOUT = '';
    process.env.QWEN_ASR_DAEMON_STARTUP_TIMEOUT = '';
    process.env.PREWARM_QWEN_ASR = '';
    process.env.MOSS_TD_ENABLED = '';
    process.env.MOSS_TD_MODEL_ID = '';
    process.env.MOSS_TD_MODEL_REVISION = '';
    process.env.MOSS_TD_PACKAGE_REVISION = '';
    process.env.MOSS_TD_PYTHON_PATH = '';
    process.env.MOSS_TD_DEVICE = '';
    process.env.MOSS_TD_DTYPE = '';
    process.env.MOSS_TD_MAX_NEW_TOKENS = '';
    process.env.MOSS_TD_MAX_AUDIO_SECONDS = '';
    process.env.MOSS_TD_TIMEOUT = '';
    process.env.MOSS_TD_DAEMON_STARTUP_TIMEOUT = '';
    process.env.PREWARM_MOSS_TD = '';
    process.env.MOSS_TTS_ENABLED = '';
    process.env.MOSS_TTS_MODEL_ID = '';
    process.env.MOSS_TTS_PYTHON_PATH = '';
    process.env.MOSS_TTS_DEFAULT_VOICE = '';
    process.env.MOSS_TTS_TIMEOUT = '';
    process.env.MOSS_TTS_TIMEOUT_PER_CHAR_MS = '';
    process.env.MOSS_TTS_TIMEOUT_MAX = '';
    process.env.MOSS_TTS_DAEMON_STARTUP_TIMEOUT = '';
    process.env.PREWARM_MOSS_TTS = '';
    process.env.MOSS_TTS_VOICES_DIR = '';
    process.env.MAX_FILE_SIZE_MB = '';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    Object.defineProperty(process, 'platform', originalPlatform);
  });

  describe('server config', () => {
    it('should use default port 3000 when PORT not set', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.port).toBe(3000);
    });

    it('should use PORT from environment', async () => {
      process.env.PORT = '8080';
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.port).toBe(8080);
    });

    it('should use default host 127.0.0.1 when HOST not set', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.host).toBe('127.0.0.1');
    });

    it('should use HOST from environment', async () => {
      process.env.HOST = '0.0.0.0';
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.host).toBe('0.0.0.0');
    });

    it('should default CORS to local-only origins', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.corsOrigins).toEqual(localCorsOrigins);
    });

    it('should parse CORS_ORIGINS from environment', async () => {
      process.env.CORS_ORIGINS = 'https://app.example.com, https://admin.example.com';
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.corsOrigins).toEqual([
        'https://app.example.com',
        'https://admin.example.com',
      ]);
    });

    it('should allow all origins when CORS_ORIGINS is wildcard', async () => {
      process.env.CORS_ORIGINS = '*';
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.corsOrigins).toEqual(['*']);
    });

    it('should disable CORS when CORS_ORIGINS is off', async () => {
      process.env.CORS_ORIGINS = 'off';
      const { config } = await import('../../../src/config/index.js');
      expect(config.server.corsOrigins).toEqual([]);
    });
  });

  describe('auth config', () => {
    it('should disallow public voice cloning by default', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.auth.dangerouslyAllowVoiceCloning).toBe(false);
    });

    it('should allow public voice cloning only when explicitly enabled', async () => {
      process.env.DANGEROUSLY_ALLOW_VOICE_CLONING = '1';
      const { config } = await import('../../../src/config/index.js');
      expect(config.auth.dangerouslyAllowVoiceCloning).toBe(true);
    });

    it('should have no limited API key by default', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.auth).toMatchObject({
        limitedApiKey: null,
        limitedVoices: [],
        limitedDailyCharacters: 20000,
        limitedDailyUploadBytes: 100 * 1024 * 1024,
        clientIpHeader: null,
      });
    });

    it('should read the limited API key settings', async () => {
      process.env.AUTH_LIMITED_API_KEY = 'limited-key';
      process.env.AUTH_LIMITED_VOICES = ' fish-tts/narrator, pocket-tts/host ,';
      process.env.AUTH_LIMITED_DAILY_CHARACTERS = '5000';
      process.env.AUTH_LIMITED_DAILY_UPLOAD_MB = '10';
      process.env.CLIENT_IP_HEADER = 'X-Real-IP';
      const { config } = await import('../../../src/config/index.js');
      expect(config.auth).toMatchObject({
        limitedApiKey: 'limited-key',
        limitedVoices: ['fish-tts/narrator', 'pocket-tts/host'],
        limitedDailyCharacters: 5000,
        limitedDailyUploadBytes: 10 * 1024 * 1024,
        clientIpHeader: 'x-real-ip',
      });
    });
  });

  describe('boolean env parsing', () => {
    it.each([
      ['1', true],
      ['true', true],
      ['yes', true],
      ['on', true],
      ['0', false],
      ['false', false],
      ['no', false],
      ['off', false],
    ])('should parse POCKET_TTS_ENABLED=%s', async (value, expected) => {
      process.env.POCKET_TTS_ENABLED = value;
      const { config } = await import('../../../src/config/index.js');
      expect(config.pocketTts.enabled).toBe(expected);
    });

    it('should use the default for empty boolean env values', async () => {
      process.env.POCKET_TTS_ENABLED = '';
      const { config } = await import('../../../src/config/index.js');
      expect(config.pocketTts.enabled).toBe(false);
    });
  });

  describe('tts config', () => {
    it('should use default TTS model ID (MLX)', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.modelId).toBe('mlx-community/Kokoro-82M-bf16');
    });

    it('should use TTS_MODEL_ID from environment', async () => {
      process.env.TTS_MODEL_ID = 'custom-model';
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.modelId).toBe('custom-model');
    });

    it('should use default voice af_heart', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.defaultVoice).toBe('af_heart');
    });

    it('should use TTS_DEFAULT_VOICE from environment', async () => {
      process.env.TTS_DEFAULT_VOICE = 'am_adam';
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.defaultVoice).toBe('am_adam');
    });

    it('should use default speed 1.0', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.defaultSpeed).toBe(1.0);
    });

    it('should use TTS_DEFAULT_SPEED from environment', async () => {
      process.env.TTS_DEFAULT_SPEED = '1.5';
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.defaultSpeed).toBe(1.5);
    });

    it('should use default timeout of 60000ms', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.timeout).toBe(60000);
    });

    it('should use TTS_TIMEOUT from environment', async () => {
      process.env.TTS_TIMEOUT = '120000';
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.timeout).toBe(120000);
    });

    it('should use default daemon startup timeout of 60000ms', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.daemonStartupTimeout).toBe(60000);
    });

    it('should use TTS_DAEMON_STARTUP_TIMEOUT from environment', async () => {
      process.env.TTS_DAEMON_STARTUP_TIMEOUT = '90000';
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.daemonStartupTimeout).toBe(90000);
    });

    it('should pre-warm daemon by default', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.preWarmDaemon).toBe(true);
    });

  it('should disable pre-warm when PREWARM_TTS is 0', async () => {
    process.env.PREWARM_TTS = '0';
      const { config } = await import('../../../src/config/index.js');
      expect(config.tts.preWarmDaemon).toBe(false);
    });
  });

  describe('transcription config', () => {
    it('should use default timeout of 300000ms (5 minutes)', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription.timeout).toBe(300000);
    });

    it('should use TRANSCRIBE_TIMEOUT from environment', async () => {
      process.env.TRANSCRIBE_TIMEOUT = '600000';
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription.timeout).toBe(600000);
    });

    it('should use pinned Parakeet realtime defaults', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription).toMatchObject({
        modelId: 'mlx-community/parakeet-tdt-0.6b-v3',
        modelRevision: 'ed2b7e8c15f9aaa0b5772e2efb986255eaef7e15',
        pythonPath: './.venv/bin/python3',
        realtimeEnabled: true,
        realtimeMaxSeconds: 300,
        realtimeIdleTimeout: 15000,
        realtimeChunkTimeout: 30000,
        realtimeMaxChunkBytes: 262144,
        realtimeContextLeft: 256,
        realtimeContextRight: 256,
        realtimeDepth: 1,
      });
    });

    it('should allow realtime Parakeet limits to be overridden', async () => {
      process.env.PARAKEET_REALTIME_ENABLED = '0';
      process.env.PARAKEET_REALTIME_MAX_SECONDS = '120';
      process.env.PARAKEET_REALTIME_MAX_CHUNK_BYTES = '65536';
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription.realtimeEnabled).toBe(false);
      expect(config.transcription.realtimeMaxSeconds).toBe(120);
      expect(config.transcription.realtimeMaxChunkBytes).toBe(65536);
    });
  });

  describe('diarization config', () => {
    it('should use pyannote Community-1 by default', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.diarization.modelId).toBe('pyannote/speaker-diarization-community-1');
    });

    it('should allow DIARIZATION_MODEL_ID override', async () => {
      process.env.DIARIZATION_MODEL_ID = 'pyannote/custom-diarization-model';
      const { config } = await import('../../../src/config/index.js');
      expect(config.diarization.modelId).toBe('pyannote/custom-diarization-model');
    });
  });

  describe('qwen tts config', () => {
    it('is disabled by default and uses the pinned MLX topology', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.qwenTts).toMatchObject({
        enabled: false,
        baseModelVariant: 'base-0.6b',
        customVoiceModelVariant: 'custom-voice',
        voiceDesignModelVariant: 'voice-design',
        pythonPath: './.venv-qwen-tts/bin/python3',
        mlxPrecision: '8bit',
        defaultVoice: 'Ryan',
        defaultLanguage: 'English',
        timeout: 120000,
        timeoutPerChar: 40,
        timeoutMax: 900000,
        daemonStartupTimeout: 300000,
        preWarmDaemon: false,
        preWarmVoiceDesign: false,
        voiceClonesDir: './voice_clones',
      });
    });

    it('accepts Qwen3-TTS MLX environment overrides', async () => {
      process.env.QWEN_TTS_ENABLED = '1';
      process.env.QWEN_TTS_BASE_MODEL = 'base-1.7b';
      process.env.QWEN_TTS_CUSTOM_VOICE_MODEL = 'custom-voice-0.6b';
      process.env.QWEN_TTS_VOICE_DESIGN_MODEL = 'voice-design';
      process.env.QWEN_TTS_PYTHON_PATH = '/opt/qwen-tts/bin/python';
      process.env.QWEN_TTS_MLX_PRECISION = 'bf16';
      process.env.QWEN_TTS_DEFAULT_VOICE = 'Aiden';
      process.env.PREWARM_QWEN_TTS = '1';
      process.env.PREWARM_QWEN_TTS_VOICE_DESIGN = '1';
      const { config } = await import('../../../src/config/index.js');
      expect(config.qwenTts).toMatchObject({
        enabled: true,
        baseModelVariant: 'base-1.7b',
        customVoiceModelVariant: 'custom-voice-0.6b',
        voiceDesignModelVariant: 'voice-design',
        pythonPath: '/opt/qwen-tts/bin/python',
        mlxPrecision: 'bf16',
        defaultVoice: 'Aiden',
        preWarmDaemon: true,
        preWarmVoiceDesign: true,
      });
    });
  });

  describe('qwen asr config', () => {
    it('should be disabled by default and use isolated MLX model defaults', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.qwenAsr).toMatchObject({
        enabled: false,
        modelId: 'mlx-community/Qwen3-ASR-0.6B-8bit',
        alignerModelId: 'mlx-community/Qwen3-ForcedAligner-0.6B-8bit',
        pythonPath: './.venv-qwen-asr/bin/python3',
        defaultLanguage: 'auto',
      });
    });

    it('should accept Qwen3-ASR environment overrides', async () => {
      process.env.QWEN_ASR_ENABLED = '1';
      process.env.QWEN_ASR_MODEL_ID = 'local/asr';
      process.env.QWEN_ASR_ALIGNER_MODEL_ID = 'local/aligner';
      process.env.QWEN_ASR_PYTHON_PATH = '/opt/qwen/bin/python';
      const { config } = await import('../../../src/config/index.js');
      expect(config.qwenAsr).toMatchObject({
        enabled: true,
        modelId: 'local/asr',
        alignerModelId: 'local/aligner',
        pythonPath: '/opt/qwen/bin/python',
      });
    });
  });

  describe('moss tts config', () => {
    it('is disabled by default and uses an isolated MLX environment', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.mossTts).toMatchObject({
        enabled: false,
        modelId: 'mlx-community/MOSS-TTS-Nano-100M',
        pythonPath: './.venv-moss-tts/bin/python3',
        defaultVoice: null,
        voicesDir: './moss_voice_clones',
        preWarmDaemon: false,
      });
    });

    it('accepts MOSS-TTS-Nano environment overrides', async () => {
      process.env.MOSS_TTS_ENABLED = '1';
      process.env.MOSS_TTS_MODEL_ID = 'local/moss';
      process.env.MOSS_TTS_PYTHON_PATH = '/opt/moss/bin/python';
      process.env.MOSS_TTS_DEFAULT_VOICE = 'narrator';
      process.env.MOSS_TTS_VOICES_DIR = '/srv/moss-voices';
      const { config } = await import('../../../src/config/index.js');
      expect(config.mossTts).toMatchObject({
        enabled: true,
        modelId: 'local/moss',
        pythonPath: '/opt/moss/bin/python',
        defaultVoice: 'narrator',
        voicesDir: '/srv/moss-voices',
      });
    });
  });

  describe('moss transcribe-diarize config', () => {
    it('is disabled by default with pinned experimental runtime defaults', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.mossTranscribeDiarize).toMatchObject({
        enabled: false,
        modelId: 'OpenMOSS-Team/MOSS-Transcribe-Diarize',
        modelRevision: 'd7231bbae2587a4af278735eb765b318c4f64edd',
        packageRevision: 'b5ad0f8386b155ddb89f9332ba3ca71891900357',
        pythonPath: './.venv-moss-transcribe/bin/python3',
        device: 'mps',
        dtype: 'fp16',
        maxNewTokens: 5120,
        maxAudioSeconds: 5400,
        preWarmDaemon: false,
      });
    });

    it('accepts MOSS Transcribe-Diarize environment overrides', async () => {
      process.env.MOSS_TD_ENABLED = '1';
      process.env.MOSS_TD_MODEL_ID = 'local/moss-td';
      process.env.MOSS_TD_MODEL_REVISION = 'model-sha';
      process.env.MOSS_TD_PACKAGE_REVISION = 'package-sha';
      process.env.MOSS_TD_PYTHON_PATH = '/opt/moss-td/bin/python';
      process.env.MOSS_TD_DEVICE = 'cpu';
      process.env.MOSS_TD_DTYPE = 'fp32';
      process.env.MOSS_TD_MAX_NEW_TOKENS = '8192';
      process.env.MOSS_TD_MAX_AUDIO_SECONDS = '1800';
      const { config } = await import('../../../src/config/index.js');
      expect(config.mossTranscribeDiarize).toMatchObject({
        enabled: true,
        modelId: 'local/moss-td',
        modelRevision: 'model-sha',
        packageRevision: 'package-sha',
        pythonPath: '/opt/moss-td/bin/python',
        device: 'cpu',
        dtype: 'fp32',
        maxNewTokens: 8192,
        maxAudioSeconds: 1800,
      });
    });
  });

  describe('upload config', () => {
    it('should use default max file size of 100MB', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.upload.maxFileSizeBytes).toBe(100 * 1024 * 1024);
    });

    it('should calculate max file size from MAX_FILE_SIZE_MB', async () => {
      process.env.MAX_FILE_SIZE_MB = '50';
      const { config } = await import('../../../src/config/index.js');
      expect(config.upload.maxFileSizeBytes).toBe(50 * 1024 * 1024);
    });
  });

  describe('engine backends', () => {
    it('selects the pruned checkpoint and encoder when TensorFold is requested', async () => {
      setPlatform('linux');
      process.env.DRAMA3_TTS_BACKEND = 'tensorfold';
      const { config } = await import('../../../src/config/index.js');
      expect(config.drama3Tts).toMatchObject({
        backend: 'tensorfold',
        modelPath: './checkpoints/drama-3-NVFP4-Pruned',
        modelId: 'drama-3-nvfp4-pruned',
        tensorfoldUrl: 'http://127.0.0.1:8002',
        tensorfoldNativePath: '/usr/local/bin/tensorfold-native',
      });
    });

    it('should run Parakeet, Fish S2 and Drama 3 through MLX on macOS', async () => {
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription.backend).toBe('mlx');
      expect(config.fishTts.backend).toBe('mlx');
      expect(config.drama3Tts.backend).toBe('mlx');
      expect(config.fishTts.modelId).toBe('fish-audio-s2-pro-8bit-mlx');
    });

    it('should use transformers and vLLM-Omni on Linux', async () => {
      setPlatform('linux');
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription).toMatchObject({
        backend: 'transformers',
        modelId: 'nvidia/parakeet-tdt-0.6b-v3',
        modelRevision: '541d1f99c6b0c3cd0b11a95167540bb8edefd82b',
        realtimeEnabled: false,
      });
      expect(config.fishTts).toMatchObject({
        backend: 'vllm-omni',
        omniUrl: 'http://127.0.0.1:8001',
        omniModel: 'fishaudio/s2-pro',
        modelId: 'fishaudio/s2-pro',
      });
      expect(config.drama3Tts).toMatchObject({
        backend: 'vllm-omni',
        omniUrl: 'http://127.0.0.1:8002',
        omniModel: 'fishaudio/drama-3',
      });
    });

    it('should let each *_BACKEND variable override the platform default', async () => {
      setPlatform('linux');
      process.env.PARAKEET_BACKEND = 'mlx';
      process.env.FISH_TTS_BACKEND = 'mlx';
      process.env.DRAMA3_TTS_OMNI_URL = 'http://gpu-box:9002';
      const { config } = await import('../../../src/config/index.js');
      expect(config.transcription.backend).toBe('mlx');
      expect(config.transcription.modelId).toBe('mlx-community/parakeet-tdt-0.6b-v3');
      expect(config.transcription.realtimeEnabled).toBe(true);
      expect(config.fishTts.backend).toBe('mlx');
      expect(config.drama3Tts.backend).toBe('vllm-omni');
      expect(config.drama3Tts.omniUrl).toBe('http://gpu-box:9002');
    });
  });
});
