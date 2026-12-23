# Changelog

## 2026-12-23

- Accept recordings of up to four hours in `/transcribe`, and reference clips of up
  to five minutes for voice cloning. A longer one gets a 400 that says so.
  `TRANSCRIBE_MAX_AUDIO_SECONDS` changes the first limit.
- Stop a transcription when its client has left or its time is up.
- Transcribe an interrupted WAV recording to its real end, also when its header has an
  old length. Nemotron no longer leaves out what follows a long pause.
- Start an engine once, however many requests wait for it, and keep the API running
  when an engine exits.
- Import voices without the `unzip` program. An archive may hold up to 200 MB by
  default, twice the largest upload.
- Offer the live socket only where realtime can run.
- Add a health check to the API service in the NVIDIA Compose file.
- Support a second API key limited to speech and transcription. Set
  `AUTH_LIMITED_API_KEY` and list its voices in `AUTH_LIMITED_VOICES`. It has its own
  daily amounts per client address. Without it, nothing changes.

## 2026-11-02

- Fix intermittent 502s on POST requests behind nginx. The API closed idle
  connections after 6 s while nginx kept reusing them for 60 s, so a request
  sent as one closed failed. The API now keeps them open for 65 s.
- Retry the Parakeet pre-load once after 20 s. On a DGX Spark the first attempt can
  fail with a CUDA out-of-memory error while other daemons are starting.
- Correct the API-only restart in `docs/linux-nvidia.md`. The old command rebuilt
  nothing and, on a stack with overlays, dropped their settings.

## 2026-10-28

- Add NVIDIA Nemotron 3.5 Transcribe 30B-A4B to `/transcribe`, model discovery,
  and the recording/upload playground. Support vocabulary hints, custom
  instructions, native speaker labels, and explicit completion status.
- Add native MLX inference on Apple Silicon and an isolated NeMo/vLLM runtime
  on DGX Spark. NVIDIA supports sentence/word timestamps; the Mac selector
  offers text and speaker labels without unsupported timing options.
- Pin NVIDIA's final-release checkpoint and both runtime revisions. Add Mac
  setup and a Docker Compose overlay that preserves the existing Fish engines.

## 2026-10-27

- Preserve continuous Drama 3 TensorFold replies through 2,400 characters and
  use engine-managed segmentation for longer scripts. Increase the generation
  budget to 4,096 frames and enable bounded, seeded silence redraws with a client
  deadline. Preserve completion metadata so clients can withhold unfinished takes.

## 2026-10-23

- Support the pruned Drama 3 NVFP4 checkpoint through native MLX on Apple Silicon
  and the pinned TensorFold engine on DGX Spark, using the existing Fish voice
  references and clone endpoints.
- Add an original/NVFP4 checkpoint choice to Mac setup and a TensorFold Docker
  Compose overlay. Keep the original Drama 3 and S2 backends available.
- Report capped or stalled TensorFold audio with completion metadata; keep the
  audio playable and warn in the demo. Show only supported speaker controls.
