import { intlLocale, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AA_TEXT, CONTRAST_PAIRS, contrastChecks } from "../lib/contrast";
import { tokenVar } from "../lib/tokens";

/** Contrast van tekst op achtergrond in dit palet (R6-3): ✓ AA vanaf 4,5:1, anders rood. */
export function ContrastReport({
  tokens,
  pairs = CONTRAST_PAIRS,
  title,
}: {
  tokens: Readonly<Record<string, string>>;
  pairs?: readonly (readonly [fg: string, bg: string])[];
  /** Andere kop (bv. "Contrast (licht)" bij het thema auto). */
  title?: string;
}) {
  const { t, locale } = useI18n();
  const checks = contrastChecks(tokens, pairs);
  if (checks.length === 0) return null;
  const format = new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 1 });
  const failing = checks.filter((check) => !check.ok).length;
  return (
    <section aria-label={title ?? t("palettes.contrast")} data-contrast-report="">
      <h3 className="m-0 mb-1 text-[13px] font-bold text-heading">
        {title ?? t("palettes.contrast")}{" "}
        <span className={cn("font-normal", failing ? "text-err" : "text-ok")}>
          {failing
            ? t("palettes.contrastFailing", { count: failing, min: format.format(AA_TEXT) })
            : t("palettes.contrastOk")}
        </span>
      </h3>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-4 gap-y-0.5 p-0 text-[12.5px]">
        {checks.map((check) => (
          <li
            key={`${check.fg}/${check.bg}`}
            data-contrast={`${check.fg}/${check.bg}`}
            data-ok={check.ok}
            className={cn("flex gap-2", !check.ok && "text-err")}
          >
            <span aria-hidden>{check.ok ? "✓" : "✗"}</span>
            <span className="min-w-0 flex-1 font-mono">
              {tokenVar(check.fg)} / {tokenVar(check.bg)}
            </span>
            <span>{format.format(check.ratio)}:1</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
