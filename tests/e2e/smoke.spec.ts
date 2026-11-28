import { expect, test } from "@playwright/test";

test("health endpoint and dev admin login flow work with zero runtime errors", async ({
  page,
  request,
}) => {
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

  const healthRes = await request.get("/api/health");
  expect(healthRes.status()).toBe(200);
  const healthJson = await healthRes.json();
  expect(healthJson).toMatchObject({
    status: "ok",
    db: "connected",
  });

  await page.goto("/login");
  await page.getByRole("button", { name: "DEV ADMIN" }).click();
  await page.getByRole("button", { name: "INITIALIZE SESSION" }).click();

  await page.waitForURL((url) => url.pathname === "/");
  await expect(
    page.getByRole("heading", { name: /Operations\s+Overview/i }),
  ).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});
