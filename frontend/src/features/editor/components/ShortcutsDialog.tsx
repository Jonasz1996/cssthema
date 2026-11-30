import { Dialog } from "@/components/ui";
import { type MessageKey, useI18n } from "@/lib/i18n";

/** Sneltoetsen van de editor: die van cssthema zelf en de handigste van Monaco (R5-9). */
const SHORTCUTS: readonly { keys: string; label: MessageKey }[] = [
  { keys: "Ctrl+S", label: "editor.keyPublish" },
  { keys: "Ctrl+K", label: "editor.keyPalette" },
  { keys: "Ctrl+P", label: "editor.keyQuickOpen" },
  { keys: "Ctrl+\\", label: "editor.keyPreview" },
  { keys: "Shift+Alt+F", label: "editor.keyFormat" },
  { keys: "Alt+Z", label: "editor.keyWordWrap" },
  { keys: "Ctrl+Z / Ctrl+Y", label: "editor.keyUndo" },
  { keys: "Ctrl+F / Ctrl+H", label: "editor.keyFind" },
  { keys: "Ctrl+G", label: "editor.keyGoToLine" },
  { keys: "Ctrl+Space", label: "editor.keySuggest" },
  { keys: "Ctrl+/", label: "editor.keyComment" },
  { keys: "Alt+↑ / Alt+↓", label: "editor.keyMoveLine" },
  { keys: "Ctrl+D", label: "editor.keyNextMatch" },
  { keys: "F8", label: "editor.keyNextProblem" },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("editor.shortcuts")}
      description={t("editor.shortcutsHint")}
      command="cssthema help keys"
    >
      <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[13px]">
        {SHORTCUTS.map((shortcut) => (
          <div key={shortcut.keys} className="contents">
            <dt>
              <kbd className="rounded border border-white/20 bg-white/8 px-1.5 py-0.5 font-mono text-[12px]">
                {shortcut.keys}
              </kbd>
            </dt>
            <dd className="m-0">{t(shortcut.label)}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
