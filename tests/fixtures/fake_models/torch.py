"""The part of torch that scripts/parakeet_transformers_daemon.py uses."""

from contextlib import nullcontext as inference_mode  # noqa: F401
from types import SimpleNamespace

bfloat16 = float32 = None
cuda = SimpleNamespace(is_available=lambda: False)
