import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const scripts = fileURLToPath(new URL('../../../scripts', import.meta.url));
const hasPython = spawnSync('python3', ['--version']).status === 0;

describe.skipIf(!hasPython)('Pocket voice clone storage', () => {
  const run = (body) => {
    const { status, stdout, stderr } = spawnSync('python3', ['-c', `
import json, os, tempfile
work = tempfile.TemporaryDirectory()
os.environ["POCKET_TTS_VOICE_CLONES_DIR"] = clones = os.path.join(work.name, "clones")
clip = os.path.join(work.name, "clip.wav")
open(clip, "w").write("audio")
from pocket_tts_daemon import PocketTTSDaemon

class Model:
    def get_state_for_audio_prompt(self, path):
        text = open(path).read()
        if text != "audio":
            raise ValueError("cannot use this clip")
        return text

daemon = PocketTTSDaemon()
daemon.model = Model()
${body}
`], { encoding: 'utf8', env: { ...process.env, PYTHONPATH: scripts } });
    if (status !== 0) throw new Error(stderr);
    return JSON.parse(stdout);
  };

  it('stores the clip and its metadata', () => {
    expect(run(`
answer = daemon.create_voice_clone(clip, "voice")
print(json.dumps([answer["success"], sorted(os.listdir(os.path.join(clones, "voice"))), "clone:voice" in daemon.voice_states]))
`)).toEqual([true, ['metadata.json', 'reference.wav'], true]);
  });

  it('stores nothing, and keeps a voice of that name, when the model cannot use the clip', () => {
    expect(run(`
daemon.create_voice_clone(clip, "voice")
open(clip, "w").write("noise")
answers = [daemon.create_voice_clone(clip, name)["success"] for name in ("new", "voice")]
print(json.dumps([answers, os.listdir(clones), open(os.path.join(clones, "voice", "reference.wav")).read()]))
`)).toEqual([[false, false], ['voice'], 'audio']);
  });
});
