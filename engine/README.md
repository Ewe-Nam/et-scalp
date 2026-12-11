# ET Scalp engine

Research and signal service. Runs on the operator's Windows 11 laptop, talks
outward to the Cloudflare Worker, and **cannot trade**.

The Worker owns the trading loop, the desk state, the positions and every
decision. This process does research and, from a later master, proposes. It
holds no broker credential, imports no broker library, and has no order path —
there is a test that asserts each of those rather than a paragraph that
promises them (`tests/test_agent.py::TestNothingTrades`).

In Master 02 it does one thing: asks the Worker whether there is work, and is
told there is not.

## What it will not do

- Listen. There is no inbound port, no tunnel, no public API, and no browser
  calling localhost. The Worker has no address for this machine and never
  needs one.
- Bind to anything but loopback. `config.py` refuses any other host and
  `api.py` checks again at the moment of binding.
- Generate a signal. There is no placeholder strategy in here, deliberately:
  a stub is a thing that gets switched on by accident.

## Setup

Python 3.11 or newer.

```powershell
cd C:\dev\et-scalp\engine
py -3.13 -m venv .venv
.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

### The token

One shared secret, held in two places and written down nowhere else.

Generate it:

```powershell
C:\dev\et-scalp\engine\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
```

That gives 64 URL-safe characters from the system CSPRNG. Anything shorter
than 32 is refused by both sides.

Put the same value in both places, and nowhere else:

1. **The Worker**, as a secret:

   ```powershell
   cd C:\dev\et-scalp; npx cf workers secrets update ENGINE_AGENT_TOKEN --type secret_text
   ```

2. **This laptop**, in `engine/.env` (copy `.env.example` first). That file is
   gitignored and must stay so.

Do not paste the token into a chat window, a commit message, an issue, or a
terminal whose scrollback outlives the session. If it does end up somewhere it
should not, rotate it: generate a new one, set it on the Worker again, update
`engine/.env`, restart the agent. The old one stops working the moment the new
one is set.

**One deliberate gap.** `ENGINE_AGENT_TOKEN` is not declared in
`cloudflare.config.ts`. `bindings.secret()` declares a secret the Worker
*requires*, and `cf deploy` refuses to go out while any declared secret is
unset — so adding the line before the value exists blocks every unrelated
deploy until somebody sets it. The declaration goes in at the moment the
secret is set, in the same sitting. Until then the routes answer 503 and the
status endpoint reports `unconfigured`, which is the truth.

## Running

```powershell
cd C:\dev\et-scalp\engine
.venv\Scripts\python.exe -m et_engine
```

It polls every 30 seconds, logs `no work` at DEBUG, and backs off on failure.
A local health endpoint comes up on `http://127.0.0.1:8787/health` for your own
tooling; nothing else uses it.

## Tests

```powershell
cd C:\dev\et-scalp\engine
.venv\Scripts\python.exe -m pytest -q
```

No live Worker, no credentials and no network: every exchange is a mocked
transport.
