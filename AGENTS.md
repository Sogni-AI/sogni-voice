# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Sogni Transcribe is a REST and WebSocket API for audio transcription and text-to-speech synthesis, built for **Apple Silicon Macs** using MLX for ML acceleration. On **Linux + NVIDIA** (docs/linux-nvidia.md, `docker/nvidia/`) the same API runs Fish S2 Pro and Drama 3 through vLLM-Omni servers (`scripts/fish_omni_daemon.py`) and Parakeet through transformers (`scripts/parakeet_transformers_daemon.py`); `PARAKEET_BACKEND`, `FISH_TTS_BACKEND` and `DRAMA3_TTS_BACKEND` default by platform.

## Commands

```bash
# Development
npm run dev          # Start server with hot reload (node --watch)
npm start            # Start server without hot reload

# Testing
npm test             # Run tests in watch mode
npm run test:run     # Run tests once
npm run test:coverage # Run tests with coverage report

# Run a single test file
npx vitest run tests/unit/services/tts.test.js

# PM2 production management
npm run pm2:start    # Start with PM2
npm run pm2:stop     # Stop the service
npm run pm2:restart  # Restart the service
npm run pm2:logs     # View logs
```

## Architecture

This is a Hapi.js REST API with ES modules (`"type": "module"`).

**Server setup flow**: `src/index.js` → `src/server.js` (createServer/initServer/startServer)

**Key patterns**:
- Routes are organized by feature in `src/routes/` and aggregated in `src/routes/index.js`
- Services in `src/services/` encapsulate external tool integration via Python daemons
- Custom errors in `src/utils/errors.js` have a `toBoom()` method for Hapi error responses
- Config loaded from env vars via `src/config/index.js`

**Daemon architecture** (all three services use the same pattern):
- Python daemons in `scripts/` load ML models once and stay resident in memory
- Node.js services communicate via stdin/stdout JSON-line protocol
- Request/response matching via unique request IDs stored in `pendingRequests` Map
- Lazy initialization on first request (or on server start with `PREWARM_*=true`)
- Graceful shutdown for all daemons handled in `src/index.js`
- Auto-restart if daemon dies unexpectedly

**Services**:
- `nemotron.js` → `scripts/nemotron_daemon.py`: NVIDIA Nemotron 3.5 Transcribe 30B-A4B
  - Pinned final NVIDIA checkpoint; native MLX in `.venv-nemotron` on Mac, isolated NeMo/vLLM on NVIDIA
  - 40-language offline ASR, vocabulary hints and native speaker labels; CTC word/sentence timings on NVIDIA only
  - Enabled by default; runtime and memory requirements in `docs/nemotron.md`, NVIDIA overlay `docker/nvidia/compose.nemotron.yaml`
- `transcription.js` → `scripts/parakeet_daemon.py`: Uses Parakeet TDT (parakeet-mlx) for transcription
  - Supports sentence-level and word-level timestamp extraction
  - Pins `parakeet-mlx==0.5.2` and an immutable model revision
  - Owns one native `transcribe_stream` context at a time for 16 kHz float32 PCM
- `realtime/transcriptionWebSocket.js`: WebSocket bridge for browser/programmatic live audio
  - `WS /v1/realtime/transcription` emits interim and final transcript events
  - Applies API-key authentication, CORS origin policy, frame limits, and idle cleanup
- `qwenAsr.js` → `scripts/qwen_asr_daemon.py`: Uses MLX Qwen3-ASR 0.6B plus lazy Qwen3 ForcedAligner
  - Uses an isolated `.venv-qwen-asr` with MLX-Audio 0.4.x
  - Supports 30-language ASR, automatic language detection, and 11-language alignment
- `diarization.js` → `scripts/diarize_daemon.py`: Uses pyannote Community-1 for optional speaker identification
  - Supports exact or bounded speaker counts and exclusive diarization for transcript alignment
- `tts.js` → `scripts/tts_daemon.py`: Uses mlx-audio library with Kokoro model for TTS
  - Model stored locally at `models/kokoro-tts/`, auto-downloaded from HuggingFace on first run
  - 32 voices across 4 languages (American English, British English, Japanese, Chinese)
- `drama3Tts.js` → `scripts/drama3_tts_daemon.py`: Fish Audio Drama 3 through drama3-mlx (our MLX port), off by default
  - Subclasses the Fish S2 service, daemon and routes (`/drama3-tts/*`); shares the `fish_voice_clones/` store
  - Loads the original FP8 release with experts re-quantized at load (`DRAMA3_TTS_EXPERTS`), or native packed pruned NVFP4 with automatic reference guidance 1.5
  - On NVIDIA, `DRAMA3_TTS_BACKEND=tensorfold` uses `scripts/drama3_tensorfold_daemon.py` and `docker/nvidia/compose.tensorfold.yaml` for the pinned NVFP4 engine; only speaker 0 and fixed sampling are supported
  - Defaults to temperature 1.0 / top-p 0.9 and re-samples a chunk that stalls (2 s+ silence); see docs/fish-drama3.md
  - Fish Audio Community License: no hosted service; commercial use only under USD 500k annual revenue
- `qwenTts.js` → `scripts/qwen_tts_daemon.py`: Qwen3-TTS through pinned MLX-Audio 0.4.5 in `.venv-qwen-tts`
  - Separate Base, CustomVoice, and lazy VoiceDesign daemons; 8-bit models by default
  - Voice cloning from reference audio (Base models)
  - Emotion/style instruction control (CustomVoice)
  - Voice design from descriptions (VoiceDesign)
  - 10 languages plus automatic language selection
  - Safely migrates legacy ICL `.safetensors` clones after a speaker-similarity check

**Testing structure**:
- `tests/unit/` - Unit tests organized by source directory (config, services, utils)
- `tests/integration/` - API endpoint tests using Hapi's `server.inject()`
- Uses `initServer()` for tests (initializes without starting) vs `startServer()` for production

## API Endpoints

**Health**: `GET /health`

**Transcription**: `POST /transcribe`
- Parameters: `file` (required), `engine`, `language`, `timestamps`, `wordTimestamps`, speaker controls
- `GET /transcription/models` - List Parakeet/Qwen3-ASR availability and capabilities
- `WS /v1/realtime/transcription` - Stream 16 kHz float32 PCM to native Parakeet realtime transcription
- `POST /qwen-asr/align` - Align a known transcript to audio with Qwen3 ForcedAligner

**Fish Drama 3** (when `DRAMA3_TTS_ENABLED=true`): same routes as Fish S2 under `/drama3-tts`
- `POST /drama3-tts`, `POST /drama3-tts/voices/clone/{cloneId}/generate`, clone CRUD, `GET /drama3-tts/voices`, `GET /drama3-tts/status`

**Kokoro TTS**:
- `POST /tts` - Generate speech (params: text, voice, speed, format, timestamps)
- `GET /tts/voices` - List available voices

**Qwen3-TTS** (when `QWEN_TTS_ENABLED=true`):
- `POST /qwen-tts` - Standard TTS generation
- `POST /qwen-tts/custom-voice` - Emotion/style controlled speech
- `POST /qwen-tts/voice-design` - Create voice from description
- `POST /qwen-tts/voices/clone` - Create voice clone from reference audio
- `POST /qwen-tts/voices/clone/{cloneId}/generate` - Generate with cloned voice
- `GET /qwen-tts/voices` - List voices, clones, and capabilities
- `DELETE /qwen-tts/voices/clone/{cloneId}` - Delete voice clone
- `GET /qwen-tts/voices/clone/{cloneId}/download` - Download voice clone as ZIP
- `POST /qwen-tts/voices/clone/import` - Import voice clone from ZIP (requires API key or `DANGEROUSLY_ALLOW_IMPORTS=1`)

## Configuration

**Server**: `PORT` (3000), `HOST` (0.0.0.0)

**Transcription**:
- `PARAKEET_MODEL_ID` (mlx-community/parakeet-tdt-0.6b-v3)
- `PARAKEET_MODEL_REVISION` (ed2b7e8c15f9aaa0b5772e2efb986255eaef7e15)
- `PARAKEET_PYTHON_PATH` (./.venv/bin/python3)
- `TRANSCRIBE_TIMEOUT` (300000ms), `DAEMON_STARTUP_TIMEOUT` (120000ms)
- `TRANSCRIBE_MAX_AUDIO_SECONDS` (14400) - longest recording accepted; `scripts/audio_decode.py` decodes for every engine
- `PREWARM_TRANSCRIPTION` (true)
- `PARAKEET_REALTIME_ENABLED` (true), `PARAKEET_REALTIME_MAX_SECONDS` (300)
- `PARAKEET_REALTIME_IDLE_TIMEOUT_MS` (15000), `PARAKEET_REALTIME_CHUNK_TIMEOUT_MS` (30000)
- `PARAKEET_REALTIME_MAX_CHUNK_BYTES` (262144)
- `PARAKEET_REALTIME_CONTEXT_LEFT/RIGHT` (256/256), `PARAKEET_REALTIME_DEPTH` (1)

**Qwen3-ASR**:
- `QWEN_ASR_ENABLED` (false)
- `QWEN_ASR_MODEL_ID` (mlx-community/Qwen3-ASR-0.6B-8bit)
- `QWEN_ASR_ALIGNER_MODEL_ID` (mlx-community/Qwen3-ForcedAligner-0.6B-8bit)
- `QWEN_ASR_PYTHON_PATH` (./.venv-qwen-asr/bin/python3)
- `QWEN_ASR_TIMEOUT` (300000ms), `QWEN_ASR_DAEMON_STARTUP_TIMEOUT` (300000ms)
- `PREWARM_QWEN_ASR` (false)

**Speaker diarization**:
- `DIARIZATION_ENABLED` (false), `DIARIZATION_MODEL_ID` (pyannote/speaker-diarization-community-1)
- `DIARIZATION_TIMEOUT` (600000ms), `DIARIZATION_DAEMON_STARTUP_TIMEOUT` (180000ms)
- `PREWARM_DIARIZATION` (false), optional `HF_TOKEN` or cached Hugging Face login

**Fish Drama 3**:
- `DRAMA3_TTS_ENABLED` (false), `DRAMA3_TTS_PYTHON_PATH` (./.venv-drama3/bin/python3)
- `DRAMA3_TTS_MODEL_PATH` (./checkpoints/drama-3), `DRAMA3_TTS_EXPERTS` (q8; q4 for 64 GB Macs)
- `DRAMA3_TTS_TEMPERATURE` (1.0), `DRAMA3_TTS_TOP_P` (0.9), `DRAMA3_TTS_ATTEMPTS` (3), `PREWARM_DRAMA3_TTS` (false)

**Kokoro TTS**:
- `TTS_MODEL_ID` (mlx-community/Kokoro-82M-bf16)
- `TTS_DEFAULT_VOICE` (af_heart), `TTS_DEFAULT_SPEED` (1.0)
- `TTS_TIMEOUT` (60000ms), `TTS_DAEMON_STARTUP_TIMEOUT` (60000ms)
- `PREWARM_TTS` (true)

**Qwen TTS**:
- `QWEN_TTS_ENABLED` (false - set to 'true' to enable)
- `QWEN_TTS_BASE_MODEL` (base-0.6b), `QWEN_TTS_CUSTOM_VOICE_MODEL` (custom-voice), `QWEN_TTS_VOICE_DESIGN_MODEL` (voice-design)
- `QWEN_TTS_PYTHON_PATH` (./.venv-qwen-tts/bin/python3), `QWEN_TTS_MLX_PRECISION` (8bit)
- `QWEN_TTS_DEFAULT_VOICE` (Ryan), `QWEN_TTS_DEFAULT_LANGUAGE` (English)
- `QWEN_TTS_TIMEOUT` (120000ms), `QWEN_TTS_DAEMON_STARTUP_TIMEOUT` (300000ms)
- `PREWARM_QWEN_TTS` (false), `PREWARM_QWEN_TTS_VOICE_DESIGN` (false)
- `QWEN_TTS_VOICE_CLONES_DIR` (./voice_clones)

**Upload**: `MAX_FILE_SIZE_MB` (100)

**Security**:
- `DANGEROUSLY_ALLOW_IMPORTS` (false) - Allow voice clone imports without API key authentication
- `AUTH_LIMITED_API_KEY` (none), `AUTH_LIMITED_VOICES` (none) - Second key for `POST /transcribe` and for speech with the listed `engine/voice` entries. `src/plugins/auth.js` allows it on exact paths, so new routes need the main key unless added there.
- `AUTH_LIMITED_DAILY_CHARACTERS` (20000), `AUTH_LIMITED_DAILY_UPLOAD_MB` (100) - Its daily amounts per client address
- `CLIENT_IP_HEADER` (none) - Header in which the reverse proxy puts the client address

## External Dependencies

- **Python 3.10+** with virtual environment at `.venv/`
- **Parakeet TDT** (`parakeet-mlx==0.5.2`): Batch and native realtime transcription (~2.5GB pinned model)
- **mlx-audio**: TTS via Kokoro model (~300MB, auto-downloads to `models/kokoro-tts/`)
- **mlx-audio 0.4.5**: Qwen3-TTS in isolated `.venv-qwen-tts/`
- **mlx-audio 0.4.x**: Qwen3-ASR and ForcedAligner in isolated `.venv-qwen-asr/`
- **ffmpeg**: Required for audio processing (`brew install ffmpeg`)
- **uv**: Python package runner (`brew install uv`)

## Directory Structure

```
sogni-voice/
├── scripts/
│   ├── parakeet_daemon.py     # Transcription daemon
│   ├── qwen_asr_daemon.py     # Qwen3-ASR + ForcedAligner daemon
│   ├── tts_daemon.py          # Kokoro TTS daemon
│   └── qwen_tts_daemon.py     # Qwen3-TTS daemon
├── src/
│   ├── index.js               # Entry point & shutdown handler
│   ├── server.js              # Hapi server configuration
│   ├── config/                # Configuration management
│   ├── plugins/               # Hapi plugin registration
│   ├── realtime/              # Raw WebSocket upgrade handlers
│   ├── routes/                # API route handlers
│   │   ├── health.js, transcribe.js, tts.js, qwenTts.js, static.js
│   ├── services/              # Daemon integration services
│   │   ├── transcription.js, tts.js, qwenTts.js
│   └── utils/                 # Error classes, temp file management
├── models/kokoro-tts/         # Kokoro model (auto-downloaded)
├── voice_clones/              # Voice clone storage (Qwen TTS)
├── public/                    # Static files (demo UI)
└── tests/                     # Unit and integration tests
```
