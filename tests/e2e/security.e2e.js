import { expect, test } from "@playwright/test";
import { main, signInAs } from "./helpers";

// Security checks in the browser (milestone 9): headers, the session cookie,
// no Content-Security-Policy violation on the main screens, and access rules.

test("security headers are sent", async ({ request }) => {
  const res = await request.get("/login");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toContain("object-src 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("the session cookie is HttpOnly, SameSite=Lax and expires", async ({ page }) => {
  await signInAs(page, "EMPLOYEE");
  const session = (await page.context().cookies()).find((c) => c.name === "bonacord_session");
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  expect(session.expires).toBeGreaterThan(Date.now() / 1000);
  expect(await page.evaluate(() => document.cookie)).not.toContain("bonacord_session");
});

test("no Content-Security-Policy violation on the main screens", async ({ page }) => {
  const violations = [];
  page.on("console", (m) => /Content Security Policy|Refused to/.test(m.text()) && violations.push(m.text()));
  await signInAs(page, "FINANCE");
  for (const path of ["/", "/approvals", "/reports", "/approvals?tab=to_order"]) {
    await page.goto(path);
    await expect(main(page)).toBeVisible();
  }
  await page.goto("/approvals");
  await main(page).locator("section li a").first().click();
  await expect(main(page).locator("header h2")).toBeVisible();
  expect(violations).toEqual([]);
});

test("signed out: pages redirect to login, files answer nothing", async ({ page, request }) => {
  await page.goto("/reports");
  await expect(page).toHaveURL(/\/login$/);
  const csv = await request.get("/reports/export/spending", { maxRedirects: 0 });
  expect(csv.status()).toBe(307);
});

test("roles: an employee cannot open reports, the audit log or their CSV", async ({ page }) => {
  await signInAs(page, "EMPLOYEE");
  await page.goto("/reports");
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/audit");
  await expect(page).toHaveURL(/\/$/);
  expect((await page.request.get("/reports/export/spending")).status()).toBe(403);
});
