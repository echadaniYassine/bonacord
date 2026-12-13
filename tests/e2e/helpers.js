import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

// Signs in with a one-click demo account (the login page shows them in demo mode).
export async function signInAs(page, role, { lang = "en" } = {}) {
  await page.context().addCookies([{ name: "bonacord_lang", value: lang, url: "http://localhost:3100" }]);
  await page.goto("/login");
  await page.locator(`form:has(input[name=role][value=${role}]) button`).click();
  await page.waitForURL("/");
}

// The visible <main> (the layout streams in, and phones hide desktop parts).
export const main = (page) => page.locator("main").filter({ visible: true });

// WCAG 2.2 A and AA rules from axe-core. Every violation fails the test, with
// the rule, the help text and the elements concerned in the message.
export async function expectNoA11yViolations(page, { include } = {}) {
  // Next.js streams the <title> of dynamic pages: wait until it has arrived.
  await expect(page).toHaveTitle(/Bonacord/);
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  const report = violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join("\n  ")}`,
  );
  expect(report, report.join("\n\n")).toEqual([]);
}
