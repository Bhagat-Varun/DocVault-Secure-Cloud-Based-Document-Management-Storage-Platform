"""Make this service importable as `app` without a manual PYTHONPATH."""

import sys
from pathlib import Path

_BACKEND = Path(__file__).resolve().parents[2]
_SERVICE = _BACKEND / "document-service"
for _path in (str(_SERVICE), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)
