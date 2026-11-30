import { type Key, type ReactNode, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface TableColumn<T> {
  /** Unieke sleutel van de kolom. */
  key: string;
  header: ReactNode;
  /** Celinhoud; `null`, `undefined` en `""` tonen als `-`. */
  cell: (row: T) => ReactNode;
  className?: string;
  /** Maakt de kolom sorteerbaar (klik op de kop): de waarde waarop gesorteerd wordt. */
  sortValue?: (row: T) => string | number;
}

export type SortDirection = "asc" | "desc";
export interface TableSort {
  key: string;
  direction: SortDirection;
}

export interface TableProps<T> {
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => Key;
  /** Tekst als er geen rijen zijn (standaard "Geen gegevens."). */
  empty?: ReactNode;
  /** Toegankelijke naam van de tabel (visueel verborgen). */
  caption?: ReactNode;
  /** Begrens de hoogte en scroll binnen de tabel (`.twrap`, 42vh). */
  scroll?: boolean;
  className?: string;
  /** Beginsortering (alleen voor kolommen met `sortValue`); zonder: de volgorde van `rows`. */
  defaultSort?: TableSort;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** `rows` gesorteerd volgens `sort` (stabiel); onbekende kolom = ongewijzigd. */
function sortRows<T>(
  rows: readonly T[],
  columns: readonly TableColumn<T>[],
  sort: TableSort | null,
): readonly T[] {
  const column = sort && columns.find((col) => col.key === sort.key && col.sortValue);
  if (!sort || !column?.sortValue) return rows;
  const value = column.sortValue;
  const factor = sort.direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, key: value(row) }))
    .sort((a, b) => {
      const order =
        typeof a.key === "number" && typeof b.key === "number"
          ? a.key - b.key
          : collator.compare(String(a.key), String(b.key));
      return order * factor || a.index - b.index;
    })
    .map((item) => item.row);
}

function display(value: ReactNode): ReactNode {
  return value === null || value === undefined || value === "" ? "-" : value;
}

/**
 * Compacte datatabel (`.tbl`): kleine grijze koppen, dunne lijnen, hover per rij. Breed
 * materiaal scrollt horizontaal binnen de tabel, nooit de hele pagina.
 */
export function Table<T>({
  columns,
  rows,
  rowKey,
  empty,
  caption,
  scroll = false,
  className,
  defaultSort,
}: TableProps<T>) {
  const { t } = useI18n();
  const [sort, setSort] = useState<TableSort | null>(defaultSort ?? null);
  const sorted = sortRows(rows, columns, sort);
  const toggleSort = (key: string) =>
    setSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" },
    );
  return (
    <div
      className={cn(
        "relative overflow-x-auto",
        scroll && "max-h-[42vh] overflow-y-auto",
        className,
      )}
    >
      <table className="mt-1.5 w-full border-collapse text-[12.5px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                aria-sort={
                  col.sortValue && sort?.key === col.key
                    ? sort.direction === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                className={cn(
                  "border-b border-white/10 px-1.5 py-[5px] text-left text-[11.5px] font-normal text-muted",
                  scroll && "sticky top-0 bg-[#141414]",
                  col.className,
                )}
              >
                {col.sortValue ? (
                  <button
                    type="button"
                    onClick={() => toggleSort(col.key)}
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-inherit hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    {col.header}
                    <span aria-hidden className="text-[10px]">
                      {sort?.key === col.key ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}
                    </span>
                  </button>
                ) : (
                  col.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, index) => (
            <tr key={rowKey(row, index)} className="hover:bg-white/4">
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={cn(
                    "border-b border-white/5 px-1.5 py-[5px] align-top break-words",
                    col.className,
                  )}
                >
                  {display(col.cell(row))}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-1.5 py-2.5 text-muted">
                {empty ?? t("common.tableEmpty")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
