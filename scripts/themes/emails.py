# ruff: noqa: E501  (de HTML-template staat bewust op lange regels: e-mailprogramma's)
"""Maakt de e-mailtemplates van het themapakket (B4): themes/pakket/authentik/email/*.html.

Authentik stuurt e-mails (wachtwoord vergeten, account bevestigen, uitnodiging) met een
Django-template. Eigen templates zet je in de map die in de Authentik-container op
`/templates` gekoppeld is; in een e-mailstage kies je ze dan bij *Template*. Deze templates
hebben de huisstijl van de homepage: donker, kaart #242424, Courier New, grijze knop.

E-mailprogramma's lezen geen stylesheets van buiten en weinig CSS: alles staat inline, in
tabellen, zonder afbeeldingen of scripts. `--check` controleert dat de bestanden
up-to-date zijn (CI).

    python scripts/themes/emails.py [--check]
"""

import argparse
import html
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "themes" / "pakket" / "authentik" / "email"

# Huisstijl-kleuren (themes/huisstijl/huisstijl.css); contrast getest in de tests.
KLEUR = {
    "achtergrond": "#141414",
    "kaart": "#242424",
    "rand": "#333333",
    "tekst": "#e0e0e0",
    "gedempt": "#a0a0a0",
    "kop": "#aaaaaa",
    "titel": "#ffffff",
    "knop": "#6e7275",
    "knop_tekst": "#ffffff",
}
FONT = "'Courier New', Courier, monospace"

# (bestandsnaam, onderwerp-titel, kop, tekst vóór de knop, knoptekst, tekst na de knop)
# In de teksten mag Django-templatecode; de rest wordt ge-escaped.
TEMPLATES: list[tuple[str, str, str, str, str, str]] = [
    (
        "cssthema-wachtwoord-vergeten.html",
        "Wachtwoord opnieuw instellen",
        "Wachtwoord vergeten",
        "Hallo {{ user.name|default:user.username }}, je vroeg om een nieuw wachtwoord. "
        "Klik op de knop om er een te kiezen.",
        "Nieuw wachtwoord kiezen",
        "De link werkt tot {{ expires|date:'d/m/Y H:i' }}. Vroeg je dit niet zelf? "
        "Dan mag je deze mail negeren; er verandert niets.",
    ),
    (
        "cssthema-account-bevestigen.html",
        "Bevestig je account",
        "Account bevestigen",
        "Hallo {{ user.name|default:user.username }}, bevestig je e-mailadres om je account "
        "te activeren.",
        "Account bevestigen",
        "Maakte je geen account aan? Dan mag je deze mail negeren.",
    ),
    (
        "cssthema-uitnodiging.html",
        "Je bent uitgenodigd",
        "Uitnodiging",
        "Hallo {{ user.name|default:user.username }}, er staat een account voor je klaar. "
        "Klik op de knop om het in te stellen.",
        "Account instellen",
        "De link is persoonlijk: stuur hem niet door.",
    ),
]


# Dezelfde mails in het Engels (tweetaligheid, 14/12): in Authentik kies je per e-mailstage
# de template in de taal van je gebruikers.
TEMPLATES_EN: list[tuple[str, str, str, str, str, str]] = [
    (
        "cssthema-password-reset.html",
        "Reset your password",
        "Forgot password",
        "Hello {{ user.name|default:user.username }}, you asked for a new password. "
        "Click the button to choose one.",
        "Choose a new password",
        "The link works until {{ expires|date:'Y-m-d H:i' }}. Did you not ask for this? "
        "Then you can ignore this email; nothing changes.",
    ),
    (
        "cssthema-confirm-account.html",
        "Confirm your account",
        "Confirm account",
        "Hello {{ user.name|default:user.username }}, confirm your email address to activate "
        "your account.",
        "Confirm account",
        "Did you not create an account? Then you can ignore this email.",
    ),
    (
        "cssthema-invitation.html",
        "You are invited",
        "Invitation",
        "Hello {{ user.name|default:user.username }}, an account is ready for you. "
        "Click the button to set it up.",
        "Set up account",
        "The link is personal: do not forward it.",
    ),
]

# Vaste tekst onder elke mail, per taal.
FALLBACK_LINK = {
    "nl": "Werkt de knop niet? Kopieer dan deze link:",
    "en": "Does the button not work? Copy this link:",
}


def _text(value: str) -> str:
    """Escapen, maar Django-tags ({{ }}) heel laten (die escapet Django zelf)."""
    parts = value.split("{{")
    out = [html.escape(parts[0], quote=False)]
    for part in parts[1:]:
        tag, _, rest = part.partition("}}")
        out.append("{{" + tag + "}}" + html.escape(rest, quote=False))
    return "".join(out)


def render(
    title: str, heading: str, before: str, button: str, after: str, lang: str = "nl"
) -> str:
    k = KLEUR
    return f"""<!DOCTYPE html>
<!-- Gemaakt met scripts/themes/emails.py (cssthema, themapakket); pas dat script aan. -->
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>{_text(title)}</title>
</head>
<body style="margin:0;padding:0;background:{k["achtergrond"]};color:{k["tekst"]};font-family:{FONT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:{k["achtergrond"]};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:{k["kaart"]};border:1px solid {k["rand"]};border-radius:16px;">
<tr><td style="padding:22px 28px 10px;border-bottom:1px solid {k["rand"]};font-family:{FONT};font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:{k["kop"]};">{_text(heading)}</td></tr>
<tr><td style="padding:22px 28px 6px;font-family:{FONT};font-size:20px;font-weight:700;color:{k["titel"]};">{_text(title)}</td></tr>
<tr><td style="padding:6px 28px 18px;font-family:{FONT};font-size:14px;line-height:1.6;color:{k["tekst"]};">{_text(before)}</td></tr>
<tr><td style="padding:0 28px 22px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="border-radius:12px;background:{k["knop"]};">
<a href="{{{{ url }}}}" style="display:inline-block;padding:12px 22px;font-family:{FONT};font-size:14px;font-weight:700;color:{k["knop_tekst"]};text-decoration:none;border-radius:12px;">{_text(button)}</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:0 28px 22px;font-family:{FONT};font-size:12px;line-height:1.6;color:{k["gedempt"]};">{_text(after)}<br><br>{_text(FALLBACK_LINK[lang])}<br><span style="word-break:break-all;color:{k["tekst"]};">{{{{ url }}}}</span></td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""


def expected() -> dict[str, str]:
    files = {name: render(*rest) for name, *rest in TEMPLATES}
    files.update({name: render(*rest, lang="en") for name, *rest in TEMPLATES_EN})
    return files


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="alleen controleren (CI)")
    args = parser.parse_args()
    files = expected()
    if args.check:
        stale = [
            n
            for n, t in files.items()
            if not (TARGET / n).is_file() or (TARGET / n).read_text() != t
        ]
        extra = sorted(p.name for p in TARGET.glob("*.html") if p.name not in files)
        if stale or extra:
            print(f"verouderd: {stale}, overbodig: {extra}", file=sys.stderr)
            print("Draai: python scripts/themes/emails.py", file=sys.stderr)
            return 1
        return 0
    TARGET.mkdir(parents=True, exist_ok=True)
    for old in TARGET.glob("*.html"):
        if old.name not in files:
            old.unlink()
    for name, text in files.items():
        (TARGET / name).write_text(text)
        print(f"{name}: {len(text)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
