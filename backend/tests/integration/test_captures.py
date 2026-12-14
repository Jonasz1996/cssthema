"""Capture-zips van vastleggen.py importeren (/api/v1/captures) en de preview-documenten."""

import asyncio
import io
import json
import uuid
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select, text

from cssthema.db.models import Asset, Service
from tests.integration.api_helpers import Api

CSS_A = "0123456789abcdef.css"
CSS_B = "fedcba9876543210.css"


def host() -> str:
    return f"it-{uuid.uuid4().hex[:8]}.example.be"


def capture_zip(
    hostname: str,
    *,
    title: str = "App",
    extra: dict[str, bytes] | None = None,
    info: dict[str, Any] | None = None,
    pages: tuple[str, ...] = ("snapshot.html", "origineel.jpg"),
    html_body: str = "Hoi",
) -> bytes:
    """Zip zoals vastleggen.py; `info` vervangt info.json, `pages` kiest de paginabestanden."""
    folder = hostname.replace(".", "-")
    default_info = {
        "titel": title,
        "dienst": hostname,
        "start_url": f"https://{hostname}/",
        "url": f"https://{hostname}/login",
        "http_status": 200,
        "status": "inlogpagina",
        "inlogpagina": True,
        "frameworks": ["bootstrap"],
        "variabelen": {"--bs-body-bg": "#fff"},
        "vastgelegd": "2026-10-06 13:38:07",
        "thema": {"links": [{"href": "https://css.example.com/proxmox.css"}], "csp_fouten": []},
    }
    html = (
        '<!DOCTYPE html><html class="app"><head>'
        f'<link rel="stylesheet" href="../../_css/{CSS_A}">'
        f'<link rel="stylesheet" href="../../_css/{CSS_B}">'
        f'</head><body class="login"><div id="main" class="card x">{html_body}</div></body></html>'
    )
    page_files = {
        "snapshot.html": html.encode(),
        "origineel.jpg": b"\xff\xd8\xff" + uuid.uuid4().bytes,
        "met-thema.jpg": b"\xff\xd8\xff" + uuid.uuid4().bytes,
    }
    files = {
        f"vastgelegd/_css/{CSS_A}": b".card{color:red}",
        f"vastgelegd/_css/{CSS_B}": b".x{color:blue}",
        f"vastgelegd/{folder}/start/info.json": json.dumps(
            default_info if info is None else info
        ).encode(),
        **{f"vastgelegd/{folder}/start/{name}": page_files[name] for name in pages},
        "vastgelegd/overzicht.json": b"[]",
        **(extra or {}),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buffer.getvalue()


async def upload(api: Api, data: bytes, name: str = "vastgelegd-deel1.zip") -> Any:
    return await api.client.post(
        "/api/v1/captures", files={"file": (name, data, "application/zip")}
    )


async def service_of(api: Api, hostname: str) -> dict[str, Any]:
    services = (await api.client.get("/api/v1/services")).json()
    result: dict[str, Any] = next(s for s in services if s["hostname"] == hostname)
    return result


async def test_import_creates_service_snapshot_and_preview_document(api: Api) -> None:
    name = host()
    response = await upload(api, capture_zip(name))
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["services_created"] == [name]
    assert result["snapshots"] == 1

    service = await service_of(api, name)
    assert service["name"] == "App"
    snapshot = service["snapshots"][0]
    assert snapshot["page"] == "start"
    assert snapshot["page_kind"] == "login"
    assert snapshot["status"] == "inlogpagina"
    assert snapshot["has_document"] is True
    assert snapshot["frameworks"] == ["bootstrap"]
    assert snapshot["class_count"] == 4
    assert snapshot["theme_links"] == ["https://css.example.com/proxmox.css"]

    document = (await api.client.get(f"/api/v1/snapshots/{snapshot['id']}/document")).json()
    assert document["hostname"] == name
    assert 'class="card x"' in document["html"]
    assert document["stylesheets"] == [".card{color:red}", ".x{color:blue}"]

    image = await api.client.get(snapshot["screenshots"]["origineel"])
    assert image.status_code == 200
    assert image.headers["Content-Type"] == "image/jpeg"
    assert image.content.startswith(b"\xff\xd8\xff")


async def test_reimport_replaces_the_snapshot_of_that_page(api: Api) -> None:
    name = host()
    await upload(api, capture_zip(name))
    before = (await service_of(api, name))["snapshots"][0]
    response = await upload(api, capture_zip(name, title="Nieuw", html_body="Nieuwe inhoud"))
    assert response.json()["services_updated"] == [name]
    assert response.json()["kept_previous"] == []
    service = await service_of(api, name)
    assert len(service["snapshots"]) == 1
    # Zelfde rij (id blijft, dus ook een gekozen preview), nieuwe inhoud en importtijd.
    snapshot = service["snapshots"][0]
    assert snapshot["id"] == before["id"]
    assert snapshot["title"] == "Nieuw"
    assert snapshot["screenshots"]["origineel"] != before["screenshots"]["origineel"]
    assert datetime.fromisoformat(snapshot["imported_at"]) > datetime.fromisoformat(
        before["imported_at"]
    )
    document = (await api.client.get(f"/api/v1/snapshots/{snapshot['id']}/document")).json()
    assert "Nieuwe inhoud" in document["html"]


# Opnames waarbij de app stuk of onbereikbaar was, zoals vastleggen.py ze schrijft.
FAILED_CAPTURES = {
    # NPM's foutpagina: vastleggen.py legt die gewoon vast, met screenshots.
    "http-502": (
        {"dienst": "{host}", "http_status": 502, "status": "http-502", "titel": "502 Bad Gateway"},
        ("snapshot.html", "origineel.jpg", "met-thema.jpg"),
    ),
    "fout": ({"dienst": "{host}", "status": "fout", "fout": "TimeoutError: 45000 ms"}, ()),
    "authentik-login": (
        {"dienst": "{host}", "http_status": 200, "status": "authentik-login"},
        ("origineel.jpg",),
    ),
    "geen-html": ({"dienst": "{host}", "http_status": 200, "status": "geen-html"}, ()),
}


@pytest.mark.parametrize("status", sorted(FAILED_CAPTURES))
async def test_failed_recapture_keeps_the_previous_snapshot(api: Api, status: str) -> None:
    name = host()
    await upload(api, capture_zip(name))
    before = (await service_of(api, name))["snapshots"][0]

    raw_info, files = FAILED_CAPTURES[status]
    info = {k: v.replace("{host}", name) if isinstance(v, str) else v for k, v in raw_info.items()}
    if status == "http-502":
        info["vastgelegd"] = "2026-10-20 09:00:00"
    failed = capture_zip(name, info=info, pages=files, html_body="502 Bad Gateway")
    started = datetime.now(UTC).replace(microsecond=0)
    response = await upload(api, failed)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["kept_previous"] == [name]
    assert result["snapshots"] == 0
    assert result["without_snapshot"] == []

    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["id"] == before["id"]
    assert snapshot["status"] == status
    assert snapshot["has_document"] is True
    assert snapshot["screenshots"] == before["screenshots"]
    assert snapshot["title"] == "App"
    # Status en tijd zijn die van de mislukte opname (zonder tijd in info.json: de import);
    # de snapshot en screenshots zijn van de vorige.
    if status == "http-502":
        assert snapshot["captured_at"] == "2026-10-20T07:00:00Z"
    else:
        assert datetime.fromisoformat(snapshot["captured_at"]) >= started
    assert before["document_captured_at"] is None
    assert snapshot["document_captured_at"] == before["captured_at"]
    assert snapshot["imported_at"] == before["imported_at"]
    document = (await api.client.get(f"/api/v1/snapshots/{snapshot['id']}/document")).json()
    assert "Hoi" in document["html"]
    assert (await api.client.get(snapshot["screenshots"]["origineel"])).status_code == 200

    # Nog eens mislukt: de goede snapshot blijft (de status van het document telt, niet de
    # laatste status). Een goede opname vervangt hem weer.
    again = (await upload(api, failed)).json()
    assert again["kept_previous"] == [name]
    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["document_captured_at"] == before["captured_at"]
    good = (await upload(api, capture_zip(name, html_body="Weer goed"))).json()
    assert good["kept_previous"] == []
    assert good["snapshots"] == 1
    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["id"] == before["id"]
    assert snapshot["status"] == "inlogpagina"
    assert snapshot["document_captured_at"] is None
    document = (await api.client.get(f"/api/v1/snapshots/{snapshot['id']}/document")).json()
    assert "Weer goed" in document["html"]


async def test_failed_first_capture_is_stored_as_is(api: Api) -> None:
    name = host()
    raw_info, files = FAILED_CAPTURES["http-502"]
    info = {**raw_info, "dienst": name}
    response = await upload(api, capture_zip(name, info=info, pages=files))
    assert response.json()["kept_previous"] == []
    assert response.json()["snapshots"] == 1
    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["status"] == "http-502"
    assert snapshot["has_document"] is True

    # Was de vorige zelf al een foutpagina, dan is er niets te bewaren.
    response = await upload(
        api, capture_zip(name, info={"dienst": name, "status": "fout"}, pages=())
    )
    assert response.json()["kept_previous"] == []
    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["status"] == "fout"
    assert snapshot["has_document"] is False


@pytest.mark.parametrize("status", ["ok", "leeg"])
async def test_empty_recapture_keeps_the_previous_snapshot(api: Api, status: str) -> None:
    # Een lege pagina (SPA nog niet geladen), van een oudere versie van vastleggen.py ("ok")
    # of van de nieuwe ("leeg"): de goede vorige snapshot blijft staan.
    name = host()
    await upload(api, capture_zip(name))
    before = (await service_of(api, name))["snapshots"][0]
    info = {"dienst": name, "http_status": 200, "status": status, "titel": "Leeg"}
    result = (
        await upload(api, capture_zip(name, info=info, html_body="<script>x</script>"))
    ).json()
    assert result["kept_previous"] == [name]
    assert result["snapshots"] == 0
    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["id"] == before["id"]
    assert snapshot["status"] == "leeg"
    assert snapshot["title"] == "App"
    document = (await api.client.get(f"/api/v1/snapshots/{snapshot['id']}/document")).json()
    assert "Hoi" in document["html"]

    # Een pagina met alleen een afbeelding of invoerveld is niet leeg.
    good = capture_zip(name, info={**info, "status": "ok"}, html_body='<input name="q">')
    assert (await upload(api, good)).json()["kept_previous"] == []
    assert (await service_of(api, name))["snapshots"][0]["status"] == "ok"


async def test_capture_time_without_zone_is_belgian_time(api: Api) -> None:
    summer, winter, with_zone = host(), host(), host()
    for name, moment in (
        (summer, "2026-10-06 13:38:07"),
        (winter, "2026-12-01 13:38:07"),
        (with_zone, "2026-10-06T13:38:07+00:00"),
    ):
        info = {"dienst": name, "status": "ok", "vastgelegd": moment}
        await upload(api, capture_zip(name, info=info))
    assert (await service_of(api, summer))["snapshots"][0]["captured_at"] == "2026-10-06T11:38:07Z"
    assert (await service_of(api, winter))["snapshots"][0]["captured_at"] == "2026-12-01T12:38:07Z"
    assert (await service_of(api, with_zone))["snapshots"][0][
        "captured_at"
    ] == "2026-10-06T13:38:07Z"


async def test_unsafe_paths_are_ignored_and_bad_zips_refused(api: Api) -> None:
    name = host()
    evil = {"../../etc/passwd/info.json": b"{}", "/abs/info.json": b"{}"}
    response = await upload(api, capture_zip(name, extra=evil))
    assert response.status_code == 200
    assert response.json()["skipped"] == []

    assert (await upload(api, b"geen zip")).status_code == 422
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("los.css", "a{}")
    assert (await upload(api, buffer.getvalue())).status_code == 422


async def test_delete_service_and_unknown_snapshot(api: Api) -> None:
    name = host()
    await upload(api, capture_zip(name))
    service = await service_of(api, name)
    response = await api.client.delete(f"/api/v1/services/{service['id']}")
    assert response.status_code == 204
    services = (await api.client.get("/api/v1/services")).json()
    assert all(s["hostname"] != name for s in services)
    missing = await api.client.get(f"/api/v1/snapshots/{uuid.uuid4()}/document")
    assert missing.status_code == 404


# --- beschadigde zips en rare JSON ----------------------------------------------------------


def storage_files(api: Api) -> set[str]:
    root: Path = api.app.state.settings.storage_dir
    return (
        {str(p.relative_to(root)) for p in (root / "assets").glob("*/*")}
        if root.exists()
        else set()
    )


async def orphan_files(api: Api) -> set[str]:
    """Bestanden in storage zonder asset-rij."""
    async with api.app.state.sessionmaker() as session:
        keys = set(await session.scalars(select(Asset.storage_key)))
    return storage_files(api) - keys


def patched(data: bytes, member: str, *, central: dict[int, int], local: dict[int, int]) -> bytes:
    """Zet bytes in de central-directory- en local-header van `member` (vlaggen, methode)."""
    out = bytearray(data)
    name = member.encode()
    for signature, fields in ((b"PK\x01\x02", central), (b"PK\x03\x04", local)):
        offset = out.find(signature)
        while offset != -1:
            name_at = offset + (46 if signature == b"PK\x01\x02" else 30)
            if out[name_at : name_at + len(name)] == name:
                for at, value in fields.items():
                    out[offset + at] |= value
            offset = out.find(signature, offset + 4)
    return bytes(out)


def two_hosts_with_broken_second(broken: str) -> tuple[bytes, str, list[str]]:
    """Eerst een goede pagina (die al assets schrijft), dan een kapotte `snapshot.html`."""
    good, bad = f"it-a{uuid.uuid4().hex[:8]}.example.be", f"it-z{uuid.uuid4().hex[:8]}.example.be"
    member = f"vastgelegd/{bad.replace('.', '-')}/start/snapshot.html"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in (good, bad):
            with zipfile.ZipFile(io.BytesIO(capture_zip(name))) as source:
                for item in source.infolist():
                    if item.filename in archive.namelist():
                        continue
                    method = zipfile.ZIP_DEFLATED if broken == "deflate" else zipfile.ZIP_STORED
                    data = source.read(item)
                    if item.filename == member:
                        data = data * 20  # groot genoeg om in te knoeien
                    archive.writestr(item.filename, data, compress_type=method)
    data = buffer.getvalue()
    if broken in ("crc", "deflate"):
        info = zipfile.ZipFile(io.BytesIO(data)).getinfo(member)
        start = info.header_offset + 30 + len(member.encode()) + len(info.extra)
        corrupt = bytearray(data)
        for at in range(start + 20, start + 40):
            corrupt[at] ^= 0x55
        data = bytes(corrupt)
    elif broken == "encrypted":
        data = patched(data, member, central={8: 0x01}, local={6: 0x01})
    elif broken == "method":
        data = patched(data, member, central={10: 0x01}, local={8: 0x01})
    return data, member, [good, bad]


@pytest.mark.parametrize(
    ("broken", "message"),
    [
        ("crc", "beschadigd"),
        ("deflate", "beschadigd"),
        ("encrypted", "versleuteld"),
        ("method", "compressiemethode"),
    ],
)
async def test_damaged_member_gives_422_and_leaves_no_files(
    api: Api, broken: str, message: str
) -> None:
    data, member, hostnames = two_hosts_with_broken_second(broken)
    response = await upload(api, data)
    assert response.status_code == 422, response.text
    problem = response.json()
    assert problem["code"] == "validation_error"
    assert member in problem["detail"]
    assert message in problem["detail"]
    # De eerste (goede) pagina schreef al bestanden; die zijn weer weg, net als de rijen.
    assert await orphan_files(api) == set()
    services = (await api.client.get("/api/v1/services")).json()
    assert not [s for s in services if s["hostname"] in hostnames]


async def test_nul_characters_and_wrong_json_types_are_cleaned(api: Api) -> None:
    name = host()
    info = {
        "titel": "Ap\u0000p\ud800",
        "dienst": name,
        "start_url": f"https://{name}/\u0000",
        "http_status": 2**40,
        "status": "o\u0000k",
        "frameworks": 5,
        "variabelen": {"--a\u0000": "x\u0000y", "--b\udfff": "z"},
        "thema": {"links": "geen lijst", "csp_fouten": 3},
    }
    # NaN, Infinity en 1e999 kent jsonb niet; ze worden null.
    colors = json.dumps({"bg\u0000": ["#fff\u0000"], "n": [float("nan"), float("-inf")]})
    extra = {
        f"vastgelegd/{name.replace('.', '-')}/start/kleuren.json": colors.replace(
            "}", ', "groot": 1e999, "half": 0.5}'
        ).encode()
    }
    response = await upload(api, capture_zip(name, info=info, extra=extra), name="deel\u0000.zip")
    assert response.status_code == 200, response.text
    snapshot = (await service_of(api, name))["snapshots"][0]
    assert snapshot["title"] == "App?"
    assert snapshot["status"] == "ok"
    assert snapshot["frameworks"] == []
    assert snapshot["theme_links"] == []
    assert snapshot["csp_errors"] == 0
    async with api.app.state.sessionmaker() as session:
        row = (
            await session.execute(
                text("SELECT http_status, css_variables, colors FROM dom_snapshots WHERE id = :id"),
                {"id": snapshot["id"]},
            )
        ).one()
    assert row.http_status is None
    assert row.css_variables == {"--a": "xy", "--b?": "z"}
    assert row.colors == {"bg": ["#fff"], "n": [None, None], "groot": None, "half": 0.5}


async def test_two_imports_at_the_same_time_both_succeed(api: Api) -> None:
    name = host()
    data = capture_zip(name)
    first, second = await asyncio.gather(upload(api, data), upload(api, data))
    assert (first.status_code, second.status_code) == (200, 200), (first.text, second.text)
    results = [first.json(), second.json()]
    assert sorted(len(r["services_created"]) for r in results) == [0, 1]
    assert len((await service_of(api, name))["snapshots"]) == 1


# --- opruimen van assets --------------------------------------------------------------------


async def test_reimport_and_delete_remove_unreferenced_assets(api: Api) -> None:
    name, other = host(), host()
    await upload(api, capture_zip(name))
    await upload(api, capture_zip(other))
    old = (await service_of(api, name))["snapshots"][0]
    old_shot = old["screenshots"]["origineel"]
    files_before = storage_files(api)

    # Nieuwe opname met andere screenshots en HTML: de oude zijn nergens meer nodig.
    await upload(api, capture_zip(name, html_body="Nieuw"))
    new = (await service_of(api, name))["snapshots"][0]
    assert (await api.client.get(old_shot)).status_code == 404
    # Alleen de oude screenshot verdwijnt: de oude HTML is dezelfde als die van `other`.
    files_after = storage_files(api)
    assert len(files_before - files_after) == 1
    assert len(files_after - files_before) == 2
    assert await orphan_files(api) == set()

    # Dienst verwijderen: snapshot, document en screenshots weg (ook via hun id), de CSS
    # die de andere dienst ook gebruikt blijft.
    service_id = (await service_of(api, name))["id"]
    assert (await api.client.delete(f"/api/v1/services/{service_id}")).status_code == 204
    assert (await api.client.get(f"/api/v1/snapshots/{new['id']}/document")).status_code == 404
    assert (await api.client.get(new["screenshots"]["origineel"])).status_code == 404
    assert await orphan_files(api) == set()
    kept = (await service_of(api, other))["snapshots"][0]
    document = (await api.client.get(f"/api/v1/snapshots/{kept['id']}/document")).json()
    assert document["stylesheets"] == [".card{color:red}", ".x{color:blue}"]
    assert (await api.client.get(kept["screenshots"]["origineel"])).status_code == 200


async def test_cleanup_keeps_favicons(api: Api) -> None:
    name, gone = host(), host()
    await upload(api, capture_zip(name))
    await upload(api, capture_zip(gone))
    async with api.app.state.sessionmaker() as session:
        favicon = Asset(
            storage_key=f"assets/ff/{uuid.uuid4().hex}",
            content_type="image/png",
            size_bytes=1,
            sha256=uuid.uuid4().bytes * 2,
        )
        session.add(favicon)
        await session.flush()
        service = await session.scalar(
            select(Service).where(Service.base_url == f"https://{name}/")
        )
        assert service is not None
        service.favicon_asset_id = favicon.id
        await session.commit()
    gone_id = (await service_of(api, gone))["id"]
    assert (await api.client.delete(f"/api/v1/services/{gone_id}")).status_code == 204
    async with api.app.state.sessionmaker() as session:
        assert await session.get(Asset, favicon.id) is not None


# --- preview-document -----------------------------------------------------------------------


async def test_snapshot_document_has_an_etag_and_answers_304(api: Api) -> None:
    name = host()
    await upload(api, capture_zip(name))
    snapshot_id = (await service_of(api, name))["snapshots"][0]["id"]
    url = f"/api/v1/snapshots/{snapshot_id}/document"
    response = await api.client.get(url)
    etag = response.headers["ETag"]
    assert response.headers["Cache-Control"] == "private, no-cache"

    for header in (etag, f"W/{etag}", f'"x", {etag}'):
        cached = await api.client.get(url, headers={"If-None-Match": header})
        assert cached.status_code == 304
        assert cached.headers["ETag"] == etag
        assert cached.content == b""

    # Zelfde id, nieuwe inhoud na een nieuwe import: andere ETag, dus de nieuwe versie.
    await upload(api, capture_zip(name, html_body="Bijgewerkt"))
    fresh = await api.client.get(url, headers={"If-None-Match": etag})
    assert fresh.status_code == 200
    assert fresh.headers["ETag"] != etag
    assert "Bijgewerkt" in fresh.json()["html"]


async def test_pages_of_one_import_are_listed_in_a_fixed_order(api: Api) -> None:
    name = host()
    folder = name.replace(".", "-")
    extra = {}
    for page, moment in (("menu", "2026-10-06 13:40:00"), ("aaa", "2026-10-06 13:38:07")):
        info = {"dienst": name, "status": "ok", "vastgelegd": moment}
        extra[f"vastgelegd/{folder}/{page}/info.json"] = json.dumps(info).encode()
    await upload(api, capture_zip(name, extra=extra))
    pages = [s["page"] for s in (await service_of(api, name))["snapshots"]]
    # Zelfde import: laatst vastgelegd eerst, bij gelijke tijd `start` voor de rest.
    assert pages == ["menu", "start", "aaa"]


async def test_service_lists_its_themes(api: Api) -> None:
    """R16-1: Services toont welk thema bij de dienst hoort (verwijderde niet)."""
    name = host()
    assert (await upload(api, capture_zip(name))).status_code == 200
    service = await service_of(api, name)
    assert service["themes"] == []
    slug = f"svc-{uuid.uuid4().hex[:8]}"
    created = await api.client.post(
        "/api/v1/themes", json={"name": "Bij dienst", "slug": slug, "service_id": service["id"]}
    )
    assert created.status_code == 201, created.text
    theme = created.json()
    service = await service_of(api, name)
    assert service["themes"] == [
        {"id": theme["id"], "slug": slug, "name": "Bij dienst", "by_name": False}
    ]
    assert (await api.client.delete(f"/api/v1/themes/{theme['id']}")).status_code == 204
    assert (await service_of(api, name))["themes"] == []


async def test_service_finds_unlinked_theme_by_name(api: Api) -> None:
    """R17-1: `alg-<app>` zonder koppeling hoort bij `<app>.<domein>` (by_name)."""
    first = f"r17{uuid.uuid4().hex[:6]}"
    name = f"{first}.example"
    assert (await upload(api, capture_zip(name))).status_code == 200
    created = await api.client.post(
        "/api/v1/themes", json={"name": "Huisstijl", "slug": f"alg-{first}"}
    )
    assert created.status_code == 201, created.text
    service = await service_of(api, name)
    assert service["themes"] == [
        {"id": created.json()["id"], "slug": f"alg-{first}", "name": "Huisstijl", "by_name": True}
    ]
