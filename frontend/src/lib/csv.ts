import { saveBlob } from "@/api/client";

/** Eén CSV-veld: tussen aanhalingstekens als het een scheidingsteken, aanhalingsteken of regeleinde bevat. */
export function csvField(value: string): string {
  // Een veld dat met = + - @ begint, kan een spreadsheet als formule uitvoeren: zet er ' voor.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Kop en regels als CSV met `;` als scheidingsteken (zoals Excel in België het verwacht). */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [header, ...rows].map((row) => row.map(csvField).join(";")).join("\r\n") + "\r\n";
}

/** Bewaart CSV-tekst als `<prefix>-JJJJ-MM-DD.csv`, met BOM zodat Excel UTF-8 herkent. */
export function downloadCsv(prefix: string, csv: string): void {
  saveBlob(
    new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }),
    `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`,
  );
}
