# Security Specification — VietStock Desk Firestore Rules

## 1. Data Invariants
1. **Strict User Isolation (PII & Financial Privacy)**: Every document in `settings`, `positions`, `trades`, and `watchlist` lives under `/users/{userId}/...`. Access (`get`, `list`, `create`, `update`, `delete`) is permitted ONLY when `request.auth != null`, `request.auth.token.email_verified == true`, `request.auth.uid == userId`, and `ownerId == request.auth.uid`.
2. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` can NEVER be changed after creation. `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
3. **Strict Schema Enforcement (Zero Shadow Fields)**: Every write validates exact required and allowed keys (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), numeric bounds, enum membership, regex patterns, and string `.size()` limits to prevent resource exhaustion.
4. **Immutable Trade Ledger**: Executed trade journal entries in `/users/{userId}/trades/{tradeId}` can be created or deleted by the owner, and only `reason` / `lesson` notes can be edited (never tampering with executed price/shares/PnL retroactively without deleting and re-logging).

## 2. The "Dirty Dozen" Adversarial Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/users/alice/positions/pos1` without auth token.
2. **Unverified Email Spoof**: Authenticated user with `email_verified: false` attempting to create a position.
3. **Cross-User Read (IDOR)**: Authenticated user `bob` reading `/users/alice/positions/pos1`.
4. **Cross-User List Scraping**: Authenticated user `bob` listing `/users/alice/trades`.
5. **Identity Spoofing on Create**: User `alice` creating `/users/alice/positions/pos1` with `ownerId: "bob"`.
6. **Shadow Field Injection**: User `alice` creating a position with an extra field `isAdmin: true`.
7. **ID Poisoning**: User `alice` creating `/users/alice/positions/invalid$id!with*spaces` or a 200-char ID.
8. **Value Poisoning on Update**: User `alice` updating `thesis` with a 2,000-character string exceeding `maxLength: 500`.
9. **Immutable Field Tampering**: User `alice` updating `createdAt` or `ownerId` on an existing position.
10. **Client Timestamp Forgery**: User `alice` creating a trade with a backdated `createdAt` timestamp instead of `request.time`.
11. **Invalid Enum / Domain Violation**: User `alice` creating a position with `exchange: "NYSE"` or `shares: -100`.
12. **Trade Ledger Execution Tampering**: User `alice` updating `price` or `realizedPnlVnd` on an existing trade entry instead of allowed note fields (`reason`, `lesson`).
