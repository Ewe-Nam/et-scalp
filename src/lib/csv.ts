/**
 * Generic CSV helpers.
 *
 * Every export carries a `data_mode` column so a downloaded file can never be
 * mistaken for a record of real trading. Callers set it to `SIMULATED`.
 */

const escape = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Builds a CSV from uniform row objects; the first row supplies the header. */
export function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "";
  const header = Object.keys(rows[0]);
  return [
    header.join(","),
    ...rows.map((r) => header.map((k) => escape(r[k])).join(",")),
  ].join("\n");
}

/** Triggers a browser download. No data leaves the machine. */
export function downloadCsv(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
