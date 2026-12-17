import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import SessionSettings from "./SessionSettings";

describe("SessionSettings", () => {
  it("shows only a compact button until opened", () => {
    render(<SessionSettings onDelete={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Session settings" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete session" })).not.toBeInTheDocument();
  });

  it("opens a labelled dialog with the privacy text and a delete action", async () => {
    const user = userEvent.setup();
    render(<SessionSettings onDelete={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Session settings" }));
    const dialog = screen.getByRole("dialog", { name: "Session settings" });
    expect(dialog).toHaveTextContent("Removes your material, answers and progress from the server.");
    expect(dialog).toHaveTextContent("cannot be recalled");
    expect(screen.getByRole("button", { name: "Delete session" })).toBeInTheDocument();
  });

  it("needs a second, explicit confirmation before deleting", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(true);
    render(<SessionSettings onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Session settings" }));
    await user.click(screen.getByRole("button", { name: "Delete session" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByText("Delete this session and everything in it?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("Cancel goes back to the settings without deleting and focus lands on Delete session", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<SessionSettings onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Session settings" }));
    await user.click(screen.getByRole("button", { name: "Delete session" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete session" })).toHaveFocus();
  });

  it("Escape closes the dialog and returns focus to the settings button", async () => {
    const user = userEvent.setup();
    render(<SessionSettings onDelete={vi.fn()} />);
    const opener = screen.getByRole("button", { name: "Session settings" });
    await user.click(opener);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("closes the dialog when deletion fails so the page error is visible", async () => {
    const user = userEvent.setup();
    render(<SessionSettings onDelete={vi.fn().mockResolvedValue(false)} />);
    await user.click(screen.getByRole("button", { name: "Session settings" }));
    await user.click(screen.getByRole("button", { name: "Delete session" }));
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
