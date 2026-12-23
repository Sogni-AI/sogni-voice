import Boom from '@hapi/boom';
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { config } from '../config/index.js';

const execFileAsync = promisify(execFile);
const MAX_REFERENCE_SECONDS = 5 * 60;
const unpackScript = fileURLToPath(new URL('../../scripts/unpack_zip.py', import.meta.url));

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

/** Unpack an uploaded ZIP that holds at most twice the largest upload, with an engine's Python. */
export async function unpackZip(zipPath, directory, pythonPath) {
  const maxBytes = 2 * config.upload.maxFileSizeBytes;
  try {
    await execFileAsync(pythonPath, [unpackScript, zipPath, directory, String(maxBytes)], {
      timeout: 60000,
    });
  } catch (error) {
    if (error.code === 3) throw Boom.badRequest(`Invalid ZIP file: ${error.stdout.trim()}`);
    throw error;
  }
}
