# Dead-Code Ratchet Progress (`bigballs-social-manager`)

- **Status:** `IN_PROGRESS`
- **Stop Condition:** `0` safe-zone dead-code issues (`node scripts/verify-ratchet.mjs --list`) AND `npm.cmd run typecheck` + `npm.cmd test` pass.
- **Rule:** Fix **1** safe-zone item per run on a `ratchet/remove-<target>` branch, verify with `npm.cmd run ratchet:verify`, update this tracker, and open **1 unmerged PR** (`--label ratchet`) on `RESULT: GREEN`. Never auto-merge.

## Zones

- **Safe Lights-Out Zones (allowed):**
  - `src/server/services/**` (except `src/server/services/authService.ts`)
  - `src/server/http/**`
  - `src/lib/rotations/**`
- **Protected Zones (manual review only — enforced by `scripts/verify-ratchet.mjs`):**
  - `src/server/auth/**`, `src/lib/auth/**`, `src/server/services/authService.ts`
  - `src/server/db/**`, `drizzle/**`
  - `src/app/**`, `src/components/**`, `src/types/api.ts`
  - `knip.json`, `tsconfig.json`, `package.json`, `scripts/**`, `tests/**`

## Remaining Safe-Zone Targets (14)

- [x] `[export]` `src/server/services/rotationEngine.ts` — `scoreDoublesMatch`
- [x] `[export]` `src/server/services/rotationEngine.ts` — `bestPairingForFour`
- [ ] `[type]` `src/server/services/rotationEngine.ts` — `MatchScoreBreakdown`
- [ ] `[type]` `src/server/services/rotationEngine.ts` — `ScoredPairing`
- [ ] `[type]` `src/server/services/rotationEngine.ts` — `RotationAssignment`
- [ ] `[export]` `src/lib/rotations/repeatPartnerCheck.ts` — `computePlacementSlots`
- [ ] `[export]` `src/server/services/reclubParser.ts` — `extractNuxtPayloadFromHtml`
- [ ] `[export]` `src/server/services/reclubParser.ts` — `epochToLocalParts`
- [ ] `[export]` `src/server/services/reclubParser.ts` — `computeSessionWindow`
- [ ] `[type]` `src/server/services/reclubParser.ts` — `ReclubParsedClubActivity`
- [x] `[export]` `src/server/http/currency.ts` — `formatVnd`
- [ ] `[export]` `src/server/services/courtService.ts` — `validateWindows`
- [ ] `[export]` `src/server/services/matchService.ts` — `deriveWinnerTeam`
- [ ] `[type]` `src/server/services/sessionService.ts` — `CourtConfigInput`
- [ ] `[type]` `src/server/services/playerImportService.ts` — `DuplicateCandidate`
- [ ] `[type]` `src/server/services/playerImportService.ts` — `PreviewMatchStatus`
- [ ] `[type]` `src/server/services/playerImportService.ts` — `ImportPreviewRow`

## Run Log

| Date | Target | Action | Verification | PR / Branch | Remaining |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-11-30 | `src/server/http/currency.ts` (`formatVnd`) | Removed unused export | `GREEN` (`17 -> 16`) | `ratchet/remove-formatVnd` | 16 |
| 2026-12-01 | `src/server/services/rotationEngine.ts` (`scoreDoublesMatch`) | Removed unused export | `GREEN` (`16 -> 15`) | `ratchet/remove-scoreDoublesMatch` | 15 |
| 2026-12-02 | `src/server/services/rotationEngine.ts` (`bestPairingForFour`) | Removed unused export | `GREEN` (`15 -> 14`) | `ratchet/remove-bestPairingForFour` | 14 |
