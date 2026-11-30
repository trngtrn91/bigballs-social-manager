import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const ROOT = process.cwd();
const BASELINE_FILE = path.join(ROOT, ".ratchet-baseline.json");
const KNIP_BIN = path.join(ROOT, "node_modules", "knip", "bin", "knip.js");
const TSC_BIN = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
const VITEST_BIN = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");
const DRIZZLE_BIN = path.join(ROOT, "node_modules", "drizzle-kit", "bin.cjs");

function normalizeRel(filePath) {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

function isSafeZoneFile(filePath) {
  const rel = normalizeRel(filePath);
  if (rel === "src/server/services/authService.ts") {
    return false;
  }
  return (
    rel.startsWith("src/server/services/") ||
    rel.startsWith("src/server/http/") ||
    rel.startsWith("src/lib/rotations/")
  );
}

function isAllowedChangePath(filePath) {
  const rel = normalizeRel(filePath);
  return rel === "RATCHET-PROGRESS.md" || isSafeZoneFile(rel);
}

function runNodeScript(scriptPath, args = []) {
  try {
    const stdout = execFileSync(process.execPath, [scriptPath, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout?.toString() ?? "",
      stderr: err.stderr?.toString() ?? "",
    };
  }
}

function runPowerShellFile(scriptRelPath) {
  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, scriptRelPath)],
    {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
}

function isPortListening(host, port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, host);
  });
}

function getSafeZoneKnipReport() {
  const res = runNodeScript(KNIP_BIN, ["--reporter", "json"]);
  if (!res.stdout.trim()) {
    throw new Error(`knip failed without JSON output:\n${res.stderr}`);
  }
  const report = JSON.parse(res.stdout);
  const items = [];
  const seenFiles = new Set();

  for (const file of report.files ?? []) {
    const rel = normalizeRel(file);
    if (isSafeZoneFile(rel) && !seenFiles.has(rel)) {
      seenFiles.add(rel);
      items.push({ file: rel, kind: "file", name: rel });
    }
  }

  for (const issue of report.issues ?? []) {
    const rel = normalizeRel(issue.file ?? "");
    for (const fileEntry of issue.files ?? []) {
      const f = normalizeRel(fileEntry.name ?? rel);
      if (isSafeZoneFile(f) && !seenFiles.has(f)) {
        seenFiles.add(f);
        items.push({ file: f, kind: "file", name: f });
      }
    }
    if (!isSafeZoneFile(rel)) continue;

    for (const exp of issue.exports ?? []) {
      items.push({ file: rel, kind: "export", name: exp.name ?? String(exp) });
    }
    for (const typ of issue.types ?? []) {
      items.push({ file: rel, kind: "type", name: typ.name ?? String(typ) });
    }
    for (const dup of issue.duplicates ?? []) {
      const dupName = Array.isArray(dup)
        ? dup.map((d) => d.name ?? d).join(", ")
        : (dup.name ?? String(dup));
      items.push({ file: rel, kind: "duplicate", name: dupName });
    }
  }

  return { total: items.length, items };
}

function checkAntiFakeAndProtectedDiff() {
  let diff = "";
  let changedFiles = "";
  let statusPorcelain = "";
  try {
    diff = execFileSync("git", ["diff", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    changedFiles = execFileSync("git", ["diff", "--name-only", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    statusPorcelain = execFileSync("git", ["status", "--porcelain"], {
      cwd: ROOT,
      encoding: "utf8",
    });
  } catch (err) {
    return { ok: false, reasons: [`Git diff check failed: ${err.message}`] };
  }

  const reasons = [];
  const touched = new Set(
    changedFiles
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(normalizeRel)
  );

  for (const line of statusPorcelain.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const rawPath = line.slice(3).trim();
    const finalPath = rawPath.includes(" -> ") ? rawPath.split(" -> ").pop() : rawPath;
    if (finalPath) {
      touched.add(normalizeRel(finalPath.replace(/^"|"$/g, "")));
    }
  }

  for (const file of touched) {
    if (!isAllowedChangePath(file)) {
      reasons.push(`Modified/untracked protected or out-of-scope path: ${file}`);
    }
  }

  const forbiddenPatterns = [
    /@ts-ignore\b/,
    /@ts-expect-error\b/,
    /eslint-disable\b/,
    /\b(?:it|test|describe)\.skip\s*\(/,
    /\b(?:it|test|describe)\.only\s*\(/,
  ];

  for (const line of diff.split(/\r?\n/)) {
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(line)) {
        reasons.push(`Forbidden addition in diff: ${line.slice(1).trim()}`);
      }
    }
  }

  return { ok: reasons.length === 0, reasons };
}

async function runVitestWithManagedPostgres() {
  const alreadyRunning = await isPortListening("127.0.0.1", 5432);
  let startedPostgres = false;
  try {
    if (!alreadyRunning) {
      runPowerShellFile("scripts/pg-start.ps1");
      startedPostgres = true;
      const migRes = runNodeScript(DRIZZLE_BIN, ["migrate"]);
      if (migRes.status !== 0) {
        return {
          ok: false,
          detail: `drizzle-kit migrate failed:\n${migRes.stdout}\n${migRes.stderr}`.trim(),
        };
      }
    }

    const vitestRes = runNodeScript(VITEST_BIN, ["run"]);
    return {
      ok: vitestRes.status === 0,
      detail:
        vitestRes.status === 0
          ? "passed"
          : (vitestRes.stdout + "\n" + vitestRes.stderr).trim(),
    };
  } catch (err) {
    return { ok: false, detail: err.message };
  } finally {
    if (startedPostgres) {
      try {
        runPowerShellFile("scripts/pg-stop.ps1");
      } catch (stopErr) {
        console.error(`Warning: failed to stop managed Postgres: ${stopErr.message}`);
      }
    }
  }
}

async function main() {
  const isBaselineMode = process.argv.includes("--baseline");
  const isListMode = process.argv.includes("--list");
  const knip = getSafeZoneKnipReport();

  if (isListMode) {
    console.log(`SAFE-ZONE TARGETS (${knip.total}):`);
    for (const item of knip.items) {
      console.log(`- [${item.kind}] ${item.file} :: ${item.name}`);
    }
    process.exit(0);
  }

  if (isBaselineMode) {
    writeFileSync(
      BASELINE_FILE,
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          total: knip.total,
          items: knip.items,
        },
        null,
        2
      ) + "\n"
    );
    console.log(`BASELINE RECORDED: ${knip.total} safe-zone dead-code issue(s)`);
    process.exit(0);
  }

  if (!existsSync(BASELINE_FILE)) {
    console.error("RED: Missing .ratchet-baseline.json. Run `npm.cmd run ratchet:baseline` first.");
    process.exit(1);
  }

  const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
  const checks = [];

  checks.push({
    name: "Ratchet (safe-zone dead code decreased)",
    ok: knip.total < baseline.total,
    detail: `${baseline.total} -> ${knip.total}`,
  });

  const tscRes = runNodeScript(TSC_BIN, ["--noEmit"]);
  checks.push({
    name: "Typecheck (tsc --noEmit)",
    ok: tscRes.status === 0,
    detail: tscRes.status === 0 ? "passed" : (tscRes.stdout + "\n" + tscRes.stderr).trim(),
  });

  const testRes = await runVitestWithManagedPostgres();
  checks.push({
    name: "Tests (vitest run)",
    ok: testRes.ok,
    detail: testRes.detail,
  });

  const diffGate = checkAntiFakeAndProtectedDiff();
  checks.push({
    name: "Anti-fake & protected-path diff gate",
    ok: diffGate.ok,
    detail: diffGate.ok ? "clean" : diffGate.reasons.join("; "),
  });

  const allPassed = checks.every((c) => c.ok);
  for (const c of checks) {
    console.log(`[${c.ok ? "PASS" : "FAIL"}] ${c.name}: ${c.detail}`);
  }
  console.log(allPassed ? "\nRESULT: GREEN" : "\nRESULT: RED");
  process.exit(allPassed ? 0 : 1);
}

main();
