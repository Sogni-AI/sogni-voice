import Boom from '@hapi/boom';
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { config } from '../config/index.js';

const execFileAsync = promisify(execFile);
const MAX_REFERENCE_SECONDS = 5 * 60;

/** Convert a reference clip to a mono 16-bit WAV file of at most five minutes. */
export async function convertReferenceAudio(inputPath, wavPath, sampleRate) {
  const bytesPerSecond = sampleRate * 2;
  await execFileAsync('ffmpeg', [
    '-nostdin', '-y', '-loglevel', 'error',
    '-i', inputPath, '-vn', '-ar', String(sampleRate), '-ac', '1', '-c:a', 'pcm_s16le',
    // Counts the audio written; the length a file states can be wrong.
    '-fs', String((MAX_REFERENCE_SECONDS + 1) * bytesPerSecond),
    wavPath,
  ], { timeout: 300000 });
  const { size } = await stat(wavPath);
  if (size > (MAX_REFERENCE_SECONDS + 0.5) * bytesPerSecond) {
    throw Boom.badRequest('Reference audio must be 5 minutes or shorter');
  }
}

/** Unpack an uploaded ZIP that holds at most twice the largest upload. */
export async function unpackZip(zipPath, directory) {
  const maxBytes = 2 * config.upload.maxFileSizeBytes;
  // Counts what is really in the archive; the sizes it lists can be wrong.
  const { stdout } = await execFileAsync('sh', [
    '-c', 'unzip -p "$1" | head -c "$2" | wc -c', 'sh', zipPath, String(maxBytes + 1),
  ], { timeout: 60000 });
  if (Number(stdout) > maxBytes) {
    throw Boom.badRequest(`Invalid ZIP file: it holds more than ${maxBytes / (1024 * 1024)} MB`);
  }
  await execFileAsync('unzip', ['-o', zipPath, '-d', directory], { timeout: 60000 });
}
