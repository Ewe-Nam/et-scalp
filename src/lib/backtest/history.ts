/** Reads the downloaded history and proves it is the file its manifest names. Node only. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { Timeframe } from "../types";
import { parseCandleCsv, type Dataset } from "./dataset";

export function readHistory(timeframe: Timeframe, symbol = "XAUUSD"): Dataset {
  const path = `data/history/${symbol}-${timeframe}`;
  const text = fs.readFileSync(`${path}.csv`, "utf8");
  const manifest = JSON.parse(fs.readFileSync(`${path}.json`, "utf8"));
  const sha256 = createHash("sha256").update(text).digest("hex");
  if (sha256 !== manifest.sha256) throw new Error(`${path}.csv is not the file its manifest describes.`);
  return parseCandleCsv(text, { symbol, timeframe, source: manifest.source, sha256 });
}
