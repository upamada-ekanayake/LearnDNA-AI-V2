import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openSampleSession } from "./helpers";
import { clippedText } from "./phase06-helpers";

// Phase 07: does the sticky header or navigation overlap or clip content in the LIVE viewport?
// Screenshots are viewport-sized and taken after real scrolling, so a full-page capture artefact cannot explain them.
const OUT = path.resolve(__dirname, "..", "..", "..", "docs", "screenshots", "phase07", "layout");
mkdirSync(OUT, { recursive: true });

const VIEWS = [
  { tag: "320", width: 320, height: 640, scale: 1 },
  { tag: "390", width: 390, height: 844, scale: 1 },
  { tag: "768", width: 768, height: 1024, scale: 1 },
  // 200 percent browser zoom on a 1280 x 900 window: 640 x 450 CSS px at twice the pixel density.
  { tag: "zoom200", width: 640, height: 450, scale: 2 },
  // 200 percent zoom on a 780 px wide window, the narrowest realistic phone-sized case: 390 x 420 CSS px.
  { tag: "zoom200-390", width: 390, height: 420, scale: 2 },
] as const;

const PAGES = [
  { name: "home", open: async (p: Page) => void (await p.goto("/")) },
  { name: "demo", open: async (p: Page) => void (await p.goto("/demo")) },
  { name: "lab", open: async (p: Page) => void (await p.goto("/lab")) },
  { name: "probability-lab", open: async (p: Page) => void (await p.goto("/probability-lab")) },
  { name: "session-about-you", open: async (p: Page) => openSampleSession(p) },
] as const;

interface Obscured {
  at: string;
  focus: string;
  top: number;
  headerBottom: number;
}

async function headerInfo(page: Page) {
  return page.evaluate(() => {
    const h = document.querySelector("header");
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return { position: getComputedStyle(h).position, top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), viewport: window.innerHeight };
  });
}

for (const view of VIEWS) {
  test.describe(`live viewport at ${view.tag}`, () => {
    test.use({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: view.scale });
    for (const pg of PAGES) {
      test(`${pg.name}: sticky header stays put, never hides focus, never clips text, no sideways scroll`, async ({ page }) => {
        test.setTimeout(90_000);
        await pg.open(page);
        await page.waitForTimeout(400);
        const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
        const info = await headerInfo(page);
        expect(info, "the page has a header").not.toBeNull();
        const positions = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * Math.max(0, scrollHeight - view.height)));
        const headerRows: Array<{ y: number; top: number; bottom: number }> = [];
        for (const [i, y] of positions.entries()) {
          await page.evaluate((to) => window.scrollTo(0, to), y);
          await page.waitForTimeout(150);
          const h = await headerInfo(page);
          headerRows.push({ y, top: h?.top ?? -1, bottom: h?.bottom ?? -1 });
          await page.screenshot({ path: path.join(OUT, `${pg.name}-${view.tag}-scroll${i}.png`) }); // viewport only, not fullPage
        }
        // 1. The header is sticky: it stays at the top of the live viewport at every scroll position.
        if (info?.position === "sticky" || info?.position === "fixed") {
          for (const row of headerRows) expect(row.top, `header top at scrollY=${row.y}`).toBe(0);
        }
        // 2. Keyboard focus is never hidden behind the header, and stays inside the viewport.
        const obscured: Obscured[] = [];
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.keyboard.press("Tab");
        for (let i = 0; i < 45; i += 1) {
          const probe = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            const hdr = document.querySelector("header");
            if (!el || el === document.body || !hdr) return null;
            if (hdr.contains(el) || el.matches("a[href='#main-content'], a.sr-only, a[class*=sr-only]")) return { label: "header", top: 0, bottom: 0, headerBottom: 0, covered: false, skip: true };
            const r = el.getBoundingClientRect();
            const hb = hdr.getBoundingClientRect().bottom;
            const pos = getComputedStyle(hdr).position;
            const sticky = pos === "sticky" || pos === "fixed";
            // Focus Not Obscured: the topmost thing at the centre of the visible part of the focused control must be that control.
            const visTop = Math.max(r.top, sticky ? hb : 0);
            const visBottom = Math.min(r.bottom, window.innerHeight);
            const label = `${el.tagName.toLowerCase()}:${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}`;
            if (r.width === 0 && r.height === 0) return { label, top: Math.round(r.top), bottom: Math.round(r.bottom), headerBottom: Math.round(hb), covered: false, skip: true };
            const emptyView = visBottom - visTop < 1;
            let covered = emptyView;
            if (!emptyView) {
              const top = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1), (visTop + visBottom) / 2);
              covered = !(top && (top === el || el.contains(top) || top.contains(el)));
            }
            return { label, top: Math.round(r.top), bottom: Math.round(r.bottom), headerBottom: Math.round(hb), covered, skip: false };
          });
          if (probe && !probe.skip && probe.covered) obscured.push({ at: probe.label, focus: `${probe.top}-${probe.bottom}`, top: probe.top, headerBottom: probe.headerBottom });
          await page.keyboard.press("Tab");
        }
        // 3. No text is cut off and the page does not scroll sideways.
        const clipped = await clippedText(page);
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        writeFileSync(path.join(OUT, `metrics-${pg.name}-${view.tag}.json`), JSON.stringify({ view: view.tag, page: pg.name, scrollHeight, viewportHeight: view.height, header: info, headerRows, obscuredFocus: obscured, clipped, sideways }, null, 2));
        expect(sideways, "horizontal overflow in px").toBeLessThanOrEqual(0);
        expect(clipped, "clipped text").toEqual([]);
        expect(obscured, "focused controls hidden behind the sticky header or off screen").toEqual([]);
      });
    }
  });
}

test.describe("page heights on a phone (390 x 844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const heights: Record<string, number> = {};
  for (const pg of PAGES) {
    test(`${pg.name}: records the full page height`, async ({ page }) => {
      await pg.open(page);
      await page.waitForTimeout(500);
      heights[pg.name] = await page.evaluate(() => document.documentElement.scrollHeight);
      writeFileSync(path.join(OUT, `page-heights-390-${pg.name}.json`), JSON.stringify({ page: pg.name, scrollHeight: heights[pg.name], screens: +(heights[pg.name] / 844).toFixed(2) }));
      expect(heights[pg.name]).toBeGreaterThan(0);
    });
  }
});

test("the mobile menu opened at 200 percent zoom fits the live viewport and can be closed again", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 450 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  const header = await headerInfo(page);
  expect(box && header && box.y >= header.top).toBeTruthy();
  await page.screenshot({ path: path.join(OUT, "menu-open-zoom200.png") });
  await menu.click();
  await expect(nav).toBeHidden();
  await ctx.close();
});
