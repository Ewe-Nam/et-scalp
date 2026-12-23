"""Sending a proposal: what goes out, and what every answer is taken to mean.

Against a mocked transport. The rule under test is that an answer is only
"accepted" when the desk said so: a refusal, an outage and an unreadable reply
must never be mistaken for one, and nothing here retries on its own.
"""

from __future__ import annotations

import json

import httpx
import pytest

from et_engine.agent import Agent
from et_engine.api import create_app, serve
from et_engine.agent import AgentState
from et_engine.client import (
    AuthFailure,
    MalformedResponse,
    NetworkFailure,
    ProposalOutcome,
    RateLimited,
    ServerFailure,
    WorkerClient,
)
from et_engine.config import build_config
from et_engine.harness import build_fixture

TOKEN = "t" * 48
BODY = build_fixture("desk-1", 1_765_000_000_000)


def config(**over: str):
    return build_config(
        {
            "ET_WORKER_BASE_URL": "https://et-scalp.example.workers.dev",
            "ET_ENGINE_AGENT_TOKEN": TOKEN,
            **over,
        }
    )


async def submit(respond):
    """Submit once. Returns the result and every request that went out."""
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if isinstance(respond, type):
            raise respond("gone", request=request)
        return respond

    client = WorkerClient(config(), transport=httpx.MockTransport(handler))
    result = await client.submit_proposal(BODY)
    await client.aclose()
    return result, seen


class TestSubmitProposal:
    async def test_sends_the_body_once_with_the_full_envelope(self) -> None:
        result, seen = await submit(httpx.Response(201, json={"status": "accepted"}))
        assert result == ProposalOutcome("accepted", None, None, 201)
        (request,) = seen
        assert str(request.url) == "https://et-scalp.example.workers.dev/api/engine/proposal"
        assert json.loads(request.content) == BODY
        assert request.headers["authorization"] == f"Bearer {TOKEN}"
        for name in ("x-engine-timestamp", "x-engine-nonce", "x-engine-request-id"):
            assert request.headers[name]

    async def test_a_resend_keeps_the_proposal_id_and_changes_the_nonce(self) -> None:
        _, (first,) = await submit(httpx.Response(503))
        _, (second,) = await submit(httpx.Response(503))
        assert first.content == second.content
        assert first.headers["x-engine-nonce"] != second.headers["x-engine-nonce"]

    @pytest.mark.parametrize(
        ("status", "body", "expected"),
        [
            (422, {"status": "rejected", "reason": "strategy-retired", "detail": "no"},
             ProposalOutcome("rejected", "strategy-retired", "no", 422)),
            (200, {"status": "duplicate", "reason": "duplicate"},
             ProposalOutcome("duplicate", "duplicate", None, 200)),
            # Refused at the edge: there is an error and no status.
            (400, {"error": "missing-field", "detail": "stopLoss: required"},
             ProposalOutcome("rejected", "missing-field", "stopLoss: required", 400)),
            # Fields of the wrong type are dropped, not passed on.
            (422, {"status": "rejected", "reason": 7, "detail": ["x"]},
             ProposalOutcome("rejected", None, None, 422)),
        ],
    )
    async def test_reports_what_the_desk_decided(self, status, body, expected) -> None:
        result, seen = await submit(httpx.Response(status, json=body))
        assert result == expected
        assert len(seen) == 1

    @pytest.mark.parametrize(
        ("respond", "expected"),
        [
            (httpx.Response(401, json={"error": "invalid-token"}), AuthFailure(401, "invalid-token")),
            (httpx.Response(403, json={"error": "desk-not-authorized"}),
             AuthFailure(403, "desk-not-authorized")),
            (httpx.Response(409, json={"error": "replayed-nonce"}), AuthFailure(409, "replayed-nonce")),
            (httpx.Response(429, headers={"retry-after": "9"}), RateLimited(9.0)),
            # The desk could not answer: unknown, so neither accepted nor rejected.
            (httpx.Response(503, json={"error": "desk-unavailable"}), ServerFailure(503)),
        ],
    )
    async def test_a_failure_is_never_a_decision(self, respond, expected) -> None:
        result, seen = await submit(respond)
        assert result == expected
        assert len(seen) == 1

    @pytest.mark.parametrize("error", [httpx.ReadTimeout, httpx.ConnectError])
    async def test_a_lost_connection_is_reported_and_not_retried(self, error) -> None:
        result, seen = await submit(error)
        assert isinstance(result, NetworkFailure)
        assert len(seen) == 1

    @pytest.mark.parametrize(
        "respond",
        [
            httpx.Response(200, text="<html>"),
            httpx.Response(200, json=["accepted"]),
            # Not followed: that would send the token wherever it pointed.
            httpx.Response(302, headers={"location": "https://elsewhere.example/"}),
        ],
    )
    async def test_an_unreadable_answer_is_not_an_acceptance(self, respond) -> None:
        result, seen = await submit(respond)
        assert isinstance(result, MalformedResponse)
        assert len(seen) == 1

    async def test_an_empty_answer_is_not_an_acceptance(self) -> None:
        result, _ = await submit(httpx.Response(200, json={}))
        assert result == ProposalOutcome("rejected", None, None, 200)


class TestTheLocalService:
    async def test_health_says_disconnected_and_gives_nothing_away(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("no route to host", request=request)

        settings = config(ET_DESK_ID="desk-1")
        agent = Agent(settings, WorkerClient(settings, transport=httpx.MockTransport(handler)))
        await agent.poll_once()

        app = httpx.ASGITransport(app=create_app(settings, agent.state))
        async with httpx.AsyncClient(transport=app, base_url="http://127.0.0.1") as local:
            response = await local.get("/health")
            assert (await local.get("/docs")).status_code == 404
            assert (await local.get("/openapi.json")).status_code == 404
        body = response.json()
        assert body["connected"] is False
        assert body["executionEnabled"] is False
        for private in (TOKEN, "example.workers.dev", "desk-1"):
            assert private not in response.text

    def test_refuses_to_bind_anything_but_loopback(self) -> None:
        import dataclasses

        with pytest.raises(RuntimeError, match="loopback"):
            serve(dataclasses.replace(config(), local_host="0.0.0.0"), AgentState())
