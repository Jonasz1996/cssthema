import { type MessageKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { type PasswordLevel, passwordLevel } from "./password-strength";

const STEPS: Record<PasswordLevel, number> = {
  leeg: 0,
  "te-kort": 1,
  "te-eenvoudig": 1,
  bekend: 1,
  redelijk: 2,
  sterk: 3,
};

const TEXT: Record<Exclude<PasswordLevel, "leeg">, MessageKey> = {
  "te-kort": "auth.strength_te_kort",
  "te-eenvoudig": "auth.strength_te_eenvoudig",
  bekend: "auth.strength_bekend",
  redelijk: "auth.strength_redelijk",
  sterk: "auth.strength_sterk",
};

const COLORS: Record<number, string> = {
  1: "bg-err",
  2: "bg-mid",
  3: "bg-ok",
};

/** Meter onder een nieuw wachtwoord: drie balkjes en een korte uitleg (R7-4). */
export function PasswordStrength({ password, id }: { password: string; id?: string }) {
  const { t } = useI18n();
  const level = passwordLevel(password);
  if (level === "leeg") return null;
  const steps = STEPS[level];
  return (
    <div id={id} className="mt-1.5" data-password-level={level}>
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3].map((step) => (
          <span
            key={step}
            className={cn("h-1 flex-1 rounded-full bg-white/10", step <= steps && COLORS[steps])}
          />
        ))}
      </div>
      <p role="status" className="m-0 mt-1 text-[12px] text-muted">
        {t(TEXT[level])}
      </p>
    </div>
  );
}
