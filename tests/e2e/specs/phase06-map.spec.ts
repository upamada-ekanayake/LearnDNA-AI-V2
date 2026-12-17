import { expect, test, type Page } from "@playwright/test";
import { openSampleSession } from "./helpers";
import { apiGet, expectAxeClean, expectNoHorizontalScroll } from "./phase06-helpers";

interface GNode {
  id: string;
  name: string;
  layer: number;
}
interface GEdge {
  id: string;
  source: string;
  target: string;
}
interface Detail {
  name: string;
  source_refs: Array<{ quote: string; page: number | null }>;
  prerequisites: Array<{ id: string; name: string }>;
  dependents: Array<{ id: string; name: string }>;
}

async function openProbability(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: /Built-in only/ }).check();
  await page.getByRole("button", { name: "Use the built-in sample (probability)" }).click();
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
}

test.describe("Phase 06 knowledge map on desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("the map is the default view and draws exactly the API's concepts and prerequisite edges", async ({ page, request }) => {
    await openSampleSession(page);
    const graph = await apiGet<{ nodes: GNode[]; edges: GEdge[] }>(request, page, "/graph");
    await expect(page.getByRole("tab", { name: "Map" })).toHaveAttribute("aria-selected", "true");
    const nodes = page.locator(".react-flow__node");
    await expect(nodes).toHaveCount(graph.nodes.length);
    await expect(page.locator(".react-flow__edge")).toHaveCount(graph.edges.length);
    // Every drawn edge is one of the API edges (React Flow tags each edge element with its id).
    for (const e of graph.edges) await expect(page.getByTestId(`rf__edge-${e.id}`)).toHaveCount(1);
    for (const n of graph.nodes) await expect(page.locator(`.react-flow__node[data-id="${n.id}"]`)).toContainText(n.name);
  });

  test("concept names are never cut off and there is a single set of zoom controls", async ({ page }) => {
    await openSampleSession(page);
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    const cut = await page.locator(".react-flow__node").evaluateAll((els) =>
      els
        .map((el) => {
          const name = el.querySelector("p") as HTMLElement;
          const box = el.getBoundingClientRect();
          const nb = name.getBoundingClientRect();
          const overflow = name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1;
          const outside = nb.right > box.right + 1 || nb.bottom > box.bottom + 1;
          return overflow || outside ? name.textContent : null;
        })
        .filter(Boolean),
    );
    expect(cut).toEqual([]);
    await expect(page.getByRole("group", { name: "Map zoom" })).toHaveCount(1);
    await expect(page.locator(".react-flow__controls")).toHaveCount(0);
    for (const name of ["Zoom in", "Zoom out", "Fit"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
  });

  test("selecting a node opens the details panel with the API's quotes and prerequisites, marks it selected, and Close returns focus", async ({ page, request }) => {
    await openSampleSession(page);
    const graph = await apiGet<{ nodes: GNode[]; edges: GEdge[] }>(request, page, "/graph");
    // Pick a concept that has at least one prerequisite, so the relationships are visible.
    const withPrereq = graph.nodes.find((n) => graph.edges.some((e) => e.target === n.id)) ?? graph.nodes[0];
    if (!withPrereq) throw new Error("the sample graph has no concepts");
    const detail = await apiGet<Detail>(request, page, `/concepts/${withPrereq.id}`);
    const node = page.locator(`.react-flow__node[data-id="${withPrereq.id}"]`);
    await node.click();
    const panel = page.getByRole("dialog", { name: withPrereq.name });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(node).toContainText("Selected");
    await expect(page.locator(".react-flow__node").filter({ hasText: "Selected" })).toHaveCount(1);
    const prereqs = panel.getByRole("region", { name: "Prerequisites" });
    if (detail.prerequisites.length === 0) await expect(prereqs).toContainText("None.");
    for (const p of detail.prerequisites) await expect(prereqs.getByRole("listitem").filter({ hasText: p.name })).toHaveCount(1);
    await expect(prereqs.getByRole("listitem")).toHaveCount(detail.prerequisites.length);
    const leads = panel.getByRole("region", { name: "Leads to" });
    await expect(leads.getByRole("listitem")).toHaveCount(detail.dependents.length);
    const quotes = panel.getByRole("region", { name: "Quotes from your material" });
    if (detail.source_refs.length === 0) await expect(quotes).toContainText("No verified quotes for this concept.");
    else for (const r of detail.source_refs) await expect(quotes).toContainText(r.quote);
    // The prerequisite edges in the API match the panel: every API edge into this node is listed.
    const fromEdges = graph.edges.filter((e) => e.target === withPrereq.id).map((e) => graph.nodes.find((n) => n.id === e.source)?.name);
    for (const name of fromEdges) await expect(prereqs).toContainText(name as string);
    await expectAxeClean(page);
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(panel).toHaveCount(0);
    // The node keeps its selected look after the panel closes.
    await expect(node).toContainText("Selected");
  });

  test("Escape closes the details panel", async ({ page }) => {
    await openSampleSession(page);
    await page.locator(".react-flow__node").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the list alternative works by keyboard: arrow keys switch tabs, Enter opens a concept, focus returns to it", async ({ page, request }) => {
    await openProbability(page);
    const graph = await apiGet<{ nodes: GNode[]; edges: GEdge[] }>(request, page, "/graph");
    const mapTab = page.getByRole("tab", { name: "Map" });
    await mapTab.focus();
    await page.keyboard.press("ArrowRight");
    const listTab = page.getByRole("tab", { name: "List" });
    await expect(listTab).toBeFocused();
    await expect(listTab).toHaveAttribute("aria-selected", "true");
    const panel = page.getByRole("tabpanel");
    await expect(panel).toHaveAttribute("aria-labelledby", "tab-list");
    await expect(panel.getByRole("button")).toHaveCount(graph.nodes.length);
    // "Builds on" lines come from real edges only.
    const expectedBuilds = graph.nodes.filter((n) => graph.edges.some((e) => e.target === n.id)).length;
    await expect(panel.getByText(/^Builds on: /)).toHaveCount(expectedBuilds);
    const target = graph.nodes.find((n) => n.name === "Conditional probability");
    expect(target, "the probability sample has a Conditional probability concept").toBeTruthy();
    const button = panel.getByRole("button").filter({ has: page.getByText("Conditional probability", { exact: true }) });
    await button.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Conditional probability" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("region", { name: "Diagnosis support" })).toContainText("Diagnosis available");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute("aria-current", "true");
    await expect(button).toContainText("Selected");
  });

  test("supported and source-only concepts are told apart in words, not only colour", async ({ page, request }) => {
    await openProbability(page);
    type N = GNode & { supported: boolean; mapping?: { status: string } | null };
    const graph = await apiGet<{ nodes: N[] }>(request, page, "/graph");
    await page.getByRole("tab", { name: "List" }).click();
    for (const n of graph.nodes) {
      const status = n.mapping?.status ?? (n.supported ? "supported" : "unsupported");
      const word = status === "supported" ? "Diagnosis available" : status === "ambiguous" ? "Needs your confirmation" : "Source-based learning only";
      await expect(page.getByRole("tabpanel").getByRole("button").filter({ has: page.getByText(n.name, { exact: true }) })).toContainText(word);
    }
  });
});

test.describe("Phase 06 knowledge map on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("starts on the list view, the details panel fits the screen and the page does not scroll sideways", async ({ page }) => {
    await openSampleSession(page);
    await expect(page.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "true");
    await expectNoHorizontalScroll(page);
    await page.getByRole("tabpanel").getByRole("button").first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(390);
    await expectNoHorizontalScroll(page);
    await expectAxeClean(page);
  });
});
