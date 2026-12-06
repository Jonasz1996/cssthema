import { Link } from "react-router";
import { useApplyRepoThemeUpdates, useRepoThemeUpdates } from "@/api/queries/hosts";
import { usePluginOn } from "@/api/queries/plugins";
import { Button, Callout, toast } from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";

/**
 * Z4: na een update van cssthema kan `themes/` nieuwere app-thema's hebben dan op de server
 * (een bestaand thema blijft staan). De melding toont ze, met één klik voor allemaal; elk
 * wordt een nieuwe versie, dus terug te draaien via Versies.
 */
export function RepoUpdatesCallout() {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const on = usePluginOn("huisstijl");
  const updates = useRepoThemeUpdates(on);
  const apply = useApplyRepoThemeUpdates();
  const items = Array.isArray(updates.data) ? updates.data : [];
  if (!on || items.length === 0) return null;
  const run = (slugs: string[]) =>
    apply.mutate(slugs, {
      onSuccess: (done) => toast.ok(tc("hosts.repoUpdatesDone", done.length)),
      onError: (error) => toast.err(errorText(error, i18n)),
    });
  return (
    <Callout
      tone="mid"
      data-testid="repo-updates"
      title={`⬆ ${tc("hosts.repoUpdatesTitle", items.length)}`}
      actions={
        <Button
          variant="primary"
          size="sm"
          disabled={apply.isPending}
          onClick={() => run(items.map((item) => item.slug))}
        >
          {t("hosts.repoUpdatesAll")}
        </Button>
      }
    >
      <p className="m-0">{t("hosts.repoUpdatesText")}</p>
      <ul className="m-0 mt-1.5 list-none p-0">
        {items.slice(0, 12).map((item) => (
          <li key={item.slug} data-testid="repo-update" className="py-0.5">
            <Link to={`/editor/${encodeURIComponent(item.theme_id)}`} className="underline">
              {item.slug}
            </Link>{" "}
            <span className="text-dim">
              ({t("hosts.repoUpdatesLive", { version: item.live_version, source: item.source })}
              {item.draft_dirty ? `; ${t("hosts.repoUpdatesDraft")}` : ""})
            </span>{" "}
            <Button
              variant="mini"
              disabled={apply.isPending}
              onClick={() => run([item.slug])}
              aria-label={t("hosts.repoUpdatesOneNamed", { slug: item.slug })}
            >
              {t("hosts.repoUpdatesOne")}
            </Button>
          </li>
        ))}
        {items.length > 12 && <li>…</li>}
      </ul>
    </Callout>
  );
}
