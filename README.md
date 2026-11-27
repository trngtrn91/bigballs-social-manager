# BigBalls Social Manager (MVP)

Pickleball social session, court availability, fair match rotation, attendance, and VND financial management web app.

- **Stack**: Next.js (App Router) + TypeScript + Drizzle ORM + PostgreSQL 16
- **Currency**: VND (integer amounts, e.g., `150000` = `150.000 ₫`)
- **Deployment Target**: Localhost during MVP; structured for \$0 Netlify Free + Neon Postgres later

---

## Local Setup (Windows PowerShell)

> Note: If PowerShell execution policy blocks `npm.ps1` / `npx.ps1`, use `npm.cmd` and `npx.cmd`.

### 1. Start Local PostgreSQL 16 (`127.0.0.1:5432`)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\pg-start.ps1
```
To stop PostgreSQL later:
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\pg-stop.ps1
```

### 2. Install Dependencies, Migrate & Seed
```powershell
npm.cmd install
Copy-Item .env.example .env -ErrorAction Ignore
npm.cmd run db:migrate
npm.cmd run db:seed
```

### 3. Start App (`http://127.0.0.1:3000`)
```powershell
npm.cmd run dev
```

### 4. Run Checks & Tests
```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

---

## Seeded Dev Accounts

| Role | Email | Password |
|---|---|---|
| Admin | `admin@bigballs.local` | `Admin123!` |
| Main Host | `mainhost@bigballs.local` | `Host123!` |
| Sub-host | `subhost@bigballs.local` | `Host123!` |
