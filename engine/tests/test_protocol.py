"""The envelope and the response parser, with no socket in sight."""

from __future__ import annotations

import logging
import re

import pytest

from et_engine.logging_config import REDACTED, RedactingFilter, configure_logging
from et_engine.protocol import (
    CLOCK_SKEW_MS,
    DRIFT_WARN_MS,
    clock_drift_ms,
    new_envelope,
    new_nonce,
    new_request_id,
    parse_poll_response,
)

TOKEN = "t" * 48

# The Worker's own patterns, restated here on purpose. If either side changes
# its mind about the format, one of these two copies fails and somebody has to
# look at both.
NONCE_PATTERN = re.compile(r"^[0-9a-f]{32}$")
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


class TestEnvelope:
    def test_nonce_matches_the_worker_pattern(self) -> None:
        assert NONCE_PATTERN.match(new_nonce())

    def test_request_id_matches_the_worker_pattern(self) -> None:
        assert REQUEST_ID_PATTERN.match(new_request_id())

    def test_nonces_are_not_reused(self) -> None:
        # Single-use by design: the Worker refuses a repeat as a replay, so a
        # retry must bring a new one.
        assert len({new_nonce() for _ in range(500)}) == 500

    def test_request_ids_are_not_reused(self) -> None:
        assert len({new_request_id() for _ in range(500)}) == 500

    def test_headers_carry_everything_the_worker_requires(self) -> None:
        headers = new_envelope(timestamp_ms=1_765_000_000_000).headers(TOKEN)
        assert headers["authorization"] == f"Bearer {TOKEN}"
        assert headers["x-engine-timestamp"] == "1765000000000"
        assert NONCE_PATTERN.match(headers["x-engine-nonce"])
        assert REQUEST_ID_PATTERN.match(headers["x-engine-request-id"])

    def test_timestamp_is_sent_as_plain_digits(self) -> None:
        # The Worker rejects anything that is not digits-only, which rules out
        # the exponent form Python would produce from a float.
        headers = new_envelope(timestamp_ms=1_765_000_000_000).headers(TOKEN)
        assert headers["x-engine-timestamp"].isdigit()

    def test_a_generated_timestamp_is_an_integer_of_sane_length(self) -> None:
        value = new_envelope().headers(TOKEN)["x-engine-timestamp"]
        assert value.isdigit() and 12 <= len(value) <= 15


class TestPollResponse:
    def good(self, **overrides) -> dict:
        payload = {
            "work": "none",
            "serverTime": 1_765_000_000_000,
            "nextPollSeconds": 30,
            "requestId": "req-abc12345",
            "ingestionEnabled": False,
        }
        payload.update(overrides)
        return payload

    def test_parses_a_no_work_response(self) -> None:
        outcome = parse_poll_response(self.good())
        assert outcome.work == "none"
        assert outcome.has_work is False
        assert outcome.next_poll_seconds == 30
        assert outcome.ingestion_enabled is False

    @pytest.mark.parametrize("payload", [None, "none", 7, [], True])
    def test_refuses_a_response_that_is_not_an_object(self, payload) -> None:
        with pytest.raises(ValueError):
            parse_poll_response(payload)

    @pytest.mark.parametrize("field", ["work", "serverTime", "nextPollSeconds"])
    def test_refuses_a_response_missing_a_required_field(self, field: str) -> None:
        payload = self.good()
        del payload[field]
        with pytest.raises(ValueError):
            parse_poll_response(payload)

    @pytest.mark.parametrize("bad", [0, -1, float("nan")])
    def test_refuses_a_nonsensical_poll_interval(self, bad) -> None:
        # A zero or negative interval from a confused Worker would turn the
        # loop into a flood.
        with pytest.raises(ValueError):
            parse_poll_response(self.good(nextPollSeconds=bad))

    def test_refuses_a_boolean_where_a_number_is_required(self) -> None:
        # `isinstance(True, int)` is True in Python, which is exactly the kind
        # of thing a defensive parser exists to catch.
        with pytest.raises(ValueError):
            parse_poll_response(self.good(serverTime=True))

    def test_reads_work_as_present_when_the_worker_ever_offers_any(self) -> None:
        assert parse_poll_response(self.good(work="proposal-window")).has_work is True


class TestClockDrift:
    def test_reports_the_difference_from_the_worker(self) -> None:
        outcome = parse_poll_response(
            {"work": "none", "serverTime": 1_000_000, "nextPollSeconds": 30}
        )
        assert clock_drift_ms(outcome, local_ms=1_005_000) == 5_000

    def test_warns_well_before_the_worker_starts_refusing(self) -> None:
        # A clock drifting toward the limit produces intermittent 401s that
        # look exactly like a bad token.
        assert DRIFT_WARN_MS < CLOCK_SKEW_MS


class TestRedaction:
    def test_removes_the_token_from_a_log_line(self, caplog) -> None:
        logger = logging.getLogger("redaction-test")
        logger.addFilter(RedactingFilter([TOKEN]))
        with caplog.at_level(logging.INFO):
            logger.info("authorization: Bearer %s", TOKEN)
        assert TOKEN not in caplog.text
        assert REDACTED in caplog.text

    def test_removes_the_token_from_an_interpolated_argument(self, caplog) -> None:
        # The case a call-site rule misses: the secret arrives through args.
        logger = logging.getLogger("redaction-args")
        logger.addFilter(RedactingFilter([TOKEN]))
        with caplog.at_level(logging.INFO):
            logger.info("headers=%s", {"authorization": f"Bearer {TOKEN}"})
        assert TOKEN not in caplog.text

    def test_leaves_ordinary_lines_alone(self, caplog) -> None:
        logger = logging.getLogger("redaction-plain")
        logger.addFilter(RedactingFilter([TOKEN]))
        with caplog.at_level(logging.INFO):
            logger.info("no work")
        assert "no work" in caplog.text

    def test_ignores_values_too_short_to_be_secrets(self) -> None:
        # Otherwise every log line turns into confetti.
        assert RedactingFilter(["ab"])._secrets == []

    def test_configure_logging_installs_the_filter(self) -> None:
        configure_logging("INFO", secrets=[TOKEN])
        handler = logging.getLogger().handlers[0]
        assert any(isinstance(f, RedactingFilter) for f in handler.filters)
