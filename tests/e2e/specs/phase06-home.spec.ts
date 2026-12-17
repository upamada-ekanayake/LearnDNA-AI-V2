import { expect, test } from "@playwright/test";
import { API, apiGet, sessionIdOf } from "./phase06-helpers";

test.describe("Phase 06 home page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("has one h1, the primary 'Start learning' action and it moves to the start section", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const start = page.getByRole("link", { name: "Start learning" });
    await expect(start).toBeVisible();
    await start.click();
    await expect(page).toHaveURL(/#start$/);
    const section = page.getByRole("region", { name: "Start your learning journey" });
    await expect(section).toBeInViewport();
    // The mode choice lives in that section and defaults to built-in only.
    await expect(section.getByRole("radio", { name: /Built-in only/ })).toBeChecked();
    await expect(section.getByRole("radio", { name: /Use AI model/ })).not.toBeChecked();
  });

  test("the two-student demo is linked from the hero and from the main navigation", async ({ page }) => {
    const hero = page.getByRole("main").getByRole("link", { name: "Experience the two-student demo" });
    await expect(hero).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Two-student demo" })).toHaveAttribute("href", "/demo");
    await hero.click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(page.getByRole("heading", { level: 1, name: "Two-student demo" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Two-student demo" })).toHaveAttribute("aria-current", "page");
  });

  test("the workflow explanation lists the five stages in order", async ({ page }) => {
    const steps = page.getByRole("list", { name: "How it works" }).getByRole("listitem");
    await expect(steps).toHaveCount(5);
    const titles = await steps.evaluateAll((els) => els.map((e) => e.querySelector("span > span")?.textContent ?? ""));
    expect(titles).toEqual(["Upload or map", "Diagnose", "Targeted lesson", "Independent check", "Learning DNA"]);
  });

  test("pasted text that is too short shows a linked error and creates no session", async ({ page }) => {
    let created = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url() === `${API}/sessions`) created += 1;
    });
    const box = page.getByLabel("Study material", { exact: true });
    await box.fill("Too short to read.");
    await expect(page.getByText("18 so far.")).toBeVisible();
    await page.getByRole("button", { name: "Use pasted text" }).click();
    const error = page.getByText("Text is too short. Enter at least 200 characters (now 18).");
    await expect(error).toBeVisible();
    await expect(box).toHaveAttribute("aria-invalid", "true");
    const describedBy = (await box.getAttribute("aria-describedby")) ?? "";
    const errorId = await error.getAttribute("id");
    expect(errorId).toBeTruthy();
    expect(describedBy.split(" ")).toContain(errorId);
    expect(created).toBe(0);
    await expect(page).toHaveURL(/\/$/);
    // Typing again clears the error.
    await box.fill("Too short to read, but edited.");
    await expect(error).toHaveCount(0);
  });

  test("the PDF picker rejects a non-PDF with a linked error and shows a chosen PDF by name and size", async ({ page }) => {
    let created = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url() === `${API}/sessions`) created += 1;
    });
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("plain text") });
    const error = page.getByText("The file must be a PDF.");
    await expect(error).toBeVisible();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    expect(((await input.getAttribute("aria-describedby")) ?? "").split(" ")).toContain(await error.getAttribute("id"));
    await page.getByRole("button", { name: "Use this PDF" }).click();
    expect(created).toBe(0);
    await input.setInputFiles({ name: "lecture.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
    await expect(error).toHaveCount(0);
    await expect(page.getByText(/^Selected: lecture\.pdf \(1 KB\)$/)).toBeVisible();
    // The visible "Choose a PDF file" label is tied to the hidden input, so it is reachable by its label.
    await expect(page.getByLabel("Choose a PDF file")).toHaveCount(1);
  });

  for (const sample of [
    { button: "Use the built-in sample (gradient descent)", concept: null },
    { button: "Use the built-in sample (probability)", concept: "Conditional probability" as string | null },
  ]) {
    test(`'${sample.button}' opens a real session with a concept map in built-in mode`, async ({ page, request }) => {
      await page.getByRole("button", { name: sample.button }).click();
      await expect(page).toHaveURL(/\/session\//);
      await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
      await expect(page.getByTestId("mode-chip")).toHaveText("Built-in only mode. No text leaves this app.");
      // The concepts on screen are the ones the server returned for this session.
      type N = { name: string; supported: boolean; mapping?: { status: string; confirmed?: boolean } | null };
      const graph = await apiGet<{ nodes: N[] }>(request, page, "/graph");
      expect(graph.nodes.length).toBeGreaterThan(1);
      if (sample.concept) expect(graph.nodes.map((n) => n.name)).toContain(sample.concept);
      const supported = graph.nodes.filter((n) => (n.mapping?.status ? n.mapping.status === "supported" || (n.mapping.status === "ambiguous" && n.mapping.confirmed) : n.supported)).length;
      expect(supported).toBeGreaterThanOrEqual(1);
      // The summary badge counts exactly the supported concepts from the API.
      await expect(page.getByRole("group", { name: "Concepts by diagnosis support" })).toContainText(`${supported} Diagnosis available`);
      expect(sessionIdOf(page)).toMatch(/^[\w-]+$/);
      await page.getByRole("tab", { name: "List" }).click();
      await expect(page.getByRole("tabpanel").getByRole("button")).toHaveCount(graph.nodes.length);
      for (const n of graph.nodes) {
        await expect(page.getByRole("tabpanel").getByRole("button").getByText(n.name, { exact: true })).toBeVisible();
      }
    });
  }
});
