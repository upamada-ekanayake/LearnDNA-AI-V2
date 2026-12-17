import type { GraphNode } from "@/lib/api/types";

/** Node size. The node component uses the same numbers, so layout and rendering cannot drift apart. */
export const NODE_W = 264;
export const NODE_H = 140;
export const GAP_X = 32;
export const GAP_Y = 40;
const MAX_CANVAS_H = 720;

/**
 * Normalizes the server's layers into consecutive rows. Spacing comes from the node size, not from the
 * server's x and y, so nodes can never overlap whatever coordinates the backend sends. Rows are centred on x = 0.
 */
export function layoutByLayer(nodes: GraphNode[]): Array<{ n: GraphNode; x: number; y: number }> {
  const byLayer = new Map<number, GraphNode[]>();
  for (const n of nodes) byLayer.set(n.layer, [...(byLayer.get(n.layer) ?? []), n]);
  const layers = [...byLayer.keys()].sort((a, b) => a - b);
  return layers.flatMap((layer, row) => {
    const items = byLayer.get(layer) ?? [];
    return items.map((n, i) => ({
      n,
      x: (i - (items.length - 1) / 2) * (NODE_W + GAP_X),
      y: row * (NODE_H + GAP_Y),
    }));
  });
}

/** Canvas height in px: fits the rows, capped so taller graphs pan instead of shrinking. */
export function canvasHeight(rows: number): number {
  return Math.min(MAX_CANVAS_H, rows * (NODE_H + GAP_Y) + 80);
}

