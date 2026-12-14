# Master 03.3.4 — W4 credential rotation readiness

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `2c39716` (clean tree, in sync with origin)
**Commits:** `acc84e9` this report and the 03.3.3 cross-references, plus a
follow-up recording that hash (§8)
**`main`:** untouched at `9c10f72`
**Deployed version:** unchanged — `72e468b8-e283-4448-83ba-d1a114de6448`
**Execution mode:** PAPER ONLY. No broker order, no MT5, no Exness.

**Investigation only. No password was changed, requested or handled; no
authentication table was modified; nothing was deployed.** This report
establishes the procedure and stops there.

W4 has been carried since the Master 01 audit of 2026-12-10, where it was
recorded as: *"The operator password needs rotating. It was echoed into a
terminal during development. The value is not recorded here or anywhere in the
repository."* That remains true — it appears nowhere in this repository, and
it was not read, retrieved or reconstructed to write this.

---

## 1. The affected account

**`charles020600@gmail.com`** — the ordinary operator.

---

## 2. Evidence

Identification rests on timestamps, not on anyone recalling the value.

| Fact | Value | Source |
|---|---|---|
| Ordinary operator created | **2026-12-02 18:02:46Z** | D1 `user.created_at` |
| Its credential last updated | **2026-12-02 18:02:46Z** | D1 `account.updated_at` |
| Dedicated test operator created | 2026-12-13 22:09:16Z | D1 `user.created_at` |
| W4 first recorded | commit `819f211`, **2026-12-10** | `docs/MASTER-01-AUDIT.md:210` |

Three lines converge:

1. **The audit predates the test operator by three days.** On 2026-12-10,
   `charles020600@gmail.com` was the only account on the desk, so it is the
   only one whose password could have reached a terminal.
2. **The credential has never been rotated.** `account.updated_at` is still
   identical to `user.created_at`. The password set at creation is still the
   live one, so the exposure is still live. This is the strongest single piece
   of evidence and it required reading no secret — only two timestamps.
3. **The test operator's password was never typed.** It was machine-generated
   into a file during Master 03.1 and used only through a file, so it was
   never a candidate for scrollback exposure.

Every statement run against D1 for this section was a `SELECT`.

---

## 3. Supported rotation procedure

Two paths exist. **(a) is recommended.**

### (a) The project's own provisioning script — recommended

`scripts/create-operator.mjs` was built for this. Its own comment at line 154:

> Re-running with the same address replaces the stored hash rather than
> failing on the unique index, so this doubles as a password reset.

Verified by reading the script:

| Property | Where |
|---|---|
| Prompts twice with echo suppressed, repainting so characters never reach the screen | line 56 |
| Refuses to continue if the two entries differ | line 139 |
| Enforces the 12-character minimum, matching `minPasswordLength` | line 146 |
| Hashes with `hashPassword` from `better-auth/crypto` — the library's own scrypt | line 23 |
| `UPDATE account SET password = ?, updated_at = ? WHERE user_id = ? AND provider_id = 'credential'` | line 165 |
| `DELETE FROM session WHERE user_id = ?` — *"Any session signed with the old password is no longer trustworthy."* | line 170 |
| Prints no password at any point | throughout |

Decisively for W4: **it does not ask for the old password.** Nobody has to
type the burned value again.

```
npm run operator:create -- --email charles020600@gmail.com --remote --database-id 35678b18-55a4-406e-99e1-697dc4009cc3
```

The UUID is `et-scalp-auth`, confirmed against `cf d1 list`. The command needs
a real TTY and the `cf` CLI already authenticated to Cloudflare.

**Do not set `OPERATOR_PASSWORD` to skip the prompt.** It is supported, but it
places the password in the environment and, if set inline, in shell history —
the exact class of mistake that created W4.

One caveat stated plainly: this path writes to the `account` table. It is the
project's supported administrative tool using the library's own hashing, not
an ad-hoc edit, and the resulting hash is exactly what Better Auth's sign-in
verifier expects. If rotation must be strictly library-mediated, use (b).

### (b) Better Auth's `change-password` endpoint

`POST /api/auth/change-password`, reachable through the catch-all route at
`src/app/api/auth/[...all]/route.ts`, taking `currentPassword`, `newPassword`
and an optional `revokeOtherSessions`. It works, but it requires typing the
burned password again, it leaves the current session alive, and **no UI exists
for it** — nothing under `src/` references it — so it would mean hand-calling
the endpoint from the signed-in origin.

### Email reset is unavailable, correctly

`/forget-password` returns HTTP 400 `RESET_PASSWORD_DISABLED`
(`better-auth/dist/api/routes/password.mjs:51`) because no `sendResetPassword`
sender is configured. There is no mail capability anywhere in this build.

---

## 4. Supported session revocation

Sessions can be revoked individually or globally. Better Auth 1.7.29 exposes
`/sign-out`, `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`
and `/list-sessions`. The application itself ships a real sign-out control in
the top bar — `src/components/auth/OperatorChip.tsx`, calling `signOutAction`
→ `auth.api.signOut` — which deletes the current session server-side.

Active sessions at the time of writing:

| Account | Active sessions |
|---|---|
| `charles020600@gmail.com` | **6** |
| `engine-test@et-scalp.invalid` | **1** |

For W4, path (a) in §3 revokes all six as part of the rotation. No separate
revocation step is needed.

### The separate session issue

The Master 03.3.3 report (§10) records that the first 24 characters of the
test operator's 81-character session cookie reached a terminal transcript. The
remaining 57 did not, so the value is not reconstructable from it, but the
session should not simply be left to lapse.

Supported revocation, in order of preference:

1. **Sign out in that private window** using the top-bar control. One click,
   deletes the session server-side, no tooling required.
2. If the window is already closed, the session lapses on its own at
   **19:32Z** on 2026-12-14.
3. To end it sooner without the window, running the §3(a) command against
   `engine-test@et-scalp.invalid` deletes that account's sessions — though it
   also replaces that account's password, making the stored copy stale.

---

## 5. Actions for the operator

1. Choose a new password of at least 12 characters and keep it in a password
   manager rather than a terminal.
2. Run the §3(a) command in a real terminal, typing at the hidden prompt.
3. Sign in again at `/login`. All six sessions will be gone, including any
   currently open.
4. Separately, sign out of the test-operator private window, or let it lapse.

The desk is unaffected: desk identity is the operator's user id, which does
not change. The engine agent token is a separate credential and is untouched.

---

## 6. Confirmation

- No password was changed, requested, handled, printed or reconstructed.
- No hash, cookie, token or session value was printed.
- Every D1 statement was a `SELECT`. No authentication table was modified.
- No authentication behaviour was weakened.
- No operator permission or desk grant was changed.
- No production code was modified and nothing was deployed.
- The ordinary operator account was not used for anything.
- `git status` empty; HEAD `2c39716` before this report's commit; `main`
  untouched at `9c10f72`.

---

## 7. Status of W4

**Still open.** It cannot be closed by this phase, because closing it requires
someone to choose and type a password, which is the operator's action and no
one else's. What has changed is that the procedure is now established,
verified against the installed library and the project's own tooling, and
reduced to a single command that never handles the exposed value.

---

## 8. Git

Documentation only. No test or build was run for this phase and none is
claimed: nothing outside `docs/` changed. The report's own commit hash is
recorded by the documentation-only commit that follows it, as in Master
03.3.2 and 03.3.3 — a commit cannot name itself, and amending a pushed one to
tidy that is not worth rewriting history for.
