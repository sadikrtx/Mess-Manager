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

## Prompt 25 — Weekly Menu Planner + Anonymous Food Rating Invariants
1. **Menu Authority (`/messes/{messId}/menu/weekly` & `/menuOverrides/{dateYMD}`)**: Readable only by mess members (`canReadMess`). Writable only by active manager or active helper (`isMessManagerOrHelper`), never regular members, offline members, or left members.
2. **Strict Food Rating Anonymity (`/messes/{messId}/foodRatings/{ratingId}` & `ballots/{uid}`)**:
   - Individual ballots under `foodRatings/{ratingId}/ballots/{uid}` are strictly owner-only `get` (`uid == request.auth.uid && isActiveMessMember`); `allow list` is omitted (denied for everyone including manager and Super Admin).
   - Aggregate documents (`foodRatings/{ratingId}`) never store any UID or voter name in `starCounts` or `recentComments` (`exactKeys(['id', 'stars', 'text', 'createdDate'])`).
   - Creating or updating a rating MUST execute atomically across `ballots/{uid}` and `foodRatings/{ratingId}` (`existsAfter` + `getAfter`), enforcing `date <= dhakaTodayYMD()` and exact `totalRatings` / `sumStars` invariants.

## Prompt 26 — Kitchen Inventory (মজুদ) & Smart Shopping List Invariants
1. **Kitchen Stock Authority (`/messes/{messId}/inventory/{itemId}` & `/logs/{logId}`)**:
   - Readable by mess members (`canReadMess`).
   - Writable (`create`, `update`, `delete` on `inventory`; append-only `create` on `logs`) ONLY by active manager or active helper (`isMessManagerOrHelper`). Regular members and left members can NEVER mutate stock, thresholds, or logs (`PERMISSION_DENIED`).
   - `quantity >= 0` and `threshold >= 0` are enforced server-side in Firestore rules; quantity can never go negative.
   - `logs/{logId}` is strictly append-only (`allow update, delete` omitted).
2. **Idempotent Bazar-to-Stock Sync & Non-Financial Isolation**:
   - `bazar/{entryId}` may carry optional bounded `stockLinks` (`<= 20` items) and `stockApplied` boolean.
   - Applying, editing, or voiding bazar stock adjustments runs inside an atomic Firestore `runTransaction` with deterministic per-bazar log IDs so retries or double-voids never double-add or double-reverse.
   - Stock quantities and optional manager-only `approxUnitPrice` NEVER alter bazar money totals, meal rates, fund balance, or `হিসাব` settlements.
3. **Smart Shopping List (`/messes/{messId}/shoppingList/{itemId}`)**:
   - Active members can add items and toggle `done` (`live` synced). Only active manager/helper or the item's `addedBy` author can delete items.

## Prompt 27 — Complaints / Maintenance & Visitor Log Invariants
1. **Complaints (`/messes/{messId}/complaints/{complaintId}`) & Notes (`.../notes/{noteId}`)**:
   - Readable only by own-mess members (`canReadMess`). Hard-delete forbidden (`allow delete: if false`).
   - Any active member may raise a ticket (`enteredByUid == auth.uid`), or manager/helper may enter on behalf of an offline member (`enteredForOffline == true && raisedByUid == null`).
   - Only active manager or helper (`isMessManagerOrHelper`) may assign, update progress (`open -> in_progress -> resolved`), attach `repairCost`, or update linked fixed-cost void state. Regular members CANNOT change ticket status or assign/close other members' tickets.
   - Only the original raiser (`raisedByUid == auth.uid`) (or manager/helper for offline raisers) may confirm `"সমাধান পেয়েছি"` once `status == "resolved"`.
   - `notes/{noteId}` is strictly append-only (no update/delete); created only by `isMessManagerOrHelper` or the ticket raiser (`kind == 'comment'`).
2. **Confirm-Gated Repair Cost → Fixed Cost (`fixedCosts`)**:
   - Optional `linkedComplaintId` & `linkedComplaintTitle` fields on `fixedCosts/{costId}` require `exists(.../complaints/{linkedComplaintId})` on create and an open month (`isMonthOpen`), callable only by active manager (`isMessManager`).
   - Cancelling the Fixed Cost confirm step or choosing `landlord` (`বাড়িওয়ালা`) creates NO `fixedCosts` document.
   - Voiding a linked fixed cost in `FixedCostDetailSheet` preserves audit history and updates `linkedFixedCostVoided = true` + append-only note on the complaint.
3. **Visitor Log (`/messes/{messId}/visitorLogs/{logId}`)**:
   - Readable STRICTLY by own-mess members (`isMessMember(messId)` — denied to other messes, non-members, and platform admins). Zero phone number fields permitted by schema.
   - Created only by `isMessManagerOrHelper` or the host (`hostUid == auth.uid && isActiveMessMember`). Edited or marked out only by `isMessManagerOrHelper` or the original host. Hard-delete forbidden.
   - Guest meal linking (`guestMealLinked: false -> true`) transitions atomically with `meals/{date}_{hostMemberId}` (or `mealRequests/{reqId}` if past member cutoff) via `runTransaction`, guaranteeing retries/reloads never double-add guest meals.

## Prompt 28 — Advance / Security Deposit & Member Exit Settlement Invariants
1. **Strict Non-Fund Financial Isolation (`/messes/{messId}/advances/{memberId}` & `/advanceEntries/{entryId}`)**:
   - Advance deposits are NEVER Mess Fund, NEVER deposit credit, NEVER enter meal rate or monthly `পাবে/দিবে`.
   - Readable ONLY by `isMessManager(messId)` or the target member (`memberUid == auth.uid` or claimed `previousMemberId`). Other regular members CANNOT see another member's advance balance or history.
   - `advanceEntries/{entryId}` is strictly append-only (`allow update, delete: if false`); corrections require a new `'reversal'` entry with a written `reason` (`2..300` chars) and `reversesEntryId`.
2. **Exit Settlement (`/messes/{messId}/exitSettlements/{settlementId}`) & Manager Self-Exit Block**:
   - Only active manager (`isMessManager`) can confirm an exit settlement, and CANNOT settle/exit themselves (`incoming().memberId != auth.uid && memberData(...).role != 'manager'`). Closed months cannot be targeted (`isDateMonthOpen`).
   - Hard-delete forbidden (`allow delete: if false`). Undo allowed ONLY by active manager within 7 days of `confirmedAt` (`request.time <= existing().confirmedAt + duration.value(7, 'd')`) with a written `undoneReason`.
   - Leaving member retains read-only access to their own advance and exit settlement records and may optionally toggle `memberConfirmed: false -> true` once.
3. **Draft-Only To-Let Vacant Seat Card (`/messes/{messId}/toLetDrafts/{draftId}`)**:
   - Manager-only access (`isMessManager`); schema constrains `status in ['draft', 'cancelled']` so vacant seat cards are NEVER auto-published.
