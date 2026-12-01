import { ButtonLink } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { editorPath } from "../lib/actions";
import { useFavorites } from "../favorites";

/** R16-10: je favoriete thema's (in deze browser) als snelle links naar de editor. */
export function FavoritesBar({ className }: { className?: string }) {
  const { t } = useI18n();
  const favorites = useFavorites((state) => state.favorites);
  if (favorites.length === 0) return null;
  return (
    <nav
      aria-label={t("themes.favorites")}
      className={className ?? "mb-3 flex flex-wrap items-center gap-1.5"}
      data-testid="favorites"
    >
      <span className="text-[12px] text-dim">★ {t("themes.favorites")}:</span>
      {favorites.map((item) => (
        <ButtonLink
          key={item.id}
          variant="mini"
          to={editorPath(item.id)}
          title={`/${item.slug}.css`}
        >
          {item.name}
        </ButtonLink>
      ))}
    </nav>
  );
}
