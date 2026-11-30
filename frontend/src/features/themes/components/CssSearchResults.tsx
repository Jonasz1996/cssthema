import { Link } from "react-router";
import { useCssSearch } from "@/api/queries/themes";
import { Category } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { editorPath } from "../lib/actions";

/**
 * "Ook in de CSS" (R4-9): bij een zoekterm van minstens 2 tekens de thema's waarvan de CSS
 * (draft) die tekst bevat, met de eerste regels en hun nummer (klik = editor op die regel, R5-2).
 * Standaard dicht.
 */
export function CssSearchResults({ query }: { query: string }) {
  const { t, tc } = useI18n();
  const q = query.trim();
  const search = useCssSearch(q);
  if (q.length < 2 || !search.data || search.data.query !== q) return null;
  const { items, truncated } = search.data;
  return (
    <Category
      title={t("themes.cssSearchTitle", { query: q })}
      count={truncated ? `${items.length}+` : items.length}
      defaultOpen={false}
      storageKey="cssthema.themes.cssSearch"
      className="mb-3"
    >
      <div className="px-3.5 pb-3" data-css-search>
        {items.length === 0 ? (
          <p className="m-0 text-[12.5px] text-muted">{t("themes.cssSearchNone")}</p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {items.map((item) => (
              <li key={item.id} className="min-w-0">
                <Link to={editorPath(item.id)} className="font-bold text-heading hover:underline">
                  {item.name}
                </Link>{" "}
                <span className="text-[12px] text-dim">
                  /{item.slug}.css · {tc("themes.cssSearchLines", item.matches)}
                </span>
                <ol className="m-0 mt-0.5 list-none p-0 font-mono text-[12px]">
                  {item.lines.map((line) => (
                    <li key={line.line} className="min-w-0">
                      <Link
                        to={`${editorPath(item.id)}?regel=${line.line}`}
                        className="flex min-w-0 gap-2 rounded hover:bg-white/8"
                        aria-label={t("themes.cssSearchOpenLine", {
                          name: item.name,
                          line: line.line,
                        })}
                      >
                        <span className="w-9 flex-none text-right text-dim">{line.line}</span>
                        <code className="truncate text-code">{line.text}</code>
                      </Link>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Category>
  );
}
