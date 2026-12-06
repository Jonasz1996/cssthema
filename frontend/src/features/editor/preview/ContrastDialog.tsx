import { Button, Callout, Code, Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { LowContrast } from "./channel";

export interface ContrastResult {
  checked: number;
  low: LowContrast[];
}

export interface ContrastDialogProps {
  result: ContrastResult | null;
  onClose: () => void;
  /** Kaders rond de elementen van een selector in de preview. */
  onShow: (selector: string) => void;
}

/**
 * Plugin contrastcheck (Z1): tekst in de preview onder 4,5:1 (WCAG AA), gemeten met de stapel
 * van de host en de draft zoals ze nu in de preview staan.
 */
export function ContrastDialog({ result, onClose, onShow }: ContrastDialogProps) {
  const { t, tc } = useI18n();
  return (
    <Dialog open={result !== null} onClose={onClose} size="md" title={t("editor.contrastTitle")}>
      {result && (
        <div data-testid="contrast-result" className="flex flex-col gap-3 text-[12.5px]">
          {result.low.length === 0 ? (
            <Callout tone="ok" title={t("editor.contrastOk")}>
              {tc("editor.contrastChecked", result.checked)}
            </Callout>
          ) : (
            <>
              <p className="m-0 text-muted">
                {tc("editor.contrastLow", result.low.length)} ·{" "}
                {tc("editor.contrastChecked", result.checked)}
              </p>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {result.low.map((item, index) => (
                  <li
                    key={`${item.selector}-${index}`}
                    data-testid="contrast-item"
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span
                      className="rounded px-1.5 font-bold"
                      style={{ color: item.color, background: item.background }}
                      title={`${item.color} / ${item.background}`}
                    >
                      {item.ratio.toFixed(1)}:1
                    </span>
                    <Code>{item.selector}</Code>
                    <span className="text-dim [overflow-wrap:anywhere]">“{item.text}”</span>
                    <Button variant="mini" onClick={() => onShow(item.selector)}>
                      {t("editor.contrastShow")}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="m-0 text-dim">{t("editor.contrastNote")}</p>
        </div>
      )}
    </Dialog>
  );
}
