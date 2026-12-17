import { describe, expect, it } from "vitest";
import type { GraphNode } from "@/lib/api/types";
import { canvasHeight, GAP_X, GAP_Y, layoutByLayer, NODE_H, NODE_W } from "./layout";

const n = (id: string, layer: number): GraphNode => ({
  id,
  name: id,
  definition: "",
  sourced: true,
  layer,
  x: 0,
  y: layer * 10,
  mastery_state: "not_assessed",
  mastery: null,
  observations: 0,
  confidence_mean: null,
  self_rating: null,
  supported: true,
});

describe("layoutByLayer", () => {
  it("never lets two nodes overlap, even when the server y values are tiny or equal", () => {
    const nodes = [n("a", 0), n("b", 1), n("c", 1), n("d", 2), n("e", 2), n("f", 2), n("g", 3), n("h", 3)];
    const placed = layoutByLayer(nodes);
    expect(placed).toHaveLength(nodes.length);
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const p = placed[i]!;
        const q = placed[j]!;
        const apartX = Math.abs(p.x - q.x) >= NODE_W;
        const apartY = Math.abs(p.y - q.y) >= NODE_H;
        expect(apartX || apartY).toBe(true);
      }
    }
  });
  it("keeps a clear vertical gap between layers", () => {
    const [a, b] = layoutByLayer([n("a", 0), n("b", 1)]);
    expect(b!.y - a!.y).toBeGreaterThan(NODE_H);
  });
  it("spaces layer rows by node height plus 40 and same-layer nodes by node width plus 32", () => {
    expect(GAP_Y).toBe(40);
    expect(GAP_X).toBe(32);
    const [a, b, c] = layoutByLayer([n("a", 0), n("b", 1), n("c", 1)]);
    expect(b!.y - a!.y).toBe(NODE_H + 40);
    expect(c!.x - b!.x).toBe(NODE_W + 32);
  });
  it("centres each row on x = 0 and renumbers sparse layer values into consecutive rows", () => {
    const [a, b, c] = layoutByLayer([n("a", 2), n("b", 7), n("c", 7)]);
    expect(a!.x).toBe(0);
    expect(b!.x + c!.x).toBe(0);
    expect(b!.y - a!.y).toBe(NODE_H + 40);
  });
});

describe("canvasHeight", () => {
  it("fits the rows when small and caps at 720", () => {
    expect(canvasHeight(2)).toBe(2 * (NODE_H + 40) + 80);
    expect(canvasHeight(30)).toBe(720);
  });
});
