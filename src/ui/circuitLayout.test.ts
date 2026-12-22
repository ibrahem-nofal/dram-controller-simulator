import { describe, expect, it } from 'vitest';
import { buildCircuitModel, CIRCUIT_GEOM, createInitialState, DEFAULT_CONFIG } from '../core';
import {
  buildElkGraph,
  CIRCUIT_LAYOUT_METRICS,
  clearCircuitLayoutCache,
  estimateTextWidth,
  HOP_RADIUS,
  labelBoxSize,
  layoutCircuit,
  layoutCircuitCached,
  wirePath,
  type CircuitLayout,
  type Point,
  type RoutedLabel,
} from './circuitLayout';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function expectOrthogonal(points: readonly Point[]) {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    expect(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01).toBe(true);
  }
}

function boxesOverlap(a: Box, b: Box, margin = 0): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  );
}

/** Does an axis-aligned segment enter the interior of a box? */
function segmentHitsBox(a: Point, b: Point, box: Box, margin = 1): boolean {
  const left = box.x + margin;
  const right = box.x + box.width - margin;
  const top = box.y + margin;
  const bottom = box.y + box.height - margin;
  if (Math.abs(a.y - b.y) < 0.01) {
    return a.y > top && a.y < bottom && Math.max(a.x, b.x) > left && Math.min(a.x, b.x) < right;
  }
  return a.x > left && a.x < right && Math.max(a.y, b.y) > top && Math.min(a.y, b.y) < bottom;
}

function horizontalSegmentAt(points: readonly Point[], y: number): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (Math.abs(a.y - b.y) < 0.01 && Math.abs(a.y - y) < 0.01) {
      spans.push([Math.min(a.x, b.x), Math.max(a.x, b.x)]);
    }
  }
  return spans;
}

/**
 * Assert every geometric invariant of the label-aware orthogonal router:
 * stage columns, edge-exact ports, endpoint-exact orthogonal wires, no wire
 * through a block, label placement (own wire crosses the pill, never another
 * wire or block or pill), junction dots on fan-out branches and complete hop
 * arcs at every crossing.
 */
function expectCleanLayout(
  model: ReturnType<typeof buildCircuitModel>,
  layout: CircuitLayout,
): void {
  // --- Stage columns ---------------------------------------------------------
  const stageX = new Map<number, number>();
  for (const block of model.blocks) {
    const box = layout.blocks[block.id]!;
    if (!stageX.has(block.stage)) stageX.set(block.stage, box.x);
    expect(box.x).toBe(stageX.get(block.stage));
    expect(box.width).toBe(block.width);
    expect(box.height).toBe(block.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
    expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
  }
  const stages = [...stageX.keys()].sort((a, b) => a - b);
  for (let i = 1; i < stages.length; i += 1) {
    expect(stageX.get(stages[i]!)).toBeGreaterThan(stageX.get(stages[i - 1]!)!);
  }
  // Stage columns stay on one vertical grid: every block in a column shares x
  // and the columns never overlap horizontally.
  for (let i = 0; i < stages.length - 1; i += 1) {
    const right = Math.max(
      ...model.blocks
        .filter((block) => block.stage === stages[i])
        .map((block) => layout.blocks[block.id]!.x + block.width),
    );
    expect(stageX.get(stages[i + 1]!)!).toBeGreaterThan(right);
  }

  // --- Ports attach exactly on their block edge at the shared row grid ------
  for (const port of model.ports) {
    const block = model.blocks.find((item) => item.id === port.block)!;
    const box = layout.blocks[block.id]!;
    const point = layout.ports[port.id]!;
    expect(point.x).toBe(port.edge === 'left' ? box.x : box.x + box.width);
    expect(point.y).toBe(
      box.y +
        CIRCUIT_GEOM.header +
        block.schematicHeight +
        CIRCUIT_GEOM.rowTopGap +
        port.row * CIRCUIT_GEOM.row +
        CIRCUIT_GEOM.rowCenter,
    );
    expect(point.y).toBeGreaterThanOrEqual(box.y);
    expect(point.y).toBeLessThanOrEqual(box.y + box.height);
  }

  // --- Labels ---------------------------------------------------------------
  const labels = model.wires.map((wire) => layout.wires[wire.id]!.label);
  for (const wire of model.wires) {
    const routed = layout.wires[wire.id]!;
    const label = routed.label;
    // Label pill is fully inside the world.
    expect(label.x).toBeGreaterThanOrEqual(0);
    expect(label.y).toBeGreaterThanOrEqual(0);
    expect(label.x + label.width).toBeLessThanOrEqual(layout.width);
    expect(label.y + label.height).toBeLessThanOrEqual(layout.height);
    // Label pill keeps its text estimate + padding.
    expect(label.width).toBeGreaterThanOrEqual(
      Math.ceil(estimateTextWidth(model.wireById[wire.id]!.label)) + CIRCUIT_LAYOUT_METRICS.labelPadX * 2,
    );
    expect(label.height).toBe(CIRCUIT_LAYOUT_METRICS.labelHeight);
    // The owning wire runs straight through the pill on its horizontal leg.
    const spans = horizontalSegmentAt(routed.points, label.wireY);
    const covered = spans.some(
      ([min, max]) => min <= label.x + 0.51 && max >= label.x + label.width - 0.51,
    );
    expect(covered, `wire ${wire.id} does not carry its label`).toBe(true);
    expect(label.wireY).toBeGreaterThanOrEqual(label.y);
    expect(label.wireY).toBeLessThanOrEqual(label.y + label.height);
    // No label pill touches any block.
    for (const block of model.blocks) {
      const box = layout.blocks[block.id]!;
      expect(boxesOverlap(label, box, 1), `label ${wire.id} overlaps block ${block.id}`).toBe(false);
    }
  }
  // Labels never overlap each other, and no other wire runs through a pill.
  for (let i = 0; i < labels.length; i += 1) {
    const a = labels[i]!;
    for (let j = i + 1; j < labels.length; j += 1) {
      const b = labels[j]!;
      expect(boxesOverlap(a, b, 0.5), `labels ${i} and ${j} overlap`).toBe(false);
    }
  }
  for (const wire of model.wires) {
    const label: RoutedLabel = layout.wires[wire.id]!.label;
    for (const other of model.wires) {
      if (other.id === wire.id) continue;
      const points = layout.wires[other.id]!.points;
      for (let i = 0; i < points.length - 1; i += 1) {
        expect(
          segmentHitsBox(points[i]!, points[i + 1]!, label, 1),
          `wire ${other.id} crosses label of ${wire.id}`,
        ).toBe(false);
      }
    }
  }

  // --- Wires ----------------------------------------------------------------
  for (const wire of model.wires) {
    const routed = layout.wires[wire.id]!;
    const start = layout.ports[`${wire.from.block}.${wire.from.port}`]!;
    const end = layout.ports[`${wire.to.block}.${wire.to.port}`]!;
    expect(routed.points[0]).toEqual(start);
    expect(routed.points[routed.points.length - 1]).toEqual(end);
    expect(routed.points.length).toBeGreaterThanOrEqual(2);
    expectOrthogonal(routed.points);
    for (const point of routed.points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(layout.width);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(layout.height);
    }
    for (const block of model.blocks) {
      const box = layout.blocks[block.id]!;
      for (let i = 0; i < routed.points.length - 1; i += 1) {
        expect(
          segmentHitsBox(routed.points[i]!, routed.points[i + 1]!, box),
          `wire ${wire.id} passes through block ${block.id}`,
        ).toBe(false);
      }
    }
    // The path builder keeps every segment plus one arc per recorded hop.
    const path = wirePath(routed);
    expect(path).toContain('M ');
    expect(path.split(' A ').length - 1).toBe(routed.hops.length);

    // Hops are unique, sit on a horizontal segment of this wire with room for
    // the arc radius, and never duplicate each other.
    const seen = new Set<string>();
    for (const hop of routed.hops) {
      const key = `${hop.x.toFixed(1)},${hop.y.toFixed(1)}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      const fits = horizontalSegmentAt(routed.points, hop.y).some(
        ([min, max]) => hop.x > min + HOP_RADIUS && hop.x < max - HOP_RADIUS,
      );
      expect(fits, `hop of ${wire.id} is not on a horizontal segment`).toBe(true);
    }
  }

  // Every vertical/horizontal wire crossing in the interior of both segments
  // has a matching hop on the horizontal wire.
  for (const a of model.wires) {
    const ra = layout.wires[a.id]!;
    for (const b of model.wires) {
      if (a.id === b.id) continue;
      const rb = layout.wires[b.id]!;
      for (let i = 0; i < ra.points.length - 1; i += 1) {
        const h1 = ra.points[i]!;
        const h2 = ra.points[i + 1]!;
        if (Math.abs(h1.y - h2.y) > 0.01) continue;
        const minX = Math.min(h1.x, h2.x);
        const maxX = Math.max(h1.x, h2.x);
        for (let j = 0; j < rb.points.length - 1; j += 1) {
          const v1 = rb.points[j]!;
          const v2 = rb.points[j + 1]!;
          if (Math.abs(v1.x - v2.x) > 0.01) continue;
          const minY = Math.min(v1.y, v2.y);
          const maxY = Math.max(v1.y, v2.y);
          const x = v1.x;
          const y = h1.y;
          if (x <= minX + HOP_RADIUS + 1 || x >= maxX - HOP_RADIUS - 1) continue;
          if (y <= minY + HOP_RADIUS + 1 || y >= maxY - HOP_RADIUS - 1) continue;
          expect(
            ra.hops.some((hop) => Math.abs(hop.x - x) < 0.01 && Math.abs(hop.y - y) < 0.01),
            `missing hop for ${a.id} crossing ${b.id} at (${x}, ${y})`,
          ).toBe(true);
        }
      }
    }
  }

  // --- Junction dots on fan-out branch points -------------------------------
  for (const junction of layout.junctions) {
    expect(model.junctions).toContain(junction.portId);
    const port = model.portById[junction.portId]!;
    expect(junction.block).toBe(port.block);
    const origin = layout.ports[junction.portId]!;
    expect(junction.y).toBe(origin.y);
    expect(junction.x).toBeGreaterThanOrEqual(origin.x);
    // The dot joins the shared horizontal stub of at least two wires.
    const outgoing = model.wires.filter(
      (wire) => `${wire.from.block}.${wire.from.port}` === junction.portId,
    );
    const joined = outgoing.filter((wire) =>
      horizontalSegmentAt(layout.wires[wire.id]!.points, origin.y).some(
        ([min, max]) => junction.x >= min - 0.01 && junction.x <= max + 0.01,
      ),
    );
    expect(joined.length).toBeGreaterThanOrEqual(2);
  }
  // Every multi-fanout output gets at least one visible junction dot.
  for (const portId of model.junctions) {
    expect(layout.junctions.some((junction) => junction.portId === portId)).toBe(true);
  }
  // No duplicate dots at the same coordinates.
  const dotKeys = layout.junctions.map((dot) => `${dot.x},${dot.y}`);
  expect(new Set(dotKeys).size).toBe(dotKeys.length);
}

/** Scale of the full-circuit Fit view (same chrome insets as GateLevel.tsx). */
function fitScale(layout: CircuitLayout, width: number, height: number): number {
  return Math.min(
    (width - 2 * 18) / layout.width,
    (height - 56 - 58) / layout.height,
  );
}

describe('ELK circuit layout', () => {
  it('builds an ELK graph with edge-fixed ports for every wired endpoint only', () => {
    const model = buildCircuitModel(createInitialState());
    const graph = buildElkGraph(model);
    expect(graph.children).toHaveLength(14);
    expect(graph.edges).toHaveLength(model.wires.length);
    expect(model.wires).toHaveLength(31);

    const wired = new Set<string>();
    for (const wire of model.wires) {
      wired.add(`${wire.from.block}.${wire.from.port}`);
      wired.add(`${wire.to.block}.${wire.to.port}`);
    }
    let portCount = 0;
    for (const node of graph.children ?? []) {
      for (const port of node.ports ?? []) {
        portCount += 1;
        expect(wired.has(port.id!)).toBe(true);
        const modelPort = model.portById[port.id!]!;
        expect(port.width).toBe(0);
        expect(port.height).toBe(0);
        expect(port.x).toBe(modelPort.edge === 'left' ? 0 : node.width);
        expect(port.layoutOptions?.['elk.port.side']).toBe(
          modelPort.edge === 'left' ? 'WEST' : 'EAST',
        );
        expect(port.y).toBe(
          CIRCUIT_GEOM.header +
            model.blocks.find((block) => block.id === modelPort.block)!.schematicHeight +
            CIRCUIT_GEOM.rowTopGap +
            modelPort.row * CIRCUIT_GEOM.row +
            CIRCUIT_GEOM.rowCenter,
        );
      }
    }
    expect(portCount).toBe(wired.size);
    // External terminal pads are not wired in the inter-block netlist.
    for (const port of model.ports) {
      if (port.terminal) expect(wired.has(port.id)).toBe(false);
      else expect(wired.has(port.id)).toBe(true);
    }
  });

  it('lays out fixed left-to-right columns with collision-free orthogonal wires and hops', async () => {
    clearCircuitLayoutCache();
    const model = buildCircuitModel(createInitialState());
    const layout = await layoutCircuit(model);

    expectCleanLayout(model, layout);

    // Collapsed world fits 1366x768 at >= 12 px effective 16 px labels.
    expect(layout.width).toBeLessThanOrEqual(1750);
    expect(layout.height).toBeLessThanOrEqual(850);
    for (const [viewportWidth, viewportHeight] of [
      [1366, 768],
      [1920, 1080],
    ] as const) {
      const scale = fitScale(layout, viewportWidth, viewportHeight);
      expect(scale).toBeGreaterThan(0);
      expect(16 * scale).toBeGreaterThanOrEqual(12.3);
    }
    expect(fitScale(layout, 1920, 1080)).toBeGreaterThan(1);

    // The fan-out topology yields real junction dots and hop arcs.
    expect(layout.junctions.length).toBeGreaterThanOrEqual(model.junctions.length);
    expect(
      model.wires.some((wire) => layout.wires[wire.id]!.hops.length > 0),
    ).toBe(true);
  });

  it('memoizes by structural key and keeps expanded wide blocks clean', async () => {
    clearCircuitLayoutCache();
    const state = createInitialState();
    const collapsed = buildCircuitModel(state);
    const expandedMux = buildCircuitModel(state, { expandMux: true });
    const expandedDecoder = buildCircuitModel(state, { expandDecoder: true });
    const [a, b, c] = await Promise.all([
      layoutCircuitCached(collapsed),
      layoutCircuitCached(expandedMux),
      layoutCircuitCached(expandedDecoder),
    ]);
    expect(await layoutCircuitCached(collapsed)).toBe(a);
    expect(a.key).toBe(collapsed.layoutKey);
    expect(b.key).toBe(expandedMux.layoutKey);
    expect(c.key).toBe(expandedDecoder.layoutKey);

    expect(b.blocks.mux.height).toBeGreaterThan(a.blocks.mux.height);
    expect(c.blocks.decoder.height).toBeGreaterThan(a.blocks.decoder.height);
    expect(b.blocks.mux.width).toBeGreaterThan(a.blocks.mux.width);
    expect(c.blocks.decoder.width).toBeGreaterThan(a.blocks.decoder.width);
    // The mux expands in place: columns to its right move further right.
    expect(b.blocks.pinsAddr.x).toBeGreaterThan(a.blocks.pinsAddr.x);
    expect(b.blocks.decoder.x).toBeGreaterThan(a.blocks.decoder.x);
    // The decoder expands in place and downward: it stays in its own stage
    // column between the mux and the pin blocks.
    expect(c.blocks.decoder.x).toBeGreaterThan(c.blocks.mux.x + c.blocks.mux.width);
    expect(c.blocks.pinsCmd.x).toBeGreaterThan(c.blocks.decoder.x + c.blocks.decoder.width);
    expect(c.blocks.decoder.y).toBeLessThan(a.blocks.decoder.y);

    for (const [model, layout] of [
      [expandedMux, b],
      [expandedDecoder, c],
    ] as const) {
      expectCleanLayout(model, layout);
      expect(layout.width).toBeLessThanOrEqual(1790);
      expect(layout.height).toBeLessThanOrEqual(880);
    }
    // Expanded mux remains readable when zoomed; collapsed is the Fit view.
    expect(fitScale(a, 1366, 768)).toBeGreaterThan(0.77);
  });

  it('handles a larger row geometry and builds hop arcs in both directions', async () => {
    const config = { ...DEFAULT_CONFIG, rowBits: 5, colBits: 4 };
    const model = buildCircuitModel(createInitialState(config), { expandDecoder: true });
    // 32 word lines expand the decoder to 10 + 32 * 25 schematic units.
    expect(model.blocks.find((block) => block.id === 'decoder')!.schematicHeight).toBe(
      CIRCUIT_GEOM.schematicDecoderTop + 32 * CIRCUIT_GEOM.schematicDecoderRow,
    );
    const layout = await layoutCircuitCached(model);
    expect(layout.blocks.decoder.height).toBeGreaterThan(900);
    expectCleanLayout(model, layout);

    // Wire path builder: arc bulges upward regardless of travel direction.
    const right = wirePath({
      points: [
        { x: 0, y: 10 },
        { x: 100, y: 10 },
      ],
      hops: [{ x: 50, y: 10 }],
    });
    expect(right).toContain(`L 47 10 A ${HOP_RADIUS} ${HOP_RADIUS} 0 0 1 53 10`);
    const left = wirePath({
      points: [
        { x: 100, y: 10 },
        { x: 0, y: 10 },
      ],
      hops: [{ x: 50, y: 10 }],
    });
    expect(left).toContain(`L 53 10 A ${HOP_RADIUS} ${HOP_RADIUS} 0 0 0 47 10`);
  });

  it('sizes label pills from measured text advances so labels never clip', () => {
    const size = CIRCUIT_LAYOUT_METRICS.labelFontSize;
    expect(size).toBe(16);
    expect(CIRCUIT_LAYOUT_METRICS.labelHeight).toBe(20);
    expect(estimateTextWidth('')).toBe(0);
    const wide = labelBoxSize('state[3:0]');
    const narrow = labelBoxSize('inc');
    expect(wide.width).toBeGreaterThan(narrow.width);
    expect(wide.width).toBe(
      Math.ceil(estimateTextWidth('state[3:0]')) + CIRCUIT_LAYOUT_METRICS.labelPadX * 2,
    );
    // Multi-glyph labels (digits, brackets, colon, symbols) are accounted for.
    for (const label of ['A(11:0)', 'REFRESHING', 'rowDec', '×16 word lines', 'WL[15:0]']) {
      const box = labelBoxSize(label);
      expect(box.width).toBeGreaterThanOrEqual(
        Math.ceil(estimateTextWidth(label)) + CIRCUIT_LAYOUT_METRICS.labelPadX * 2,
      );
      expect(box.height).toBe(20);
    }
  });
});
