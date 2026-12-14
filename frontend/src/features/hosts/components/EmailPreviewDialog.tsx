import { useState } from "react";
import { useHuisstijlEmails } from "@/api/queries/hosts";
import { Callout, Dialog, Field, Loading, Select } from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { prepareSrcdocHtml } from "@/lib/csp";
import { useI18n } from "@/lib/i18n";

/**
 * De e-mails van het themapakket (R2-4), ingevuld met voorbeeldgegevens, in een iframe zonder
 * scripts en zonder netwerk (`sandbox=""`). Zo zie je ze voor je ze in Authentik zet.
 *
 * De iframe erft de CSP van het dashboard (nonce, `@/lib/csp`): de stijlblokken van de mail
 * krijgen daarom de nonce.
 */
export function EmailPreviewDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const emails = useHuisstijlEmails(open);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!open) return null;
  const list = emails.data ?? [];
  const current = list.find((email) => email.name === chosen) ?? list[0];
  return (
    <Dialog open onClose={onClose} size="lg" title={t("hosts.emailsTitle")}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[12.5px] text-muted">{t("hosts.emailsDescription")}</p>
        {emails.isPending && <Loading label={t("hosts.emailsLoading")} />}
        {emails.isError && <Callout tone="err">{errorText(emails.error, i18n)}</Callout>}
        {current && (
          <>
            <Field label={t("hosts.emailsChoose")}>
              <Select
                value={current.name}
                onChange={(event) => setChosen(event.target.value)}
                data-testid="email-choice"
              >
                {list.map((email) => (
                  <option key={email.name} value={email.name}>
                    {email.name}
                  </option>
                ))}
              </Select>
            </Field>
            <iframe
              title={t("hosts.emailsFrame", { name: current.name })}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={prepareSrcdocHtml(current.html)}
              className="h-[480px] w-full rounded-md border border-line-strong"
            />
          </>
        )}
      </div>
    </Dialog>
  );
}
