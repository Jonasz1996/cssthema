"""Drafts in bulk publiceren of opruimen (themabrowser, knop "Drafts in bulk").

Na een grote import (bv. de huisstijl) staan veel thema's op "draft gewijzigd". Deze service
doet per thema wat de editor ook doet:

- `publish`: de draft wordt een nieuwe live versie (`publish_service.publish`, met lint);
- `discard`: de draft en het palet gaan terug naar de live versie; er wordt niets gepubliceerd.

Elke stap is een eigen transactie: één thema met lint-fouten of een intussen gewijzigde draft
houdt de rest niet tegen. Met `dry_run` (standaard) verandert er niets en zie je per thema wat
er zou gebeuren; de dashboardknop toont dat als bevestiging.
"""

import uuid
from collections.abc import Sequence

from cssthema import locales
from cssthema.domain.css.linter import LintResult
from cssthema.repositories import palettes as palette_repo
from cssthema.repositories import themes as theme_repo
from cssthema.repositories.themes import DraftStateRow
from cssthema.schemas import themes as schemas
from cssthema.services import audit, publish_service
from cssthema.services.context import ServiceContext, utcnow
from cssthema.services.errors import PreconditionFailedError, ServiceError
from cssthema.services.locking import LockExpectation
from cssthema.services.theme_service import (
    check_lock,
    ensure_active,
    live_version,
    load_theme,
    run_lint,
)

DEFAULT_MESSAGE = "Gepubliceerd via de bulk-actie"

REASON_DELETED = "Thema is verwijderd."
REASON_NOT_DIRTY = "De draft is gelijk aan de live versie."
REASON_NEVER_LIVE = (
    "Nog nooit gepubliceerd: er is geen live versie om naar terug te gaan. Publiceer of "
    "verwijder dit thema."
)
REASON_CHANGED = "Intussen gewijzigd (andere draft dan in de bevestiging); opnieuw bekijken."
REASON_NOT_FOUND = "Thema niet gevonden."


def _lint_reason(result: LintResult) -> str:
    count = len(result.errors)
    noun = "lint-fout" if count == 1 else "lint-fouten"
    first = result.errors[0]
    return f"{count} {noun}, eerste op regel {first.line}: {first.message}"


def _item(
    row: DraftStateRow,
    outcome: schemas.BulkDraftOutcome,
    reason: str | None = None,
    *,
    lock_version: int | None = None,
    version_number: int | None = None,
) -> schemas.BulkDraftItem:
    return schemas.BulkDraftItem(
        theme_id=row.id,
        slug=row.slug,
        name=row.name,
        outcome=outcome,
        reason=reason,
        lock_version=row.lock_version if lock_version is None else lock_version,
        version_number=version_number,
    )


def _precheck(
    row: DraftStateRow, action: schemas.BulkDraftAction, expected: int | None
) -> str | None:
    """Reden om dit thema over te slaan, of None als de actie kan."""
    if row.deleted:
        return REASON_DELETED
    if expected is not None and expected != row.lock_version:
        return REASON_CHANGED
    if action == "discard" and not row.has_live:
        return REASON_NEVER_LIVE
    if not row.draft_dirty:
        return REASON_NOT_DIRTY
    return None


async def _dry_run(
    ctx: ServiceContext, row: DraftStateRow, action: schemas.BulkDraftAction
) -> schemas.BulkDraftItem:
    if action == "publish":
        theme = await load_theme(ctx, row.id)
        result = await run_lint(ctx, theme.draft_css)
        if not result.ok:
            return _item(row, "failed", _lint_reason(result))
    return _item(row, "ready")


async def discard_draft(
    ctx: ServiceContext, theme_id: uuid.UUID, expectation: LockExpectation | None
) -> int:
    """Draft en palet terug naar de live versie; geeft de nieuwe lock_version terug."""
    theme = await load_theme(ctx, theme_id)
    ensure_active(theme)
    await check_lock(ctx, theme, expectation)
    live = await live_version(ctx, theme)
    if live is None:  # pragma: no cover - de precheck vangt dit al
        raise PreconditionFailedError("Geen live versie", detail=REASON_NEVER_LIVE)
    palette_id = live.palette_id
    if (
        palette_id is not None
        and await palette_repo.get_active_palette(ctx.session, palette_id) is None
    ):
        # Het palet van de live versie bestaat niet meer: het huidige palet blijft staan.
        palette_id = theme.palette_id
    theme.draft_css = live.css_source
    theme.palette_id = palette_id
    theme.draft_updated_at = utcnow()
    theme.draft_updated_by = ctx.actor.user_id
    audit.record(
        ctx,
        "theme.draft_discard",
        entity_id=theme.id,
        changes={"version": live.version_number, "bulk": True},
    )
    await ctx.session.flush()
    await ctx.session.commit()
    return theme.lock_version


async def _apply(
    ctx: ServiceContext,
    row: DraftStateRow,
    action: schemas.BulkDraftAction,
    expected: int | None,
    message: str,
) -> schemas.BulkDraftItem:
    lock = row.lock_version if expected is None else expected
    try:
        if action == "publish":
            version, lock_version = await publish_service.publish(
                ctx, row.id, message=message, expected_lock_version=lock
            )
            return _item(
                row,
                "published",
                lock_version=lock_version,
                version_number=version.version_number,
            )
        lock_version = await discard_draft(ctx, row.id, LockExpectation.exactly(lock))
        return _item(row, "discarded", lock_version=lock_version)
    except PreconditionFailedError:
        await ctx.session.rollback()
        return _item(row, "skipped", REASON_CHANGED)
    except ServiceError as exc:
        await ctx.session.rollback()
        if exc.errors:
            first = exc.errors[0]
            count = len(exc.errors)
            noun = "lint-fout" if count == 1 else "lint-fouten"
            reason = f"{count} {noun}, eerste op regel {first.get('line')}: {first.get('message')}"
        else:
            reason = exc.detail or exc.title
        return _item(row, "failed", reason)


async def run(ctx: ServiceContext, request: schemas.BulkDraftRequest) -> schemas.BulkDraftResult:
    targets: Sequence[schemas.BulkDraftTarget] | None = request.themes
    expected = {t.id: t.lock_version for t in targets} if targets is not None else {}
    rows = await theme_repo.draft_state_rows(
        ctx.session, [t.id for t in targets] if targets is not None else None
    )
    # Alles wat we nodig hebben staat in `rows`; de sessie mag daarna per thema committen.
    await ctx.session.rollback()

    items: list[schemas.BulkDraftItem] = []
    found = {row.id for row in rows}
    # Het versiebericht in de taal van wie de actie deed (het blijft zo in de geschiedenis).
    message = request.message or locales.translate_current(DEFAULT_MESSAGE)
    for row in rows:
        reason = _precheck(row, request.action, expected.get(row.id))
        if reason is not None:
            items.append(_item(row, "skipped", reason))
        elif request.dry_run:
            items.append(await _dry_run(ctx, row, request.action))
        else:
            items.append(await _apply(ctx, row, request.action, expected.get(row.id), message))
    for target in targets or ():
        if target.id not in found:
            items.append(
                schemas.BulkDraftItem(
                    theme_id=target.id, slug="", name="", outcome="skipped", reason=REASON_NOT_FOUND
                )
            )

    def count(*outcomes: str) -> int:
        return sum(1 for item in items if item.outcome in outcomes)

    if not request.dry_run:
        done = count("published", "discarded")
        if done:
            audit.record(
                ctx,
                "theme.bulk_drafts",
                entity_id=None,
                changes={
                    "action": request.action,
                    "done": done,
                    "skipped": count("skipped"),
                    "failed": count("failed"),
                },
            )
            await ctx.session.commit()

    return schemas.BulkDraftResult(
        action=request.action,
        dry_run=request.dry_run,
        total=len(items),
        ready=count("ready"),
        done=count("published", "discarded"),
        skipped=count("skipped"),
        failed=count("failed"),
        items=items,
    )
