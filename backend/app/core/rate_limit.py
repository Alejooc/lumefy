"""
Rate Limiting configuration via slowapi.
Provides a pre-configured Limiter instance and key functions.
"""
import os

from slowapi import Limiter
from slowapi.util import get_remote_address

# Global limiter instance — keyed by client IP
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["60/minute"],
    enabled=os.getenv("LUMEFY_QA_DISABLE_RATE_LIMIT") != "1",
)
