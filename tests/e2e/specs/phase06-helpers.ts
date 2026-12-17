import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { settleAnimations } from "./helpers";

export const API = "http://localhost:8765/api/v1";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** Runs axe with the WCAG 2.2 AA tags once animations have settled, and fails with the full violation list. */
export async function expectAxeClean(page: Page): Promise<void> {
  await settleAnimations(page);
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const report = violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(report, JSON.stringify(report, null, 2)).toEqual([]);
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, `page is ${scroll}px wide in a ${width}px viewport`).toBeLessThanOrEqual(width);
}

/** The session id from the current /session/<id> URL. */
export function sessionIdOf(page: Page): string {
  const m = /\/session\/([^/?#]+)/.exec(page.url());
  if (!m?.[1]) throw new Error(`Not on a session page: ${page.url()}`);
  return decodeURIComponent(m[1]);
}

/** The session token the app stored for this tab. It is read only to call the API as the same learner; it is never printed. */
export async function tokenOf(page: Page, sessionId: string): Promise<string | null> {
  return page.evaluate((id) => window.sessionStorage.getItem(`learndna:token:${id}`), sessionId);
}

export async function apiGet<T>(request: APIRequestContext, page: Page, path: string): Promise<T> {
  const id = sessionIdOf(page);
  const token = await tokenOf(page, id);
  expect(token, "the app keeps a session token in sessionStorage").toBeTruthy();
  const res = await request.get(`${API}/sessions/${id}${path}`, { headers: { "X-Session-Token": token as string } });
  expect(res.status(), `GET ${path}`).toBe(200);
  return (await res.json()) as T;
}

/** Every visible interactive element smaller than 44 x 44 CSS px (WCAG 2.5.5 target size, the project rule). */
export async function smallTapTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const els = document.querySelectorAll<HTMLElement>('a[href], button, select, textarea, input:not([type="hidden"]), summary, [role="tab"]');
    for (const el of els) {
      // A visually hidden input inside a styled label: the label is the target, so measure the label.
      const target = el.matches("input") && el.closest("label") && el.getBoundingClientRect().width <= 1 ? (el.closest("label") as HTMLElement) : el;
      const r = target.getBoundingClientRect();
      const style = getComputedStyle(target);
      if (r.width === 0 || r.height === 0 || style.visibility === "hidden") continue;
      if (target.closest(".react-flow__attribution")) continue;
      // Inline links inside running text are exempt in WCAG 2.5.8; only flag standalone controls.
      if (target.tagName === "A" && style.display === "inline") continue;
      // The skip link is visually hidden until focused; it is checked when focused by the keyboard tests.
      if (target.closest(".sr-only") || target.className.toString().includes("sr-only")) continue;
      // Radios and checkboxes whose label (wrapping or linked by for/id) is at least 44 px tall: clicking the label selects them.
      if (el.matches('input[type="radio"], input[type="checkbox"]')) {
        const labels = Array.from((el as HTMLInputElement).labels ?? []);
        if (labels.some((l) => { const lr = l.getBoundingClientRect(); return lr.height >= 43.5 && lr.width >= 43.5; })) continue;
      }
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) {
        const name = (target.getAttribute("aria-label") || target.textContent || target.tagName).trim().replace(/\s+/g, " ").slice(0, 50);
        out.push(`${target.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return out;
  });
}

/** Text elements whose content is cut off (overflowing with hidden overflow or ellipsis). */
export async function clippedText(page: Page, selector = "body *"): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.children.length > 0 || !(el.textContent ?? "").trim()) continue;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || s.visibility === "hidden" || el.closest(".sr-only") || el.className.toString().includes("sr-only")) continue;
      const clips = s.overflowX === "hidden" || s.overflow === "hidden" || s.textOverflow === "ellipsis";
      if (clips && el.scrollWidth > el.clientWidth + 1) out.push((el.textContent ?? "").trim().slice(0, 60));
    }
    return out;
  }, selector);
}
