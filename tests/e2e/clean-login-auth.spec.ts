import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const EVIDENCE_DIR = path.resolve(
  __dirname,
  "..",
  "..",
  "..",
  ".aios",
  "runs",
  "clean-login-auth",
  "evidence",
);

function ensureEvidenceDir() {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
}

test.describe("clean-login-auth contract verification", () => {
  test.beforeAll(() => {
    ensureEvidenceDir();
  });

  test("C1: unauthenticated /login has zero console errors, zero pageerrors, and zero 401/5xx requests", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const badResponses: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() === 401 || res.status() >= 500) {
        badResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    await expect(page.getByRole("button", { name: "DEV ADMIN" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "INITIALIZE SESSION" }),
    ).toBeVisible();

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "round-1-c1-login.png"),
      fullPage: true,
    });

    await context.close();

    expect(consoleErrors, "Expected zero browser console errors on /login").toEqual([]);
    expect(pageErrors, "Expected zero pageerror exceptions on /login").toEqual([]);
    expect(badResponses, "Expected zero HTTP 401/5xx responses on /login").toEqual([]);
  });

  test("C2: DEV ADMIN login redirects to / and persists after full page reload with zero console errors", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "DEV ADMIN" }).click();
    await page.getByRole("button", { name: "INITIALIZE SESSION" }).click();

    await page.waitForURL((url) => url.pathname === "/");
    await expect(
      page.getByRole("heading", { name: /Operations\s+Overview/i }),
    ).toBeVisible();

    await page.reload({ waitUntil: "networkidle" });

    expect(new URL(page.url()).pathname).toBe("/");
    await expect(
      page.getByRole("heading", { name: /Operations\s+Overview/i }),
    ).toBeVisible();

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "round-1-c2-dashboard-reload.png"),
      fullPage: true,
    });

    await context.close();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test("C3: unauthenticated visit to / redirects to /login without exposing protected dashboard content", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForURL((url) => url.pathname === "/login");

    expect(new URL(page.url()).pathname).toBe("/login");
    await expect(
      page.getByRole("heading", { name: /Operations\s+Overview/i }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "INITIALIZE SESSION" }),
    ).toBeVisible();

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "round-1-c3-redirect.png"),
      fullPage: true,
    });

    await context.close();

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test("C4: unauthenticated GET /api/auth/me returns HTTP 401", async ({
    playwright,
    baseURL,
  }) => {
    const apiContext = await playwright.request.newContext({ baseURL });
    const res = await apiContext.get("/api/auth/me");
    const status = res.status();
    const bodyText = await res.text();

    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "round-1-c4-api-auth-me.json"),
      JSON.stringify(
        {
          endpoint: "GET /api/auth/me",
          status,
          body: bodyText,
        },
        null,
        2,
      ),
      "utf8",
    );

    await apiContext.dispose();
    expect(status).toBe(401);
  });

  test("C5: mobile viewport (375x812) login on /login has no horizontal overflow", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 375, height: 812 },
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    const loginMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "round-1-c5-mobile.png"),
      fullPage: true,
    });

    expect(
      loginMetrics.scrollWidth,
      `Expected /login scrollWidth (${loginMetrics.scrollWidth}) <= innerWidth (${loginMetrics.innerWidth})`,
    ).toBeLessThanOrEqual(loginMetrics.innerWidth);

    await page.getByRole("button", { name: "DEV ADMIN" }).click();
    await page.getByRole("button", { name: "INITIALIZE SESSION" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(
      page.getByRole("heading", { name: /Operations\s+Overview/i }),
    ).toBeVisible();

    await context.close();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
