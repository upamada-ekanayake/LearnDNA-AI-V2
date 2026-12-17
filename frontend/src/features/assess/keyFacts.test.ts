import { describe, expect, it } from "vitest";
import { keyFacts } from "./keyFacts";

describe("keyFacts", () => {
  it("reads the function, x and learning rate from the prompt", () => {
    const facts = keyFacts("Let f(x) = (x - 3)^2, x = 5, learning rate = 0.1. Compute x_new.");
    expect(facts).toEqual([
      { label: "Function", value: "f(x) = (x - 3)^2" },
      { label: "Starting x", value: "5" },
      { label: "Learning rate", value: "0.1" },
    ]);
  });
  it("returns nothing when the prompt has a different shape", () => {
    expect(keyFacts("Explain gradient descent.")).toEqual([]);
  });
});