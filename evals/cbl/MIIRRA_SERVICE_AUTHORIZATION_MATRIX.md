# Miirra — Service Authorization Matrix

| Service | What it does | Authorization required (interpretation) | Current status |
|---|---|---|---|
| Internal P2P (Miirra→Miirra, LYD) | wallet-to-wallet ledger move | Payment service / e-money authorization (Art 5–7); AML/KYC (Art 9) | BLOCKED (no licence); technically COMPLIANT |
| P2M (customer→merchant) | pay a Miirra vendor | same as P2P | BLOCKED (no licence) |
| Top-up (bank/LYPay inbound) | credit wallet from bank | e-money issuance + bank/PSP agreement (Arts 13–15) | BLOCKED (no LYPay/bank) |
| Withdrawal (LYPay outbound) | wallet→bank | payment provider + LYPay participation (Arts 7,13,14) | BLOCKED (no creds/authorization) |
| Miirra Card (LYD) | physical/virtual spend card | card scheme sponsorship + Art 10 + PCI DSS | BLOCKED (visual only) |
| USD / EUR wallet | foreign-currency e-money | separate authorization / legal structure / CBL clarification (Art 9(5)) | BLOCKED (not implemented; not assumed permitted) |
| FX conversion | LYD↔FX | FX/e-money authorization | BLOCKED |
| Mesh (offline P2P) | signed, capped, hash-chained | e-money authorization + Art 9 | NOT YET VERIFIED (pilot) |

**Rule applied:** Miirra does not assume a technology-company structure exempts it from
payment regulation, nor that a full banking licence is required for every service. Each
service is mapped to the *minimum* authorization; all live services are BLOCKED until the
entity holds it or operates through a licensed partner.