import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  ADDRESS_BUS_BITS,
  buildCircuitModel,
  CIRCUIT_GEOM,
  portCenterY,
  type BlockId,
  type CircuitBlock,
  type CircuitModel,
  type CircuitPort,
  type CircuitWire,
  type SignalGroup,
} from '../../core';
import { describeCycle } from '../describe';
import { formatSpeed, speedToSlider } from '../format';
import {
  layoutCircuitCached,
  wirePath,
  type CircuitLayout,
  type Point,
} from '../circuitLayout';
import type { SimulatorController } from '../useSimulator';
import {
  CloseIcon,
  CollapseIcon,
  LayersIcon,
  PauseIcon,
  PlayIcon,
  ResetIcon,
  StepIcon,
} from './icons';

// ---------------------------------------------------------------------------
// Signal-group palette: colour is only used on the wire jacket and label tint.
// The wire core itself is always bright blue (1) or grey (0).
// ---------------------------------------------------------------------------

export const SIGNAL_GROUP_COLORS: Record<SignalGroup, string> = {
  request: '#fb923c',
  command: '#c084fc',
  address: '#34d399',
  refresh: '#f472b6',
  status: '#facc15',
};

export const SIGNAL_GROUP_LABELS: Record<SignalGroup, string> = {
  request: 'Request',
  command: 'Command',
  address: 'Address',
  refresh: 'Refresh',
  status: 'Status',
};

const GROUP_ORDER: SignalGroup[] = ['request', 'command', 'address', 'refresh', 'status'];

/** Above this clock rate the travelling pulse + flashes switch to colour-only updates. */
export const PULSE_MAX_CPS = 12;

/** Sequential blocks that flash on a rising clock edge. */
const CLOCKED_BLOCKS: BlockId[] = ['fsm', 'counter', 'timer', 'memory'];

const FF_BLOCKS = new Set<BlockId>(CLOCKED_BLOCKS);
const WIDE_BLOCK_IDS: BlockId[] = ['mux', 'decoder'];

const FIT = { side: 18, top: 56, bottom: 58 } as const;
const MAX_SCALE = 3.2;
const MINIMAP_W = 176;
const MINIMAP_H = 84;

// ---------------------------------------------------------------------------
// Camera helpers
// ---------------------------------------------------------------------------

interface Camera {
  x: number;
  y: number;
  scale: number;
}

interface ViewSize {
  w: number;
  h: number;
}

function availableArea(size: ViewSize): { x: number; y: number; w: number; h: number } {
  return {
    x: FIT.side,
    y: FIT.top,
    w: Math.max(120, size.w - FIT.side * 2),
    h: Math.max(120, size.h - FIT.top - FIT.bottom),
  };
}

export function fitCamera(layout: Pick<CircuitLayout, 'width' | 'height'>, size: ViewSize): Camera {
  const area = availableArea(size);
  const scale = Math.min(area.w / layout.width, area.h / layout.height);
  return {
    x: layout.width / 2 - (area.x + area.w / 2) / scale,
    y: layout.height / 2 - (area.y + area.h / 2) / scale,
    scale,
  };
}

function blockCamera(block: { x: number; y: number; width: number; height: number }, size: ViewSize): Camera {
  const area = availableArea(size);
  const scale = Math.min(MAX_SCALE, area.w / (block.width + 84), area.h / (block.height + 84));
  const cx = block.x + block.width / 2;
  const cy = block.y + block.height / 2;
  return {
    x: cx - (area.x + area.w / 2) / scale,
    y: cy - (area.y + area.h / 2) / scale,
    scale,
  };
}

function zoomAround(cam: Camera, px: number, py: number, factor: number, minScale: number): Camera {
  const scale = Math.min(MAX_SCALE, Math.max(minScale, cam.scale * factor));
  const wx = cam.x + px / cam.scale;
  const wy = cam.y + py / cam.scale;
  return { scale, x: wx - px / scale, y: wy - py / scale };
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
  );
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

// ---------------------------------------------------------------------------
// Standard logic gate glyphs (world coordinates)
// ---------------------------------------------------------------------------

type GlyphKind = 'and' | 'or' | 'nand' | 'nor' | 'xor' | 'not' | 'buf' | 'dff' | 'mux' | 'dec' | 'pin' | 'led';

interface GlyphProps {
  kind: GlyphKind;
  x: number;
  y: number;
  w: number;
  h: number;
  on?: boolean;
}

function GateGlyph({ kind, x, y, w, h, on = false }: GlyphProps) {
  const stroke = on ? 'var(--gl-on)' : 'var(--gl-ink)';
  const fill = on ? 'var(--gl-on-soft)' : 'var(--gl-fill)';
  const common = { stroke, fill, strokeWidth: 1.7, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  const bubble = kind === 'not' || kind === 'nand' || kind === 'nor';
  const r = h * 0.17;
  const bodyW = bubble ? w - r * 2 : w;
  const cy = y + h / 2;
  let body: ReactNode;
  let outputX = x + w;
  if (kind === 'and' || kind === 'nand' || kind === 'not') {
    if (kind === 'not') {
      body = <path d={`M ${x} ${y} L ${x + bodyW} ${cy} L ${x} ${y + h} Z`} {...common} />;
    } else {
      const arc = h / 2;
      body = (
        <path
          d={`M ${x} ${y} H ${x + bodyW * 0.48} A ${arc} ${arc} 0 0 1 ${x + bodyW * 0.48} ${y + h} H ${x} Z`}
          {...common}
        />
      );
    }
  } else if (kind === 'or' || kind === 'nor' || kind === 'xor') {
    body = (
      <>
        {kind === 'xor' ? (
          <path
            d={`M ${x - bodyW * 0.1} ${y} Q ${x + bodyW * 0.16} ${cy} ${x - bodyW * 0.1} ${y + h}`}
            fill="none"
            stroke={stroke}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        ) : null}
        <path
          d={`M ${x} ${y} Q ${x + bodyW * 0.56} ${y} ${x + bodyW} ${cy} Q ${x + bodyW * 0.56} ${y + h} ${x} ${y + h} Q ${x + bodyW * 0.3} ${cy} ${x} ${y} Z`}
          {...common}
        />
      </>
    );
  } else if (kind === 'buf') {
    body = <path d={`M ${x} ${y} L ${x + w} ${cy} L ${x} ${y + h} Z`} {...common} />;
  } else if (kind === 'dff') {
    body = (
      <>
        <rect x={x} y={y} width={w} height={h} rx={2.5} {...common} />
        <path
          d={`M ${x} ${y + h * 0.36} l ${h * 0.2} ${h * 0.14} l ${-h * 0.2} ${h * 0.14}`}
          fill="none"
          stroke={stroke}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <path d={`M ${x - 5} ${y + h * 0.24} H ${x}`} stroke={stroke} strokeWidth={1.6} fill="none" />
        <path d={`M ${x + w} ${y + h * 0.28} H ${x + w + 6} M ${x + w} ${y + h * 0.74} H ${x + w + 6}`} stroke={stroke} strokeWidth={1.6} fill="none" />
      </>
    );
    outputX = x + w + 6;
  } else if (kind === 'mux') {
    body = <path d={`M ${x} ${y} L ${x + w} ${y} L ${x + w - w * 0.2} ${y + h} L ${x + w * 0.2} ${y + h} Z`} {...common} />;
  } else if (kind === 'dec') {
    body = (
      <>
        <rect x={x} y={y} width={w} height={h} rx={2.5} {...common} />
        {[0.2, 0.5, 0.8].map((fy) => (
          <path key={fy} d={`M ${x - 6} ${y + h * fy} H ${x}`} stroke={stroke} strokeWidth={1.6} fill="none" />
        ))}
        {[0.18, 0.4, 0.62, 0.84].map((fy) => (
          <path key={fy} d={`M ${x + w} ${y + h * fy} H ${x + w + 7}`} stroke={stroke} strokeWidth={1.6} fill="none" />
        ))}
      </>
    );
    outputX = x + w + 7;
  } else if (kind === 'pin') {
    body = (
      <path
        d={`M ${x} ${y + h * 0.28} L ${x + w - h * 0.34} ${y} L ${x + w} ${cy} L ${x + w - h * 0.34} ${y + h} L ${x} ${y + h * 0.72} Z`}
        stroke={stroke}
        fill={fill}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
    );
  } else {
    body = (
      <>
        <circle cx={x + w / 2} cy={cy} r={h / 2 - 2} stroke={stroke} fill={fill} strokeWidth={1.7} />
        {on ? (
          <path
            d={`M ${x + w / 2 + h / 2 + 1} ${cy} h 5 M ${x + w / 2 - h / 2 - 1} ${cy} h -5 M ${x + w / 2} ${cy - h / 2 - 1} v -4`}
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        ) : null}
      </>
    );
  }
  return (
    <g>
      {body}
      {bubble ? <circle cx={bodyW + x + r} cy={cy} r={r} stroke={stroke} fill={fill} strokeWidth={1.6} /> : null}
      <line x1={outputX} y1={cy} x2={outputX + 3} y2={cy} stroke={stroke} strokeWidth={1.6} />
    </g>
  );
}

function hasOne(bits: Array<0 | 1> | undefined): boolean {
  return Boolean(bits && bits.some((bit) => bit === 1));
}

function spread(count: number, areaX: number, areaW: number, glyphW: number): number[] {
  if (count <= 1) return [areaX + (areaW - glyphW) / 2];
  const step = (areaW - glyphW) / (count - 1);
  return Array.from({ length: count }, (_, index) => areaX + step * index);
}

// ---------------------------------------------------------------------------
// Block schematic band: real gate symbols driven by live netlist values
// ---------------------------------------------------------------------------

function BlockSchematic({ model, block }: { model: CircuitModel; block: CircuitBlock }) {
  const bandX = block.x + 10;
  const bandY = block.y + CIRCUIT_GEOM.header;
  const bandW = block.width - 20;
  const bandH = block.schematicHeight;
  const nets = model.nets;
  const status = model.status;
  const glyphH = 24;
  const gy = bandY + Math.round((bandH - glyphH) / 2);

  if (block.kind === 'mux') {
    const port = model.portById['mux.A'];
    const bits = port?.bits ?? [];
    if (!block.expanded) {
      const bit = bits[0] ?? 0;
      return (
        <g className="gl-schematic">
          <GateGlyph kind="mux" x={bandX + 6} y={bandY + 9} w={40} h={22} on={bit === 1} />
          <text className="gl-band-text" x={bandX + 56} y={bandY + 24}>
            {`A0 = ${bit}`}
          </text>
          <text className="gl-band-hint" x={bandX + bandW - 2} y={bandY + 24} textAnchor="end">
            ▸
          </text>
          <text className="gl-band-sub" x={bandX + 8} y={bandY + 47}>
            {`×${ADDRESS_BUS_BITS} bits`}
          </text>
        </g>
      );
    }
    return (
      <g className="gl-schematic">
        {Array.from({ length: ADDRESS_BUS_BITS }, (_, index) => {
          const bit = bits[index] ?? 0;
          const rowY = bandY + 12 + index * CIRCUIT_GEOM.schematicMuxRow;
          return (
            <g key={index}>
              <GateGlyph kind="mux" x={bandX + 4} y={rowY + 1} w={34} h={17} on={bit === 1} />
              <text className={`gl-band-row ${bit === 1 ? 'is-on' : ''}`} x={bandX + 48} y={rowY + 15}>
                {`A${index} = ${bit}`}
                {index >= model.muxBitCount ? (
                  <tspan className="gl-band-ext"> (ext)</tspan>
                ) : null}
              </text>
            </g>
          );
        })}
      </g>
    );
  }

  if (block.kind === 'decoder') {
    const words = nets.decoder.wordLines;
    if (!block.expanded) {
      return (
        <g className="gl-schematic">
          <GateGlyph kind="dec" x={bandX + 8} y={bandY + 8} w={40} h={22} on={hasOne(words)} />
          <text className="gl-band-text" x={bandX + 58} y={bandY + 24}>
            {`WL0–${model.rowCount - 1}`}
          </text>
          <text className="gl-band-hint" x={bandX + bandW - 2} y={bandY + 24} textAnchor="end">
            ▸
          </text>
          <text className="gl-band-sub" x={bandX + 8} y={bandY + 47}>
            {`×${model.rowCount} word lines`}
          </text>
        </g>
      );
    }
    return (
      <g className="gl-schematic">
        {Array.from({ length: model.rowCount }, (_, index) => {
          const bit = words[index] ?? 0;
          const rowY = bandY + CIRCUIT_GEOM.schematicDecoderTop + index * CIRCUIT_GEOM.schematicDecoderRow;
          return (
            <g key={index}>
              <GateGlyph kind="and" x={bandX + 4} y={rowY + 1} w={30} h={15} on={bit === 1} />
              <text className={`gl-band-row ${bit === 1 ? 'is-on' : ''}`} x={bandX + 48} y={rowY + 15}>
                {`WL${index}`}
              </text>
              <line
                x1={bandX + 40}
                y1={rowY + 8.5}
                x2={bandX + 44}
                y2={rowY + 8.5}
                stroke={bit === 1 ? 'var(--gl-on)' : 'var(--gl-ink)'}
                strokeWidth={1.6}
              />
            </g>
          );
        })}
      </g>
    );
  }

  switch (block.kind) {
    case 'cpu': {
      const xs = spread(4, bandX + 4, bandW - 8, 24);
      const on = [nets.arbiter.cpuReq === 1, model.portById['cpu.rw']?.bits[0] === 1, hasOne(model.portById['cpu.addr']?.bits), hasOne(model.portById['cpu.data']?.bits)];
      return (
        <g className="gl-schematic">
          {xs.map((x, index) => (
            <GateGlyph key={index} kind="buf" x={x} y={gy} w={24} h={glyphH} on={on[index]} />
          ))}
        </g>
      );
    }
    case 'timer':
      return (
        <g className="gl-schematic">
          <path
            d={`M ${bandX + 2} ${gy + 14} v -8 h 9 v 16 h 9 v -16 h 9 v 16 h 9 v -8`}
            fill="none"
            stroke="var(--gl-ink)"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <GateGlyph kind="dff" x={bandX + 64} y={gy} w={28} h={glyphH} on={nets.arbiter.refreshPending === 1} />
          <GateGlyph kind="dff" x={bandX + 108} y={gy} w={28} h={glyphH} on={nets.arbiter.refreshEnabled === 1} />
        </g>
      );
    case 'counter': {
      const q = nets.counter.bits.map((item) => item.q);
      const xs = spread(4, bandX + 8, bandW - 42, 26);
      return (
        <g className="gl-schematic">
          {xs.map((x, index) => (
            <GateGlyph key={index} kind="dff" x={x} y={gy} w={26} h={glyphH} on={q[index] === 1} />
          ))}
        </g>
      );
    }
    case 'arbiter':
      return (
        <g className="gl-schematic">
          <GateGlyph kind="not" x={bandX + 4} y={gy} w={24} h={glyphH} on={nets.arbiter.refreshEnabled === 0} />
          <GateGlyph kind="nand" x={bandX + 40} y={gy} w={30} h={glyphH} on={nets.arbiter.grantRefresh === 1} />
          <GateGlyph kind="and" x={bandX + 82} y={gy} w={28} h={glyphH} on={nets.arbiter.grantCpu === 1} />
          <GateGlyph kind="or" x={bandX + 118} y={gy} w={28} h={glyphH} on={nets.arbiter.anyReq === 1} />
        </g>
      );
    case 'fsm':
      return (
        <g className="gl-schematic">
          <GateGlyph kind="dff" x={bandX + 8} y={gy} w={30} h={glyphH} on={nets.arbiter.stateBusy === 1} />
          <GateGlyph kind="dff" x={bandX + 46} y={gy} w={30} h={glyphH} on={nets.counter.incrementPulse === 1} />
          <GateGlyph kind="and" x={bandX + 88} y={gy} w={28} h={glyphH} on={nets.decoder.valid === 1} />
          <GateGlyph kind="or" x={bandX + 124} y={gy} w={28} h={glyphH} on={nets.arbiter.stateBusy === 1} />
        </g>
      );
    case 'select': {
      const sel = [
        nets.mux.select.row,
        nets.mux.select.col,
        nets.mux.select.ref,
        nets.mux.select.mode,
      ];
      return (
        <g className="gl-schematic">
          <GateGlyph kind="dec" x={bandX + 10} y={gy} w={54} h={glyphH} on={hasOne(sel)} />
          <GateGlyph kind="not" x={bandX + 80} y={gy} w={24} h={glyphH} on={sel[3] === 1} />
          <GateGlyph kind="and" x={bandX + 116} y={gy} w={28} h={glyphH} on={sel[0] === 1 || sel[1] === 1} />
        </g>
      );
    }
    case 'encoder': {
      const xs = spread(4, bandX + 6, bandW - 12, 26);
      const on = [
        nets.encoder.rasN === 1,
        nets.encoder.casN === 1,
        nets.encoder.weN === 1,
        nets.encoder.csN === 1,
      ];
      return (
        <g className="gl-schematic">
          {xs.map((x, index) => (
            <GateGlyph key={index} kind="nand" x={x} y={gy} w={26} h={glyphH} on={on[index]} />
          ))}
        </g>
      );
    }
    case 'status': {
      const xs = [bandX + 4, bandX + 40, bandX + 77, bandX + 114];
      return (
        <g className="gl-schematic">
          <GateGlyph kind="and" x={xs[0]!} y={gy} w={28} h={glyphH} on={status.active === 1} />
          <GateGlyph kind="and" x={xs[1]!} y={gy} w={28} h={glyphH} on={status.refreshing === 1} />
          <GateGlyph kind="or" x={xs[2]!} y={gy} w={28} h={glyphH} on={status.busy === 1} />
          <GateGlyph kind="not" x={xs[3]!} y={gy} w={24} h={glyphH} on={status.ready === 1} />
        </g>
      );
    }
    case 'pins': {
      const xs = spread(4, bandX + 6, bandW - 12, 30);
      const on = [
        nets.encoder.rasN === 1,
        nets.encoder.casN === 1,
        nets.encoder.weN === 1,
        nets.encoder.csN === 1,
      ];
      return (
        <g className="gl-schematic">
          {xs.map((x, index) => (
            <GateGlyph key={index} kind="pin" x={x} y={gy} w={30} h={glyphH} on={on[index]} />
          ))}
        </g>
      );
    }
    case 'pinsStatus': {
      const xs = spread(4, bandX + 6, bandW - 12, 24);
      const on = [status.busy === 1, status.active === 1, status.refreshing === 1, status.ready === 1];
      return (
        <g className="gl-schematic">
          {xs.map((x, index) => (
            <GateGlyph key={index} kind="led" x={x} y={gy} w={22} h={glyphH} on={on[index]} />
          ))}
        </g>
      );
    }
    case 'pinsAddr': {
      const on = hasOne(model.portById['mux.A']?.bits);
      return (
        <g className="gl-schematic">
          <GateGlyph kind="pin" x={bandX + 16} y={gy} w={bandW - 32} h={glyphH} on={on} />
          {Array.from({ length: 6 }, (_, index) => {
            const x = bandX + 24 + index * ((bandW - 48) / 5);
            return (
              <line
                key={index}
                x1={x}
                y1={gy + glyphH + 3}
                x2={x - 4}
                y2={gy + glyphH - 3}
                stroke="var(--gl-ink)"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
            );
          })}
        </g>
      );
    }
    default: {
      // Memory array: 8 x 4 cell grid with the word-line row and data column lit.
      const rows = 4;
      const cols = 8;
      const gap = 4;
      const cellW = Math.min(16, (bandW - 8 - gap * (cols - 1)) / cols);
      const cellH = Math.min(16, (bandH - 16 - gap * (rows - 1)) / rows);
      const gridW = cols * cellW + (cols - 1) * gap;
      const gridH = rows * cellH + (rows - 1) * gap;
      const gx = bandX + Math.round((bandW - gridW) / 2);
      const gridY = bandY + Math.round((bandH - gridH) / 2);
      const activeRowBits = nets.decoder.wordLines;
      const open = nets.decoder.valid === 1;
      return (
        <g className="gl-schematic">
          {Array.from({ length: rows }, (_, r) =>
            Array.from({ length: cols }, (_, c) => {
              const rowLine = activeRowBits[r * (cols / 2)];
              const litRow = open && rowLine === 1;
              const litCol = litRow && c === Math.min(cols - 1, nets.decoder.inputBits[0] ?? 0);
              return (
                <rect
                  key={`${r}-${c}`}
                  x={gx + c * (cellW + gap)}
                  y={gridY + r * (cellH + gap)}
                  width={cellW}
                  height={cellH}
                  rx={2.5}
                  fill={litCol ? 'var(--gl-on)' : litRow ? 'var(--gl-on-soft)' : 'var(--gl-fill)'}
                  stroke={litRow ? 'var(--gl-on)' : 'var(--gl-ink)'}
                  strokeWidth={1.5}
                />
              );
            }),
          )}
        </g>
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Blocks, ports, wires
// ---------------------------------------------------------------------------

function portOn(port: CircuitPort): boolean {
  return hasOne(port.bits);
}

function wireAria(wire: CircuitWire, model: CircuitModel): string {
  const from = model.blocks.find((block) => block.id === wire.from.block)?.title ?? wire.from.block;
  const to = model.blocks.find((block) => block.id === wire.to.block)?.title ?? wire.to.block;
  const value = wire.bus
    ? `0x${wire.value.toString(16).toUpperCase()} (${wire.width} bits)`
    : wire.value === 1
      ? '1 HIGH'
      : '0 LOW';
  return `${wire.label}: ${from} to ${to}, ${value}, ${SIGNAL_GROUP_LABELS[wire.group]} group`;
}

interface BlockNodeProps {
  model: CircuitModel;
  block: CircuitBlock;
  layout: CircuitLayout;
  pulse: PulseState | null;
  pulseMs: number;
  focused: boolean;
}

function BlockNode({ model, block, layout, pulse, pulseMs, focused }: BlockNodeProps) {
  const box = layout.blocks[block.id] ?? { id: block.id, x: 0, y: 0, width: block.width, height: block.height };
  const ports = model.ports.filter((port) => port.block === block.id);
  const isFf = FF_BLOCKS.has(block.id);
  const isDest = pulse?.dests.includes(block.id) === true;
  const showPulse = pulse !== null;
  const wide = block.wide !== undefined;
  return (
    <g
      className={`gl-block ${focused ? 'is-focused' : ''} ${wide ? 'is-wide' : ''}`}
      data-block={block.id}
    >
      <title>{`${block.title} — ${block.subtitle}`}</title>
      <rect
        className="gl-block-card"
        x={box.x}
        y={box.y}
        width={box.width}
        height={box.height}
        rx={14}
      />
      <rect
        className="gl-block-band"
        x={box.x + 5}
        y={box.y + CIRCUIT_GEOM.header - 3}
        width={box.width - 10}
        height={block.schematicHeight + 2}
        rx={9}
      />
      <line
        x1={box.x}
        y1={box.y + CIRCUIT_GEOM.header}
        x2={box.x + box.width}
        y2={box.y + CIRCUIT_GEOM.header}
        className="gl-block-divider"
      />
      <g transform={`translate(${box.x} ${box.y})`}>
        <text className="gl-block-title" x={12} y={22}>
          {block.title}
        </text>
        {wide ? (
          <text className="gl-wide-badge" x={box.width - 10} y={22} textAnchor="end">
            {block.expanded ? '▾' : '▸'}
          </text>
        ) : null}
      </g>
      <BlockSchematic model={model} block={{ ...block, x: box.x, y: box.y }} />
      {ports.map((port) => {
        const point = layout.ports[port.id] ?? {
          x: box.x + (port.side === 'in' ? 0 : box.width),
          y: box.y + portCenterY(block, port.row),
        };
        const on = portOn(port);
        const labelX = port.side === 'in' ? box.x + 12 : box.x + box.width - 12;
        return (
          <g key={port.id} className="gl-port" data-side={port.side}>
            {port.terminal ? (
              <>
                <line
                  x1={port.side === 'in' ? point.x - 10 : point.x}
                  y1={point.y}
                  x2={port.side === 'in' ? point.x : point.x + 10}
                  y2={point.y}
                  className={`gl-pad-stub ${on ? 'is-one' : 'is-zero'}`}
                />
                <rect
                  className={`gl-pad ${on ? 'is-one' : 'is-zero'}`}
                  x={port.side === 'in' ? point.x - 17 : point.x + 3}
                  y={point.y - 6}
                  width={14}
                  height={12}
                  rx={3}
                />
                <circle cx={point.x} cy={point.y} r={2.6} className={`gl-pin ${on ? 'is-one' : 'is-zero'}`} />
              </>
            ) : (
              <circle cx={point.x} cy={point.y} r={3.4} className={`gl-pin ${on ? 'is-one' : 'is-zero'}`} />
            )}
            {port.terminal ? (
              <text
                className={`gl-port-label ${on ? 'is-one' : ''}`}
                x={labelX}
                y={point.y + 5.5}
                textAnchor={port.side === 'in' ? 'start' : 'end'}
              >
                {port.label}
              </text>
            ) : null}
          </g>
        );
      })}
      {showPulse && isFf ? (
        <rect
          key={`ff-${pulse.seq}`}
          className="gl-ff-flash"
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          rx={14}
        />
      ) : null}
      {showPulse && isDest ? (
        <rect
          key={`dest-${pulse.seq}`}
          className="gl-dest-glow"
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          rx={14}
          style={{ animationDelay: `${Math.round(pulseMs * 0.82)}ms` }}
        />
      ) : null}
    </g>
  );
}

interface PulseState {
  seq: number;
  wires: CircuitWire[];
  dests: BlockId[];
}

function WireLabel({ wire, at }: { wire: CircuitWire; at: CircuitLayout['wires'][string]['label'] }) {
  const { x, y, width, height, wireY } = at;
  return (
    <g className="gl-wire-label" data-group={wire.group} style={{ '--group': SIGNAL_GROUP_COLORS[wire.group] } as CSSProperties}>
      <rect x={x} y={y} width={width} height={height} rx={5} />
      <text x={x + width / 2} y={wireY + 5.6} textAnchor="middle">
        {wire.label}
      </text>
    </g>
  );
}

interface WireNodeProps {
  wire: CircuitWire;
  route: NonNullable<CircuitLayout['wires'][string]>;
}

/** Point where a bus slash tick sits: a little way along the first leg. */
function busSlashPoint(points: Point[]): { x: number; y: number; horizontal: boolean } | null {
  let travelled = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (len < 1) continue;
    const horizontal = Math.abs(b.y - a.y) < 0.01;
    if (travelled + len >= 46) {
      const remaining = 14 - travelled;
      if (remaining < 2 || remaining > len - 4) return null;
      return {
        x: horizontal ? a.x + Math.sign(b.x - a.x) * remaining : a.x,
        y: horizontal ? a.y : a.y + Math.sign(b.y - a.y) * remaining,
        horizontal,
      };
    }
    travelled += len;
  }
  return null;
}

function WireNode({ wire, route }: WireNodeProps) {
  const d = useMemo(() => wirePath(route), [route]);
  const on = wire.value !== 0;
  const slash = useMemo(
    () => (wire.width > 1 ? busSlashPoint(route.points) : null),
    [route.points, wire.width],
  );
  return (
    <g
      className={`gl-wire ${on ? 'is-one' : 'is-zero'}`}
      data-wire={wire.id}
      data-group={wire.group}
      style={
        {
          '--group': SIGNAL_GROUP_COLORS[wire.group],
          '--jacket': `color-mix(in srgb, ${SIGNAL_GROUP_COLORS[wire.group]} 34%, transparent)`,
        } as CSSProperties
      }
    >
      <path className="gl-jacket" d={d} />
      <path className="gl-core" d={d} />
      {slash ? (
        <line
          className="gl-bus-slash"
          x1={slash.horizontal ? slash.x - 4.5 : slash.x - 5}
          y1={slash.horizontal ? slash.y + 5.5 : slash.y - 4.5}
          x2={slash.horizontal ? slash.x + 4.5 : slash.x + 5}
          y2={slash.horizontal ? slash.y - 5.5 : slash.y + 4.5}
        />
      ) : null}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Bottom strip: which block drives which
// ---------------------------------------------------------------------------

function driversLine(model: CircuitModel): string {
  const active = model.wires.filter((wire) => wire.value !== 0);
  if (active.length === 0) return 'all wires LOW — no block is driving';
  const titles = new Map(model.blocks.map((block) => [block.id, block.title]));
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const wire of active) {
    const text = `${titles.get(wire.from.block) ?? wire.from.block} → ${titles.get(wire.to.block) ?? wire.to.block} (${wire.label})`;
    if (seen.has(text)) continue;
    seen.add(text);
    parts.push(text);
  }
  const shown = parts.slice(0, 4);
  return shown.join(' · ') + (parts.length > shown.length ? ` · +${parts.length - shown.length} more` : '');
}

// ---------------------------------------------------------------------------
// Overlay component
// ---------------------------------------------------------------------------

export interface GateLevelProps {
  sim: SimulatorController;
  onClose: () => void;
}

export function GateLevel({ sim, onClose }: GateLevelProps) {
  const { state } = sim;
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const reduced = usePrefersReducedMotion();

  const [size, setSize] = useState<ViewSize>({ w: 0, h: 0 });
  const [expanded, setExpanded] = useState({ mux: false, decoder: false });
  const [animate, setAnimate] = useState(true);
  const [layout, setLayout] = useState<CircuitLayout | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 });
  const [fitMode, setFitModeState] = useState(true);
  const fitModeRef = useRef(true);
  const [focusedBlock, setFocusedBlock] = useState<BlockId | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pulse, setPulse] = useState<PulseState | null>(null);
  const pendingFocusRef = useRef<BlockId | null>(null);
  const pulseSeqRef = useRef(0);
  const stepPulseRef = useRef(false);
  const prevRef = useRef<{ cycle: number; values: Map<string, number> }>({ cycle: state.cycle, values: new Map() });
  const layoutKeyRef = useRef<string>('');

  const setFitMode = useCallback((value: boolean) => {
    fitModeRef.current = value;
    setFitModeState(value);
  }, []);

  const model = useMemo(
    () => buildCircuitModel(state, { expandMux: expanded.mux, expandDecoder: expanded.decoder }),
    [state, expanded.mux, expanded.decoder],
  );
  const layoutKey = model.layoutKey;

  // --- Container size --------------------------------------------------------
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) => {
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        return prev.w === w && prev.h === h ? prev : { w, h };
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // --- Layout (memoized ELK per structural key; never per cycle) -------------
  useEffect(() => {
    let cancelled = false;
    layoutCircuitCached(model).then((next) => {
      if (cancelled) return;
      layoutKeyRef.current = next.key;
      setLayout(next);
    });
    return () => {
      cancelled = true;
    };
  }, [layoutKey, model]);

  // --- Camera: fit / pending focus when layout or viewport changes -----------
  useEffect(() => {
    if (!layout || size.w === 0 || size.h === 0) return;
    if (layout.key !== layoutKey) return;
    const pending = pendingFocusRef.current;
    if (pending) {
      const box = layout.blocks[pending];
      if (box) {
        pendingFocusRef.current = null;
        fitModeRef.current = false;
        setFitModeState(false);
        setFocusedBlock(pending);
        setCamera(blockCamera(box, size));
        return;
      }
    }
    if (fitModeRef.current) setCamera(fitCamera(layout, size));
  }, [layout, layoutKey, size]);

  // --- Scroll lock, initial focus, focus restore -----------------------------
  useEffect(() => {
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      document.documentElement.style.overflow = previousOverflow;
    };
  }, []);

  // --- Pulse timing ----------------------------------------------------------
  const pulseMs = Math.min(700, Math.max(120, Math.round((1000 / Math.max(sim.speed, 0.5)) * 0.8)));

  const stepWithPulse = useCallback(() => {
    stepPulseRef.current = true;
    sim.stepOnce();
  }, [sim]);

  useEffect(() => {
    const prev = prevRef.current;
    const values = new Map(model.wires.map((wire) => [wire.id, wire.value] as const));
    if (model.cycle === prev.cycle) {
      prevRef.current = { cycle: prev.cycle, values };
      return;
    }
    const cycleAdvanced = model.cycle > prev.cycle;
    const animateNow = animate && !reduced && cycleAdvanced && sim.speed <= PULSE_MAX_CPS;
    const changed: CircuitWire[] = [];
    if (animateNow && prev.values.size > 0) {
      for (const wire of model.wires) {
        const before = prev.values.get(wire.id);
        if (before !== undefined && before !== wire.value) changed.push(wire);
      }
    }
    prevRef.current = { cycle: model.cycle, values };
    if (!animateNow) {
      stepPulseRef.current = false;
      setPulse(null);
      return;
    }
    // A manual Step always plays one pulse: it shows the wires that changed on
    // this edge, or — when the idle edge changed nothing — samples every HIGH
    // wire (or all wires when everything is LOW).
    let moving = changed;
    if (moving.length === 0 && stepPulseRef.current) {
      moving = model.wires.filter((wire) => wire.value !== 0);
      if (moving.length === 0) moving = model.wires;
    }
    stepPulseRef.current = false;
    const seq = pulseSeqRef.current + 1;
    pulseSeqRef.current = seq;
    setPulse({ seq, wires: moving, dests: [...new Set(moving.map((wire) => wire.to.block))] });
    const timer = window.setTimeout(
      () => setPulse((current) => (current && current.seq === seq ? null : current)),
      pulseMs + 340,
    );
    return () => window.clearTimeout(timer);
  }, [model, animate, reduced, sim.speed, pulseMs]);

  // --- Wheel zoom (non-passive listener so the page does not scroll) ---------
  const minScale = useMemo(() => {
    if (!layout || size.w === 0 || size.h === 0) return 0.4;
    return fitCamera(layout, size).scale * 0.6;
  }, [layout, size]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const factor = Math.exp(-event.deltaY * 0.0016);
      fitModeRef.current = false;
      setFitModeState(false);
      setFocusedBlock(null);
      setCamera((cam) => zoomAround(cam, px, py, factor, minScale));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [minScale]);

  const zoomBy = useCallback(
    (factor: number) => {
      if (!size.w) return;
      const area = availableArea(size);
      fitModeRef.current = false;
      setFitModeState(false);
      setFocusedBlock(null);
      setCamera((cam) => zoomAround(cam, area.x + area.w / 2, area.y + area.h / 2, factor, minScale));
    },
    [minScale, size],
  );

  const backToFull = useCallback(() => {
    pendingFocusRef.current = null;
    setExpanded({ mux: false, decoder: false });
    setFocusedBlock(null);
    setFitMode(true);
    if (layout) setCamera(fitCamera(layout, size));
  }, [layout, setFitMode, size]);

  const activateBlock = useCallback(
    (blockId: BlockId) => {
      if (!layout) return;
      if (WIDE_BLOCK_IDS.includes(blockId)) {
        const next = blockId === 'mux' ? { ...expanded, mux: !expanded.mux } : { ...expanded, decoder: !expanded.decoder };
        pendingFocusRef.current = blockId;
        setExpanded(next);
        return;
      }
      const box = layout.blocks[blockId];
      if (!box) return;
      fitModeRef.current = false;
      setFitModeState(false);
      setFocusedBlock(blockId);
      setCamera(blockCamera(box, size));
    },
    [expanded, layout, size],
  );

  // --- Keyboard: Esc zooms out first (or closes at full circuit), +/- zoom ---
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!fitModeRef.current || expanded.mux || expanded.decoder) backToFull();
        else onClose();
        return;
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomBy(1.25);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomBy(0.8);
      } else if (event.key === '0' || event.key.toLowerCase() === 'f') {
        event.preventDefault();
        backToFull();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [backToFull, expanded.decoder, expanded.mux, onClose, zoomBy]);

  // --- Pointer pan -----------------------------------------------------------
  const dragRef = useRef<{ px: number; py: number; cam: Camera; pointerId: number } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { px: event.clientX, py: event.clientY, cam: camera, pointerId: event.pointerId };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.px;
    const dy = event.clientY - drag.py;
    if (dx === 0 && dy === 0) return;
    fitModeRef.current = false;
    setFitModeState(false);
    setFocusedBlock(null);
    setCamera({
      scale: drag.cam.scale,
      x: drag.cam.x - dx / drag.cam.scale,
      y: drag.cam.y - dy / drag.cam.scale,
    });
  };

  const endDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onMiniClick = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!layout || size.w === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = Math.min(rect.width / layout.width, rect.height / layout.height);
    const offX = (rect.width - layout.width * scale) / 2;
    const offY = (rect.height - layout.height * scale) / 2;
    const wx = (event.clientX - rect.left - offX) / scale;
    const wy = (event.clientY - rect.top - offY) / scale;
    const area = availableArea(size);
    fitModeRef.current = false;
    setFitModeState(false);
    setFocusedBlock(null);
    setCamera((cam) => ({
      scale: cam.scale,
      x: wx - (area.x + area.w / 2) / cam.scale,
      y: wy - (area.y + area.h / 2) / cam.scale,
    }));
  };

  // --- Derived view data -----------------------------------------------------
  const explanation = useMemo(() => describeCycle(state), [state]);
  const drivers = useMemo(() => driversLine(model), [model]);
  const sliderValue = speedToSlider(sim.speed);
  const viewW = camera.scale > 0 ? size.w / camera.scale : 1;
  const viewH = camera.scale > 0 ? size.h / camera.scale : 1;
  const zoomed = !fitMode || expanded.mux || expanded.decoder;
  const pulseVisible = pulse !== null && layout !== null && layout.key === layoutKey;
  const fsmTone = state.signals.busy ? 'var(--warn)' : 'var(--ok)';

  return (
    <div
      className={`gl-overlay ${dragging ? 'is-dragging' : ''}`}
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Gate Level — single connected SDRAM controller circuit"
      tabIndex={-1}
      style={{ '--pulse-ms': `${pulseMs}ms` } as CSSProperties}
    >
      <div className="gl-stage" ref={stageRef}>
        {layout && size.w > 0 ? (
          <svg
            ref={svgRef}
            className="gl-svg"
            width={size.w}
            height={size.h}
            viewBox={`${camera.x} ${camera.y} ${viewW} ${viewH}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            role="img"
            aria-label="Connected gate-level schematic of the SDRAM controller"
          >
            <g className="gl-blocks">
              {model.blocks.map((block) => {
                const node = (
                  <g
                    key={block.id}
                    className="gl-block-hit"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => activateBlock(block.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        activateBlock(block.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={
                      WIDE_BLOCK_IDS.includes(block.id)
                        ? `${block.title}: ${block.expanded ? 'collapse' : 'expand'} bits in place and focus`
                        : `Zoom to ${block.title}`
                    }
                  >
                    <BlockNode
                      model={model}
                      block={block}
                      layout={layout}
                      pulse={pulseVisible ? pulse : null}
                      pulseMs={pulseMs}
                      focused={focusedBlock === block.id}
                    />
                  </g>
                );
                return node;
              })}
            </g>

            <g className="gl-wires">
              {model.wires.map((wire) => {
                const route = layout.wires[wire.id];
                if (!route) return null;
                return (
                  <g key={wire.id}>
                    <title>{wireAria(wire, model)}</title>
                    <WireNode wire={wire} route={route} />
                  </g>
                );
              })}
            </g>

            <g className="gl-labels">
              {model.wires.map((wire) => {
                const route = layout.wires[wire.id];
                if (!route) return null;
                return <WireLabel key={wire.id} wire={wire} at={route.label} />;
              })}
            </g>

            <g className="gl-junctions" aria-hidden>
              {layout.junctions.map((junction) => {
                const port = model.portById[junction.portId];
                const on = port ? portOn(port) : false;
                return (
                  <circle
                    key={junction.portId}
                    cx={junction.x}
                    cy={junction.y}
                    r={4.6}
                    className={`gl-junction ${on ? 'is-one' : 'is-zero'}`}
                  />
                );
              })}
            </g>

            {pulseVisible ? (
              <g className="gl-pulses" key={pulse.seq} aria-hidden>
                {pulse.wires.map((wire) => {
                  const route = layout.wires[wire.id];
                  if (!route) return null;
                  return (
                    <path
                      key={`p-${wire.id}`}
                      d={wirePath(route)}
                      pathLength={100}
                      className={`gl-pulse ${wire.value ? 'is-one' : 'is-zero'}`}
                    />
                  );
                })}
                {pulse.wires.map((wire) => {
                  const point: Point | undefined = layout.ports[`${wire.to.block}.${wire.to.port}`];
                  if (!point) return null;
                  return (
                    <circle
                      key={`a-${wire.id}`}
                      cx={point.x}
                      cy={point.y}
                      r={8}
                      className={`gl-arrive ${wire.value ? 'is-one' : 'is-zero'}`}
                      style={{ animationDelay: `${Math.round(pulseMs * 0.82)}ms` }}
                    />
                  );
                })}
              </g>
            ) : null}
          </svg>
        ) : (
          <div className="gl-loading" role="status">
            Laying out the connected circuit…
          </div>
        )}
      </div>

      {/* Top control strip (screen-space) */}
      <div className="gl-top">
        <div className="gl-top-title">
          <LayersIcon size={15} />
          <strong>Gate level</strong>
          <span className="gl-chip">cycle #{state.cycle}</span>
          <span className="gl-chip gl-chip-state" style={{ '--tone': fsmTone } as CSSProperties}>
            FSM {state.fsm.state}
          </span>
          <div className="gl-zoom" role="group" aria-label="Zoom controls">
            <button type="button" onClick={() => zoomBy(1.25)} title="Zoom in (+)" aria-label="Zoom in">
              +
            </button>
            <button type="button" onClick={() => zoomBy(0.8)} title="Zoom out (-)" aria-label="Zoom out">
              −
            </button>
            <button type="button" className="gl-zoom-fit" onClick={backToFull} title="Fit full circuit (0)" aria-label="Fit full circuit">
              Fit
            </button>
          </div>
        </div>
        <div className="gl-top-controls">
          <button type="button" className="btn btn-sm btn-run" onClick={sim.start} disabled={sim.running} title="Run the simulation clock">
            <PlayIcon size={13} /> Run
          </button>
          <button type="button" className="btn btn-sm btn-pause" onClick={sim.pause} disabled={!sim.running} title="Pause the simulation clock">
            <PauseIcon size={13} /> Pause
          </button>
          <button type="button" className="btn btn-sm btn-step" onClick={stepWithPulse} disabled={sim.running} title="Advance one clock cycle and play one pulse">
            <StepIcon size={13} /> Step
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={sim.resetSimulation} title="Reset the controller and memory">
            <ResetIcon size={13} /> Reset
          </button>
          <div className="gl-speed">
            <label htmlFor="gl-speed-slider">Speed</label>
            <input
              id="gl-speed-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={sliderValue}
              onChange={(event) => sim.setSpeedFromSlider(Number(event.target.value))}
              className="slider slider-sm"
              style={{ '--fill': `${sliderValue}%` } as CSSProperties}
              aria-valuetext={formatSpeed(sim.speed)}
              title={`Simulation speed: ${formatSpeed(sim.speed)}`}
            />
            <span className="gl-speed-val">{formatSpeed(sim.speed)}</span>
          </div>
          <button
            type="button"
            className="gl-toggle"
            data-on={animate}
            aria-pressed={animate}
            onClick={() => setAnimate((value) => !value)}
            title="Toggle travelling pulses and clock-edge flashes (wire colours stay live)"
          >
            Animate {animate ? 'on' : 'off'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost gl-back"
            onClick={backToFull}
            disabled={!zoomed}
            title="Back to the full circuit (Esc)"
          >
            <CollapseIcon size={13} /> Back to full circuit
          </button>
          <button
            type="button"
            className="gl-close"
            onClick={onClose}
            aria-label="Close Gate Level view"
            title="Close (Esc at full circuit)"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </div>

      {/* Group + logic value legend (full-circuit view only) */}
      {fitMode && !expanded.mux && !expanded.decoder ? (
      <aside className="gl-legend" aria-label="Wire colour legend">
        <div className="gl-legend-row">
          <span className="gl-legend-head">Wire core</span>
          <span className="gl-legend-item">
            <i className="gl-swatch gl-swatch-core is-one" /> 1 = HIGH
          </span>
          <span className="gl-legend-item">
            <i className="gl-swatch gl-swatch-core is-zero" /> 0 = LOW
          </span>
        </div>
        <div className="gl-legend-row">
          <span className="gl-legend-head">Jacket</span>
          {GROUP_ORDER.map((group) => (
            <span className="gl-legend-item" key={group}>
              <i
                className="gl-swatch gl-swatch-jacket"
                style={{ '--group': SIGNAL_GROUP_COLORS[group] } as CSSProperties}
              />
              {SIGNAL_GROUP_LABELS[group]}
            </span>
          ))}
        </div>
      </aside>
      ) : null}

      {/* Minimap */}
      {layout && size.w > 0 ? (
        <svg
          className="gl-minimap"
          width={MINIMAP_W}
          height={MINIMAP_H}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={(event) => {
            event.stopPropagation();
            onMiniClick(event);
          }}
          aria-label="Minimap: click to move the camera"
        >
          {model.blocks.map((block) => {
            const box = layout.blocks[block.id];
            if (!box) return null;
            return (
              <rect
                key={block.id}
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx={14}
                className={`gl-mini-block ${focusedBlock === block.id ? 'is-focused' : ''}`}
              />
            );
          })}
          <rect
            className="gl-mini-view"
            x={camera.x}
            y={camera.y}
            width={viewW}
            height={viewH}
            rx={12}
          />
        </svg>
      ) : null}

      {/* Bottom strip: one-line cycle explanation + drivers */}
      <footer className="gl-bottom">
        <span className="gl-expl" style={{ '--tone': explanation.tone } as CSSProperties}>
          <i className="gl-expl-dot" aria-hidden />
          {explanation.text}
        </span>
        <span className="gl-drivers" title={drivers}>
          <strong>Driving:</strong> {drivers}
        </span>
        {reduced ? <span className="gl-note">Reduced motion: colours only</span> : null}
        {!reduced && sim.speed > PULSE_MAX_CPS ? (
          <span className="gl-note">Fast clock: pulses off, colours live</span>
        ) : null}
        <span className="sr-only">
          {model.blocks.length} blocks, {model.wires.length} wires, {ADDRESS_BUS_BITS}-bit address bus.
        </span>
      </footer>
    </div>
  );
}



