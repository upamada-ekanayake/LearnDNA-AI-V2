import { expect, type Page } from "@playwright/test";

/** Genuine study notes on gradient descent. Every sentence is one PDF line, so a quote is an exact substring of the text. */
export const PAGE_1 = [
  "A function takes an input and returns an output.",
  "The derivative of a function gives the slope of its graph at a point.",
  "The gradient of the loss points in the direction of steepest increase.",
  "The learning rate alpha is a small positive number that scales each step.",
  "Gradient descent updates a parameter by theta := theta - alpha * gradient, moving toward a minimum of the loss.",
];
export const PAGE_2 = [
  "Convergence means the parameter values stop changing noticeably as the number of iterations grows.",
  "Stochastic gradient descent estimates the gradient from a random mini-batch of the training examples.",
  "Gradient boosting is an unrelated ensemble method built from decision trees.",
  "A learning rate that is too large can overshoot the minimum and make the loss grow.",
  "A learning rate that is too small makes progress slow but steady.",
];
export const STUDY_TEXT = [...PAGE_1, ...PAGE_2].join(" ");

export const TARGET = "Gradient descent parameter update";
export const TARGET_OPTION = `${TARGET} (diagnosis available)`;
export const TARGET_QUOTE = "theta := theta - alpha * gradient";
export const CONVERGENCE_QUOTE = "Convergence means the parameter values stop changing noticeably as the number of iterations grows.";

/** A text that the fake provider answers with a scripted outage. */
export const OUTAGE_TEXT =
  "Outage drill notes. This paragraph is long enough to be accepted by the form, and it only exists so the " +
  "scripted fake provider fails the extraction call. It talks about nothing in particular for a few more words.";

/** Minimal hand-written PDF with a text layer (a port of backend/tests/services/pdf_factory.py build_pdf). */
export function buildPdf(pages: string[][], fontSize = 8): Buffer {
  const esc = (t: string) => Buffer.from(t, "latin1").toString("latin1").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const n = pages.length;
  const objs: Buffer[] = [];
  const b = (s: string) => Buffer.from(s, "latin1");
  objs.push(b("<</Type/Catalog/Pages 2 0 R>>"));
  const kids = pages.map((_, i) => `${4 + 2 * i} 0 R`).join(" ");
  objs.push(b(`<</Type/Pages/Kids[${kids}]/Count ${n}>>`));
  objs.push(b("<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"));
  pages.forEach((lines, i) => {
    const ops = lines.map((line, k) => `BT /F1 ${fontSize} Tf 40 ${760 - 16 * k} Td (${esc(line)}) Tj ET\n`).join("");
    objs.push(b(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${5 + 2 * i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`));
    objs.push(Buffer.concat([b(`<</Length ${Buffer.byteLength(ops, "latin1")}>>\nstream\n`), b(ops), b("endstream")]));
  });
  const parts: Buffer[] = [b("%PDF-1.4\n")];
  const offsets: number[] = [];
  let len = parts[0]!.length;
  objs.forEach((body, i) => {
    offsets.push(len);
    const chunk = Buffer.concat([b(`${i + 1} 0 obj\n`), body, b("\nendobj\n")]);
    parts.push(chunk);
    len += chunk.length;
  });
  const xref = len;
  let tail = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) tail += `${String(off).padStart(10, "0")} 00000 n \n`;
  tail += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  parts.push(b(tail));
  return Buffer.concat(parts);
}

export async function chooseModelMode(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("radio", { name: /Use AI model/ }).check();
}

/** Pastes the text with the AI model and waits for the concept step of the session page. */
export async function pasteAndOpen(page: Page, text = STUDY_TEXT): Promise<void> {
  await chooseModelMode(page);
  await page.getByLabel("Study material").fill(text);
  await page.getByRole("button", { name: "Use pasted text" }).click();
  await expect(page).toHaveURL(/\/session\//, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
  await page.getByRole("tab", { name: "List" }).click();
}

export async function uploadPdfAndOpen(page: Page): Promise<void> {
  await chooseModelMode(page);
  await page.locator("input[type=file]").setInputFiles({
    name: "gradient-descent-notes.pdf",
    mimeType: "application/pdf",
    buffer: buildPdf([PAGE_1, PAGE_2]),
  });
  await expect(page.getByText(/Selected: gradient-descent-notes\.pdf/)).toBeVisible();
  await page.getByRole("button", { name: "Use this PDF" }).click();
  await expect(page).toHaveURL(/\/session\//, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Concepts in your material" })).toBeVisible();
  await page.getByRole("tab", { name: "List" }).click();
}

/** Opens a concept from the list and returns the dialog. */
export async function openConcept(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name })).toBeVisible();
  await expect(dialog.getByRole("region", { name: "Quotes from your material" })).toBeVisible();
  return dialog;
}
