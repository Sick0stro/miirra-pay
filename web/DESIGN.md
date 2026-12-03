# Miirra Pay Web — Design System (DESIGN.md)

Source of truth for the wallet web app. Direction: **Cash App + Wero** clean
structure, **Miirra purple** accent, light surfaces, full states, EN/AR RTL.

## Color
| Token | Value | Use |
|---|---|---|
| `canvas` | `#f5f6f8` | page background |
| `surface` | `#ffffff` | cards, sheets, tab bar |
| `ink` | `#0d0f16` | primary text, big numbers |
| `ink-2` | `#5c6470` | secondary text |
| `ink-3` | `#9aa3af` | captions, placeholders |
| `line` | `#e7e9ee` | borders/dividers |
| `brand` | `#6d5efc` | primary accent (Cash App's black role) |
| `brand-ink` | `#ffffff` | text on brand |
| `brand-soft` | `#efeaff` | tints, chips |
| `success` | `#0f9d58` · `success-soft` `#e6f5ee` | money in |
| `danger` | `#d93025` · `danger-soft` `#fdecea` | money out, errors |
| `auth gradient` | `linear-gradient(165deg,#6d5efc,#4f46e5,#7c3aed)` | sign-in/up only |

Rules: never blue-gradient the app; app is light; purple is the accent; money
in/out uses success/danger + icon (never color alone).

## Type (Inter)
| Token | Size/weight | Use |
|---|---|---|
| `display` | 40–48 / 800 | balance |
| `title1` | 24 / 700 | screen titles |
| `title2` | 18 / 700 | section/card headers |
| `body` | 16 / 400 | body |
| `bodySm` | 14 / 400 | secondary |
| `caption` | 12 / 600 | meta |
Tabular numerals for money.

## Spacing / radius / elevation
- Space 4·8·12·16·24·32. Screen margin 16.
- Radius: 12 inputs/chips, 20 cards, 28 sheets, full pills.
- Elevation: 1 card border+shadow y2 b8 @6%; 2 bar/sheet y8 b24 @14%.

## Components
Button (primary brand pill / secondary surface / ghost / icon), Input (48px,
persistent label, error state), Card (white, r20, border+shadow), Sheet (r28,
grab handle, scrim), ListRow (56–72px, leading icon/title/meta/trailing),
TabBar (white, 3 tabs + center purple FAB), Avatar, Chip, EmptyState
(icon+title+action), LoadingState (skeleton), ErrorState (copy+retry).

## States (every data screen)
default · loading (skeleton) · empty (first-use + filtered) · error
(network/server) · success · offline banner. No spinner >10s without a retry.

## Motion
micro 120ms · standard 240ms · sheets/ routes 360ms; ease-out enter; honor
Reduce Motion.

## A11y
≥44px targets · 4.5:1 text · labels for icon-only · status never color-only ·
RTL mirrors layout · 200% text reflows.