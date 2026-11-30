import { useDeferredValue, useState } from "react";
import { useNavigate } from "react-router";
import { useThemes } from "@/api/queries/themes";
import { useI18n } from "@/lib/i18n";
import { CommandPalette, type PaletteItem } from "./CommandPalette";

export interface QuickOpenProps {
  open: boolean;
  onClose: () => void;
  /** Het thema dat nu open staat (komt niet in de lijst). */
  currentId?: string;
}

/** Ctrl+P (D8): een thema openen op naam of slug; de server zoekt mee. */
export function QuickOpen({ open, onClose, currentId }: QuickOpenProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query.trim());
  const themes = useThemes(
    { q: deferred || undefined, sort: "-updated_at", limit: 20 },
    { enabled: open },
  );
  const items: PaletteItem[] = (themes.data?.items ?? [])
    .filter((theme) => theme.id !== currentId)
    .map((theme) => ({
      id: theme.id,
      label: theme.name,
      hint: `${theme.slug}.css`,
      run: () => void navigate(`/editor/${theme.id}`),
    }));
  return (
    <CommandPalette
      open={open}
      onClose={() => {
        setQuery("");
        onClose();
      }}
      title={t("editor.quickOpenTitle")}
      placeholder={t("editor.quickOpenPlaceholder")}
      items={items}
      filter={false}
      onQuery={setQuery}
      busy={themes.isFetching}
      empty={t("editor.quickOpenEmpty")}
    />
  );
}
