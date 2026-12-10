"""ET Scalp research and signal engine.

Runs on the operator's laptop. Talks outward to the Cloudflare Worker and
never listens for it: there is no inbound port, no tunnel, and no browser
reaching localhost. The Worker owns the trading loop, the desk state and every
decision; this process does research and, in a later phase, proposes.

It cannot trade. There is no broker client in this package, no order type, and
no code path from here to one.
"""

__version__ = "0.2.0"
