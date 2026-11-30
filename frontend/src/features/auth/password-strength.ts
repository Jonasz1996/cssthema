/**
 * Wachtwoordsterkte voor de meter bij een nieuw wachtwoord (R7-4). Volgt de regels van de server
 * (`domain/auth/passwords.py`): minstens 10 tekens, minstens 4 verschillende tekens en geen
 * veelgebruikt wachtwoord. De server blijft de baas; dit toont alleen vooraf wat hij zal zeggen.
 */
export const MIN_PASSWORD_LENGTH = 10;

/** Zelfde lijst als `_COMMON` op de server. */
const COMMON: ReadonlySet<string> = new Set([
  "password",
  "passwoord",
  "paswoord",
  "wachtwoord",
  "welkom",
  "welcome",
  "letmein",
  "iloveyou",
  "sunshine",
  "princess",
  "football",
  "baseball",
  "dragon",
  "monkey",
  "master",
  "shadow",
  "superman",
  "batman",
  "trustno1",
  "starwars",
  "whatever",
  "qwerty",
  "qwertyuiop",
  "qwertz",
  "azerty",
  "azertyuiop",
  "asdfghjkl",
  "zxcvbnm",
  "1234567890",
  "0123456789",
  "abcdefghij",
  "abc123",
  "admin",
  "administrator",
  "root",
  "changeme",
  "cssthema",
  "proxmox",
  "homelab",
  "geheim",
  "zomer",
  "winter",
  "lente",
  "herfst",
  "voetbal",
  "bonjour",
  "hallo",
]);

export type PasswordLevel = "leeg" | "te-kort" | "te-eenvoudig" | "bekend" | "redelijk" | "sterk";

function core(password: string): string {
  return password
    .toLowerCase()
    .replace(/^[0-9!@#$%^&*()_+\-=.,;:?/\\|'"`~ ]+|[0-9!@#$%^&*()_+\-=.,;:?/\\|'"`~ ]+$/g, "");
}

export function isCommonPassword(password: string): boolean {
  const lowered = password.toLowerCase();
  const kern = core(password);
  if (COMMON.has(lowered) || COMMON.has(kern)) return true;
  for (const word of COMMON) {
    if (kern.length > word.length && kern === word.repeat(Math.floor(kern.length / word.length))) {
      return true;
    }
  }
  return false;
}

/** Hoeveel soorten tekens: kleine letters, hoofdletters, cijfers, andere. */
function classes(password: string): number {
  return [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length;
}

export function passwordLevel(password: string): PasswordLevel {
  if (!password) return "leeg";
  if (password.length < MIN_PASSWORD_LENGTH) return "te-kort";
  if (new Set(password).size < 4) return "te-eenvoudig";
  if (isCommonPassword(password)) return "bekend";
  return password.length >= 16 || (password.length >= 12 && classes(password) >= 3)
    ? "sterk"
    : "redelijk";
}

/** Mag de server dit aanvaarden? */
export function passwordAccepted(level: PasswordLevel): boolean {
  return level === "redelijk" || level === "sterk";
}
