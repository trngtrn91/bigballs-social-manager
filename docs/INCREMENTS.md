# BigBalls Social Manager — Planned & Completed Increments

## Completed Increments

### Increment A: 6-Queue Staging Rack, Membership Exemption & No-Show Counts
- Replaced round-based auto-scheduler UI with a **6 Ready Staging Queues** manual drag-and-drop & click-to-place rack (`session_queues` table, optimistic concurrency `version`, flexible pre-queueing across queues even while playing a live match, same-queue duplicate protection, one-click Assign to Court -> `in_progress` match once all 4 players are free -> Finish frees players back to idle).
- Added club membership ticket fee exemption (`players.is_member`, `payments.is_exempt = true`, `amount_due = 0`).
- Derived lifetime `noShowCount` per player across non-removed sessions where `attendance_status = 'absent'`.

### Increment A.2: Player Sex, 3-Color Skill Tiers, Repeat-Partner Confirmation & Reclub Avatars on Dashboard
- Added nullable `players.sex` (`male` | `female` | `other`) and `players.skill_tier` (`green` | `red` | `orange`, default `red`) with 1-click host switching via `SkillTierPicker`, and removed DUPR ratings.
- Added Repeat Partner Heads-Up confirmation modal (`CANCEL` / `CONFIRM ANYWAY`) when dragging, click-placing, or swapping a player next to someone they already partnered with in the session, plus an amber `REPEAT PARTNER ×N` indicator badge on queue cards.
- Pulled `imageUrl` (`players.avatar_url`) and `gender` (`players.sex`) from Reclub meet `usersMap` payloads on import and resync (with profile backfill for existing enrolled players), and displayed player avatars + sex counts (`M` / `F` / `O`) directly on Dashboard (`/`) session cards and roster views.

---

## Deferred / Upcoming Increments

### Increment B: Live Reclub Auto-Sync Polling *(Deferred — remind user later)*
- **Goal**: Keep `open` and `in_progress` Reclub-linked sessions synced automatically without manual modal clicks.
- **Planned Scope**:
  1. Background polling every **2–5 minutes** per active Reclub-linked session, with a host **Auto-Sync ON/OFF** toggle and **"Last synced Xm ago"** indicator on the session header (plus automatic rate-limit backoff).
  2. **Safe Auto-Sync Mode**:
     - Unambiguous new Reclub signups (`reclub:<userId>` exact match or clear new player) are enrolled automatically (including `avatarUrl`, `sex`, and `isMember` fee exemption).
     - Possible duplicate names (`+1` guests or diacritic name matches) and Reclub dropouts raise a live header notification badge (`"N Reclub updates to review"`) instead of auto-merging or deleting checked-in / paid / in-match players.
  3. Optional opt-in setting per session for auto-removing eligible (`pending`, unpaid, zero-match) dropouts.
