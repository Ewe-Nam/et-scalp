"""The desk check-in the agent used to throw away.

The Worker reports, on every poll, what became of the desk check-in. The
agent parsed that field away and never looked at it, which meant a desk id
naming the wrong desk produced a textbook-healthy agent — polls succeeding,
no errors, nothing in the log — while the operator's desk showed no engine
for six days.

These tests cover the two halves of the repair: the field is parsed, and a
change in it is said out loud.

No live Worker, no credentials, no network.
"""

from __future__ import annotations

import logging

import httpx
import pytest

from et_engine.agent import Agent
from et_engine.client import WorkerClient
from et_engine.config import build_config
from et_engine.protocol import parse_poll_response

TOKEN = "t" * 48
DESK = "ec1488bb-0000-0000-0000-00000000beef"


def config(**overrides: str):
    values = {
        "ET_WORKER_BASE_URL": "https://et-scalp.example.workers.dev",
        "ET_ENGINE_AGENT_TOKEN": TOKEN,
        "ET_POLL_INTERVAL_SECONDS": "5",
        "ET_MAX_POLL_INTERVAL_SECONDS": "60",
        "ET_REQUEST_TIMEOUT_SECONDS": "2",
    }
    values.update(overrides)
    return build_config(values)


def body(**overrides):
    payload = {
        "work": "none",
        "serverTime": 1_765_000_000_000,
        "nextPollSeconds": 30,
        "requestId": "req-abc12345",
        "ingestionEnabled": False,
    }
    payload.update(overrides)
    return payload


def agent_for(payload, **cfg) -> Agent:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    conf = config(**cfg)
    return Agent(conf, WorkerClient(conf, transport=httpx.MockTransport(handler)))


class TestParsing:
    def test_reads_the_check_in_state(self) -> None:
        outcome = parse_poll_response(body(deskId=DESK, deskCheckIn="recorded"))
        assert outcome.desk_check_in == "recorded"
        assert outcome.desk_id == DESK
        assert outcome.desk_reachable is True

    def test_an_unavailable_check_in_is_not_reachable(self) -> None:
        outcome = parse_poll_response(body(deskId=DESK, deskCheckIn="unavailable"))
        assert outcome.desk_reachable is False

    def test_defaults_when_the_worker_says_nothing(self) -> None:
        # An older Worker, or a poll that named no desk.
        outcome = parse_poll_response(body())
        assert outcome.desk_id is None
        assert outcome.desk_check_in == "not-requested"
        assert outcome.desk_reachable is False

    def test_a_null_desk_id_means_the_claim_was_not_taken(self) -> None:
        outcome = parse_poll_response(body(deskId=None, deskCheckIn="not-requested"))
        assert outcome.desk_id is None

    @pytest.mark.parametrize("junk", [123, [], {}, True, ""])
    def test_a_nonsense_check_in_falls_back_rather_than_failing_the_poll(self, junk) -> None:
        # A malformed diagnostic must never cost us an otherwise good poll.
        outcome = parse_poll_response(body(deskCheckIn=junk))
        assert outcome.desk_check_in == "not-requested"

    def test_an_unknown_state_is_passed_through(self) -> None:
        # Forward compatibility: a newer Worker may report something this
        # agent has never heard of, and that is not a parse error.
        outcome = parse_poll_response(body(deskId=DESK, deskCheckIn="throttled"))
        assert outcome.desk_check_in == "throttled"
        assert outcome.desk_reachable is False


class TestLogging:
    @pytest.mark.asyncio
    async def test_says_so_when_the_check_in_is_recorded(self, caplog) -> None:
        agent = agent_for(body(deskId=DESK, deskCheckIn="recorded"), ET_DESK_ID=DESK)
        with caplog.at_level(logging.INFO, logger="et_engine.agent"):
            await agent.poll_once()
        assert "desk check-in recorded" in caplog.text

    @pytest.mark.asyncio
    async def test_warns_when_the_desk_did_not_record_it(self, caplog) -> None:
        agent = agent_for(body(deskId=DESK, deskCheckIn="unavailable"), ET_DESK_ID=DESK)
        with caplog.at_level(logging.WARNING, logger="et_engine.agent"):
            await agent.poll_once()
        assert "did not record the check-in" in caplog.text
        assert "unavailable" in caplog.text

    @pytest.mark.asyncio
    async def test_warns_when_the_worker_did_not_take_the_claim(self, caplog) -> None:
        # The exact shape of the six-day failure: a desk is configured, the
        # poll succeeds, and the Worker hands back no desk at all.
        agent = agent_for(body(deskId=None, deskCheckIn="not-requested"), ET_DESK_ID=DESK)
        with caplog.at_level(logging.WARNING, logger="et_engine.agent"):
            await agent.poll_once()
        assert "did not accept this agent's desk claim" in caplog.text
        assert "ET_DESK_ID" in caplog.text

    @pytest.mark.asyncio
    async def test_does_not_repeat_itself_while_nothing_changes(self, caplog) -> None:
        # One line per thirty seconds would bury the thing it exists to show.
        agent = agent_for(body(deskId=DESK, deskCheckIn="recorded"), ET_DESK_ID=DESK)
        with caplog.at_level(logging.INFO, logger="et_engine.agent"):
            await agent.poll_once()
            await agent.poll_once()
            await agent.poll_once()
        assert caplog.text.count("desk check-in recorded") == 1

    @pytest.mark.asyncio
    async def test_stays_quiet_when_no_desk_was_claimed(self, caplog) -> None:
        # "not-requested" is the correct answer when ET_DESK_ID is unset, and
        # is not worth a line.
        agent = agent_for(body())
        with caplog.at_level(logging.INFO, logger="et_engine.agent"):
            await agent.poll_once()
        assert "desk check-in" not in caplog.text

    @pytest.mark.asyncio
    async def test_records_the_state_for_the_health_endpoint(self) -> None:
        agent = agent_for(body(deskId=DESK, deskCheckIn="recorded"), ET_DESK_ID=DESK)
        await agent.poll_once()
        assert agent.state.desk_check_in == "recorded"

    @pytest.mark.asyncio
    async def test_a_failing_check_in_does_not_fail_the_poll(self, caplog) -> None:
        agent = agent_for(body(deskId=DESK, deskCheckIn="unavailable"), ET_DESK_ID=DESK)
        await agent.poll_once()
        assert agent.state.polls_ok == 1
        assert agent.state.last_error is None
        assert agent.state.connected is True
