"""Configuration is validated at startup, so these are the startup failures."""

from __future__ import annotations

import pytest

from et_engine.config import ConfigError, build_config, load_env, parse_env_file

TOKEN = "t" * 48


def values(**overrides: str) -> dict[str, str]:
    base = {
        "ET_WORKER_BASE_URL": "https://et-scalp.example.workers.dev",
        "ET_ENGINE_AGENT_TOKEN": TOKEN,
    }
    base.update(overrides)
    return {k: v for k, v in base.items() if v is not None}


def test_accepts_a_minimal_configuration() -> None:
    config = build_config(values())
    assert config.poll_url.endswith("/api/engine/poll")
    assert config.proposal_url.endswith("/api/engine/proposal")
    assert config.local_host == "127.0.0.1"


def test_strips_a_trailing_slash_so_urls_do_not_double_up() -> None:
    config = build_config(values(ET_WORKER_BASE_URL="https://example.workers.dev/"))
    assert config.poll_url == "https://example.workers.dev/api/engine/poll"


@pytest.mark.parametrize("key", ["ET_WORKER_BASE_URL", "ET_ENGINE_AGENT_TOKEN"])
def test_requires_each_mandatory_variable(key: str) -> None:
    broken = values()
    del broken[key]
    with pytest.raises(ConfigError, match=key):
        build_config(broken)


@pytest.mark.parametrize("key", ["ET_WORKER_BASE_URL", "ET_ENGINE_AGENT_TOKEN"])
def test_treats_whitespace_as_missing(key: str) -> None:
    with pytest.raises(ConfigError, match=key):
        build_config(values(**{key: "   "}))


def test_refuses_plain_http_to_a_remote_host() -> None:
    # The token is a bearer credential. Over plain HTTP it is readable by
    # anything on the path, and that is the agent's problem to refuse rather
    # than the operator's to notice.
    with pytest.raises(ConfigError, match="https"):
        build_config(values(ET_WORKER_BASE_URL="http://et-scalp.example.workers.dev"))


def test_allows_plain_http_to_localhost_for_development() -> None:
    config = build_config(values(ET_WORKER_BASE_URL="http://127.0.0.1:3001"))
    assert config.poll_url == "http://127.0.0.1:3001/api/engine/poll"


@pytest.mark.parametrize(
    "url",
    ["not-a-url", "ftp://example.com", "https://", "file:///etc/passwd"],
)
def test_refuses_a_url_that_is_not_an_http_endpoint(url: str) -> None:
    with pytest.raises(ConfigError):
        build_config(values(ET_WORKER_BASE_URL=url))


def test_refuses_a_token_shorter_than_the_worker_accepts() -> None:
    with pytest.raises(ConfigError, match="32 characters"):
        build_config(values(ET_ENGINE_AGENT_TOKEN="short"))


def test_refuses_the_placeholder_from_the_example_file() -> None:
    with pytest.raises(ConfigError, match="placeholder"):
        build_config(
            values(ET_ENGINE_AGENT_TOKEN="replace-me-with-a-64-character-random-token-not-this-one")
        )


@pytest.mark.parametrize("bad", ["0", "-5", "abc", "nan", "inf"])
def test_refuses_a_nonsensical_poll_interval(bad: str) -> None:
    with pytest.raises(ConfigError, match="ET_POLL_INTERVAL_SECONDS"):
        build_config(values(ET_POLL_INTERVAL_SECONDS=bad))


def test_refuses_a_ceiling_below_the_floor() -> None:
    with pytest.raises(ConfigError, match="MAX_POLL"):
        build_config(
            values(ET_POLL_INTERVAL_SECONDS="60", ET_MAX_POLL_INTERVAL_SECONDS="30")
        )


def test_refuses_an_unknown_log_level() -> None:
    with pytest.raises(ConfigError, match="ET_LOG_LEVEL"):
        build_config(values(ET_LOG_LEVEL="CHATTY"))


@pytest.mark.parametrize("host", ["0.0.0.0", "192.168.1.5", "example.com", "::"])
def test_refuses_to_bind_the_local_service_anywhere_routable(host: str) -> None:
    # The one rule here that is about security rather than sanity: the local
    # service is unauthenticated, so a routable bind publishes it.
    with pytest.raises(ConfigError, match="loopback"):
        build_config(values(ET_LOCAL_HOST=host))


def test_accepts_the_loopback_spellings() -> None:
    for host in ("127.0.0.1", "localhost", "::1"):
        assert build_config(values(ET_LOCAL_HOST=host)).local_host == host


class TestEnvFile:
    def test_reads_simple_pairs(self) -> None:
        parsed = parse_env_file("A=1\nB=two\n")
        assert parsed == {"A": "1", "B": "two"}

    def test_ignores_comments_and_blank_lines(self) -> None:
        assert parse_env_file("# note\n\nA=1\n   \n") == {"A": "1"}

    def test_strips_one_layer_of_quotes(self) -> None:
        # Tokens pasted from a password manager often arrive wearing them.
        assert parse_env_file('A="quoted"\nB=\'single\'\n') == {"A": "quoted", "B": "single"}

    def test_keeps_equals_signs_inside_a_value(self) -> None:
        assert parse_env_file("A=a=b=c") == {"A": "a=b=c"}

    def test_the_process_environment_wins_over_the_file(self, tmp_path) -> None:
        # So one value can be overridden for a single run without editing a
        # file the operator will forget they edited.
        path = tmp_path / ".env"
        path.write_text("ET_LOG_LEVEL=DEBUG\n", encoding="utf-8")
        merged = load_env(path, {"ET_LOG_LEVEL": "ERROR"})
        assert merged["ET_LOG_LEVEL"] == "ERROR"

    def test_a_missing_file_is_not_an_error(self, tmp_path) -> None:
        assert load_env(tmp_path / "absent", {"A": "1"}) == {"A": "1"}
