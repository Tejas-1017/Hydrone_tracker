"""Buddy - voice-first personal calendar assistant."""

__version__ = "1.0.0"

import os as _os

# Must be set before numpy and CTranslate2 load. By default both reserve hundreds of MB,
# and on a busy PC speech recognition then fails with "mkl_malloc: failed to allocate memory".
_os.environ.setdefault("CT2_USE_MKL", "0")
_os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
