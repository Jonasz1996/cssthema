"""Stylus UserCSS (`.user.css`) uit een gepubliceerde versie (docs/10, methode C).

Voor apps waar NPM niets kan injecteren (strikte CSP, Shadow DOM, NPM zelf): de gebruiker
installeert het bestand in Stylus, dat het alleen op dat domein toepast.
"""

import re

# Top-level `@import` en `@charset` mogen niet binnen `@-moz-document`: die gaan ervoor
# (`@import`) of vallen weg (`@charset`, Stylus leest het bestand als UTF-8).
_IMPORT_RE = re.compile(r"^[ \t]*@import\b[^;]*;[ \t]*\r?\n?", re.MULTILINE | re.IGNORECASE)
_CHARSET_RE = re.compile(r"^[ \t]*@charset\b[^;]*;[ \t]*\r?\n?", re.MULTILINE | re.IGNORECASE)
_HOST_RE = re.compile(
    r"^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$"
)


def valid_domain(value: str) -> bool:
    return bool(_HOST_RE.match(value))


def _header_value(value: str) -> str:
    # Eén regel, en geen einde van het commentaar.
    return " ".join(value.replace("*/", "* /").split())[:200]


def build_userstyle(
    *,
    name: str,
    slug: str,
    version: int,
    domain: str,
    css: str,
    description: str | None = None,
    namespace: str = "cssthema",
    update_url: str | None = None,
) -> str:
    if not valid_domain(domain):
        raise ValueError(f"ongeldig domein: {domain!r}")
    imports = [m.group(0).strip() for m in _IMPORT_RE.finditer(css)]
    body = _CHARSET_RE.sub("", _IMPORT_RE.sub("", css)).strip()
    summary = description or f"cssthema-thema {slug}, versie {version}"
    lines = [
        "/* ==UserStyle==",
        f"@name           {_header_value(name)} ({domain})",
        f"@namespace      {_header_value(namespace)}/{slug}",
        f"@version        {version}.0.0",
        f"@description    {_header_value(summary)}",
        "@author         cssthema",
        *([f"@updateURL      {update_url}"] if update_url else []),
        "==/UserStyle== */",
        "",
    ]
    if imports:
        lines += [*imports, ""]
    indented = "\n".join(f"  {line}" if line else "" for line in body.splitlines())
    lines += [f'@-moz-document domain("{domain}") {{', indented, "}", ""]
    return "\n".join(lines)
