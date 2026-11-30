import { useLocation } from "react-router";
import { ButtonLink, PageHeader, Terminal } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { mainNav } from "./nav";

export function NotFoundPage() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  return (
    <section>
      <PageHeader title={t("common.notFoundTitle")} hint={t("common.notFoundHint")} />
      <Terminal
        className="mb-4"
        lines={[
          { kind: "cmd", text: `$ cssthema open ${pathname}` },
          { kind: "err", text: t("common.notFoundError", { path: pathname }) },
          { kind: "dim", text: "# exit 404" },
        ]}
      />
      {/* R11-8: meteen door naar een hoofdpagina, niet alleen terug naar het dashboard. */}
      <nav aria-label={t("common.notFoundNav")} className="flex flex-wrap gap-2">
        <ButtonLink to="/" variant="primary">
          {t("common.notFoundBack")}
        </ButtonLink>
        {mainNav
          .filter((item) => item.to !== "/" && !item.adminOnly)
          .map((item) => (
            <ButtonLink key={item.to} to={item.to}>
              <span aria-hidden>{item.emoji}</span> {t(item.labelKey)}
            </ButtonLink>
          ))}
      </nav>
    </section>
  );
}
