# BigBalls Social Manager — Engineering Guardrails

## React & Client UI Verification
- Place ALL React hooks (`useState`, `useMemo`, `useEffect`, `useCallback`, `useRef`) strictly **above** any early `return` statement (e.g., `if (isLoading || !detail) return ...`) in every component and page.
- After editing `"use client"` components or pages, do not rely solely on `tsc --noEmit` or backend Vitest suites — verify the live route renders in a browser with zero console/page errors before declaring done.

## iPad Pro 9.7" (iPadOS 16.7, 768×1024 Portrait / 1024×768 Landscape)
- Target `lg:` (`1024px`) for 3-column Landscape grids and `md:` (`768px`) for Portrait — never lock iPad-critical multi-column layouts behind `xl:`.
- Constrain multi-column CSS Grid tracks with `minmax(0, 1fr)` and put `min-w-0` on grid/flex children containing text or badges so long names never cause horizontal overflow.
- Never use HTML5 `draggable` / `onDragStart` / `onDrop` for touch interactions; use `@dnd-kit/core` (`TouchSensor` + `MouseSensor`) alongside 1-tap alternatives.
- Keep `pointer: coarse` input/select font sizes at `>= 16px`, add `inputMode="numeric"` on score fields, use `dvh` (not `vh`) for modal max-heights, and keep interactive hit targets `>= 36–44px`.

## Netlify, Auth & Database Invariants
- Keep fonts self-hosted (`@fontsource-variable/*`) — do not reintroduce `next/font/google`, which can crash during Netlify CI builds.
- In `src/server/auth/guards.ts`, always evaluate candidate tokens in order (`Authorization: Bearer`, then `bb_token` cookie) so Netlify Private SSO headers never shadow the app session cookie.
- Keep `pg.Pool` cached on `globalThis` unconditionally across development and production (`src/server/db/index.ts`), and keep `.env`, `.pgdata/`, and `.netlify/` git-ignored.

## Windows PowerShell 5.1 Workflow
- Always run `npm.cmd` and `npx.cmd` (never bare `npm`/`npx` or `&&` chaining); use `$ErrorActionPreference = "Stop"` and explicit `$LASTEXITCODE` checks.
- When running PostgreSQL alongside `next dev` for live testing, launch `scripts/pg-start.ps1` and `npm.cmd run dev` together inside a persistent daemon (`pg_ctl` launched in a short-lived shell terminates when that shell exits).
