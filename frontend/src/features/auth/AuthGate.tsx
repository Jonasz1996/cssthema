import type { ReactNode } from "react";
import { LoginScreen, SetupScreen } from "./AuthScreens";
import { useAuthState } from "./queries";

/**
 * Met AUTH_MODE=lokaal of oidc: eerst aanmelden (en bij de eerste aanmelding wachtwoord + MFA), dan
 * pas het dashboard. Met AUTH_MODE=geen (standaard) of als /auth/me faalt: meteen het
 * dashboard, zoals vroeger; de api weigert zelf wat niet mag.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  // Tijdens het laden al het dashboard: zonder login (de standaard) is er niets te wachten.
  const { data } = useAuthState();
  if (!data || data.mode === "geen") return children;
  // Authentik staat aan met AUTH_MODE=oidc, of met lokaal + ingevulde OIDC-waarden (S6).
  if (!data.user) return <LoginScreen mode={data.sso_available ? "oidc" : "lokaal"} />;
  if (data.must_change_password || data.mfa_setup_required) return <SetupScreen state={data} />;
  return children;
}
