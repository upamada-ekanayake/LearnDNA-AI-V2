import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import Badge from "./Badge";
import Button from "./Button";
import Card from "./Card";
import Dialog from "./Dialog";
import { BrandMark, Wordmark } from "./Logo";
import Progress from "./Progress";

describe("Button", () => {
  it("renders a real button that defaults to type=button and fires onClick", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).toHaveAttribute("type", "button");
    await user.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it("renders a link when given href, with the same name", () => {
    render(
      <Button href="/demo" variant="secondary">
        Experience the demo
      </Button>,
    );
    expect(screen.getByRole("link", { name: "Experience the demo" })).toHaveAttribute("href", "/demo");
  });
  it("is disabled when asked and keeps a 44px minimum target", () => {
    render(<Button disabled>Go</Button>);
    const b = screen.getByRole("button", { name: "Go" });
    expect(b).toBeDisabled();
    expect(b.className).toMatch(/min-h-11/);
  });
});

describe("Card and Badge", () => {
  it("Card renders its children inside the element it is told to be", () => {
    render(
      <Card as="section" aria-label="Box">
        hello
      </Card>,
    );
    expect(screen.getByRole("region", { name: "Box" })).toHaveTextContent("hello");
  });
  it("Badge carries its meaning as text, not only colour", () => {
    render(<Badge tone="uncertain">Needs your confirmation</Badge>);
    expect(screen.getByText("Needs your confirmation")).toBeInTheDocument();
  });
});

describe("Progress", () => {
  it("exposes value, range and a text alternative", () => {
    render(<Progress value={3} max={9} label="Step 3 of 9" />);
    const bar = screen.getByRole("progressbar", { name: "Step 3 of 9" });
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemax", "9");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
  });
});

describe("Logo", () => {
  it("brand mark is decorative and wordmark reads LearnDNA AI", () => {
    const { container } = render(
      <>
        <BrandMark />
        <Wordmark />
      </>,
    );
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("LearnDNA")).toBeInTheDocument();
    expect(screen.getByText("AI")).toBeInTheDocument();
  });
});

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open it
      </button>
      {open ? (
        <Dialog
          title="Settings"
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        >
          <button type="button">First</button>
          <button type="button">Last</button>
        </Dialog>
      ) : null}
    </>
  );
}

describe("Dialog", () => {
  it("is a labelled modal, moves focus in, traps Tab, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole("button", { name: "Open it" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
  it("closes when the visible close button is used", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
