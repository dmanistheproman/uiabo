"""Share one deadline and a small Gemini call budget across image-context stages."""

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from functools import wraps
import logging
import random
from time import monotonic, sleep

import httpx
from google.genai import errors, types


PROVIDER_DEADLINE_SECONDS = 180.0
MAX_GEMINI_CALLS = 3
GEMINI_TIMEOUT_SECONDS = 45.0
_RETRYABLE_CODES = {408, 429, 500, 502, 503, 504}
logger = logging.getLogger("uvicorn.error.image_provider")


@dataclass
class ProviderBudget:
    deadline: float = field(default_factory=lambda: monotonic() + PROVIDER_DEADLINE_SECONDS)
    gemini_calls: int = 0

    def remaining(self):
        remaining = self.deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError("The image-context provider deadline was reached.")
        return remaining

    def timeout(self, maximum):
        return min(maximum, self.remaining())

    def take_gemini_call(self):
        self.remaining()
        if self.gemini_calls >= MAX_GEMINI_CALLS:
            raise RuntimeError("The image-context provider call budget was exhausted.")
        self.gemini_calls += 1


_budget = ContextVar("image_context_provider_budget", default=None)


@contextmanager
def provider_budget(budget=None):
    """Nested services reuse the route's budget; standalone service calls get one."""
    existing = _budget.get()
    if existing is not None:
        yield existing
        return
    token = _budget.set(budget or ProviderBudget())
    try:
        yield _budget.get()
    finally:
        _budget.reset(token)


def bounded_providers(function):
    @wraps(function)
    def bounded(*args, **kwargs):
        with provider_budget():
            return function(*args, **kwargs)
    return bounded


def remaining_timeout(maximum):
    budget = _budget.get()
    return budget.timeout(maximum) if budget is not None else maximum


def _retryable(error):
    return (
        isinstance(error, errors.APIError) and error.code in _RETRYABLE_CODES
    ) or isinstance(error, (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError))


def _retry_after(error):
    headers = getattr(getattr(error, "response", None), "headers", {})
    value = headers.get("Retry-After") if headers else None
    if not value:
        return 0.0
    try:
        return max(0.0, float(value))
    except (TypeError, ValueError):
        try:
            when = parsedate_to_datetime(value)
            if when.tzinfo is None:
                when = when.replace(tzinfo=timezone.utc)
            return max(0.0, (when - datetime.now(timezone.utc)).total_seconds())
        except (TypeError, ValueError, OverflowError):
            return 0.0


def generate_content(client, *, model, contents, retry_delays=(1.0,), operation="image_context"):
    """Retry this provider stage within the shared deadline and call limit.

    SDK retries stay disabled so correction and transport retries cannot multiply.
    Long Retry-After values fail promptly instead of occupying the sole image worker.
    """
    if len(retry_delays) > 2 or any(delay <= 0 or delay > 10 for delay in retry_delays):
        raise ValueError("Image retry delays must contain at most two bounded waits.")
    with provider_budget() as budget:
        attempts = len(retry_delays) + 1
        for attempt in range(attempts):
            budget.take_gemini_call()
            timeout_ms = max(1, int(budget.timeout(GEMINI_TIMEOUT_SECONDS) * 1000))
            started = monotonic()
            try:
                response = client.models.generate_content(
                    model=model,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        http_options=types.HttpOptions(
                            timeout=timeout_ms,
                            retry_options=types.HttpRetryOptions(attempts=1),
                        ),
                    ),
                )
                # An uncancellable late response cannot trigger another stage or a save.
                budget.remaining()
                logger.info("Image provider attempt operation=%s attempt=%s max_attempts=%s "
                            "outcome=success provider_status=200 elapsed_ms=%s recovered=%s",
                            operation, attempt + 1, attempts, int((monotonic() - started) * 1000),
                            attempt > 0)
                return response
            except Exception as error:
                stop = ("nontransient" if not _retryable(error) else
                        "attempt_limit" if attempt + 1 >= attempts else
                        "call_budget" if budget.gemini_calls >= MAX_GEMINI_CALLS else None)
                delay = 0.0
                if stop is None:
                    delay = max(retry_delays[attempt] + random.uniform(0.0, 0.25), _retry_after(error))
                    try:
                        remaining = budget.remaining()
                    except TimeoutError:
                        remaining = 0.0
                    if delay > 10.0:
                        stop = "retry_after_limit"
                    elif delay + 1.0 >= remaining:
                        stop = "deadline"
                # Keep provider messages, image bytes, prompts and credentials out of logs.
                logger.warning("Image provider attempt operation=%s attempt=%s max_attempts=%s "
                               "outcome=%s provider_status=%s error_type=%s elapsed_ms=%s "
                               "retry_delay_ms=%s stop_reason=%s",
                               operation, attempt + 1, attempts,
                               "failed" if stop else "retrying", getattr(error, "code", None),
                               type(error).__name__, int((monotonic() - started) * 1000),
                               0 if stop else int(delay * 1000), stop or "none")
                if stop:
                    raise
                sleep(delay)
