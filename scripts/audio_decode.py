"""Decode an uploaded recording to mono PCM with ffmpeg, up to a longest length.

A small compressed file can hold many hours of audio, so its size does not say
how much an engine would have to hold. Every transcription engine decodes here.
"""

import os
import shutil
import subprocess
import wave

MAX_AUDIO_SECONDS = float(os.environ.get("TRANSCRIBE_MAX_AUDIO_SECONDS") or 4 * 60 * 60)


class RecordingTooLong(ValueError):
    """Reported to the caller as is, not as a failure of the engine."""

    def __init__(self, max_seconds: float):
        limit = (
            f"{max_seconds / 3600:g} hours"
            if max_seconds >= 7200
            else f"{max_seconds / 60:g} minutes"
        )
        super().__init__(
            f"This recording is longer than {limit}. Split it into shorter parts."
        )


def _decode(audio_path, output_args, sample_rate, sample_bytes, max_seconds) -> bytes:
    if not os.path.isfile(audio_path):
        raise FileNotFoundError(audio_path)
    ffmpeg = shutil.which("ffmpeg") or shutil.which(
        "ffmpeg", path="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
    )
    if ffmpeg is None:
        raise RuntimeError("ffmpeg not found on PATH. Install with: brew install ffmpeg")

    decoded = subprocess.run(
        [
            ffmpeg, "-nostdin", "-y", "-v", "error", "-i", audio_path,
            "-vn", "-ac", "1", "-ar", str(sample_rate),
            # Stops one second past the limit by the amount of audio written. -t goes
            # by timestamps, which can jump (a paused recording) or stand still.
            "-fs", str(int((max_seconds + 1) * sample_rate * sample_bytes)),
            *output_args,
        ],
        capture_output=True,
        check=False,
        # Decoding runs hundreds of times faster than real time.
        timeout=max(120.0, max_seconds / 60),
    )
    if decoded.returncode != 0:
        raise RuntimeError(
            "ffmpeg could not decode the audio: "
            + decoded.stderr.decode("utf-8", "replace").strip()[-300:]
        )
    return decoded.stdout


def decode_samples(audio_path, sample_rate=16000, max_seconds=MAX_AUDIO_SECONDS) -> bytes:
    """Little-endian float32 samples."""
    samples = _decode(audio_path, ["-f", "f32le", "-"], sample_rate, 4, max_seconds)
    if len(samples) > max_seconds * sample_rate * 4:
        raise RecordingTooLong(max_seconds)
    return samples


def decode_wav(audio_path, wav_path, sample_rate=16000, max_seconds=MAX_AUDIO_SECONDS):
    """A 16-bit WAV file at ``wav_path``."""
    _decode(audio_path, ["-c:a", "pcm_s16le", wav_path], sample_rate, 2, max_seconds)
    with wave.open(wav_path, "rb") as wav_file:
        if wav_file.getnframes() > max_seconds * wav_file.getframerate():
            raise RecordingTooLong(max_seconds)
