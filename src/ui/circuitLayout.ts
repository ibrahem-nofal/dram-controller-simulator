import type { ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import {
  ADDRESS_BUS_BITS,
  blockPorts,
  CIRCUIT_GEOM,
  portCenterY,
  type BlockId,
  type CircuitBlock,
  type CircuitModel,
  type CircuitPort,
} from '../core';

export interface Point {
  x: number;
  y: number;
}

export interface RoutedLabel {
  /** Top-left of the label pill. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Y of the horizontal wire segment carrying the label. */
  wireY: number;
}

export interface RoutedWire {
  id: string;
  points: Point[];
  /** Hop arcs on horizontal segments, absolute world coordinates. */
  hops: Point[];
  label: RoutedLabel;
}

export interface RoutedBlock {
  id: BlockId;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutedJunction {
  portId: string;
  block: BlockId;
  x: number;
  y: number;
}

export interface CircuitLayout {
  key: string;
  width: number;
  height: number;
  blocks: Record<BlockId, RoutedBlock>;
  /** Absolute port attachment point, keyed by `${block}.${port}`. */
  ports: Record<string, Point>;
  wires: Record<string, RoutedWire>;
  junctions: RoutedJunction[];
}

// ---------------------------------------------------------------------------
// Grid, channel and routing constants
// ---------------------------------------------------------------------------

const NODE_GAP = 18;
/** Horizontal room outside the outer columns for terminal pads. */
const WORLD_PAD_X = 20;
const WORLD_PAD_Y = 12;
/** Vertical clearance between a travel lane and a block corner. */
const BLOCK_CLEAR = 6;
/** Horizontal clearance kept between a vertical trunk and any label pill. */
const LABEL_CLEAR = 4;
/** Inset of a destination label's right edge from the destination block edge. */
const LABEL_RIGHT_INSET = 4;
/** Inset of the feedback wire + label from the FSM's left edge. */
const REVERSE_INSET = 8;
/** First vertical track offset from the left edge of a channel. */
const TRACK_START = 8;
/** Minimum offset of a track from the right edge of a channel. */
const TRACK_RIGHT = 8;
/** Spacing between parallel vertical tracks in one channel. */
const TRACK_PITCH = 6;
/** Minimum y separation between two travel lanes. */
const LANE_GAP = 10;
/** Clearance between a travel lane and another wire's source stub. */
const WIRE_CLEAR = 6;
export const WIRE_LABEL_FONT_SIZE = 16;
export const WIRE_LABEL_HEIGHT = 20;
export const WIRE_LABEL_PAD_X = 5;

/**
 * Advance widths (px) of Inter Bold 16px, measured in Chrome. Label pills use
 * Inter SemiBold (600); its advances are ~4.5% narrower, so they are derived
 * from the bold table. Boxes stay tight without clipping any rendered text.
 */
const INTER_BOLD_ADVANCE: Record<string, number> = {
  ' ': 4.41, '!': 5.23, '"': 7.89, '#': 9.48, $: 9.2, '%': 13.88, '&': 13.59, "'": 4.69,
  '(': 5.91, ')': 5.91, '*': 7.28, '+': 11.31, ',': 4.34, '-': 6.47, '.': 4.34, '/': 7.09,
  '0': 9.2, '1': 9.2, '2': 9.2, '3': 9.2, '4': 9.2, '5': 9.2, '6': 9.2, '7': 9.2, '8': 9.2, '9': 9.2,
  ':': 4.34, ';': 4.34, '<': 11.31, '=': 11.31, '>': 11.31, '?': 7.01, '@': 15.27,
  A: 11.25, B: 10.26, C: 9.98, D: 11.8, E: 8.52, F: 8.32, G: 11.38, H: 12.26, I: 5.07,
  J: 7.13, K: 10.38, L: 8.18, M: 15.31, N: 12.64, O: 12.13, P: 9.83, Q: 12.13, R: 10.45,
  S: 8.97, T: 9.38, U: 11.57, V: 10.67, W: 16.08, X: 10.48, Y: 9.71, Z: 9.71,
  '[': 5.91, '\\': 6.98, ']': 5.91, '^': 11.52, _: 6.64, '`': 5.02,
  a: 8.61, b: 9.92, c: 7.68, d: 9.91, e: 8.66, f: 6.13, g: 9.91, h: 9.63, i: 4.55,
  j: 4.55, k: 8.95, l: 4.55, m: 14.66, n: 9.68, o: 9.78, p: 9.92, q: 9.91, r: 6.37,
  s: 7.04, t: 6.23, u: 9.68, v: 8.67, w: 12.76, x: 8.84, y: 8.61, z: 7.66,
  '{': 5.91, '|': 5.22, '}': 5.91, '~': 11.31,
  // Symbols used in circuit labels.
  '×': 9.6, '·': 4.5, '–': 9.5, '→': 12.8, '▸': 6.5, '▾': 8.5, '−': 9.4,
};

const SEMIBOLD_FACTOR = 0.955;
const TEXT_SAFETY = 1.02;

/**
 * Deterministic width estimate for Inter SemiBold (600) used by pill boxes,
 * channel sizing and tests. Falls back to 9.2 px for unknown glyphs.
 */
export function estimateTextWidth(text: string, fontSize = WIRE_LABEL_FONT_SIZE): number {
  let width = 0;
  for (const ch of text) {
    width += INTER_BOLD_ADVANCE[ch] ?? 9.2;
  }
  return width * SEMIBOLD_FACTOR * TEXT_SAFETY * (fontSize / 16);
}

export function labelBoxSize(label: string): { width: number; height: number } {
  return {
    width: Math.ceil(estimateTextWidth(label, WIRE_LABEL_FONT_SIZE) + 0.5) + WIRE_LABEL_PAD_X * 2,
    height: WIRE_LABEL_HEIGHT,
  };
}

/** Half-height of a label pill plus clearance used for lane avoidance. */
const LANE_LABEL_CLEAR = WIRE_LABEL_HEIGHT / 2 + 7;
const MIN_CHANNEL_GAP = 36;
const GRID_GAP_HINT = 130;
export const HOP_RADIUS = 3;

// ---------------------------------------------------------------------------
// Typography metrics (shared by layout, renderer and tests)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// ELK placement: layered layout reads the fixed stage grid hints and returns
// block y positions (vertical centering / alignment) for the router.
// ---------------------------------------------------------------------------

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.layering.strategy': 'INTERACTIVE',
  'elk.layered.crossingMinimization.strategy': 'INTERACTIVE',
  'elk.layered.nodePlacement.strategy': 'INTERACTIVE',
  'elk.layered.spacing.edgeNodeBetweenLayers': '12',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '22',
  'elk.spacing.nodeNode': String(NODE_GAP),
  'elk.layered.spacing.nodeNodeBetweenLayers': String(GRID_GAP_HINT),
  'elk.layered.layering.nodePromotion.strategy': 'NONE',
  'elk.layered.thoroughness': '1',
  'elk.padding': '[top=8,left=8,bottom=8,right=8]',
  'elk.separateConnectedComponents': 'false',
} as const;

type ElkApi = import('elkjs/lib/elk-api').ELK;

let elkPromise: Promise<ElkApi> | null = null;

async function getElk(): Promise<ElkApi> {
  if (!elkPromise) {
    elkPromise = import('elkjs/lib/elk.bundled.js').then((mod) => new mod.default());
  }
  return elkPromise;
}

function wiredPorts(model: CircuitModel): Set<string> {
  const wired = new Set<string>();
  for (const wire of model.wires) {
    wired.add(`${wire.from.block}.${wire.from.port}`);
    wired.add(`${wire.to.block}.${wire.to.port}`);
  }
  return wired;
}

interface ColumnSpec {
  width: number;
  blocks: CircuitBlock[];
}

function stageColumns(model: CircuitModel): { maxStage: number; columns: ColumnSpec[] } {
  const maxStage = Math.max(...model.blocks.map((block) => block.stage));
  const columns: ColumnSpec[] = Array.from({ length: maxStage + 1 }, () => ({
    width: 0,
    blocks: [],
  }));
  for (const block of model.blocks) {
    const col = columns[block.stage]!;
    col.blocks.push(block);
    col.width = Math.max(col.width, block.width);
  }
  return { maxStage, columns };
}

/**
 * Deterministic stage grid hints fed to ELK: one x column per stage, blocks
 * stacked in model order and vertically centred in the tallest column.
 */
export function gridPlacement(model: CircuitModel): Record<BlockId, { x: number; y: number }> {
  const { columns } = stageColumns(model);
  const colX: number[] = [];
  let cursor = 16;
  columns.forEach((col, stage) => {
    colX[stage] = cursor;
    cursor += col.width + GRID_GAP_HINT;
  });
  const columnHeight = (col: ColumnSpec) =>
    col.blocks.reduce((sum, block) => sum + block.height, 0) +
    Math.max(0, col.blocks.length - 1) * NODE_GAP;
  const tallest = Math.max(...columns.map(columnHeight));
  const out = {} as Record<BlockId, { x: number; y: number }>;
  columns.forEach((col, stage) => {
    let y = 16 + Math.round((tallest - columnHeight(col)) / 2);
    for (const block of col.blocks) {
      out[block.id] = { x: colX[stage]!, y };
      y += block.height + NODE_GAP;
    }
  });
  return out;
}

export function buildElkGraph(model: CircuitModel): ElkNode {
  const wired = wiredPorts(model);
  const grid = gridPlacement(model);
  const children: ElkNode[] = model.blocks.map((block) => {
    const ports: ElkPort[] = model.ports
      .filter((port) => port.block === block.id && wired.has(port.id))
      .map((port) => ({
        id: port.id,
        x: port.edge === 'left' ? 0 : block.width,
        y: portCenterY(block, port.row),
        width: 0,
        height: 0,
        layoutOptions: {
          'elk.port.side': port.edge === 'left' ? 'WEST' : 'EAST',
        },
      }));
    return {
      id: block.id,
      x: grid[block.id]!.x,
      y: grid[block.id]!.y,
      width: block.width,
      height: block.height,
      layoutOptions: {
        'elk.portConstraints': 'FIXED_POS',
        'elk.layered.considerModelOrder.noModelOrder': 'false',
      },
      ports,
    };
  });

  const edges: ElkExtendedEdge[] = model.wires.map((wire) => ({
    id: wire.id,
    sources: [`${wire.from.block}.${wire.from.port}`],
    targets: [`${wire.to.block}.${wire.to.port}`],
  }));

  return {
    id: 'root',
    layoutOptions: { ...OPTIONS },
    children,
    edges,
  };
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Segment {
  wireId: string;
  index: number;
  horizontal: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function simplifyOrthogonal(points: Point[]): Point[] {
  const dedup: Point[] = [];
  for (const point of points) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.abs(prev.x - point.x) > 0.01 || Math.abs(prev.y - point.y) > 0.01) {
      dedup.push({ x: point.x, y: point.y });
    }
  }
  const out: Point[] = [];
  for (const point of dedup) {
    const a = out[out.length - 2];
    const b = out[out.length - 1];
    if (
      a &&
      b &&
      ((Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - point.x) < 0.01) ||
        (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - point.y) < 0.01))
    ) {
      out[out.length - 1] = point;
    } else {
      out.push(point);
    }
  }
  return out;
}

function wireSegments(wireId: string, points: Point[]): Segment[] {
  const segments: Segment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index]!;
    const b = points[index + 1]!;
    if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) continue;
    segments.push({
      wireId,
      index,
      horizontal: Math.abs(a.y - b.y) < 0.01,
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
    });
  }
  return segments;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// ---------------------------------------------------------------------------
// Label-aware orthogonal channel router
//
// Every channel between two stage columns reserves:
//   - a label zone on its right: destination pills are right-aligned at the
//     destination block edge, one per wired input port;
//   - vertical trunk tracks left of the labels they cross, packed from the
//     right using each track's tightest label constraint.
// Long wires travel along horizontal lanes that stay clear of intermediate
// blocks, label bands and source stubs. Because trunks never pass through a
// pill and lanes never enter a pill band, labels are collision-free by
// construction; all remaining wire crossings get hop arcs.
// ---------------------------------------------------------------------------

interface LabelObstacle {
  wireId: string;
  /** Left edge relative to the channel's right boundary. */
  xrel: number;
  y: number;
  width: number;
  height: number;
  forward: boolean;
}

interface ExitMark {
  wireId: string;
  y: number;
}

interface TrackNeed {
  wireId: string;
  channel: number;
  kind: 'exit' | 'entry';
  yMin: number;
  yMax: number;
  bound: number;
  xrel: number;
}

function channelLabelCenter(obstacle: LabelObstacle): number {
  return obstacle.y + obstacle.height / 2;
}

export async function layoutCircuit(model: CircuitModel): Promise<CircuitLayout> {
  const elk = await getElk();
  const graph = buildElkGraph(model);
  const out = await elk.layout(graph);

  const specById = new Map(model.blocks.map((block) => [block.id, block] as const));
  const hint = gridPlacement(model);
  const placedY = new Map<BlockId, number>();
  for (const child of out.children ?? []) {
    const spec = specById.get(child.id as BlockId);
    if (!spec) continue;
    placedY.set(spec.id, Math.round(child.y ?? hint[spec.id]!.y));
  }

  const { maxStage, columns } = stageColumns(model);
  const channelCount = maxStage;

  const blocks = {} as Record<BlockId, RoutedBlock>;
  for (const block of model.blocks) {
    blocks[block.id] = {
      id: block.id,
      x: 0,
      y: placedY.get(block.id) ?? hint[block.id]!.y,
      width: block.width,
      height: block.height,
    };
  }

  // Port y positions are independent of x; x is filled in after channel gaps.
  const portY: Record<string, number> = {};
  const portStage: Record<string, number> = {};
  const portEdge: Record<string, 'left' | 'right'> = {};
  for (const block of model.blocks) {
    const box = blocks[block.id]!;
    portStage[block.id] = block.stage;
    for (const port of [...blockPorts(model, block.id, 'in'), ...blockPorts(model, block.id, 'out')]) {
      portY[port.id] = Math.round(box.y + portCenterY(block, port.row));
      portEdge[port.id] = port.edge;
    }
  }

  const wireEnds = (wire: CircuitModel['wires'][number]) => {
    const fromPort = `${wire.from.block}.${wire.from.port}`;
    const toPort = `${wire.to.block}.${wire.to.port}`;
    return {
      fromPort,
      toPort,
      s: portStage[wire.from.block]!,
      t: portStage[wire.to.block]!,
      ys: portY[fromPort]!,
      yt: portY[toPort]!,
    };
  };

  // --- Channel label obstacles (independent of absolute x) ------------------
  const obstaclesByChannel: LabelObstacle[][] = Array.from({ length: channelCount }, () => []);
  const maxForwardLabelW: number[] = Array.from({ length: channelCount }, () => 0);
  const reverseWires = new Set<string>();

  for (const wire of model.wires) {
    const { s, t, ys, yt } = wireEnds(wire);
    const size = labelBoxSize(wire.label);
    if (t === s - 1) {
      reverseWires.add(wire.id);
      const channel = t;
      obstaclesByChannel[channel]!.push({
        wireId: wire.id,
        xrel: -(REVERSE_INSET + size.width),
        y: yt - Math.round(size.height / 2),
        width: size.width,
        height: size.height,
        forward: false,
      });
    } else if (t > s) {
      const channel = t - 1;
      maxForwardLabelW[channel] = Math.max(maxForwardLabelW[channel]!, size.width);
      obstaclesByChannel[channel]!.push({
        wireId: wire.id,
        xrel: -(LABEL_RIGHT_INSET + size.width),
        y: yt - Math.round(size.height / 2),
        width: size.width,
        height: size.height,
        forward: true,
      });
      void ys;
    }
  }

  // --- Source stub y positions per channel (for lane clearance) ------------
  const exitsByChannel: ExitMark[][] = Array.from({ length: channelCount }, () => []);
  for (const wire of model.wires) {
    const { s, t, ys, yt } = wireEnds(wire);
    if (t === s - 1) {
      exitsByChannel[t]!.push({ wireId: wire.id, y: yt });
    } else if (t > s) {
      exitsByChannel[s]!.push({ wireId: wire.id, y: ys });
    }
  }

  // --- Block rectangles per stage column (for lane clearance) ---------------
  const stageBlockRects: Box[][] = Array.from({ length: maxStage + 1 }, () => []);
  for (const block of model.blocks) {
    const box = blocks[block.id]!;
    stageBlockRects[block.stage]!.push({ x: box.x, y: box.y, width: box.width, height: box.height });
  }

  const bottomOfBlocks = Math.max(
    ...model.blocks.map((block) => blocks[block.id]!.y + block.height),
  );
  const maxLaneY = Math.round(bottomOfBlocks + 8);

  // --- Horizontal lanes for skip wires --------------------------------------
  const laneByWire = new Map<string, number>();
  const placedLanes: number[] = [];
  const skipWires = model.wires
    .filter((wire) => {
      const { s, t } = wireEnds(wire);
      return t > s + 1;
    })
    .sort((a, b) => {
      const ea = wireEnds(a);
      const eb = wireEnds(b);
      const spanDiff = eb.t - eb.s - (ea.t - ea.s);
      if (spanDiff !== 0) return spanDiff;
      return model.wires.indexOf(a) - model.wires.indexOf(b);
    });

  for (const wire of skipWires) {
    const { s, t, ys, yt } = wireEnds(wire);
    let bestY = -1;
    let bestCost = Number.POSITIVE_INFINITY;
    const minY = 8;
    for (let y = minY; y <= maxLaneY; y += 1) {
      let valid = true;
      // Intermediate stage columns: pass through gaps between stacked blocks.
      for (let k = s + 1; k <= t - 1 && valid; k += 1) {
        for (const rect of stageBlockRects[k]!) {
          if (y > rect.y - BLOCK_CLEAR && y < rect.y + rect.height + BLOCK_CLEAR) {
            valid = false;
            break;
          }
        }
      }
      // Channels crossed end-to-end: avoid label bands (pill + clearance).
      for (let c = s; c <= t - 2 && valid; c += 1) {
        for (const ob of obstaclesByChannel[c]!) {
          if (Math.abs(y - channelLabelCenter(ob)) < LANE_LABEL_CLEAR) {
            valid = false;
            break;
          }
        }
      }
      // Channels entered by the wire: avoid other wires' source stubs.
      for (let c = s; c <= t - 1 && valid; c += 1) {
        for (const mark of exitsByChannel[c]!) {
          const dy = Math.abs(y - mark.y);
          if (mark.wireId === wire.id && dy < 0.5) continue;
          if (dy < WIRE_CLEAR) {
            valid = false;
            break;
          }
        }
      }
      // Keep travel lanes separated from each other.
      for (const other of placedLanes) {
        if (Math.abs(y - other) < LANE_GAP) {
          valid = false;
          break;
        }
      }
      if (!valid) continue;
      const cost = Math.abs(y - ys) + 0.75 * Math.abs(y - yt);
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        bestY = y;
      }
    }
    if (bestY < 0) throw new Error(`Circuit router: no lane available for wire ${wire.id}`);
    laneByWire.set(wire.id, bestY);
    placedLanes.push(bestY);
  }

  // --- Vertical trunk tracks per channel ------------------------------------
  const needsByChannel: TrackNeed[][] = Array.from({ length: channelCount }, () => []);
  const trackKey = (wireId: string, channel: number) => `${wireId}@${channel}`;

  for (const wire of model.wires) {
    const { s, t, ys, yt } = wireEnds(wire);
    if (t === s - 1) continue;
    if (t === s + 1) {
      if (ys !== yt) {
        needsByChannel[s]!.push({
          wireId: wire.id,
          channel: s,
          kind: 'entry',
          yMin: Math.min(ys, yt),
          yMax: Math.max(ys, yt),
          bound: 0,
          xrel: 0,
        });
      }
      continue;
    }
    if (t > s + 1) {
      const lane = laneByWire.get(wire.id)!;
      if (lane !== ys) {
        needsByChannel[s]!.push({
          wireId: wire.id,
          channel: s,
          kind: 'exit',
          yMin: Math.min(ys, lane),
          yMax: Math.max(ys, lane),
          bound: 0,
          xrel: 0,
        });
      }
      if (lane !== yt) {
        needsByChannel[t - 1]!.push({
          wireId: wire.id,
          channel: t - 1,
          kind: 'entry',
          yMin: Math.min(lane, yt),
          yMax: Math.max(lane, yt),
          bound: 0,
          xrel: 0,
        });
      }
    }
  }

  const channelGaps: number[] = [];
  const trackXRel = new Map<string, number>();

  for (let c = 0; c < channelCount; c += 1) {
    const obstacles = obstaclesByChannel[c]!;
    for (const need of needsByChannel[c]!) {
      let bound = -TRACK_RIGHT;
      for (const ob of obstacles) {
        const top = ob.y - 2;
        const bottom = ob.y + ob.height + 2;
        if (need.yMax >= top && need.yMin <= bottom) {
          bound = Math.min(bound, ob.xrel - LABEL_CLEAR);
        }
      }
      need.bound = bound;
    }
    const sorted = [...needsByChannel[c]!].sort(
      (a, b) => b.bound - a.bound || a.yMin - b.yMin || a.yMax - b.yMax,
    );
    let prev = Number.POSITIVE_INFINITY;
    let leftmost = 0;
    for (const need of sorted) {
      const xrel = prev === Number.POSITIVE_INFINITY ? need.bound : Math.min(need.bound, prev - TRACK_PITCH);
      need.xrel = xrel;
      prev = xrel;
      leftmost = Math.min(leftmost, xrel);
      trackXRel.set(trackKey(need.wireId, c), xrel);
    }

    let gap = Math.max(MIN_CHANNEL_GAP, LABEL_RIGHT_INSET + maxForwardLabelW[c]! + 4);
    if (sorted.length > 0) gap = Math.max(gap, Math.ceil(-leftmost + TRACK_START));
    for (const ob of obstacles) {
      if (!ob.forward) {
        // Feedback label sits at the right edge of its channel.
        gap = Math.max(gap, REVERSE_INSET + ob.width + TRACK_START);
      }
    }
    // Keep the label zone clear of the previous column at minimum.
    channelGaps.push(Math.ceil(gap));
  }

  // --- Stage columns ---------------------------------------------------------
  const colX: number[] = [];
  colX[0] = WORLD_PAD_X;
  for (let stage = 0; stage < maxStage; stage += 1) {
    colX[stage + 1] = colX[stage]! + columns[stage]!.width + channelGaps[stage]!;
  }
  for (const block of model.blocks) {
    blocks[block.id]!.x = colX[block.stage]!;
  }

  const ports: Record<string, Point> = {};
  for (const block of model.blocks) {
    const box = blocks[block.id]!;
    for (const port of [...blockPorts(model, block.id, 'in'), ...blockPorts(model, block.id, 'out')]) {
      ports[port.id] = {
        x: Math.round(box.x + (port.edge === 'left' ? 0 : block.width)),
        y: portY[port.id]!,
      };
    }
  }

  // --- Wire paths ------------------------------------------------------------
  const pointsByWire = new Map<string, Point[]>();
  for (const wire of model.wires) {
    const { fromPort, toPort, s, t, ys, yt } = wireEnds(wire);
    const source = ports[fromPort]!;
    const dest = ports[toPort]!;
    const raw: Point[] = [];

    if (t === s - 1) {
      const turnX = source.x - 2;
      raw.push({ x: source.x, y: ys });
      if (ys !== yt) {
        raw.push({ x: turnX, y: ys }, { x: turnX, y: yt });
      }
      raw.push({ x: dest.x, y: yt });
    } else if (t === s + 1) {
      if (ys === yt) {
        raw.push({ x: source.x, y: ys }, { x: dest.x, y: yt });
      } else {
        const tx = colX[t]! + trackXRel.get(trackKey(wire.id, s))!;
        raw.push(
          { x: source.x, y: ys },
          { x: tx, y: ys },
          { x: tx, y: yt },
          { x: dest.x, y: yt },
        );
      }
    } else {
      const lane = laneByWire.get(wire.id)!;
      raw.push({ x: source.x, y: ys });
      if (lane !== ys) {
        const tx = colX[s + 1]! + trackXRel.get(trackKey(wire.id, s))!;
        raw.push({ x: tx, y: ys }, { x: tx, y: lane });
      }
      if (lane !== yt) {
        const tx = colX[t]! + trackXRel.get(trackKey(wire.id, t - 1))!;
        raw.push({ x: tx, y: lane }, { x: tx, y: yt });
      }
      raw.push({ x: dest.x, y: yt });
    }

    const simplified = simplifyOrthogonal(raw.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
    pointsByWire.set(wire.id, simplified);
  }

  // --- Crossings -> hop arcs on horizontal segments ---------------------------
  const allSegments: Segment[] = [];
  for (const wire of model.wires) {
    allSegments.push(...wireSegments(wire.id, pointsByWire.get(wire.id)!));
  }
  const horizontal = allSegments.filter((segment) => segment.horizontal);
  const vertical = allSegments.filter((segment) => !segment.horizontal);
  const hopsByWire = new Map<string, Point[]>();
  for (const h of horizontal) {
    const minX = Math.min(h.x1, h.x2);
    const maxX = Math.max(h.x1, h.x2);
    for (const v of vertical) {
      if (v.wireId === h.wireId) continue;
      const minY = Math.min(v.y1, v.y2);
      const maxY = Math.max(v.y1, v.y2);
      const x = v.x1;
      const y = h.y1;
      if (x <= minX + HOP_RADIUS + 1 || x >= maxX - HOP_RADIUS - 1) continue;
      if (y <= minY + HOP_RADIUS + 1 || y >= maxY - HOP_RADIUS - 1) continue;
      const list = hopsByWire.get(h.wireId) ?? [];
      list.push({ x, y });
      hopsByWire.set(h.wireId, list);
    }
  }

  // --- Labels ----------------------------------------------------------------
  const labels: Record<string, RoutedLabel> = {};
  for (const wire of model.wires) {
    const { s, t, yt } = wireEnds(wire);
    const size = labelBoxSize(wire.label);
    if (t === s - 1) {
      labels[wire.id] = {
        x: Math.round(colX[s]! - REVERSE_INSET - size.width),
        y: Math.round(yt - size.height / 2),
        width: size.width,
        height: size.height,
        wireY: yt,
      };
    } else {
      labels[wire.id] = {
        x: Math.round(colX[t]! - LABEL_RIGHT_INSET - size.width),
        y: Math.round(yt - size.height / 2),
        width: size.width,
        height: size.height,
        wireY: yt,
      };
    }
  }

  // --- World bounds ----------------------------------------------------------
  let maxWireX = 0;
  let maxWireY = 0;
  for (const wire of model.wires) {
    for (const point of pointsByWire.get(wire.id)!) {
      maxWireX = Math.max(maxWireX, point.x);
      maxWireY = Math.max(maxWireY, point.y);
    }
  }
  const maxBlockRight = Math.max(
    ...Object.values(blocks).map((block) => block.x + block.width),
  );
  const maxLabelBottom = Math.max(
    ...Object.values(labels).map((label) => label.y + label.height),
  );
  const width = Math.ceil(Math.max(maxBlockRight, maxWireX) + WORLD_PAD_X);
  const height = Math.ceil(
    Math.max(bottomOfBlocks, maxWireY + 4, maxLabelBottom) + WORLD_PAD_Y,
  );

  // --- Routed wires ----------------------------------------------------------
  const wires: Record<string, RoutedWire> = {};
  for (const wire of model.wires) {
    const rawHops = (hopsByWire.get(wire.id) ?? []).sort((a, b) => a.y - b.y || a.x - b.x);
    const hops: Point[] = [];
    for (const hop of rawHops) {
      const prev = hops[hops.length - 1];
      if (prev && Math.abs(prev.y - hop.y) < 0.5 && Math.abs(prev.x - hop.x) < 0.5) {
        continue;
      }
      hops.push({ x: round1(hop.x), y: round1(hop.y) });
    }
    wires[wire.id] = {
      id: wire.id,
      points: pointsByWire.get(wire.id)!,
      hops,
      label: labels[wire.id]!,
    };
  }

  // --- Junction dots at fan-out branch points --------------------------------
  const junctions: RoutedJunction[] = [];
  for (const portId of model.junctions) {
    const port = model.portById[portId]!;
    const origin = ports[portId]!;
    const outgoing = model.wires.filter((wire) => `${wire.from.block}.${wire.from.port}` === portId);
    const turnXs = [
      ...new Set(
        outgoing
          .map((wire) => pointsByWire.get(wire.id)![1]?.x)
          .filter((x): x is number => typeof x === 'number' && x > origin.x + 0.5),
      ),
    ].sort((a, b) => a - b);
    if (turnXs.length === 0) {
      junctions.push({ portId, block: port.block, x: origin.x, y: origin.y });
    } else {
      // The shared stub splits at each branch point; the last turn is the end
      // of the stub and needs no junction dot.
      for (const x of turnXs.slice(0, Math.max(1, turnXs.length - 1))) {
        junctions.push({ portId, block: port.block, x, y: origin.y });
      }
    }
  }

  return {
    key: model.layoutKey,
    width,
    height,
    blocks,
    ports,
    wires,
    junctions,
  };
}

const layoutCache = new Map<string, Promise<CircuitLayout>>();

/**
 * Memoized layout per structural key (config + expanded blocks).
 * Live simulation values never invalidate the layout.
 */
export function layoutCircuitCached(model: CircuitModel): Promise<CircuitLayout> {
  const key = model.layoutKey;
  let pending = layoutCache.get(key);
  if (!pending) {
    pending = layoutCircuit(model);
    layoutCache.set(key, pending);
    pending.catch(() => layoutCache.delete(key));
  }
  return pending;
}

export function clearCircuitLayoutCache(): void {
  layoutCache.clear();
}

// ---------------------------------------------------------------------------
// Path builder with hop arcs (shared by renderer and tests)
// ---------------------------------------------------------------------------

export function wirePath(wire: Pick<RoutedWire, 'points' | 'hops'>, radius = HOP_RADIUS): string {
  const { points, hops } = wire;
  if (points.length === 0) return '';
  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index]!;
    const b = points[index + 1]!;
    const horizontal = Math.abs(a.y - b.y) < 0.01;
    if (horizontal) {
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      const segHops = hops
        .filter((hop) => Math.abs(hop.y - a.y) < 0.5 && hop.x > minX + radius && hop.x < maxX - radius)
        .sort((p, q) => (b.x >= a.x ? p.x - q.x : q.x - p.x));
      for (const hop of segHops) {
        const left = hop.x - radius;
        const right = hop.x + radius;
        if (b.x > a.x) {
          d += ` L ${left} ${a.y} A ${radius} ${radius} 0 0 1 ${right} ${a.y}`;
        } else {
          d += ` L ${right} ${a.y} A ${radius} ${radius} 0 0 0 ${left} ${a.y}`;
        }
      }
    }
    d += ` L ${b.x} ${b.y}`;
  }
  return d;
}

/** Fixed dimensions used by tests and the renderer. */
export const CIRCUIT_LAYOUT_METRICS = {
  nodeGap: NODE_GAP,
  worldPadX: WORLD_PAD_X,
  worldPadY: WORLD_PAD_Y,
  blockClear: BLOCK_CLEAR,
  labelClear: LABEL_CLEAR,
  labelRightInset: LABEL_RIGHT_INSET,
  reverseInset: REVERSE_INSET,
  trackStart: TRACK_START,
  trackPitch: TRACK_PITCH,
  laneGap: LANE_GAP,
  hopRadius: HOP_RADIUS,
  labelFontSize: WIRE_LABEL_FONT_SIZE,
  labelHeight: WIRE_LABEL_HEIGHT,
  labelPadX: WIRE_LABEL_PAD_X,
  geometry: CIRCUIT_GEOM,
  addressBusBits: ADDRESS_BUS_BITS,
} as const;

export type { CircuitBlock, CircuitPort };
