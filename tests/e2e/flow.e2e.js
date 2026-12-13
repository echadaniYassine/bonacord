import { expect, test } from "@playwright/test";
import { main, signInAs } from "./helpers.js";

// One request from submission to manager approval, through the real UI. The e2e
// server connects as the least-privilege app role, so this also proves that role
// can do every write a submission and a decision need (request, items, number,
// approval steps, budget, purchase order, notifications, audit log). Desktop only: it adds data.
test("a request goes from submission to purchase order", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop", "adds data, runs once");
  const title = `E2E flow ${Date.now().toString(36)}`;

  await signInAs(page, "EMPLOYEE");
  await page.goto("/requests/new");
  const form = main(page);
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Category").selectOption("SUPPLIES");
  await form.getByLabel("Justification").fill("Printer paper for the shared office, end-to-end test.");
  await form.getByLabel(/Item 1 · Description/).fill("Paper, A4, 5 reams");
  await form.getByLabel(/Qty/).first().fill("2");
  await form.getByLabel(/Unit price/).first().fill("45.50");
  await form.getByRole("button", { name: "Submit for approval" }).click();

  await page.waitForURL(/\/requests\/DA-\d{4}-\d{4}\?done=SUBMIT/);
  const number = page.url().match(/DA-\d{4}-\d{4}/)[0];
  await expect(main(page).getByRole("heading", { name: title })).toBeVisible();

  const manager = await (await browser.newContext()).newPage();
  await signInAs(manager, "MANAGER");
  await manager.goto(`/requests/${number}`);
  await main(manager).getByRole("button", { name: "Approve", exact: true }).click();
  await manager.waitForURL(/done=APPROVE/);
  await expect(main(manager).getByText("Manager approved").first()).toBeVisible();

  const finance = await (await browser.newContext()).newPage();
  await signInAs(finance, "FINANCE");
  await finance.goto(`/requests/${number}`);
  await main(finance).getByRole("button", { name: "Approve", exact: true }).click();
  await finance.waitForURL(/done=APPROVE/);
  await main(finance).getByRole("button", { name: "Issue purchase order" }).click();
  await finance.waitForURL(/done=ORDER/);
  await expect(main(finance).getByText(/BC-\d{4}-\d{4} · issued/)).toBeVisible();
});
