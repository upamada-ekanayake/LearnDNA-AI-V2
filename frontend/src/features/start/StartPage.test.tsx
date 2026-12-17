import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/api/client";
import { getToken } from "@/lib/session-store";
import StartPage from "./StartPage";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/api/client", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/client")>();
  return {
    ...actual,
    createSession: vi.fn(),
    submitMaterial: vi.fn(),
    submitPdf: vi.fn(),
    pollJob: vi.fn(),
    deleteSession: vi.fn(),
  };
});

describe("start page", () => {
  beforeEach(() => {
    sessionStorage.clear();
    push.mockReset();
    vi.mocked(client.createSession).mockReset();
    vi.mocked(client.submitMaterial).mockReset();
    vi.mocked(client.pollJob).mockReset();
    vi.mocked(client.deleteSession).mockReset();
  });

  it("states that text already sent cannot be recalled", () => {
    render(<StartPage />);
    expect(screen.getByText(/cannot be recalled/i)).toBeInTheDocument();
  });

  it("defaults the mode toggle to Built-in only", () => {
    render(<StartPage />);
    expect(screen.getByRole("radio", { name: /Built-in only/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Use AI model/ })).not.toBeChecked();
  });

  it("shows a too-short message linked by aria-describedby", async () => {
    const user = userEvent.setup();
    render(<StartPage />);
    const box = screen.getByLabelText("Study material");
    await user.type(box, "short");
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    const msg = screen.getByText(/too short/i);
    expect(box.getAttribute("aria-describedby")).toContain(msg.id);
    expect(client.createSession).not.toHaveBeenCalled();
  });

  it("shows a too-long message", async () => {
    const user = userEvent.setup();
    render(<StartPage />);
    const box = screen.getByLabelText("Study material");
    await user.click(box);
    await user.paste("a".repeat(40_001));
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    const msg = screen.getByText(/too long/i);
    expect(box.getAttribute("aria-describedby")).toContain(msg.id);
  });

  it("rejects a non-PDF file", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<StartPage />);
    await user.upload(screen.getByLabelText(/PDF file/), new File(["x"], "a.txt", { type: "text/plain" }));
    await user.click(screen.getByRole("button", { name: "Use this PDF" }));
    expect(screen.getByText("The file must be a PDF.")).toBeInTheDocument();
  });

  it("sample button creates a session, submits the sample and navigates", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s1", token: "t1", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j1" });
    vi.mocked(client.pollJob).mockResolvedValue({ status: "done", fallback_used: false });
    render(<StartPage />);
    await user.click(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/session/s1"));
    expect(client.createSession).toHaveBeenCalledWith("rules_only");
    expect(client.submitMaterial).toHaveBeenCalledWith("s1", { sample: "gradient_descent" });
    expect(getToken("s1")).toBe("t1");
    expect(push.mock.calls[0]?.[0]).not.toContain("t1");
  });

  it("probability sample button submits the probability sample", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s1", token: "t1", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j1" });
    vi.mocked(client.pollJob).mockResolvedValue({ status: "done", fallback_used: false });
    render(<StartPage />);
    await user.click(screen.getByRole("button", { name: "Use the built-in sample (probability)" }));
    await waitFor(() => expect(client.submitMaterial).toHaveBeenCalledWith("s1", { sample: "probability" }));
  });
  it("says which topics get a diagnosis", () => {
    render(<StartPage />);
    expect(screen.getByText(/Diagnosis is available for gradient descent and conditional probability material/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Try the probability sample" })).toBeInTheDocument();
  });
  it("explains that the AI model could not be reached and keeps the sample available", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s3", token: "t3", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j3" });
    vi.mocked(client.pollJob).mockResolvedValue({ status: "failed", error_code: "model_unavailable", fallback_used: true });
    vi.mocked(client.deleteSession).mockResolvedValue(undefined);
    render(<StartPage />);
    await user.click(screen.getByRole("radio", { name: /Use AI model/ }));
    await user.type(screen.getByLabelText("Study material"), "word ".repeat(60));
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    expect(await screen.findByText(/AI model could not be reached/i)).toBeInTheDocument();
    expect(client.createSession).toHaveBeenCalledWith("model");
    expect(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/i })).toBeEnabled();
  });

  it("shows the backend's friendly message for extraction_too_few_concepts as plain text and keeps the sample", async () => {
    const user = userEvent.setup();
    const friendly =
      "We could not find enough distinct concepts in this text to build a reliable graph. Try a longer text, upload a PDF, or use the sample material. <b>x</b>";
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s4", token: "t4", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j4" });
    vi.mocked(client.pollJob).mockResolvedValue({
      status: "failed",
      error_code: "extraction_too_few_concepts",
      message: friendly,
      fallback_used: false,
    });
    vi.mocked(client.deleteSession).mockResolvedValue(undefined);
    render(<StartPage />);
    await user.type(screen.getByLabelText("Study material"), "word ".repeat(60));
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    const shown = await screen.findByText(/We could not find enough distinct concepts/);
    expect(shown.textContent).toContain("<b>x</b>");
    expect(shown.querySelector("b")).toBeNull();
    expect(screen.queryByText(/extraction_too_few_concepts/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/i })).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it("falls back to the generic message when a failed job has no message", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s5", token: "t5", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j5" });
    vi.mocked(client.pollJob).mockResolvedValue({ status: "failed", error_code: "extraction_too_few_concepts", fallback_used: false });
    vi.mocked(client.deleteSession).mockResolvedValue(undefined);
    render(<StartPage />);
    await user.type(screen.getByLabelText("Study material"), "word ".repeat(60));
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    expect(await screen.findByText(/The material could not be processed/)).toBeInTheDocument();
  });

  it("explains extraction_unavailable and offers the sample", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s2", token: "t2", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j2" });
    vi.mocked(client.pollJob).mockResolvedValue({ status: "failed", error_code: "extraction_unavailable", fallback_used: true });
    vi.mocked(client.deleteSession).mockResolvedValue(undefined);
    render(<StartPage />);
    await user.type(screen.getByLabelText("Study material"), "word ".repeat(60));
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    expect(await screen.findByText(/AI extraction is not enabled/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/i })).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the three entry cards with one action each", () => {
    render(<StartPage />);
    for (const name of ["Upload PDF", "Paste material", "Try a sample"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("heading", { name: "Start your learning journey" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this PDF" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use pasted text" })).toBeInTheDocument();
  });
  it("shows the data notice and the mode choice once", () => {
    render(<StartPage />);
    expect(screen.getAllByText(/cannot be recalled/i)).toHaveLength(1);
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });
  it("shows the five-step learning workflow", () => {
    render(<StartPage />);
    const list = screen.getByRole("list", { name: "How it works" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Upload or map"),
      expect.stringContaining("Diagnose"),
      expect.stringContaining("Targeted lesson"),
      expect.stringContaining("Independent check"),
      expect.stringContaining("Learning DNA"),
    ]);
  });
  it("leads with the value proposition and two discoverable actions", () => {
    render(<StartPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Same wrong answer. Different learning gap.");
    expect(screen.getByRole("link", { name: "Start learning" })).toHaveAttribute("href", "#start");
    expect(screen.getByRole("link", { name: "Experience the two-student demo" })).toHaveAttribute("href", "/demo");
  });
  it("offers a sample experience for each supported topic with what it shows", () => {
    render(<StartPage />);
    expect(screen.getByRole("heading", { name: "Try the gradient descent sample" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Try the probability sample" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Use the built-in sample/ })).toHaveLength(2);
  });
  it("describes both modes in plain words", () => {
    render(<StartPage />);
    expect(screen.getByText("Works from built-in content and rules.")).toBeInTheDocument();
    expect(screen.getByText("Reads your own PDF or text with an AI model.")).toBeInTheDocument();
  });
  it("does not make unsupported claims such as testimonials or statistics", () => {
    render(<StartPage />);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/testimonial|trusted by|% of (students|learners)|\d+,?\d*\+? (students|learners|users)/i);
  });  it("states the file type and size limit", () => {
    render(<StartPage />);
    expect(screen.getByText(/PDF only, up to 10 MB/)).toBeInTheDocument();
  });
  it("accepts a PDF dropped on the drop zone and shows its name", () => {
    render(<StartPage />);
    const zone = screen.getByTestId("pdf-dropzone");
    const file = new File(["x"], "notes.pdf", { type: "application/pdf" });
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(screen.getByText(/notes\.pdf/)).toBeInTheDocument();
    expect(screen.queryByText("The file must be a PDF.")).not.toBeInTheDocument();
  });
  it("shows an error for a dropped file that is not a PDF", () => {
    render(<StartPage />);
    fireEvent.drop(screen.getByTestId("pdf-dropzone"), {
      dataTransfer: { files: [new File(["x"], "a.txt", { type: "text/plain" })] },
    });
    expect(screen.getByText("The file must be a PDF.")).toBeInTheDocument();
  });
  it("shows progress text while the material is being read", async () => {
    const user = userEvent.setup();
    vi.mocked(client.createSession).mockResolvedValue({ session_id: "s3", token: "t3", state: "MATERIAL" });
    vi.mocked(client.submitMaterial).mockResolvedValue({ job_id: "j3" });
    vi.mocked(client.pollJob).mockReturnValue(new Promise(() => {}));
    render(<StartPage />);
    await user.click(screen.getByRole("button", { name: /built-in sample \(gradient descent\)/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Reading the material/);
  });  it("links to the demo once", () => {
    render(<StartPage />);
    expect(screen.getAllByRole("link", { name: /two-student demo/ })).toHaveLength(1);
  });
});


