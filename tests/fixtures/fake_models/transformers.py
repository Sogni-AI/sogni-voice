"""Stands in for transformers: a window of audio is "heard" as its number of samples.

Each window takes FAKE_MODEL_SECONDS and adds a line to the file FAKE_MODEL_LOG.
"""

import os
import time
from types import SimpleNamespace

__version__ = "fake"


def work(kind, samples):
    time.sleep(float(os.environ["FAKE_MODEL_SECONDS"]))
    with open(os.environ["FAKE_MODEL_LOG"], "a") as log:
        log.write(f"{kind} {samples}\n")


class Inputs(dict):
    def to(self, *_args):
        return self


class AutoProcessor:
    feature_extractor = SimpleNamespace(sampling_rate=16000)

    @classmethod
    def from_pretrained(cls, *_args, **_kwargs):
        return cls()

    def __call__(self, audio, **_kwargs):
        return Inputs(samples=len(audio))

    def batch_decode(self, samples, **_kwargs):
        return [str(samples)]

    def decode(self, samples, **_kwargs):
        work("timestamps", samples)
        return None, [[{"token": f" {samples}", "start": 0.0, "end": samples / 16000}]]


class ParakeetForTDT:
    @classmethod
    def from_pretrained(cls, *_args, **_kwargs):
        return cls()

    def to(self, _device):
        return self

    def eval(self):
        return self

    def generate(self, samples, **_kwargs):
        work("text", samples)
        return SimpleNamespace(sequences=samples, durations=None)
