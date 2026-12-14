import { type ComponentType, lazy, type ReactElement, Suspense } from "react";
import type { RouteObject } from "react-router";
import { Loading } from "@/components/ui";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { AppShell } from "./AppShell";
import { NotFoundPage } from "./NotFoundPage";
import { RouteError } from "./RouteError";

/**
 * Een pagina die pas geladen wordt als je ze opent (R3-5): de hoofdbundel bevat dan alleen de
 * shell en het dashboard, zodat het dashboard sneller start. Tijdens het laden: "Laden…".
 */
function lazyPage<K extends string>(
  load: () => Promise<Record<K, () => ReactElement>>,
  name: K,
): ReactElement {
  const Page: ComponentType = lazy(() =>
    load().then((module) => ({ default: module[name] as ComponentType })),
  );
  return (
    <Suspense fallback={<Loading />}>
      <Page />
    </Suspense>
  );
}

/**
 * Editor en versies: lazy, zodat Monaco (enkele MB) alleen op deze routes geladen wordt en niet
 * in de hoofdbundel zit. De shell blijft staan; tijdens het laden toont de pagina "Laden…".
 */
function editorRoutes(): RouteObject[] {
  const EditorPage = lazy(() =>
    import("@/features/editor/EditorPage").then((m) => ({ default: m.EditorPage })),
  );
  const VersionsPage = lazy(() =>
    import("@/features/versions/VersionsPage").then((m) => ({ default: m.VersionsPage })),
  );
  return [
    {
      path: "editor/:themeId",
      element: (
        <Suspense fallback={<Loading />}>
          <EditorPage />
        </Suspense>
      ),
    },
    {
      path: "editor/:themeId/versions",
      element: (
        <Suspense fallback={<Loading />}>
          <VersionsPage />
        </Suspense>
      ),
    },
  ];
}

/**
 * Alleen in de dev-server: overzicht van alle UI-componenten op `/dev/ui`. In een productie-
 * build is `import.meta.env.DEV` false, dus deze tak (en de chunk) valt weg.
 */
function devRoutes(): RouteObject[] {
  if (!import.meta.env.DEV) return [];
  const StyleguidePage = lazy(() =>
    import("@/features/dev/StyleguidePage").then((m) => ({ default: m.StyleguidePage })),
  );
  return [
    {
      path: "dev/ui",
      element: (
        <Suspense fallback={<Loading />}>
          <StyleguidePage />
        </Suspense>
      ),
    },
  ];
}

/**
 * Routetabel (docs/04 §2), los van de router zodat tests een memory-router gebruiken.
 *
 * Fouten tijdens het renderen (bv. een lazy chunk van een oudere build die niet meer bestaat)
 * vangt `RouteError` op: voor de pagina's binnen de shell (navigatie blijft staan) via de
 * padloze tussenroute, en voor een fout in de shell zelf op de bovenste route.
 */
export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    errorElement: <RouteError standalone />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, element: <DashboardPage /> },
          {
            path: "services",
            element: lazyPage(() => import("@/features/services/ServicesPage"), "ServicesPage"),
          },
          {
            path: "themes",
            element: lazyPage(() => import("@/features/themes/ThemesPage"), "ThemesPage"),
          },
          ...editorRoutes(),
          {
            path: "import",
            element: lazyPage(() => import("@/features/import/ImportPage"), "ImportPage"),
          },
          {
            path: "discovery",
            element: lazyPage(() => import("@/features/discovery/DiscoveryPage"), "DiscoveryPage"),
          },
          {
            path: "ai",
            element: lazyPage(() => import("@/features/ai-studio/AiStudioPage"), "AiStudioPage"),
          },
          {
            path: "palettes",
            element: lazyPage(() => import("@/features/palettes/PalettesPage"), "PalettesPage"),
          },
          {
            path: "hosts",
            element: lazyPage(() => import("@/features/hosts/HostsPage"), "HostsPage"),
          },
          {
            path: "themaset",
            element: lazyPage(() => import("@/features/themaset/ThemasetPage"), "ThemasetPage"),
          },
          { path: "jobs", element: lazyPage(() => import("@/features/jobs/JobsPage"), "JobsPage") },
          {
            path: "settings",
            element: lazyPage(() => import("@/features/settings/SettingsPage"), "SettingsPage"),
          },
          {
            path: "users",
            element: lazyPage(() => import("@/features/users/UsersPage"), "UsersPage"),
          },
          ...devRoutes(),
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
