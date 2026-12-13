import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { AuthGate } from "@/features/auth/AuthGate";
import { useLanguageSync } from "./language";
import { createQueryClient } from "./query-client";
import { routes } from "./routes";

const router = createBrowserRouter(routes);

/**
 * Een taalwissel remount hier niets: componenten vertalen met `useI18n()` en renderen zelf
 * opnieuw, zodat focus, formulieren en open dialogen blijven staan.
 */
export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageSync />
      <AuthGate>
        <RouterProvider router={router} />
      </AuthGate>
    </QueryClientProvider>
  );
}

/** Taal van het account, de browser of de installatie toepassen (ook op het aanmeldscherm). */
function LanguageSync() {
  useLanguageSync();
  return null;
}
