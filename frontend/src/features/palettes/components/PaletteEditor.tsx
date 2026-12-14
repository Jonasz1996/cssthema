import { useState } from "react";
import { useUpdatePalette } from "@/api/queries/palettes";
import type { Palette } from "@/api/types";
import { Button, Callout, Field, Input, toast } from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";
import { usePluginOn } from "@/api/queries/plugins";
import { CT_EXTRA_TOKENS, orderedTokens, rowError, tokenKind, tokenVar } from "../lib/tokens";
import { ContrastReport } from "./ContrastReport";
import { PalettePreview } from "./PalettePreview";

type Row = { key: number; name: string; value: string };

/** `#abc` → `#aabbcc`; andere waarden (rgb(), namen) krijgen geen kleurkiezer. */
function hexColor(value: string): string | null {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : null;
}

export interface PaletteEditorProps {
  palette: Palette;
  onDone: () => void;
}

/**
 * Een eigen palet bewerken (D8): naam en tokens, met het voorbeeld dat meteen meekleurt.
 * Opslaan zet het palet voor alle thema's die het gebruiken; live komt het pas bij hun
 * volgende publicatie (de editor toont het meteen).
 */
export function PaletteEditor({ palette, onDone }: PaletteEditorProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [name, setName] = useState(palette.name);
  const [rows, setRows] = useState<Row[]>(() =>
    orderedTokens(palette.tokens).map(([tokenName, value], key) => ({
      key,
      name: tokenName,
      value,
    })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const update = useUpdatePalette();
  // Plugin themaset: de nieuwe ct-tokens (info, achtergrond, glas, lettertype, vorm, beweging).
  const ctOn = usePluginOn("themaset");
  const missingCt = Object.keys(CT_EXTRA_TOKENS).filter(
    (tokenName) => !rows.some((row) => row.name.trim() === tokenName),
  );

  const problem = rowError(rows);
  const problemText = problem
    ? t(`palettes.edit_${problem.split(":")[0] as "name" | "double" | "value"}`, {
        name: problem.slice(problem.indexOf(":") + 1),
      })
    : null;
  const tokens = Object.fromEntries(rows.map((row) => [row.name.trim(), row.value.trim()]));
  const preview: Palette = { ...palette, name, tokens: problem ? palette.tokens : tokens };

  const setRow = (key: number, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const save = () => {
    if (problem || !name.trim()) return;
    update.mutate(
      { id: palette.id, body: { name: name.trim(), tokens } },
      {
        onSuccess: () => {
          toast.ok(t("palettes.saved", { name: name.trim() }));
          onDone();
        },
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-palette-editor=""
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Field label={t("palettes.editName")}>
        <Input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
      </Field>
      <PalettePreview palette={preview} />
      <ContrastReport tokens={tokens} />
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1 text-[13px] font-bold text-heading">{t("palettes.tokens")}</legend>
        {rows.map((row) => {
          const hex = tokenKind(row.name, row.value) === "color" ? hexColor(row.value) : null;
          return (
            <div key={row.key} className="flex flex-wrap items-center gap-1.5" data-token-row="">
              <Input
                aria-label={t("palettes.editTokenName")}
                value={row.name}
                spellCheck={false}
                className="w-[160px] font-mono"
                onChange={(event) => setRow(row.key, { name: event.target.value })}
              />
              <Input
                aria-label={t("palettes.editTokenValue", { name: tokenVar(row.name) })}
                value={row.value}
                spellCheck={false}
                className="min-w-[160px] flex-1 font-mono"
                onChange={(event) => setRow(row.key, { value: event.target.value })}
              />
              {hex && (
                <input
                  type="color"
                  value={hex}
                  aria-label={t("palettes.editPick", { name: tokenVar(row.name) })}
                  className="h-8 w-10 cursor-pointer rounded border border-white/20 bg-transparent"
                  onChange={(event) => setRow(row.key, { value: event.target.value })}
                />
              )}
              <Button
                variant="mini"
                size="icon"
                aria-label={t("palettes.editRemove", { name: tokenVar(row.name) })}
                onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
              >
                ✕
              </Button>
            </div>
          );
        })}
        <div>
          <Button
            variant="mini"
            onClick={() => {
              setRows((current) => [...current, { key: nextKey, name: "", value: "" }]);
              setNextKey(nextKey + 1);
            }}
          >
            + {t("palettes.editAdd")}
          </Button>
          {ctOn && missingCt.length > 0 && (
            <Button
              variant="mini"
              className="ml-1.5"
              title={t("palettes.editAddCtHint")}
              onClick={() => {
                setRows((current) => [
                  ...current,
                  ...missingCt.map((tokenName, index) => ({
                    key: nextKey + index,
                    name: tokenName,
                    value: CT_EXTRA_TOKENS[tokenName]!,
                  })),
                ]);
                setNextKey(nextKey + missingCt.length);
              }}
            >
              + {t("palettes.editAddCt")}
            </Button>
          )}
        </div>
      </fieldset>
      {problemText && (
        <p role="alert" className="m-0 text-[12.5px] text-err">
          {problemText}
        </p>
      )}
      {update.isError && (
        <Callout tone="err" title={t("palettes.saveFailed")}>
          {errorText(update.error, i18n)}
        </Callout>
      )}
      <p className="m-0 text-[12px] text-dim">{t("palettes.editLiveHint")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={Boolean(problem) || !name.trim() || update.isPending}
          aria-busy={update.isPending || undefined}
        >
          {t("palettes.save")}
        </Button>
        <Button variant="alt" onClick={onDone}>
          {t("palettes.cancel")}
        </Button>
      </div>
    </form>
  );
}
