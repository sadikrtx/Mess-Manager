# Mess Manager — Security Specification (Prompts 1–6)

## 1. Data Invariants (Prompts 1–6)
1. **Default Deny & Isolation**: Only mess members (active or left) may read `messes/{messId}`, `members`, `rooms`, `meals`, `bazar`, `shoppingList`, `deposits`, `depositRequests`, or `fixedCosts`. Left members are strictly read-only across every subcollection.
2. **Prompts 1–5 Invariants Preserved**: All user/mess/member/room/claim/meal/bazar/shoppingList rules remain intact.
3. **Deposits (`/messes/{messId}/deposits/{depositId}`) — Server-Enforced**:
   - Readable only by mess members (`isMessMember`).
   - Only active manager (`isMessManager`) may create, edit, or void deposits. Regular members and left members can NEVER write deposits directly.
   - `amount > 0 && amount <= 10000000`, `date <= dhakaTodayYMD()` (no future dates), `method` non-empty (`<= 60` chars), target `memberId` exists in `messes/{messId}/members`, `createdBy == auth.uid`, `createdAt == request.time`.
   - New deposits always start `status == "confirmed"`. Manager can edit confirmed deposits or void (`"confirmed" -> "void"`). Voided deposits are terminal (cannot be edited further).
   - Hard-delete is strictly forbidden (`allow delete: if false`).
4. **Deposit Requests (`/messes/{messId}/depositRequests/{requestId}`) — Server-Enforced**:
   - Readable only by mess members (`isMessMember`).
   - Only active non-manager members (`isActiveMessMember && !isMessManager`) create requests, ONLY for themselves (`memberId == auth.uid && createdBy == auth.uid`), with `amount > 0`, `date` equal to Asia/Dhaka today or yesterday, `status == "pending"`, `decidedBy == null`, `depositId == null`.
   - Only active manager may update a `"pending"` request: either confirm (`status: "confirmed"`, `decidedBy: auth.uid`, `decidedAt: request.time`, atomic `existsAfter` verifying the linked deposit was created in the same batch) OR reject (`status: "rejected"`, `decidedBy: auth.uid`, `decidedAt: request.time`, `depositId: null`).
   - Decided (`confirmed` / `rejected`) requests are terminal. Hard-delete is strictly forbidden (`allow delete: if false`).
5. **Fixed Costs (`/messes/{messId}/fixedCosts/{costId}`) — Server-Enforced**:
   - Readable only by mess members (`isMessMember`).
   - Only active manager may create, edit, confirm draft, or void fixed costs. Regular members and left members can NEVER write fixed costs.
   - Strict schema validation on `category`, `amount > 0`, `monthKey` (`YYYY-MM`), `paidFrom in ["fund", "manager", "member"]` (`paidByMemberId` required and must exist in members when `paidFrom == "member"`), `splitRule in ["equal", "room", "custom"]`, bounded `shares` array (`size <= 200`, valid first-element shape), bounded optional `roomAmounts` array (`size <= 100`), `recurring is bool`, `status in ["confirmed", "draft", "void"]`.
   - Voided fixed costs are terminal. Hard-delete is strictly forbidden (`allow delete: if false`).
   - Note on App-Enforced vs Rule-Enforced: Firestore rules cannot iterate arbitrary arrays to sum `shares[].share == amount` or `roomAmounts[].amount == amount`; exact sum verification and pro-rata share calculation are enforced in the shared `financeEngine.ts` before every write, while schema shape, bounds, role authority, terminal void locking, and anti-delete are enforced server-side in Firestore rules.

## 2. Adversarial Payloads (Prompt 6 — Must Return PERMISSION_DENIED)
1. **Non-Member Reads Deposits / Requests / Fixed Costs**: `LIST /messes/mess1/deposits`, `/depositRequests`, or `/fixedCosts` by non-member.
2. **Regular Member Writes Deposit Directly**: `CREATE /messes/mess1/deposits/d1` by an active non-manager member.
3. **Member Self-Confirms Own Deposit Request**: `UPDATE /messes/mess1/depositRequests/r1` setting `status: "confirmed"` as a regular member.
4. **Member Creates Deposit Request For Another Member**: `CREATE /messes/mess1/depositRequests/r1` with `memberId: "otherUid"`.
5. **Member Creates Deposit Request With Future Date Or Backdated > Yesterday**: `CREATE /messes/mess1/depositRequests/r1` with `date: "2026-12-20"` or `"2026-12-10"` when Dhaka today is `"2026-12-16"`.
6. **Manager Creates Deposit With Future Date Or Non-Positive Amount**: `CREATE /messes/mess1/deposits/d1` with `date: "2026-12-20"` or `amount: 0`.
7. **Manager Confirms Request Without Creating Deposit**: `UPDATE /messes/mess1/depositRequests/r1` setting `status: "confirmed"` without an atomic `deposits/{depositId}` creation in the same batch (`existsAfter` fails).
8. **Hard-Delete Deposit, Request, Or Fixed Cost**: `DELETE /messes/mess1/deposits/d1`, `/depositRequests/r1`, or `/fixedCosts/fc1` by manager or member.
9. **Regular Member Creates Or Edits Fixed Cost**: `CREATE` or `UPDATE /messes/mess1/fixedCosts/fc1` by a non-manager member.
10. **Left Member Creates Deposit Request**: `CREATE /messes/mess1/depositRequests/r1` by a member with `status == "left"`.
11. **Edit Voided Deposit Or Voided Fixed Cost**: `UPDATE` on a doc whose `existing().status == "void"`.
12. **Shadow Field Injection**: `CREATE /messes/mess1/deposits/d1` or `/fixedCosts/fc1` with unexpected key `isVerified: true` (blocked by `keys().hasOnly(...)`).

## Prompt 8 — Month Close, Lock, Carry Forward & Audit Log Invariants
1. **Manager-Only Close & Reopen**: Only `isMessManager(messId)` can create or update `/messes/{messId}/months/{monthKey}`. Regular members, left members, and non-members are denied.
2. **Written Reopen Reason + Reverse-Order Guard**: Reopening a closed month requires `reopenReason` (3..300 chars) AND `isMonthOpen(messId, nextMonthKey(monthKey))` so month A cannot reopen while month B is still closed.
3. **Immutable History & Version Monotonicity**: Deleting any month doc is forbidden (`allow delete: if false`). Re-closing increments `version` by 1 and appends to `history` (`history.size() == existing().history.size() + 1`).
4. **Closed-Month Write Lock**: Creating, updating, or deleting `meals`, `bazar`, `deposits`, `depositRequests`, or `fixedCosts` in a closed month (derived via `dateToMessMonthKey(messId, date)` respecting `monthStartDay`, or `monthKey` on `fixedCosts`) is denied for EVERYONE including the manager.
5. **Append-Only Audit Log + Role-Scoped Read Visibility**: Only active mess members can create `/messes/{messId}/auditLog/{logId}` with `actorUid == request.auth.uid`, `at == request.time`, and matching `actorRole`. `update` and `delete` are forbidden for everyone including manager. Manager can read all; regular members can read ONLY entries where `memberId == request.auth.uid` OR `type in ['month', 'settings']`.

### Prompt 8 Dirty Dozen Adversarial Payloads (all MUST return PERMISSION_DENIED)
1. Regular member attempts to create `/messes/{m}/months/2026-11` with `status: 'closed'`.
2. Manager attempts to reopen closed month `2026-11` with empty or 2-char `reopenReason`.
3. Manager attempts to reopen `2026-11` while `2026-12` has `status: 'closed'`.
4. Manager attempts to delete `/messes/{m}/months/2026-11` or shrink `history` array on update.
5. Manager attempts to create or toggle a meal dated in closed month `2026-11`.
6. Manager attempts to create, edit, approve, or void a bazar entry dated in closed month `2026-11`.
7. Manager attempts to create, edit, or void a deposit dated in closed month `2026-11`.
8. Manager attempts to move a bazar/deposit/fixedCost from closed month `2026-11` to open month `2026-12` (or vice versa).
9. Member attempts to read an `auditLog` entry about another member's bazar/deposit (`type: 'deposit'`, `memberId: 'otherUid'`).
10. Manager attempts to update or delete an `auditLog` entry.
11. Regular member attempts to spoof `actorRole: 'manager'` or `actorUid: 'otherUid'` in an `auditLog` create.
12. Ghost/shadow field (`isAdmin: true`) injected into `months/{monthKey}` or `auditLog/{logId}`.
