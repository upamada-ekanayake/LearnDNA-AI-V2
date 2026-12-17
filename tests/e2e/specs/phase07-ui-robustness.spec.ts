import { expect, test, type Page } from "@playwright/test";
import { answerProbes, chooseConfidence, fillAndSubmit, openSampleSession } from "./helpers";
import { startGradientDiagnostic } from "./flows";

// Phase 07: browser-level checks of hostile input, backend outages and privacy behaviour (rules-only backend).
const PAYLOAD = `<script>window.__xss=1</script><img src=x onerror="window.__xss=2"><svg onload="window.__xss=3"> {{7*7}} \${7*7}`;
const FRIENDLY_BAD = /TypeError|Failed to fetch|NetworkError|undefined|\[object|Traceback|stack|ECONNREFUSED|500|Internal Server Error/i;

/** The app's own alerts; Next.js keeps an empty role=alert route announcer on every page. */
const appAlert = (page: Page) => page.locator("[role=alert]:not(#__next-route-announcer__)").filter({ hasText: /\S/ }).first();

async function watchForScriptExecution(page: Page): Promise<string[]> {
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });
  return dialogs;
}

test("HTML and script text in an answer and its reasoning is shown as plain text and never runs", async ({ page }) => {
  test.setTimeout(120_000);
  const dialogs = await watchForScriptExecution(page);
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  await fillAndSubmit(diagnostic, { answer: 5.4, derivative: -4, operation: "Subtract", reasoning: `${PAYLOAD} The derivative is -4, so x_new = 5 - 0.1 * -4.` });
  await answerProbes(page);
  const conclusion = page.getByRole("region", { name: "What your answers suggest" });
  await expect(conclusion.first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialogs).toEqual([]);
  // No element was created from the payload.
  expect(await page.locator("main img[src='x'], main svg[onload], main script:not([src])").count()).toBe(0);
});

test("a lost connection shows one friendly message, keeps the learner's typed answer, and works after the connection returns", async ({ page }) => {
  test.setTimeout(120_000);
  await openSampleSession(page);
  const diagnostic = await startGradientDiagnostic(page);
  const typed = "My careful reasoning that must survive the outage.";
  await diagnostic.getByLabel("Your answer", { exact: true }).fill("5.4");
  await diagnostic.getByLabel(/^Explain your thinking/).fill(typed);
  await chooseConfidence(diagnostic, "3 Somewhat sure");
  // The connection to the API drops (the browser cannot reach port 8765).
  await page.route("**://localhost:8765/**", (route) => route.abort("connectionrefused"));
  await diagnostic.getByRole("button", { name: "Submit answer" }).click();
  const alert = appAlert(page);
  await expect(alert).toBeVisible({ timeout: 15_000 });
  const message = (await alert.innerText()).trim();
  expect(message.length).toBeGreaterThan(10);
  expect(message).not.toMatch(FRIENDLY_BAD);
  await expect(page.getByLabel(/^Explain your thinking/)).toHaveValue(typed);
  // The connection returns: the same form can be submitted again without retyping.
  await page.unroute("**://localhost:8765/**");
  await page.getByRole("form", { name: "Diagnostic" }).getByLabel("Your answer", { exact: true }).fill("5.4");
  const form = page.getByRole("form", { name: "Diagnostic" });
  await form.getByLabel(/^Derivative/i).fill("-4").catch(() => undefined);
  await form.getByRole("button", { name: "Submit answer" }).click();
  await expect(page.locator("[role=alert]").filter({ hasText: message })).toHaveCount(0, { timeout: 15_000 });
  console.log(`P7 outage message (submit): ${message}`);
});

test("an outage while the learner is on the start page and while opening a session is announced in plain words and recoverable", async ({ page }) => {
  await page.route("**://localhost:8765/**", (route) => route.abort("connectionrefused"));
  await page.goto("/");
  await page.getByRole("button", { name: "Use the built-in sample (gradient descent)" }).click();
  // Phase 8A: the start page now explains the outage as a waking-up server (role=status) and polls /health.
  const notice = page.locator("[role=status], [role=alert]:not(#__next-route-announcer__)").filter({ hasText: /waking up|could not reach/i }).first();
  await expect(notice).toBeVisible({ timeout: 15_000 });
  console.log(`P7 outage message (start page): ${await notice.innerText()}`);
  expect(await notice.innerText()).not.toMatch(FRIENDLY_BAD);
  await page.unroute("**://localhost:8765/**");
  // The page recovers by itself when /health answers; the button is usable again without a reload.
  const sample = page.getByRole("button", { name: "Use the built-in sample (gradient descent)" });
  await expect(sample).toBeEnabled({ timeout: 30_000 });
  await sample.click();
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible({ timeout: 20_000 });
});

test("a deleted or expired session shows a friendly message and a way back to the start", async ({ page, request }) => {
  await openSampleSession(page);
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop() as string;
  const token = await page.evaluate((sid) => sessionStorage.getItem(`learndna:token:${sid}`), id);
  expect(token).toBeTruthy();
  const del = await request.delete(`http://localhost:8765/api/v1/sessions/${id}`, { headers: { "X-Session-Token": token as string } });
  expect(del.status()).toBe(204);
  await page.reload();
  await expect(page.getByText("Session not available")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/not found in this browser tab, or it has expired/)).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(FRIENDLY_BAD);
  await page.getByRole("link", { name: "Back to the start" }).click();
  await expect(page).toHaveURL(/localhost:3000\/?$/);
});
test.describe("privacy behaviour", () => {
  test("the page only talks to this app and its API, sets no cookies, and keeps the token in the tab (sessionStorage) only", async ({ page, context }) => {
    const hosts = new Set<string>();
    page.on("request", (r) => hosts.add(new URL(r.url()).host));
    await openSampleSession(page);
    const diagnostic = await startGradientDiagnostic(page);
    await fillAndSubmit(diagnostic, { answer: 5.4, derivative: -4, operation: "Subtract", reasoning: "PRIVATEANSWERMARKER derivative is -4 so x_new = 5.4" });
    await answerProbes(page);
    expect([...hosts].filter((h) => !["localhost:3000", "localhost:8765"].includes(h)), "no third-party hosts are contacted").toEqual([]);
    expect(await context.cookies()).toEqual([]);
    const local = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(local).not.toContain("PRIVATEANSWERMARKER");
    expect(local).not.toMatch(/token/i);
    const session = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
    expect(session).not.toContain("PRIVATEANSWERMARKER");
    expect(page.url()).not.toContain("PRIVATEANSWERMARKER");
  });

  test("the start page and the settings dialog state what is sent where and what deletion does", async ({ page }) => {
    await page.goto("/");
    const body = page.locator("body");
    await expect(body).toContainText("Built-in only");
    await expect(body).toContainText("Works from built-in content and rules.");
    await expect(body).toContainText("the material text you provide is sent to the configured model provider");
    await expect(body).toContainText("cannot be recalled by deleting the session");
    await openSampleSession(page);
    await expect(page.getByText("Built-in only mode. No text leaves this app.")).toBeVisible();
    await page.getByRole("button", { name: "Session settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Session settings" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/delete/i);
    await expect(dialog).toContainText(/answers|progress|material/i);
  });
});
