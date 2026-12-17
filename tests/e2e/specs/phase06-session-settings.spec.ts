import { expect, test, type Page } from "@playwright/test";
import { openSampleSession } from "./helpers";
import { API, expectAxeClean, sessionIdOf, tokenOf } from "./phase06-helpers";

async function openSettings(page: Page) {
  const opener = page.getByRole("button", { name: "Session settings" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Session settings" });
  await expect(dialog).toBeVisible();
  return { opener, dialog };
}

test.describe("Phase 06 session settings dialog", () => {
  test.beforeEach(async ({ page }) => {
    await openSampleSession(page);
  });

  test("the old per-page Delete Session panel is gone; one compact settings button remains", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Session settings" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: /delete/i })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /delete/i })).toHaveCount(0);
  });

  test("opens as a labelled modal with focus on Close, explains what deletion removes, and passes axe", async ({ page }) => {
    const { dialog } = await openSettings(page);
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(dialog).toContainText("Removes your material, answers and progress from the server.");
    await expect(dialog).toContainText("Text already sent to a model provider cannot be recalled.");
    await expectAxeClean(page);
  });

  test("Escape closes the dialog and returns focus to the settings button", async ({ page }) => {
    const { opener, dialog } = await openSettings(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("Close closes the dialog and returns focus to the settings button", async ({ page }) => {
    const { opener, dialog } = await openSettings(page);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("Tab and Shift+Tab stay inside the dialog", async ({ page }) => {
    const { dialog } = await openSettings(page);
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press("Shift+Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
  });

  test("Cancel in the confirmation keeps the session, and focus goes back to Delete session", async ({ page, request }) => {
    const id = sessionIdOf(page);
    const token = await tokenOf(page, id);
    const { dialog } = await openSettings(page);
    await dialog.getByRole("button", { name: "Delete session" }).click();
    const confirm = dialog.getByRole("group", { name: "Confirm deletion" });
    await expect(confirm).toContainText("Delete this session and everything in it?");
    await expect(confirm.getByRole("button", { name: "Yes, delete" })).toBeFocused();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Delete session" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(new RegExp(`/session/${id}$`));
    const res = await request.get(`${API}/sessions/${id}`, { headers: { "X-Session-Token": token as string } });
    expect(res.status()).toBe(200);
  });

  test("Escape during the confirmation cancels it and the session still exists", async ({ page, request }) => {
    const id = sessionIdOf(page);
    const token = await tokenOf(page, id);
    const { opener, dialog } = await openSettings(page);
    await dialog.getByRole("button", { name: "Delete session" }).click();
    await expect(dialog.getByRole("button", { name: "Yes, delete" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect((await request.get(`${API}/sessions/${id}`, { headers: { "X-Session-Token": token as string } })).status()).toBe(200);
    // Reopening starts at the first step again, not at the confirmation.
    await opener.click();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Delete session" })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Yes, delete" })).toHaveCount(0);
  });

  test("Yes, delete removes the session on the server, clears the tab token and returns home", async ({ page, request }) => {
    const id = sessionIdOf(page);
    const token = await tokenOf(page, id);
    expect(token).toBeTruthy();
    const deleted = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url() === `${API}/sessions/${id}`);
    const { dialog } = await openSettings(page);
    await dialog.getByRole("button", { name: "Delete session" }).click();
    await dialog.getByRole("button", { name: "Yes, delete" }).click();
    expect((await deleted).status()).toBeLessThan(300);
    await expect(page).toHaveURL(/\/$/);
    expect(await tokenOf(page, id)).toBeNull();
    // The old token no longer opens the session or any of its data.
    for (const path of ["", "/graph", "/profile"]) {
      const res = await request.get(`${API}/sessions/${id}${path}`, { headers: { "X-Session-Token": token as string } });
      expect([401, 404]).toContain(res.status());
    }
    // Going back to the session URL shows the friendly "not available" page.
    await page.goto(`/session/${id}`);
    await expect(page.getByRole("heading", { name: "Session not available" })).toBeVisible();
  });
});
