# Miirra — Card Programme Regulatory Audit (Art 10)

**Read-only.** No card/ledger/record changes.

## Current state (evidence)
- **MiirraCard** is a **visual** component only (`web/src/MiirraCard.tsx`) — tiers
  Standard / Miirra+ / Miirra Max, flip, freeze toggle. **No card issuance, no PAN, no
  scheme, no processor, no settlement.**
- No PCI DSS scope, no card sponsorship, no BIN, no clearing.

## Assessment by card type
| Card type | Art 10 scope | Status | Note |
|---|---|---|---|
| Domestic LYD card | full Art 10 (infrastructure, issuance, settlement, PCI DSS) | BLOCKED | no issuance/processor/bank sponsorship |
| International Visa (virtual) | scheme sponsorship + cross-border rules | BLOCKED | not implemented; separate regulatory scope |
| International Visa (physical) | same + logistics | BLOCKED | not implemented |
| Virtual card (in-app) | Art 10 + e-money | BLOCKED | visual only |

## Key point
Do not apply domestic LYD card requirements to an international Visa programme without
examining its regulatory scope — and do not treat the visual card as a live card. Card
issuance requires a **card scheme sponsor / licensed issuer**, PCI DSS compliance, and a
settlement arrangement — all **BLOCKED** pending bank/scheme partnerships and CBL approval.