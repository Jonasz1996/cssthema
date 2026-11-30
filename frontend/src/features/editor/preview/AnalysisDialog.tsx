import { useSnapshotAnalysis } from "@/api/queries/services";
import { Callout, Code, Dialog, Loading } from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";

export interface AnalysisDialogProps {
  snapshotId: string | null;
  name: string;
  open: boolean;
  onClose: () => void;
}

/** DOM-analyse van de snapshot in de preview (fase 2.7): wat er op de pagina staat. */
export function AnalysisDialog({ snapshotId, name, open, onClose }: AnalysisDialogProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const analysis = useSnapshotAnalysis(open ? snapshotId : null);
  const data = analysis.data;
  return (
    <Dialog open={open} onClose={onClose} size="md" title={t("editor.analysisTitle", { name })}>
      {analysis.isPending && <Loading />}
      {analysis.isError && (
        <Callout tone="err" title={t("editor.previewAnalysis")}>
          {errorText(analysis.error, i18n)}
        </Callout>
      )}
      {data && (
        <div data-analysis="" className="flex flex-col gap-3 text-[12.5px] leading-[1.6]">
          <p className="m-0 text-muted">
            {t("editor.analysisCounts", {
              classes: data.class_count,
              ids: data.id_count,
              variables: data.variable_count,
            })}
          </p>
          {data.app ? (
            <Section title={t("editor.analysisApp", { name: data.app.name })}>
              {data.app.pitfalls.length > 0 && (
                <ul className="m-0 list-disc pl-5">
                  {data.app.pitfalls.map((pitfall) => (
                    <li key={pitfall}>{pitfall}</li>
                  ))}
                </ul>
              )}
              {data.app.root_selectors.length > 0 && (
                <p className="m-0 mt-1 flex flex-wrap items-center gap-1 text-muted">
                  {t("editor.analysisRoots")}
                  {data.app.root_selectors.map((selector) => (
                    <Code key={selector}>{selector}</Code>
                  ))}
                </p>
              )}
            </Section>
          ) : (
            <p className="m-0 text-dim">{t("editor.analysisNoApp")}</p>
          )}
          <Section title={t("editor.analysisFrameworks")}>
            <Names names={data.frameworks} />
          </Section>
          <Section title={t("editor.analysisComponents")}>
            {data.components.length ? (
              <ul className="m-0 grid list-none gap-x-4 gap-y-0.5 p-0 sm:grid-cols-2">
                {data.components.map((c) => (
                  <li key={c.name} className="[overflow-wrap:anywhere]">
                    {c.name} · <Code>{c.selector}</Code> × {c.count}
                  </li>
                ))}
              </ul>
            ) : (
              <None />
            )}
          </Section>
          <Section title={t("editor.analysisStructure")}>
            {data.structure.length ? (
              <pre className="m-0 max-h-56 overflow-auto rounded bg-black/30 p-2 text-[11.5px]">
                {data.structure.join("\n")}
              </pre>
            ) : (
              <None />
            )}
          </Section>
          <Section title={t("editor.analysisClasses")}>
            <Names names={data.classes.map((c) => `.${c.name} ×${c.count}`)} />
          </Section>
          <Section title={t("editor.analysisIds")}>
            <Names names={data.ids.map((c) => `#${c.name}`)} />
          </Section>
          <Section title={t("editor.analysisVariables")}>
            <Names names={data.variables.map((c) => c.name)} />
          </Section>
        </div>
      )}
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="m-0 mb-1 text-[12px] font-bold text-heading">{title}</h3>
      {children}
    </section>
  );
}

function None() {
  const { t } = useI18n();
  return <p className="m-0 text-dim">{t("editor.analysisNone")}</p>;
}

function Names({ names }: { names: readonly string[] }) {
  if (!names.length) return <None />;
  return (
    <p className="m-0 flex flex-wrap gap-1">
      {names.map((name) => (
        <Code key={name}>{name}</Code>
      ))}
    </p>
  );
}
