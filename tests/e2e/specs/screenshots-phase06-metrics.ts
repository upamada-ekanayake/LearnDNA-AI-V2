import type { Page } from "@playwright/test";
import { settleAnimations } from "./helpers";
import { smallTapTargets } from "./phase06-helpers";

export { clippedText } from "./phase06-helpers";

/** Waits for animations, then records page width against the viewport and every control under 44 x 44 px. */
export async function settleAndMeasure(page: Page): Promise<{ scrollWidth: number; viewport: number; smallTargets: string[] }> {
  await settleAnimations(page);
  const { scrollWidth, viewport } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  return { scrollWidth, viewport, smallTargets: await smallTapTargets(page) };
}
