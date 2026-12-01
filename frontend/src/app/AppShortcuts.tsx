import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui";
import { GO_KEYS, isHelpKey } from "@/lib/go-keys";
import { type MessageKey, useI18n } from "@/lib/i18n";

/** Naam van de pagina achter elke `g`-sneltoets. */
const GO_LABELS: Record<string, MessageKey> = {
  d: "nav.dashboard",
  t: "nav.themes",
  p: "nav.palettes",
  h: "nav.hosts",
  s: "nav.services",
  i: "nav.import",
  b: "nav.beheer",
  u: "nav.users",
};

/** `?` buiten een veld: de sneltoetsen van de app (R11-3). De editor heeft er eigen. */
export function AppShortcuts() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isHelpKey(event)) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const rows: { keys: string; label: string }[] = [
    { keys: "/", label: t("common.keySearch") },
    { keys: "?", label: t("common.keyHelp") },
    ...Object.keys(GO_KEYS).map((letter) => ({
      keys: `g ${letter}`,
      label: t("common.keyGo", { page: t(GO_LABELS[letter] ?? "nav.dashboard") }),
    })),
    { keys: "Ctrl+K", label: t("common.keyPalette") },
  ];
  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title={t("common.shortcuts")}
      description={t("common.shortcutsHint")}
      command="cssthema help keys"
    >
      <dl
        className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[13px]"
        data-app-shortcuts
      >
        {rows.map((row) => (
          <div key={row.keys} className="contents">
            <dt>
              <kbd className="rounded border border-white/20 bg-white/8 px-1.5 py-0.5 font-mono text-[12px]">
                {row.keys}
              </kbd>
            </dt>
            <dd className="m-0">{row.label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
