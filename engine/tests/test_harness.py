"""The test fixture: that it is fixed, and that it stays switched off."""

from __future__ import annotations

import httpx
import pytest

from et_engine.agent import Agent
from et_engine.client import WorkerClient
from et_engine.config import ConfigError, EngineConfig, build_config
from et_engine.harness import (
    FIXTURE_DIRECTION,
    FIXTURE_PROPOSAL_ID,
    FIXTURE_STOP_LOSS,
    FIXTURE_SYMBOL,
    build_fixture,
    fixture_enabled,
)

TOKEN = "t" * 64


def base_values(**extra: str) -> dict[str, str]:
    values = {
        "ET_WORKER_BASE_URL": "https://example.workers.dev",
        "ET_ENGINE_AGENT_TOKEN": TOKEN,
    }
    values.update(extra)
    return values


class TestSwitchedOffByDefault:
    def test_a_config_with_nothing_set_has_the_harness_off(self) -> None:
        assert build_config(base_values()).test_proposal is False

    @pytest.mark.parametrize(
        "raw",
        ["", "0", "true", "True", "yes", "on", "YES", "enabled", " 1", "1 ", "01", None],
    )
    def test_only_the_exact_string_one_switches_it_on(self, raw: str | None) -> None:
        # Not truthiness, and not a friendly list of words. Every value here is
        # something a hurried operator might type expecting it to work, and
        # every one of them leaves the harness off.
        assert fixture_enabled(raw) is False

    def test_the_exact_string_one_switches_it_on(self) -> None:
        assert fixture_enabled("1") is True

    def test_switching_it_on_without_a_desk_is_refused_at_startup(self) -> None:
        # Refused loudly rather than silently doing nothing. An operator who
        # turned the harness on and saw no proposal would reasonably go looking
        # for a broken channel.
        with pytest.raises(ConfigError, match="ET_DESK_ID"):
            build_config(base_values(ET_TEST_PROPOSAL="1"))

    def test_switching_it_on_with_a_desk_is_accepted(self) -> None:
        config = build_config(base_values(ET_TEST_PROPOSAL="1", ET_DESK_ID="desk-1"))
        assert config.test_proposal is True
        assert config.desk_id == "desk-1"


class TestTheFixtureIsFixed:
    def test_the_proposal_id_is_a_constant(self) -> None:
        a = build_fixture("desk-1", 1_000_000)["proposal"]
        b = build_fixture("desk-1", 9_999_999)["proposal"]
        assert a["proposalId"] == FIXTURE_PROPOSAL_ID  # type: ignore[index]
        assert b["proposalId"] == FIXTURE_PROPOSAL_ID  # type: ignore[index]

    def test_two_fixtures_differ_only_in_their_timestamps(self) -> None:
        a = dict(build_fixture("desk-1", 1_000_000)["proposal"])  # type: ignore[arg-type]
        b = dict(build_fixture("desk-1", 5_000_000)["proposal"])  # type: ignore[arg-type]
        for field in ("createdAt", "expiresAt"):
            a.pop(field)
            b.pop(field)
        assert a == b

    def test_it_names_no_entry_price(self) -> None:
        # A market proposal. The engine does not observe prices, so naming one
        # would be a fabrication travelling under an authenticated token.
        proposal = build_fixture("desk-1", 1_000_000)["proposal"]
        assert proposal["entryPrice"] is None  # type: ignore[index]
        assert proposal["entryType"] == "market"  # type: ignore[index]

    def test_its_labels_identify_it_as_a_test(self) -> None:
        proposal = build_fixture("desk-1", 1_000_000)["proposal"]
        assert proposal["strategyId"] == "test-harness"  # type: ignore[index]
        assert proposal["regime"] == "test-fixture"  # type: ignore[index]
        assert "test" in str(proposal["proposalId"])  # type: ignore[index]

    def test_the_stop_is_on_the_correct_side_for_its_direction(self) -> None:
        # 1.0000 against a modelled EURUSD around 1.0872. Wide on purpose: a
        # tight bracket would fail for market reasons and send an operator
        # hunting for a bug in the channel.
        assert FIXTURE_DIRECTION == "long"
        assert FIXTURE_STOP_LOSS < 1.0872
        assert FIXTURE_SYMBOL == "EURUSD"

    def test_it_carries_the_desk_it_was_addressed_to(self) -> None:
        proposal = build_fixture("desk-7", 1_000_000)["proposal"]
        assert proposal["deskId"] == "desk-7"  # type: ignore[index]


def config_for(**extra: str) -> EngineConfig:
    return build_config(base_values(**extra))


def agent_with(transport: httpx.MockTransport, config: EngineConfig) -> Agent:
    client = WorkerClient(config, transport=transport)
    return Agent(config=config, client=client)


class TestTheAgentOnlyProposesInTestMode:
    async def test_production_mode_sends_no_proposal_at_all(self) -> None:
        seen: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(str(request.url))
            return httpx.Response(
                200,
                json={
                    "work": "none",
                    "serverTime": 1_700_000_000_000,
                    "nextPollSeconds": 30,
                    "requestId": "req-00000001",
                    "ingestionEnabled": True,
                    "deskId": None,
                },
            )

        config = config_for(ET_DESK_ID="desk-1")
        agent = agent_with(httpx.MockTransport(handler), config)
        for _ in range(3):
            await agent.poll_once()

        assert config.test_proposal is False
        assert all(url.endswith("/api/engine/poll") for url in seen)
        assert not any("proposal" in url for url in seen)

    async def test_test_mode_sends_the_fixture_once_and_only_the_fixture(self) -> None:
        posted: list[dict[str, object]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            if str(request.url).endswith("/api/engine/proposal"):
                import json

                posted.append(json.loads(request.content))
                return httpx.Response(
                    201,
                    json={"status": "accepted", "proposalId": FIXTURE_PROPOSAL_ID, "positions": 1},
                )
            return httpx.Response(
                200,
                json={
                    "work": "none",
                    "serverTime": 1_700_000_000_000,
                    "nextPollSeconds": 30,
                    "requestId": "req-00000001",
                    "ingestionEnabled": True,
                    "deskId": "desk-1",
                },
            )

        config = config_for(ET_TEST_PROPOSAL="1", ET_DESK_ID="desk-1")
        agent = agent_with(httpx.MockTransport(handler), config)
        for _ in range(4):
            await agent.poll_once()

        # Once per run, not once per poll: a refusal every thirty seconds is
        # noise an operator would learn to ignore.
        assert len(posted) == 1
        assert posted[0]["proposal"]["proposalId"] == FIXTURE_PROPOSAL_ID  # type: ignore[index]

    async def test_a_refused_fixture_is_not_retried_with_a_different_payload(self) -> None:
        posted: list[dict[str, object]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            if str(request.url).endswith("/api/engine/proposal"):
                import json

                posted.append(json.loads(request.content))
                return httpx.Response(
                    422,
                    json={
                        "status": "rejected",
                        "proposalId": FIXTURE_PROPOSAL_ID,
                        "reason": "desk-not-bound",
                        "detail": "This desk is not bound to an engine.",
                    },
                )
            return httpx.Response(
                200,
                json={
                    "work": "none",
                    "serverTime": 1_700_000_000_000,
                    "nextPollSeconds": 30,
                    "requestId": "req-00000001",
                    "ingestionEnabled": True,
                    "deskId": "desk-1",
                },
            )

        config = config_for(ET_TEST_PROPOSAL="1", ET_DESK_ID="desk-1")
        agent = agent_with(httpx.MockTransport(handler), config)
        for _ in range(3):
            await agent.poll_once()

        # A desk that refused has answered. An agent that tried a different
        # payload would be an agent looking for a yes.
        assert len(posted) == 1

    async def test_a_rejection_does_not_degrade_the_agent(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if str(request.url).endswith("/api/engine/proposal"):
                return httpx.Response(
                    422,
                    json={"status": "rejected", "reason": "desk-not-bound", "detail": "no"},
                )
            return httpx.Response(
                200,
                json={
                    "work": "none",
                    "serverTime": 1_700_000_000_000,
                    "nextPollSeconds": 30,
                    "requestId": "req-00000001",
                    "ingestionEnabled": True,
                    "deskId": "desk-1",
                },
            )

        config = config_for(ET_TEST_PROPOSAL="1", ET_DESK_ID="desk-1")
        agent = agent_with(httpx.MockTransport(handler), config)
        await agent.poll_once()

        # The channel is healthy; the desk simply said no. Treating a refusal
        # as a connectivity failure would make the agent back off from a
        # Worker that is answering it perfectly well.
        assert agent.state.state == "idle"
        assert agent.state.consecutive_failures == 0


class TestTheDeskIdTravels:
    async def test_the_poll_carries_the_configured_desk(self) -> None:
        bodies: list[dict[str, object]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            import json

            bodies.append(json.loads(request.content))
            return httpx.Response(
                200,
                json={
                    "work": "none",
                    "serverTime": 1_700_000_000_000,
                    "nextPollSeconds": 30,
                    "requestId": "req-00000001",
                    "ingestionEnabled": True,
                    "deskId": "desk-9",
                },
            )

        config = config_for(ET_DESK_ID="desk-9")
        agent = agent_with(httpx.MockTransport(handler), config)
        await agent.poll_once()

        assert bodies[0]["deskId"] == "desk-9"

    async def test_an_agent_with_no_desk_sends_no_desk_id(self) -> None:
        bodies: list[dict[str, object]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            import json

            bodies.append(json.loads(request.content))
            return httpx.Response(
                200,
                json={
                    "work": "none",
                    "serverTime": 1_700_000_000_000,
                    "nextPollSeconds": 30,
                    "requestId": "req-00000001",
                    "ingestionEnabled": True,
                    "deskId": None,
                },
            )

        agent = agent_with(httpx.MockTransport(handler), config_for())
        await agent.poll_once()

        # Absent, not empty-string: the Worker treats a blank id as "no desk"
        # anyway, but sending one invites a lookup that can only fail.
        assert "deskId" not in bodies[0]
