# Miirra Pay Web — Design System (DESIGN.md)

Source of truth for the wallet web app. Direction: **immersive fintech** —
blue accent, dark money-flow screens, light reading surfaces, full states,
EN/AR RTL.

> **Rebrand note (2026-12-04).** The direction moved from "Cash App + Wero,
> Miirra purple `#6d5efc`, all-light" to this one. Purple is retired: the accent
> is blue `#2D62EC`, and money-flow screens are dark. The rule that mattered
> before still matters more now: **money in/out and status are never signalled
> by colour alone** — they always pair colour with an icon and a word.

## The two-surface rule

A payments app has two kinds of screen, and treating them the same is what makes
fintech apps feel flat:

| | Surfaces | Why |
|---|---|---|
| **Money flow** (amount, review, PIN, sent, scan) | DARK (`#0A0A0D`–`#23252D`), full-bleed gradients | The amount should be the only bright thing on the screen, so the one decision it asks for has nothing competing with it |
| **Reading** (home sheet, contacts, receipt detail, activity) | LIGHT (`#F5F6F8`/`#FFF`) | A long list of names and amounts stays legible on light surfaces |

## Color

| Token | Value | Use |
|---|---|---|
| `canvas` | `#F5F6F8` | light page background |
| `surface` | `#FFFFFF` | light cards, sheets |
| `ink` | `#14151A` | light-surface primary text |
| `ink2` | `#525560` | secondary |
| `ink3` | `#8E919B` | captions, placeholders |
| `line` | `#ECEEF2` | borders/dividers (light) |
| `dark` | `#0A0A0D` | money-flow background |
| `darkcard` | `#1B1C22` | money-flow cards |
| `darksurf` | `#23252D` | raised surfaces on dark |
| `darkline` | `#272932` | borders/dividers (dark) |
| `ondark` / `ondark2` / `ondark3` | `#FFFFFF` / `#D0D3DC` / `#8E919B` | text on dark |
| `brand` | `#2D62EC` | accent (Cash App's black role) |
| `brand2` | `#4B83F2` | gradient end, dark-surface accent |
| `brandtint` | `#EBF4FF` | tints, chips, icon discs (light) |
| `success` | `#28C76F` · soft `#E6F7EE` | money in |
| `danger` | `#FF453A` · soft `#FFECEB` | money out, errors |
| `warn` | `#B45309` · soft `#FDF3E3` | **in-flight money** (never success, never danger) |

Gradients (each has a job, none is decoration):

| Class | Use |
|---|---|
| `.grad-blue` | every confirm action in the money flow |
| `.bal-card` | the Home floating balance card (dark radial) |
| `.grad-scan` | Scan-to-pay backdrop |
| `.grad-review` | Review (the last step before money moves — the heaviest surface) |
| `.grad-receipt` | Receipt header |
| `.auth-screen` | sign-in/up only |

Rules: never blue-gradient the reading surfaces; the app is **light where it
lists and dark where it decides**; status always carries a word.

## Type (Inter)

| Token | Size/weight | Use |
|---|---|---|
| `display` | 40–48 / 800 | balance, amount |
| `title1` | 24 / 700 | screen titles |
| `title2` | 18 / 700 | section headers |
| `body` | 16 / 400 | body |
| `bodySm` | 14 / 400 | secondary |
| `caption` | 12 / 600–700 | meta, chips |

Tabular numerals for all money (`.money`), so an amount column aligns down the
right edge and reads as a trend.

## Spacing / radius / elevation

- Space 4·8·12·16·24·32. Screen margin 16.
- Radius: 12 inputs/chips, 20 cards, 28–32 sheets and the balance card, full pills.
- Elevation: light cards 1px border + shadow y2 b8 @6%; dark surfaces rely on
  the surface step + inner light rather than drop shadows.

## Components

Button (`.btn-grad` primary / surface secondary / dark), Input (48–52px,
persistent label, error state), Card + CardDark, ListRow, Avatar (initials
fallback on `brandtint`), ContactTile (the horizontal recents strip), ActionTile
(the Home 4-up), SegPill, StatusPill, EmptyState (icon+title+action),
Skeleton (light + `skeleton-dark`), ErrorState (copy+retry), OfflineBanner,
SlideToPay (dark pill + gradient handle), PinPad (circular), BiometricModal
(dark), TabBar (floating dark dock; Home / Pay / Activity all share the same button style).

## States (every data screen)

default → loading (skeleton) → empty (first-use + filtered) → error
(network/server) → success → offline banner. No spinner >10s without a retry.

## Motion

micro 120ms → standard 240ms → sheets/routes 360ms; ease-out enter; the
money-sent halo pulses; honour Reduce Motion.

## A11y

≥44px targets → 4.5:1 text → labels for icon-only → status never colour-only →
RTL mirrors layout → 200% text reflows.

## Note on currency

Miirra Pay is **LYD-only** as a product rule (domestic-currency control). The
`SegPill` component exists for segments/tabs on dark screens and is deliberately
never wired to a currency switcher.