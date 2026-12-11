"""The loop and the client, against a mocked transport.

No live Worker, no credentials, no network. `httpx.MockTransport` is used
rather than a mocking library so there is one less dependency on the
operator's laptop.
"""

from __future__ import annotations

import asyncio
import inspect

import httpx
import pytest

import et_engine.agent as agent_module
from et_engine.agent import BASE_BACKOFF_SECONDS, Agent, backoff_delay
from et_engine.client import (
    AuthFailure,
    MalformedResponse,
    NetworkFailure,
    RateLimited,
    ServerFailure,
    Success,
    WorkerClient,
)
from et_engine.config import build_config

TOKEN = "t" * 48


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


NO_WORK = {
    "work": "none",
    "serverTime": 1_765_000_000_000,
    "nextPollSeconds": 30,
    "requestId": "req-abc12345",
    "ingestionEnabled": False,
}


def client_for(handler) -> WorkerClient:
    return WorkerClient(config(), transport=httpx.MockTransport(handler))


class TestClient:
    async def test_a_successful_poll_returns_the_parsed_outcome(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            body = {**NO_WORK, "serverTime": 1_765_000_000_000}
            return httpx.Response(200, json=body)

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, Success)
        assert result.outcome.has_work is False

    async def test_sends_the_full_envelope(self) -> None:
        seen: dict[str, str] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen.update(request.headers)
            return httpx.Response(200, json=NO_WORK)

        await client_for(handler).poll("0.2.0", "idle", 1)
        assert seen["authorization"] == f"Bearer {TOKEN}"
        assert seen["x-engine-timestamp"].isdigit()
        assert len(seen["x-engine-nonce"]) == 32
        assert seen["x-engine-request-id"].startswith("req-")

    async def test_every_attempt_carries_a_fresh_nonce(self) -> None:
        # Single-use by design: a retry reusing one is refused as a replay.
        nonces: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            nonces.append(request.headers["x-engine-nonce"])
            return httpx.Response(200, json=NO_WORK)

        worker = client_for(handler)
        for _ in range(5):
            await worker.poll("0.2.0", "idle", 1)
        assert len(set(nonces)) == 5

    async def test_posts_to_the_poll_endpoint(self) -> None:
        seen: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(f"{request.method} {request.url}")
            return httpx.Response(200, json=NO_WORK)

        await client_for(handler).poll("0.2.0", "idle", 1)
        assert seen == ["POST https://et-scalp.example.workers.dev/api/engine/poll"]

    @pytest.mark.parametrize("status", [401, 403])
    async def test_reports_an_auth_failure(self, status: int) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(status, json={"error": "invalid-token", "detail": "no"})

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, AuthFailure)
        assert result.reason == "invalid-token"

    async def test_treats_a_replayed_nonce_as_an_auth_failure(self) -> None:
        # Ours are random and single-use, so a 409 means the agent is wrong,
        # not the Worker — and it must not be retried quickly either way.
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(409, json={"error": "replayed-nonce", "detail": "no"})

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, AuthFailure)

    async def test_reads_retry_after_on_a_429(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(429, headers={"retry-after": "12"})

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, RateLimited)
        assert result.retry_after_seconds == 12

    async def test_survives_a_429_with_no_retry_after(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(429)

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, RateLimited)
        assert result.retry_after_seconds is None

    @pytest.mark.parametrize("status", [500, 502, 503])
    async def test_reports_a_server_failure(self, status: int) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(status)

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, ServerFailure)
        assert result.status == status

    async def test_reports_a_timeout_as_a_network_failure(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout("too slow", request=request)

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, NetworkFailure)
        assert "timeout" in result.detail

    async def test_reports_a_disconnection_as_a_network_failure(self) -> None:
        # A closed lid, a dropped wifi connection, a DNS failure: all the same
        # to the loop, which is to try again later.
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("no route to host", request=request)

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, NetworkFailure)

    async def test_reports_an_unreadable_body(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, text="<html>not json</html>")

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, MalformedResponse)

    async def test_reports_a_response_of_the_wrong_shape(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={"unexpected": True})

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, MalformedResponse)

    async def test_does_not_follow_a_redirect_with_the_token_attached(self) -> None:
        # Following one would re-send the bearer token to wherever it pointed.
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(302, headers={"location": "https://elsewhere.example/"})

        result = await client_for(handler).poll("0.2.0", "idle", 1)
        assert isinstance(result, MalformedResponse)


class TestBackoff:
    def test_the_first_failure_waits_the_base_delay(self) -> None:
        assert backoff_delay(1, 5.0, 60.0, rand=0.0) == 5.0

    def test_the_delay_doubles(self) -> None:
        assert [backoff_delay(n, 5.0, 1_000.0, rand=0.0) for n in (1, 2, 3, 4)] == [
            5.0,
            10.0,
            20.0,
            40.0,
        ]

    def test_the_delay_is_capped(self) -> None:
        assert backoff_delay(20, 5.0, 60.0, rand=0.0) == 60.0

    def test_jitter_only_ever_shortens_the_wait(self) -> None:
        # Subtractive, so a jittered delay can never exceed the ceiling.
        for rand in (0.0, 0.5, 1.0):
            assert 0 < backoff_delay(20, 5.0, 60.0, rand=rand) <= 60.0

    def test_jitter_actually_varies_the_delay(self) -> None:
        assert backoff_delay(3, 5.0, 1_000.0, rand=0.0) != backoff_delay(
            3, 5.0, 1_000.0, rand=1.0
        )


class TestAgent:
    def agent_for(self, handler, **overrides) -> Agent:
        settings = config(**overrides)
        return Agent(settings, WorkerClient(settings, transport=httpx.MockTransport(handler)))

    async def test_a_successful_poll_leaves_the_agent_idle(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json=NO_WORK)

        agent = self.agent_for(handler)
        await agent.poll_once()
        assert agent.state.state == "idle"
        assert agent.state.polls_ok == 1
        assert agent.state.consecutive_failures == 0

    async def test_honours_the_interval_the_worker_asks_for(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={**NO_WORK, "nextPollSeconds": 45})

        assert await self.agent_for(handler).poll_once() == 45

    async def test_never_polls_faster_than_its_own_floor(self) -> None:
        # A Worker asking for one second must not turn the loop into a flood.
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={**NO_WORK, "nextPollSeconds": 1})

        agent = self.agent_for(handler, ET_POLL_INTERVAL_SECONDS="30")
        assert await agent.poll_once() == 30

    async def test_backs_off_after_a_server_failure(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(503)

        agent = self.agent_for(handler)
        agent._rand = lambda: 0.0
        first = await agent.poll_once()
        second = await agent.poll_once()
        assert first == BASE_BACKOFF_SECONDS
        assert second == BASE_BACKOFF_SECONDS * 2
        assert agent.state.state == "degraded"

    async def test_waits_the_longest_interval_after_an_auth_failure(self) -> None:
        # A wrong token does not become right by being sent again, and a fast
        # loop against one is indistinguishable from a brute-force attempt.
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(401, json={"error": "invalid-token"})

        agent = self.agent_for(handler)
        assert await agent.poll_once() == agent._config.max_poll_interval_seconds

    async def test_obeys_retry_after(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(429, headers={"retry-after": "17"})

        assert await self.agent_for(handler).poll_once() == 17

    async def test_recovers_after_connectivity_returns(self) -> None:
        attempts = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            attempts["n"] += 1
            if attempts["n"] <= 3:
                raise httpx.ConnectError("offline", request=request)
            return httpx.Response(200, json=NO_WORK)

        agent = self.agent_for(handler)
        for _ in range(3):
            await agent.poll_once()
        assert agent.state.consecutive_failures == 3
        assert agent.state.state == "degraded"

        await agent.poll_once()
        assert agent.state.consecutive_failures == 0
        assert agent.state.state == "idle"
        assert agent.state.last_error is None

    async def test_stops_cleanly_when_asked(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={**NO_WORK, "nextPollSeconds": 3600})

        agent = self.agent_for(handler)
        task = asyncio.create_task(agent.run())
        await asyncio.sleep(0.05)
        agent.request_stop()
        # Returns immediately rather than after the hour it was told to wait.
        await asyncio.wait_for(task, timeout=2)
        assert task.done()

    async def test_a_stop_during_a_long_wait_does_not_hang(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(503)

        agent = self.agent_for(handler, ET_MAX_POLL_INTERVAL_SECONDS="600")
        task = asyncio.create_task(agent.run())
        await asyncio.sleep(0.05)
        agent.request_stop()
        await asyncio.wait_for(task, timeout=2)


class TestNothingTrades:
    """The restrictions this phase exists to keep, asserted rather than promised."""

    async def test_five_polls_reach_only_the_poll_endpoint(self) -> None:
        seen: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen.append(str(request.url))
            return httpx.Response(200, json=NO_WORK)

        settings = config()
        agent = Agent(settings, WorkerClient(settings, transport=httpx.MockTransport(handler)))
        for _ in range(5):
            await agent.poll_once()

        assert set(seen) == {"https://et-scalp.example.workers.dev/api/engine/poll"}
        assert agent.state.polls_ok == 5

    def test_the_client_exposes_exactly_two_ways_to_talk_to_the_worker(self) -> None:
        # Checked against the public surface rather than against the source
        # text: a comment mentioning the word "order" is not a code path, and a
        # test that cannot tell the difference gets deleted the first time it
        # cries wolf.
        #
        # `submit_proposal` was deliberately absent until Master 03 and is
        # deliberately present now. It is not an execution path: it posts a
        # suggestion to a route that hands it to a desk, and the desk refuses
        # it for an unbound desk, a paused bot or any risk rule that binds.
        # The invariant this test actually guards is the one below it — that
        # nothing here reaches a broker.
        public = {name for name in dir(WorkerClient) if not name.startswith("_")}
        assert public == {"poll", "submit_proposal", "aclose"}

    def test_no_module_in_the_package_imports_a_broker_library(self) -> None:
        # Parsed, not grepped. `ast` sees imports and ignores prose, so this
        # fails only when something is genuinely importable.
        import ast
        import pathlib

        import et_engine

        forbidden = {"MetaTrader5", "mt5", "exness", "ccxt", "ib_insync"}
        package = pathlib.Path(et_engine.__file__).parent

        imported: set[str] = set()
        for path in package.glob("*.py"):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imported.update(alias.name.split(".")[0] for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imported.add(node.module.split(".")[0])

        assert not (imported & forbidden), f"broker library imported: {imported & forbidden}"

    def test_the_package_exposes_no_order_function(self) -> None:
        import et_engine.agent
        import et_engine.api
        import et_engine.client
        import et_engine.config
        import et_engine.protocol

        modules = (
            et_engine.agent,
            et_engine.api,
            et_engine.client,
            et_engine.config,
            et_engine.protocol,
        )
        suspicious = ("place_order", "send_order", "submit_proposal", "execute", "close_position")
        for module in modules:
            for name in dir(module):
                assert name not in suspicious, f"{module.__name__} exposes {name}"
