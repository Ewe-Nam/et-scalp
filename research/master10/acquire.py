"""Master 10 acquisition. Prints a quote by default; downloads only when every gate passes.

    python research/master10/acquire.py quote dev
    python research/master10/acquire.py buy dev --approved "I approve USD 63.42"

The key is read from data/research-10/.env (ignored by Git) and is never printed.
Batch jobs are used because Databento bills them once, with free re-downloads for 30 days.
"""
import json, pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parents[2] / "data" / "research-10"
CEILING = 125.00                      # USD, whole phase, fixed by the brief
DATASET = "GLBX.MDP3"
SCHEMAS = ("trades", "definition", "status")
PERIODS = {"dev": ("2023-01-01", "2025-01-01"), "validation": ("2025-01-01", "2026-01-01")}  # end is exclusive


class Refused(Exception):
    pass


def request(period, schema):
    start, end = PERIODS[period]
    if schema not in SCHEMAS:
        raise Refused(f"schema {schema} is not part of this trial")
    return dict(dataset=DATASET, symbols=["GC.FUT"], stype_in="parent", schema=schema, start=start, end=end)


def spent(root=ROOT):
    f = root / "ledger.json"
    return json.loads(f.read_text()) if f.exists() else []


def quote(client, period):
    return {s: float(client.metadata.get_cost(**request(period, s))) for s in SCHEMAS}


def buy(client, period, approved, root=ROOT):
    """Gates, in order: known period, not bought before, development passed, ceiling, approval of this exact total."""
    if period not in PERIODS:
        raise Refused("unknown period")
    ledger = spent(root)
    if any(x["period"] == period for x in ledger):
        raise Refused("already bought: re-download the existing job instead")
    if period == "validation" and not (root / "development-passed").exists():
        raise Refused("development has not passed, so validation stays closed")
    q = quote(client, period)
    total = round(sum(q.values()), 2)
    already = sum(x["usd"] for x in ledger)
    if already + total > CEILING:
        raise Refused(f"USD {already + total:.2f} would exceed the ceiling of USD {CEILING:.2f}")
    if approved != f"I approve USD {total:.2f}":
        raise Refused(f"needs the exact approval for USD {total:.2f}")
    jobs = []
    for s in SCHEMAS:
        # Written before the next request, so an interruption can never hide a charge.
        ledger.append(dict(period=period, schema=s, usd=q[s], job="requested"))
        (root / "ledger.json").write_text(json.dumps(ledger, indent=1))
        job = client.batch.submit_job(**request(period, s), encoding="dbn", compression="zstd", split_duration="month")
        ledger[-1]["job"] = job["id"]
        (root / "ledger.json").write_text(json.dumps(ledger, indent=1))
        jobs.append(job["id"])
    return jobs


if __name__ == "__main__":
    import databento                  # installed only after approval
    env = dict(l.split("=", 1) for l in (ROOT / ".env").read_text().splitlines() if "=" in l)
    client = databento.Historical(env["DATABENTO_API_KEY"].strip())
    if sys.argv[1] == "quote":
        q = quote(client, sys.argv[2]); print(q, "total USD", round(sum(q.values()), 2))
    elif sys.argv[1] == "buy":
        print(buy(client, sys.argv[2], sys.argv[4] if sys.argv[3:4] == ["--approved"] else ""))
