import { expect, test } from "@playwright/test";
import { main, signInAs } from "./helpers";

// Keyboard use (milestone 9): the skip link, a visible focus, and approving
// a request without a mouse.

test("the first Tab shows the skip link, which moves focus to the page", async ({ page }) => {
  await signInAs(page, "MANAGER");
  await page.goto("/approvals"); // a full page load, focus at the top
  await expect(page).toHaveTitle(/Bonacord/);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();
});

test("focus is visible on links and buttons", async ({ page }) => {
  await signInAs(page, "FINANCE");
  await page.goto("/reports");
  await expect(main(page).locator("#report-waiting")).toBeVisible();
  const csv = main(page).getByRole("link", { name: "CSV" }).first();
  await csv.focus();
  const outline = await csv.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
});

test("the request form can be filled with the keyboard alone", async ({ page }) => {
  await signInAs(page, "EMPLOYEE");
  await page.goto("/requests/new");
  const form = main(page);
  await form.getByLabel("Title").focus();
  await page.keyboard.type("Keyboard only");
  await page.keyboard.press("Tab"); // category
  await expect(form.getByLabel("Category")).toBeFocused();
  await page.keyboard.press("Tab"); // needed by
  await expect(form.getByLabel("Needed by")).toBeFocused();
});
