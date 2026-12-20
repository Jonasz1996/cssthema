# UI components (style: aiverslag)

[Nederlands](README.nl.md)

Building blocks for every screen of cssthema, in the look of aiverslag (another app by the same
maker): dark, everything monospace, glass cards with a rotating border and a particle network in
the background. Dark mode only.

```tsx
import { Button, Card, PageHeader, Tag, toast } from "@/components/ui";
```

A live overview of everything below is on the dev server at **`/dev/ui`** (`pnpm dev`; the route
does not exist in a production build).

## Design tokens

On `:root` in `src/styles/globals.css` as `--ui-*`, available in Tailwind as:

| Tailwind                             | Value                              | Use                  |
| ------------------------------------ | ---------------------------------- | -------------------- |
| `text-fg`                            | `#ddd`                             | normal text          |
| `text-heading`                       | `#fff`                             | headings, emphasis   |
| `text-muted` / `text-dim`            | `#999` / `#8c8c8c`                 | hints, labels / meta |
| `bg-btn` / `bg-btn-hover`            | `#7a7a7a` / `#9b9b9b`              | primary button       |
| `text-ok` / `text-err` / `text-mid`  | `#8fd6a4` / `#e58b8b` / `#e6b56b`  | status (status only) |
| `text-code` / `text-term`            | `#d6e6ff` / `#9cffb0`              | code / terminal      |
| `border-line` / `border-line-strong` | white 8 % / 14 %                   | borders              |
| `shadow-glow` / `shadow-card`        |                                    | button hover / card  |
| `font-mono` (= `font-sans`)          | `ui-monospace, "Cascadia Code", …` | everything           |

z-index: background 0 · app 1 · dialog 65 · toasts 66 · effects 70 · flash 75. The `--ct-*`
variables belong to users' themes, not to this UI.

## Components

### Buttons — `button.tsx`

- `Button` — `variant`: `primary` (grey, default) · `alt` (glass) · `danger` (glass, red hover)
  · `mini` (small, for rows and tabs). `size`: `default` · `sm` · `icon`. `tone` (mainly for
  `mini`): `ok` (green hover) · `danger` (red hover). Ripple on click (not on `mini`, can be
  turned off with `ripple={false}`, never with reduced motion). `type="button"` is the default.
  The "on" style follows from `aria-pressed`, `aria-selected` or `aria-current="page"`.
- `ButtonLink` — router `Link` in button style (default `alt`); `active` sets
  `aria-current="page"`.
- `buttonVariants(...)` — the classes themselves, for other elements.
- `useRipple(enabled)` — the ripple for your own clickable elements.

### Card — `card.tsx`

- `Card` — glass card with a rotating border (`<section>`); `tilt` = tilts slightly with the mouse.
- `TerminalBar command="cssthema themes"` — three dots + `root@cssthema:~# <command>`; `children`
  go on the right. `TERMINAL_PROMPT` is the prompt.
- `CardBody` — inner padding (narrower below 520 px).
- `CardTitle` — title with a shiny `shine` animation (`as="h2"` possible).
- `Hint cursor` — grey explanation, optionally with a blinking `Cursor`.
- `PageHeader title hint actions` — standard page header; also sets `document.title`.

The app shell already renders one `Card` with terminal bar and navigation: a page simply starts
with `<PageHeader>` and sets the command if needed with `useShellCommand("cssthema edit proxmox")`
(`src/app/shell-command.ts`).

### Status and lists

- `Tag tone` — pill. `default` grey · `ok` green · `warn` red border ("action needed") · `err`
  filled red (error) · `mid` orange (changed / medium).
- `ItemRow severity title label tags meta actions` — list row with a colored left border
  (`default` · `ok` · `mid` · `err`); `children` = explanation. Pass a `ref` for `fx.remove(el)`.
- `Category title count meta storageKey` — collapsible group with border (▸/▾), open by default.
  `Details summary` — light collapsible without border, closed by default. Both: controlled with
  `open` + `onOpenChange`, or standalone with `defaultOpen`; `storageKey` remembers open/closed.
- `KpiGrid` + `Kpi label value sub tone` — tiles (`tone`: `ok` · `mid` · `bad`), as `<dl>`.
- `Table columns rows rowKey empty caption scroll` — compact table; `null`/`""` → `-`; `scroll`
  limits the height (42vh) with a fixed header.
- `Callout tone title actions` — prominent block (summary, call to action).
- `Empty` — empty state · `Loading label` — "Loading…" (default) with cursor (`role="status"`).

### Forms — `field.tsx`

- `Field label hint error id` — links label, hint and error to the field inside automatically
  (`id`, `aria-describedby`, `aria-invalid`).
- `Input`, `Textarea`, `Select` — dark fields; also work without `Field`.
- `Checkbox label` — small grey label, the whole label is clickable.
- `Label` — standalone label in capitals.

### Navigation and overlays

- `Tabs id items value onValueChange label` + `TabPanel id value selected` — tabs as mini
  buttons; arrows, Home and End (WAI-ARIA tabs pattern). `tabIds()` returns the ids.
- `Dialog open onClose title command description footer size initialFocus dismissible` — modal
  card with terminal bar (`size`: `sm` 520 · `md` 760 · `lg` 980). Focus stays inside,
  Esc/overlay/✕ close it (not with `dismissible={false}`), focus returns to the opener, the rest
  of the app is `inert`. Nested dialogs: Esc only closes the top one.
- `ConfirmDialog open title confirmLabel tone busy onConfirm onCancel` — replaces
  `window.confirm`; focus starts on "Cancel".
- `toast(msg)`, `toast.ok`, `toast.err`, `toast.mid` (option `duration`, 0 = stays) —
  notifications bottom right; `<Toaster />` is already in the app shell. At most 5, hover pauses.
  They live in fixed `aria-live` regions (errors `assertive`, the rest `polite`); do not give a
  toast its own `role`.

### Code — `code.tsx`

- `Pre` — code block in light blue · `Code` — inline code.
- `Terminal lines label` — black window with green text; `lines: { text, kind }[]` with `kind`:
  `out` · `cmd` (white) · `dim` · `ok` · `err`. Scrolls along, `role="log"`.

## Effects — `src/lib/fx.ts`

```ts
import { fx } from "@/lib/fx";

await fx.remove(rowElement); // delete: lightning + flash, then shake + sparks + zap
fx.publish(buttonElement); // publish: sparks + small explosion
fx.rollback(buttonElement); // rollback: blue sparks
fx.bolt(x, y);
fx.sparkle(x, y);
fx.explode(x, y, k);
fx.flash(color);
fx.shake();
await fx.zap(el);
fx.unzap(el); // if deleting failed after all
```

One canvas `#fx-top` and a flash layer `#fx-flash` are created on the first effect; the loop only
runs while something moves. With `prefers-reduced-motion` everything does nothing (and
`zap`/`remove` resolve right away).

## Background — `src/lib/particles.ts`

`<BackgroundCanvas mode>` (in the shell): `running` (moves), `paused` (still image, dimmed;
default on the editor route so Monaco gets the CPU) or `off` (switch in the navigation bar,
stored in `localStorage`, and always with reduced motion). Pauses by itself when the tab is
hidden.

## Texts

All UI texts through `t("<namespace>.<key>")` from `src/lib/i18n.ts`; the files are in
`src/locales/{nl,en}/<namespace>.json` (`en` is the source of the keys). Plurals with `tc()` and
keys `<base>_one` / `<base>_other`.

In a component: `const { t, tc, locale } = useI18n();`. That way the component re-renders on a
language switch, without a remount: focus, filled-in fields, open dialogs and the editor stay.
The plain `t()` / `tc()` are for code outside rendering (event handlers, `toast(…)`).
