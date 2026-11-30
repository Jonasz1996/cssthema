import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { readStorage, writeStorage } from "@/lib/storage";

/**
 * Toestand van de editor die de pagina overleeft (localStorage, `cssthema.editor`): de open
 * thema's als tabs en de indeling (breedtes, preview rechts/onder, viewport). De inhoud van de
 * drafts zelf staat niet hier maar in de sessies (`autosave/sessions.ts`) en op de server.
 */

export interface EditorTab {
  id: string;
  name: string;
  slug: string;
}

export type PreviewPosition = "right" | "bottom";
export type ViewportPreset = "desktop" | "tablet" | "mobile" | "custom";

export interface ViewportSize {
  width: number;
  height: number;
}

export const VIEWPORTS: Record<Exclude<ViewportPreset, "custom">, ViewportSize> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

export const VIEWPORT_LIMITS = { min: 240, max: 3840 } as const;
export const EXPLORER_WIDTH = { min: 160, max: 420, default: 230 } as const;
/** Aandeel van de preview in de ruimte naast/onder de editor. */
export const PREVIEW_SIZE = { min: 0.2, max: 0.8, default: 0.42 } as const;
/**
 * Maximum aantal open tabs; de oudste (niet-actieve) valt weg, behalve een tab met wijzigingen
 * die nog niet op de server staan (`keep` bij `openTab`).
 */
export const MAX_TABS = 12;

export interface EditorLayout {
  explorerOpen: boolean;
  explorerWidth: number;
  previewOpen: boolean;
  previewPosition: PreviewPosition;
  previewSize: number;
  problemsOpen: boolean;
  /** Lange regels laten teruglopen in de editor (Alt+Z, R8-3). */
  wordWrap: boolean;
  /** Minimap rechts in de editor (R10-2); op een smal scherm staat ze altijd uit. */
  minimap: boolean;
  /** Lettergrootte in px (R10-8), binnen `FONT_SIZE`. */
  fontSize: number;
  viewport: ViewportPreset;
  customViewport: ViewportSize;
}

/** Lettergrootte van de editor in px (R10-8); standaard die van het thema (13,5). */
export const FONT_SIZE = { min: 10, max: 22, default: 13.5, step: 1 } as const;

export const DEFAULT_LAYOUT: EditorLayout = {
  explorerOpen: true,
  explorerWidth: EXPLORER_WIDTH.default,
  previewOpen: true,
  previewPosition: "right",
  previewSize: PREVIEW_SIZE.default,
  problemsOpen: false,
  wordWrap: false,
  minimap: true,
  fontSize: FONT_SIZE.default,
  viewport: "desktop",
  customViewport: { width: 1024, height: 768 },
};

/** Zoveel "laatst geopend" onthouden (R12-7, dashboard). */
export const MAX_RECENT = 5;

interface EditorState {
  tabs: EditorTab[];
  /** Laatst geopende thema's, nieuwste eerst (ook als hun tab al dicht is; R12-7). */
  recent: EditorTab[];
  layout: EditorLayout;
  /**
   * Tab toevoegen of bijwerken (naam/slug gewijzigd); de volgorde blijft. Geeft de ids van de
   * tabs die wegvielen (boven `MAX_TABS`): die moet de editor opruimen (sessie, Monaco-model).
   * Tabs waarvoor `keep` waar is, vallen niet weg (dan kunnen er even meer open staan).
   */
  openTab: (tab: EditorTab, activeId?: string, keep?: (id: string) => boolean) => string[];
  /** Tab sluiten; geeft het id van de buur die actief moet worden (of `null`). */
  closeTab: (id: string) => string | null;
  /** "Laatst geopend" leegmaken (R13-6); de open tabs blijven. */
  clearRecent: () => void;
  setLayout: (patch: Partial<EditorLayout>) => void;
  resetLayout: () => void;
  /**
   * "Naast elkaar bekijken" vanuit het publiceervenster (B2): telt op bij elke vraag, de preview
   * zet dan vergelijken aan. Niet bewaard.
   */
  compareRequest: number;
  requestCompare: () => void;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Waarden uit localStorage of de UI binnen de grenzen houden. */
export function normalizeLayout(layout: Partial<EditorLayout> | undefined): EditorLayout {
  const merged = { ...DEFAULT_LAYOUT, ...(layout ?? {}) };
  const custom = merged.customViewport ?? DEFAULT_LAYOUT.customViewport;
  return {
    explorerOpen: Boolean(merged.explorerOpen),
    explorerWidth: Math.round(clamp(merged.explorerWidth, EXPLORER_WIDTH.min, EXPLORER_WIDTH.max)),
    previewOpen: Boolean(merged.previewOpen),
    previewPosition: merged.previewPosition === "bottom" ? "bottom" : "right",
    previewSize: clamp(merged.previewSize, PREVIEW_SIZE.min, PREVIEW_SIZE.max),
    problemsOpen: Boolean(merged.problemsOpen),
    wordWrap: Boolean(merged.wordWrap),
    minimap: merged.minimap !== false,
    fontSize: clamp(Number(merged.fontSize), FONT_SIZE.min, FONT_SIZE.max),
    viewport: (["desktop", "tablet", "mobile", "custom"] as const).includes(merged.viewport)
      ? merged.viewport
      : "desktop",
    customViewport: {
      width: Math.round(clamp(custom.width, VIEWPORT_LIMITS.min, VIEWPORT_LIMITS.max)),
      height: Math.round(clamp(custom.height, VIEWPORT_LIMITS.min, VIEWPORT_LIMITS.max)),
    },
  };
}

/** Viewport-afmetingen voor de gekozen stand. */
export function viewportSize(layout: Pick<EditorLayout, "viewport" | "customViewport">) {
  return layout.viewport === "custom" ? layout.customViewport : VIEWPORTS[layout.viewport];
}

function isTab(value: unknown): value is EditorTab {
  if (typeof value !== "object" || value === null) return false;
  const tab = value as Record<string, unknown>;
  return typeof tab.id === "string" && typeof tab.name === "string" && typeof tab.slug === "string";
}

/** localStorage via de veilige helpers (privévenster, volle opslag). */
const storage: StateStorage = {
  getItem: (name) => readStorage(name),
  setItem: (name, value) => writeStorage(name, value),
  removeItem: (name) => writeStorage(name, null),
};

export const EDITOR_STORAGE_KEY = "editor";

export const useEditorStore = create<EditorState>()(
  persist(
    (set, get) => ({
      tabs: [],
      recent: [],
      layout: DEFAULT_LAYOUT,
      compareRequest: 0,
      requestCompare: () =>
        set((state) => ({
          compareRequest: state.compareRequest + 1,
          layout: normalizeLayout({ ...state.layout, previewOpen: true }),
        })),
      openTab: (tab, activeId = tab.id, keep = () => false) => {
        const state = get();
        const recent = withRecent(state.recent, tab);
        if (!sameTabs(recent, state.recent)) set({ recent });
        const index = state.tabs.findIndex((item) => item.id === tab.id);
        if (index >= 0) {
          const current = state.tabs[index]!;
          if (current.name === tab.name && current.slug === tab.slug) return [];
          const tabs = [...state.tabs];
          tabs[index] = { ...tab };
          set({ tabs });
          return [];
        }
        let tabs = [...state.tabs, { ...tab }];
        const dropped: string[] = [];
        while (tabs.length > MAX_TABS) {
          const drop = tabs.find((item) => item.id !== activeId && !keep(item.id));
          if (!drop) break;
          dropped.push(drop.id);
          tabs = tabs.filter((item) => item !== drop);
        }
        set({ tabs });
        return dropped;
      },
      closeTab: (id) => {
        const tabs = get().tabs;
        const index = tabs.findIndex((item) => item.id === id);
        if (index < 0) return null;
        const rest = tabs.filter((item) => item.id !== id);
        set({ tabs: rest });
        const neighbour = rest[Math.min(index, rest.length - 1)];
        return neighbour?.id ?? null;
      },
      clearRecent: () => set({ recent: [] }),
      setLayout: (patch) =>
        set((state) => ({ layout: normalizeLayout({ ...state.layout, ...patch }) })),
      resetLayout: () => set({ layout: DEFAULT_LAYOUT }),
    }),
    {
      name: `${EDITOR_STORAGE_KEY}`,
      version: 1,
      storage: createJSONStorage(() => storage),
      partialize: (state) => ({ tabs: state.tabs, recent: state.recent, layout: state.layout }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<Pick<EditorState, "tabs" | "recent" | "layout">>;
        return {
          ...current,
          tabs: Array.isArray(saved.tabs) ? saved.tabs.filter(isTab).slice(-MAX_TABS) : [],
          recent: Array.isArray(saved.recent)
            ? saved.recent.filter(isTab).slice(0, MAX_RECENT)
            : [],
          layout: normalizeLayout(saved.layout),
        };
      },
    },
  ),
);

/** `tab` vooraan in de lijst "laatst geopend", zonder dubbels, hoogstens `MAX_RECENT`. */
function withRecent(recent: readonly EditorTab[], tab: EditorTab): EditorTab[] {
  return [{ ...tab }, ...recent.filter((item) => item.id !== tab.id)].slice(0, MAX_RECENT);
}

function sameTabs(a: readonly EditorTab[], b: readonly EditorTab[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, index) =>
        item.id === b[index]!.id && item.name === b[index]!.name && item.slug === b[index]!.slug,
    )
  );
}

/** Volgende lettergrootte: één stap groter of kleiner, of terug naar de standaard. */
export function nextFontSize(current: number, change: "bigger" | "smaller" | "reset"): number {
  if (change === "reset") return FONT_SIZE.default;
  const step = change === "bigger" ? FONT_SIZE.step : -FONT_SIZE.step;
  return clamp(Math.round(current + step), FONT_SIZE.min, FONT_SIZE.max);
}
