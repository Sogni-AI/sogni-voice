import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const scripts = fileURLToPath(new URL('../../../scripts', import.meta.url));
const runs = (command, args) => spawnSync(command, args).status === 0;
const available = runs('python3', ['--version']) && runs('ffmpeg', ['-version']);

describe.skipIf(!available)('decoding an uploaded recording', () => {
  let directory;

  const record = (name, seconds, timestamps = 'TS') => {
    const path = join(directory, name);
    const { status, stderr } = spawnSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', `anoisesrc=r=16000:a=0.1:d=${seconds}`,
      '-c:a', 'flac', '-bsf:a', `setts=ts='${timestamps}'`, path,
    ], { encoding: 'utf8' });
    if (status !== 0) throw new Error(stderr);
    return path;
  };

  const python = (body) => {
    const { status, stdout, stderr } = spawnSync('python3', ['-c', `
import json, os, subprocess, sys, tempfile
import audio_decode

def outcome(call):
    try:
        return call()
    except Exception as error:
        return f"{type(error).__name__}: {error}"

def seconds(path, limit):
    return len(audio_decode.decode_samples(path, max_seconds=limit)) / 4 / 16000

def wav_seconds(path, limit):
    with tempfile.NamedTemporaryFile(suffix=".wav") as target:
        audio_decode.decode_wav(path, target.name, max_seconds=limit)
        return (os.path.getsize(target.name) - 78) / 2 / 16000
${body}
`], { encoding: 'utf8', env: { ...process.env, PYTHONPATH: scripts } });
    if (status !== 0) throw new Error(stderr);
    return JSON.parse(stdout);
  };

  beforeAll(() => { directory = mkdtempSync(join(tmpdir(), 'audio-decode-')); });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  it('keeps every second of a recording up to the limit', () => {
    const path = record('normal.mka', 30);
    expect(python(`print(json.dumps([
      seconds(${JSON.stringify(path)}, audio_decode.MAX_AUDIO_SECONDS),
      wav_seconds(${JSON.stringify(path)}, audio_decode.MAX_AUDIO_SECONDS),
      seconds(${JSON.stringify(path)}, 30),
    ]))`)).toEqual([30, 30, 30]);
  });

  it('keeps a recording whole when it was paused for longer than the limit', () => {
    const path = record('paused.mka', 20, 'if(gte(TS*TB,10),TS+600/TB,TS)');
    expect(python(`print(json.dumps(seconds(${JSON.stringify(path)}, 60)))`)).toBe(20);
  });

  it.each([
    ['its length is right', '64000', 'b""'],
    ['an interrupted recorder left an old length', '32000', 'b""', '32036'],
    ['tags follow the sound', '64000', 'tags'],
    ['the tagger did not count its tags', '64000', 'tags', '64036'],
    ['tags follow an odd length', '63999', 'tags'],
    ['tags follow a filler byte', '63999', 'b"\\0" + tags'],
  ])('plays a WAV to the end of its sound when %s', (_name, stated, after, riff = 'None') => {
    const path = join(directory, 'sound.wav');
    const result = python(`
from struct import pack
stated, path = ${stated}, ${JSON.stringify(path)}
tags = b"id3 " + pack("<I", 40000) + bytes(range(1, 201)) * 200
sound = bytes(range(1, 201)) * 320  # two seconds
body = (b"WAVEfmt " + pack("<IHHIIHH", 16, 1, 1, 16000, 32000, 2, 16) + b"data" + pack("<I", stated)
        + (sound[:stated] if stated % 2 else sound) + ${after})
with open(path, "wb") as target:
    target.write(b"RIFF" + pack("<I", ${riff} or len(body)) + body)
print(json.dumps([seconds(path, 30), wav_seconds(path, 30), outcome(lambda: seconds(path, 1.5))]))`);
    expect(result[0]).toBeCloseTo(2, 3);
    expect(result[1]).toBeCloseTo(2, 3);
    expect(result[2]).toMatch(/^RecordingTooLong: /);
  });

  it.each([
    ['ordinary timestamps', 'TS'],
    ['timestamps that never advance', '0'],
  ])('stops soon after the limit and says so, with %s', (_name, timestamps) => {
    const path = record(`long-${timestamps}.mka`, 120, timestamps);
    const result = python(`
written = []
run = subprocess.run
def measured(*args, **kwargs):
    done = run(*args, **kwargs)
    written.append(len(done.stdout) / 4 / 16000)
    return done
subprocess.run = measured
print(json.dumps({
    "samples": outcome(lambda: seconds(${JSON.stringify(path)}, 30)),
    "wav": outcome(lambda: wav_seconds(${JSON.stringify(path)}, 30)),
    "decoded": written[0],
}))`);
    const message = 'RecordingTooLong: This recording is longer than 0.5 minutes. '
      + 'Split it into shorter parts.';
    expect(result).toMatchObject({ samples: message, wav: message });
    expect(result.decoded).toBeLessThan(45);
  });

  it('names the default limit in hours', () => {
    expect(python(`print(json.dumps([
      audio_decode.MAX_AUDIO_SECONDS,
      str(audio_decode.RecordingTooLong(audio_decode.MAX_AUDIO_SECONDS)),
      str(audio_decode.RecordingTooLong(5400)),
    ]))`)).toEqual([
      14400,
      'This recording is longer than 4 hours. Split it into shorter parts.',
      'This recording is longer than 90 minutes. Split it into shorter parts.',
    ]);
  });

  it('reports a missing or unreadable file as before', () => {
    const path = join(directory, 'text.mp3');
    const result = python(`
open(${JSON.stringify(path)}, "w").write("not audio")
print(json.dumps([
    outcome(lambda: seconds("/does/not/exist.wav", 30)),
    outcome(lambda: seconds(${JSON.stringify(path)}, 30)),
]))`);
    expect(result[0]).toBe('FileNotFoundError: /does/not/exist.wav');
    expect(result[1]).toMatch(/^RuntimeError: ffmpeg could not decode the audio: /);
  });
});
