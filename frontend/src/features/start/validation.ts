export const MIN_TEXT = 200;
export const MAX_TEXT = 40_000;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export const DATA_NOTICE =
  "When you use the AI model, the material text you provide is sent to the configured model provider. " +
  "Text that has already been sent cannot be recalled by deleting the session. " +
  "On the free tier the provider may keep and review text you send. Do not enter personal or confidential material.";

export function validatePaste(text: string): string | null {
  const n = text.trim().length;
  if (n < MIN_TEXT) return `Text is too short. Enter at least ${MIN_TEXT} characters (now ${n}).`;
  if (n > MAX_TEXT) return `Text is too long. Enter at most ${MAX_TEXT.toLocaleString("en-US")} characters (now ${n.toLocaleString("en-US")}).`;
  return null;
}

export function validatePdf(file: File | null): string | null {
  if (!file) return "Choose a PDF file.";
  if (file.type !== "application/pdf") return "The file must be a PDF.";
  if (file.size > MAX_PDF_BYTES) return "The PDF is larger than 10 MB.";
  return null;
}
