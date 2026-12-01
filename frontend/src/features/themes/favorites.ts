import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { readStorage, writeStorage } from "@/lib/storage";

/** Een favoriet thema (R16-10): genoeg om een link te tonen zonder het thema op te halen. */
export interface Favorite {
  id: string;
  name: string;
  slug: string;
}

/** Zoveel favorieten onthouden; de oudste valt weg. */
export const MAX_FAVORITES = 30;

interface FavoritesState {
  favorites: Favorite[];
  /** Aan of uit; een bestaande favoriet krijgt meteen de nieuwe naam en slug. */
  toggle: (theme: Favorite) => void;
  /** Naam of slug bijwerken (thema hernoemd) of weghalen (thema weg); niets als het geen favoriet is. */
  sync: (theme: Favorite | { id: string; removed: true }) => void;
}

function isFavorite(value: unknown): value is Favorite {
  const item = value as Partial<Favorite> | null;
  return (
    typeof item?.id === "string" && typeof item.name === "string" && typeof item.slug === "string"
  );
}

/** localStorage via de veilige helpers (privévenster, volle opslag): alleen in deze browser. */
const storage: StateStorage = {
  getItem: (name) => readStorage(name),
  setItem: (name, value) => writeStorage(name, value),
  removeItem: (name) => writeStorage(name, null),
};

export const useFavorites = create<FavoritesState>()(
  persist(
    (set) => ({
      favorites: [],
      toggle: (theme) =>
        set((state) =>
          state.favorites.some((item) => item.id === theme.id)
            ? { favorites: state.favorites.filter((item) => item.id !== theme.id) }
            : {
                favorites: [
                  ...state.favorites,
                  { id: theme.id, name: theme.name, slug: theme.slug },
                ].slice(-MAX_FAVORITES),
              },
        ),
      sync: (theme) =>
        set((state) => {
          const index = state.favorites.findIndex((item) => item.id === theme.id);
          if (index < 0) return state;
          if ("removed" in theme)
            return { favorites: state.favorites.filter((item) => item.id !== theme.id) };
          const current = state.favorites[index]!;
          if (current.name === theme.name && current.slug === theme.slug) return state;
          const favorites = [...state.favorites];
          favorites[index] = { id: theme.id, name: theme.name, slug: theme.slug };
          return { favorites };
        }),
    }),
    {
      name: "favorieten",
      version: 1,
      storage: createJSONStorage(() => storage),
      partialize: (state) => ({ favorites: state.favorites }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<Pick<FavoritesState, "favorites">>;
        return {
          ...current,
          favorites: Array.isArray(saved.favorites)
            ? saved.favorites.filter(isFavorite).slice(-MAX_FAVORITES)
            : [],
        };
      },
    },
  ),
);
