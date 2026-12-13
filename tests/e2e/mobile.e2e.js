import { expect, test } from "@playwright/test";
import { main, signInAs } from "./helpers.js";

// Phone layout: no screen scrolls sideways at 360 px, the narrowest common width.
test.use({ viewport: { width: 360, height: 800 } });

const SCREENS = {
  EMPLOYEE: ["/", "/requests", "/requests/new", "/nope"],
  MANAGER: ["/", "/approvals", "/approvals?tab=decided"],
  FINANCE: ["/approvals?tab=to_order", "/reports"],
  ADMIN: ["/", "/audit"],
};

for (const [role, paths] of Object.entries(SCREENS)) {
  test(`${role.toLowerCase()} screens fit a 360 px phone`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone layout only");
    await signInAs(page, role, { lang: "fr" }); // French labels are the longest
    for (const path of paths) {
      await page.goto(path);
      await expect(page).toHaveTitle(/Bonacord/);
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll, `${path} scrolls sideways`).toBeLessThanOrEqual(client);
    }
  });
}

test("the not-found message uses the width of the phone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout only");
  await signInAs(page, "EMPLOYEE");
  await page.goto("/nope");
  const width = await main(page).locator("p").first().evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeGreaterThan(250);
});
