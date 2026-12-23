import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const scripts = fileURLToPath(new URL('../../../scripts', import.meta.url));
const runs = (command, args) => spawnSync(command, args).status === 0;
const available = runs('python3', ['--version']) && runs('ffmpeg', ['-version']);
const hasNumpy = available && runs('python3', ['-c', 'import numpy']);

// Each engine's own daemon with a stand-in for its model.
const engines = [
  ['Parakeet on MLX', available, `
from parakeet_daemon import ParakeetDaemon
class Model:
    def transcribe(self, path, **_kwargs):
        return SimpleNamespace(text=f"heard {seconds(path)}")
daemon = ParakeetDaemon()
daemon.model = Model()
answer = lambda path: daemon.handle_request(json.dumps({"id": "r", "audio_path": path}))
`],
  ['Parakeet on NVIDIA', hasNumpy, `
import numpy
from parakeet_transformers_daemon import ParakeetTransformersDaemon, TransformersParakeet
class Inputs(dict):
    def to(self, *_args):
        return self
class Processor:
    def __call__(self, audio, **_kwargs):
        return Inputs(audio=audio)
    def batch_decode(self, sequences, **_kwargs):
        return [f"heard {len(sequences) // 16000}"]
class Generator:
    def generate(self, audio, **_kwargs):
        return SimpleNamespace(sequences=audio)
model = object.__new__(TransformersParakeet)
model._np, model.device, model.dtype, model.sample_rate = numpy, "cpu", None, 16000
model._torch = SimpleNamespace(inference_mode=nullcontext)
model.processor, model.model = Processor(), Generator()
daemon = ParakeetTransformersDaemon()
daemon.model = model
answer = lambda path: daemon.handle_request(json.dumps({"id": "r", "audio_path": path}))
`],
  ['Qwen3-ASR', available, `
from qwen_asr_daemon import QwenAsrDaemon
daemon = QwenAsrDaemon()
daemon.asr = SimpleNamespace(generate=lambda path, **_kwargs: SimpleNamespace(
    text=f"heard {seconds(path)}", language="English"))
answer = lambda path: daemon.handle_request(json.dumps({"id": "r", "audio_path": path}))
`],
  ['MOSS Transcribe-Diarize', available, `
package = SimpleNamespace(
    parse_transcript=lambda text: [SimpleNamespace(start=0, end=1, speaker="S01", text=text)])
sys.modules["moss_transcribe_diarize"] = package
sys.modules["moss_transcribe_diarize.inference_utils"] = SimpleNamespace(
    DEFAULT_PROMPT="",
    build_transcription_messages=lambda path, _prompt: path,
    generate_transcription=lambda _model, _processor, path, **_kwargs: {
        "text": f"heard {seconds(path)}", "prompt_len": 1, "generated_tokens": 1})
# Without its packages the daemon reports that it cannot start, then the import returns.
from moss_transcribe_diarize_daemon import MossTranscribeDiarizeDaemon
daemon = MossTranscribeDiarizeDaemon()
answer = lambda path: {**daemon.transcribe(path), "id": "r"}
`],
  ['Nemotron', available, `
import nemotron_daemon
nemotron_daemon.MAX_AUDIO_SECONDS = 10
daemon = nemotron_daemon.NemotronDaemon()
daemon.backend = "mlx"
daemon.model = SimpleNamespace(generate=lambda path, **_kwargs: SimpleNamespace(
    text=f"heard {seconds(path)}", generation_tokens=1))
def answer(path):
    try:
        return {"id": "r", "success": True, **daemon.transcribe({"audio_path": path})}
    except ValueError as error:  # main() answers these as invalid input
        return {"id": "r", "success": False, "invalid_input": True, "error": str(error)}
`],
];

describe('longest recording an engine accepts', () => {
  let directory;
  const record = (name, seconds) => {
    const path = join(directory, name);
    const { status, stderr } = spawnSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', `anoisesrc=r=16000:a=0.1:d=${seconds}`, path,
    ], { encoding: 'utf8' });
    if (status !== 0) throw new Error(stderr);
    return path;
  };

  beforeAll(() => { directory = mkdtempSync(join(tmpdir(), 'recording-limit-')); });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  describe.each(engines)('%s', (_name, enabled, setUp) => {
    it.runIf(enabled)('transcribes a recording within the limit and refuses a longer one', () => {
      const paths = [record(`${crypto.randomUUID()}.wav`, 5), record(`${crypto.randomUUID()}.wav`, 20)];
      const { status, stdout, stderr } = spawnSync('python3', ['-c', `
import json, sys, wave
from contextlib import nullcontext
from types import SimpleNamespace

def seconds(path):
    with wave.open(path, "rb") as audio:
        return audio.getnframes() // audio.getframerate()
${setUp}
print(json.dumps([answer(path) for path in ${JSON.stringify(paths)}]))
`], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PYTHONPATH: scripts,
          TRANSCRIBE_MAX_AUDIO_SECONDS: '10',
          MOSS_TD_MAX_AUDIO_SECONDS: '10',
        },
      });
      expect(status, stderr).toBe(0);
      const [short, long] = JSON.parse(stdout.trim().split('\n').at(-1));
      expect(short).toMatchObject({ id: 'r', success: true, text: 'heard 5' });
      expect(long).toMatchObject({ id: 'r', success: false, invalid_input: true });
      expect(long.error).toMatch(/^This recording is longer than .* Split it into shorter parts\.$/);
    });
  });
});
