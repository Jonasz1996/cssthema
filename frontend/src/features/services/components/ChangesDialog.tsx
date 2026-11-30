import { saveBlob } from "@/api/client";
import { useSnapshotChanges } from "@/api/queries/services";
import { Button, Callout, Dialog, Loading } from "@/components/ui";
import { UnifiedDiff } from "@/features/editor/components/UnifiedDiff";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";

export interface ChangesTarget {
  snapshotId: string;
  name: string;
  page: string;
}

/**
 * "Wat veranderde": het CSS-verschil tussen `<pagina>-vorige` en `<pagina>`, na een app-update
 * die ClusterForge aanleverde. Eén CSS-regel per lijn, rood weg, groen erbij.
 */
export function ChangesDialog({ target, onClose }: { target: ChangesTarget; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const changes = useSnapshotChanges(target.snapshotId);
  const data = changes.data;
  const added = data?.classes_added ?? [];
  const removed = data?.classes_removed ?? [];
  const classesChanged = added.length + removed.length > 0;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("services.changesTitle", { name: target.name, page: target.page })}
      description={
        data
          ? t("services.changesSummary", {
              from: data.previous_version ?? "?",
              to: data.version ?? "?",
              added: data.added,
              removed: data.removed,
            })
          : undefined
      }
    >
      {changes.isPending && <Loading />}
      {changes.isError && <Callout tone="err">{errorText(changes.error, i18n)}</Callout>}
      {data && data.unified === "" && (
        <p className="text-muted">
          {t(classesChanged ? "services.changesNoneCss" : "services.changesNone")}
        </p>
      )}
      {classesChanged && (
        <div className="mb-3 space-y-1 text-[13px]" data-testid="changes-classes">
          <p className="font-medium">{t("services.changesClasses")}</p>
          {added.length > 0 && (
            <p>
              <span className="text-ok">+ </span>
              {added.map((c) => (
                <code key={c} className="mr-1.5">
                  .{c}
                </code>
              ))}
            </p>
          )}
          {removed.length > 0 && (
            <p>
              <span className="text-err">− </span>
              {removed.map((c) => (
                <code key={c} className="mr-1.5">
                  .{c}
                </code>
              ))}
            </p>
          )}
        </div>
      )}
      {data && data.unified !== "" && (
        <>
          <div className="mb-2 flex justify-end">
            <Button
              variant="mini"
              data-testid="changes-download"
              onClick={() =>
                saveBlob(
                  new Blob([data.unified], { type: "text/x-diff" }),
                  `${target.name}-${target.page}.diff`,
                )
              }
            >
              ⬇ {t("services.changesDownload")}
            </Button>
          </div>
          <UnifiedDiff unified={data.unified} label={t("services.changesLabel")} />
        </>
      )}
      {data?.truncated && (
        <p className="mt-2 text-[12px] text-muted">{t("services.changesTruncated")}</p>
      )}
    </Dialog>
  );
}
