import { expect, test } from "@playwright/test";
// P7-4: the landing page and the demo page must not claim certainty about causes.
for (const route of ["/", "/demo"]) {
  test(`${route}: no 'root cause(s)' or 'find each reason' certainty wording is rendered`, async ({ page }) => {
    await page.goto(route);
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/root[- ]causes?/i);
    expect(text).not.toMatch(/find each reason/i);
    expect(text).toMatch(/likely (learning )?gaps?|most supported cause/i);
  });
}
