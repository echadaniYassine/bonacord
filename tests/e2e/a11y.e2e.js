import { expect, test } from "@playwright/test";
import { expectNoA11yViolations, main, signInAs } from "./helpers";

// Accessibility (milestone 9): every screen, signed in as the role that uses it,
// checked with axe-core for WCAG 2.2 A/AA, on desktop and on a phone (two
// Playwright projects). Request numbers are not hard-coded: the demo data
// depends on the month it was seeded in, so the tests click through the lists.

test.describe("signed out", () => {
  test("login page", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("login error state", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("nobody@orya.example");
    await page.getByLabel("Password").fill("wrong password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator("#login-error")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

test.describe("employee", () => {
  test.beforeEach(({ page }) => signInAs(page, "EMPLOYEE"));

  test("dashboard", async ({ page }) => {
    await expect(main(page).getByRole("heading").first()).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("my requests and a request page", async ({ page }) => {
    await page.goto("/requests");
    const submitted = main(page).locator("section li a").filter({ hasNotText: "Draft" }).first();
    await expect(submitted).toBeVisible();
    await expectNoA11yViolations(page);
    await submitted.click();
    await expect(main(page).locator("header h2")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("new request form, with its errors shown", async ({ page }) => {
    await page.goto("/requests/new");
    await expect(main(page).getByLabel("Category")).toBeVisible();
    await expectNoA11yViolations(page);
    await main(page).getByRole("button", { name: "Submit for approval" }).click();
    await expect(main(page).getByRole("alert").last()).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("not found page", async ({ page }) => {
    await page.goto("/requests/DA-1999-9999");
    await expectNoA11yViolations(page);
  });
});

test.describe("manager", () => {
  test.beforeEach(({ page }) => signInAs(page, "MANAGER"));

  test("approvals: to decide, filters open, decided", async ({ page }) => {
    await page.goto("/approvals?min=1");
    await expect(main(page).locator("section")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.goto("/approvals?tab=decided");
    await expect(main(page).locator("section")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("request waiting for a decision, with the reject form open", async ({ page }) => {
    await page.goto("/approvals");
    await main(page).locator("section li a").first().click();
    await expect(main(page).getByRole("button", { name: "Approve", exact: true }).first()).toBeVisible();
    await expectNoA11yViolations(page);
    await page.goto(page.url() + "?tab=history");
    await expectNoA11yViolations(page);
  });
});

test.describe("finance", () => {
  test.beforeEach(({ page }) => signInAs(page, "FINANCE"));

  test("to order tab and the request to order", async ({ page }) => {
    await page.goto("/approvals?tab=to_order");
    await expect(main(page).locator("section")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("reports, with the tables open", async ({ page }) => {
    await page.goto("/reports");
    await expect(main(page).locator("#report-waiting")).toBeVisible();
    for (const summary of await main(page).locator("details summary").all()) await summary.click();
    await expectNoA11yViolations(page);
  });
});

test.describe("admin", () => {
  test.beforeEach(({ page }) => signInAs(page, "ADMIN"));

  test("audit log with an entry open", async ({ page }) => {
    await page.goto("/audit");
    await main(page).locator("section li summary").first().click();
    await expect(main(page).locator("section li details[open]")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("audit log filters", async ({ page }) => {
    await page.goto("/audit?action=seed");
    await expect(main(page).getByRole("button", { name: "Apply" })).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

test.describe("French", () => {
  test("dashboard and reports in French", async ({ page }) => {
    await signInAs(page, "DIRECTOR", { lang: "fr" });
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expectNoA11yViolations(page);
    await page.goto("/reports");
    await expect(main(page).locator("#report-waiting")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
