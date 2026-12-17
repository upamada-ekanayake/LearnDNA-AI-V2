import { expect, test } from "@playwright/test";
import { expectAxeClean } from "../specs/phase06-helpers";
import { OUTAGE_TEXT, chooseModelMode } from "./material";

const API = "http://localhost:8765/api/v1";

test("Phase 06: a provider outage shows one friendly, announced message, cleans up the session and leaves the PDF path usable", async ({ page, request }) => {
  const deleted: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "DELETE" && r.url().startsWith(`${API}/sessions/`)) deleted.push(r.url());
  });
  let created: { id: string; token: string } | null = null;
  page.on("response", async (r) => {
    if (r.request().method() === "POST" && r.url() === `${API}/sessions` && r.status() === 201) {
      const b = (await r.json()) as { session_id: string; token: string };
      created = { id: b.session_id, token: b.token };
    }
  });
  await chooseModelMode(page);
  await expect(page.getByRole("radio", { name: /Use AI model/ })).toBeChecked();
  await page.getByLabel("Study material").fill(OUTAGE_TEXT);
  await page.getByRole("button", { name: "Use pasted text" }).click();
  const message = page.getByText("The AI model could not be reached right now. You can use the built-in sample instead, or try again later.");
  await expect(message).toBeVisible({ timeout: 30_000 });
  // The message sits inside a polite live region, so screen readers hear it without moving focus.
  expect(await message.evaluate((el) => Boolean(el.closest('[aria-live="polite"], [role="alert"], [role="status"]')))).toBe(true);
  await expect(message).toHaveCount(1);
  // No raw error codes, provider names or stack traces reach the learner.
  const main = await page.getByRole("main").innerText();
  expect(main).not.toMatch(/model_unavailable|ModelUnavailable|Traceback|fake provider|scripted outage|127\.0\.0\.1|HTTP \d{3}/);
  await expect(page).toHaveURL(/\/$/);
  // The failed session is deleted, so its token no longer opens anything.
  expect(created, "a session was created for the attempt").not.toBeNull();
  const c = created as unknown as { id: string; token: string };
  await expect.poll(() => deleted.some((u) => u.endsWith(`/sessions/${c.id}`))).toBe(true);
  const gone = await request.get(`${API}/sessions/${c.id}`, { headers: { "X-Session-Token": c.token } });
  expect([401, 404]).toContain(gone.status());
  // The controls are usable again and the page passes axe with the message on screen.
  await expect(page.getByRole("button", { name: "Use pasted text" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Use this PDF" })).toBeEnabled();
  await expectAxeClean(page);
});
