import type { ReactNode } from 'react';
import {
  COMMAND_GLYPH,
  deriveConfig,
  formatHex,
  type AddressBusState,
  type SimState,
  type TraceSample,
} from '../../core';
import { toneForState } from '../colors';
import { FSM_SHORT } from '../format';
import { Panel } from './Panel';

const WINDOW = 38;
const EXPANDED_WINDOW = 24;
const SIGNAL_ROWS = 14;

interface Layout {
  expanded: boolean;
  /** Maximum number of samples drawn. */
  window: number;
  cw: number;
  left: number;
  right: number;
  top: number;
  rowH: number;
  bandH: number;
  stripH: number;
  stripY: number;
  svgW: number;
  svgH: number;
  labelX: number;
  x0: number;
  fontOffset: number;
  rulerTickY: number;
  rulerLabelY: number;
  gapBeforeStrip: number;
}

function makeLayout(expanded: boolean, sampleCount: number): Layout {
  const top = expanded ? 24 : 12;
  const rowH = expanded ? 36 : 12;
  const bandH = expanded ? 20 : 6.6;
  const stripH = expanded ? 28 : 12;
  const gapBeforeStrip = expanded ? 10 : 4;
  const stripY = top + SIGNAL_ROWS * rowH + gapBeforeStrip;
  const svgH = stripY + stripH + (expanded ? 8 : 4);

  if (!expanded) {
    const left = 88;
    const right = 12;
    const cw = 30;
    return {
      expanded,
      window: WINDOW,
      cw,
      left,
      right,
      top,
      rowH,
      bandH,
      stripH,
      stripY,
      svgW: left + WINDOW * cw + right,
      svgH,
      labelX: 8,
      x0: left,
      fontOffset: 3.2,
      rulerTickY: 1,
      rulerLabelY: 10.5,
      gapBeforeStrip,
    };
  }

  // Expanded overlay: fill the available width with as many cycles as exist
  // (up to EXPANDED_WINDOW), widening columns when the trace is still short.
  const left = 140;
  const right = 16;
  const svgW = 1080;
  const window = EXPANDED_WINDOW;
  const shown = Math.max(1, Math.min(sampleCount, window));
  const plotW = svgW - left - right;
  const cw = Math.min(104, plotW / shown);
  return {
    expanded,
    window,
    cw,
    left,
    right,
    top,
    rowH,
    bandH,
    stripH,
    stripY,
    svgW,
    svgH,
    labelX: 14,
    x0: left,
    fontOffset: 4.4,
    rulerTickY: 5,
    rulerLabelY: 18,
    gapBeforeStrip,
  };
}

const COLORS = {
  clk: 'var(--muted)',
  req: 'var(--accent)',
  cmd: 'var(--accent)',
  cs: 'var(--muted)',
  ras: 'var(--ras)',
  cas: 'var(--cas)',
  we: 'var(--write)',
  addr: 'var(--data)',
  col: 'var(--col)',
  data: 'var(--data)',
  ack: 'var(--ok)',
  busy: 'var(--warn)',
  refreshing: 'var(--refresh)',
  pending: 'var(--danger)',
};

function addressTone(address: AddressBusState): string {
  switch (address.source) {
    case 'row':
      return 'var(--row)';
    case 'column':
      return 'var(--col)';
    case 'refresh':
      return 'var(--refresh)';
    case 'mode':
      return 'var(--ok)';
    default:
      return 'var(--data)';
  }
}

function addressSourceLabel(address: AddressBusState): string {
  switch (address.source) {
    case 'row':
      return 'ROW';
    case 'column':
      return 'COL';
    case 'refresh':
      return 'REF ROW';
    case 'mode':
      return 'MODE';
    default:
      return '—';
  }
}

type Bit = 0 | 1;

function bitPath(values: Bit[], x0: number, cw: number, hiY: number, loY: number): string {
  if (values.length === 0) return '';
  let currentY = values[0] === 1 ? hiY : loY;
  let d = `M ${x0} ${currentY}`;
  values.forEach((value, index) => {
    const x = x0 + index * cw;
    const y = value === 1 ? hiY : loY;
    d += y === currentY ? ` H ${x + cw}` : ` V ${y} H ${x + cw}`;
    currentY = y;
  });
  return d;
}

interface BitRowProps {
  label: string;
  color: string;
  values: Bit[];
  /** true when the logic level "1" means the signal is asserted (drives emphasis). */
  activeHigh: boolean;
  row: number;
  x0: number;
  L: Layout;
}

function BitRow({ label, color, values, activeHigh, row, x0, L }: BitRowProps) {
  const rowTop = L.top + row * L.rowH;
  const mid = rowTop + L.rowH / 2;
  const hiY = mid - L.bandH / 2;
  const loY = mid + L.bandH / 2;
  const last = values[values.length - 1] ?? 0;
  const emphasized = activeHigh ? last === 1 : last === 0;
  const level = emphasized ? 1 : 0.4;

  return (
    <g>
      <text
        x={L.labelX}
        y={mid + L.fontOffset}
        className="wave-label"
        style={{ fill: color, opacity: emphasized ? 1 : 0.72 }}
      >
        {label}
      </text>
      <line x1={L.left} y1={loY} x2={L.svgW - L.right} y2={loY} className="wave-grid-line" />
      <line x1={L.left} y1={hiY} x2={L.svgW - L.right} y2={hiY} className="wave-grid-line" />
      {values.length > 0 && (
        <path
          d={bitPath(values, x0, L.cw, hiY, loY)}
          fill="none"
          stroke={color}
          strokeWidth={emphasized ? (L.expanded ? 2.8 : 1.9) : L.expanded ? 2.1 : 1.4}
          strokeLinejoin="round"
          strokeLinecap="round"
          opacity={level}
        />
      )}
      {values.length > 0 && (
        <circle
          cx={x0 + values.length * L.cw - 3.5}
          cy={last === 1 ? hiY : loY}
          r={L.expanded ? 3.4 : 2.2}
          fill={color}
          opacity={emphasized ? 1 : 0.55}
        />
      )}
    </g>
  );
}

interface BusRun {
  start: number;
  end: number;
  value: string | number | null;
  owner: 'controller' | 'dram' | null;
  tone: string | null;
}

function buildRuns(
  samples: TraceSample[],
  getter: (sample: TraceSample) => {
    value: string | number | null;
    owner?: 'controller' | 'dram' | null;
    tone?: string | null;
  },
): BusRun[] {
  const runs: BusRun[] = [];
  samples.forEach((sample, index) => {
    const next = getter(sample);
    const prev = runs[runs.length - 1];
    const same =
      prev &&
      prev.value === next.value &&
      (prev.owner ?? null) === (next.owner ?? null) &&
      (prev.tone ?? null) === (next.tone ?? null);
    if (same && prev) {
      prev.end = index + 1;
    } else {
      runs.push({
        start: index,
        end: index + 1,
        value: next.value,
        owner: next.owner ?? null,
        tone: next.tone ?? null,
      });
    }
  });
  return runs;
}

interface BusRowProps {
  label: string;
  color: string;
  samples: TraceSample[];
  getter: (sample: TraceSample) => {
    value: string | number | null;
    owner?: 'controller' | 'dram' | null;
    tone?: string | null;
  };
  format: (value: string | number) => string;
  row: number;
  x0: number;
  releasedText: string;
  colorFor?: (run: BusRun) => string;
  L: Layout;
}

function BusRow({
  label,
  color,
  samples,
  getter,
  format,
  row,
  x0,
  releasedText,
  colorFor,
  L,
}: BusRowProps) {
  const rowTop = L.top + row * L.rowH;
  const mid = rowTop + L.rowH / 2;
  const half = L.expanded ? 9.5 : 4.8;
  const runs = buildRuns(samples, getter);
  const lastRun = runs[runs.length - 1];
  const lastDriven = lastRun ? lastRun.value !== null : false;
  const labelColor = colorFor && lastRun && lastDriven ? colorFor(lastRun) : color;
  const diamond = L.expanded ? 8 : 5.5;
  const inset = L.expanded ? 2.5 : 1.5;
  const busTextOffset = L.expanded ? 4.2 : 3;

  return (
    <g>
      <text
        x={L.labelX}
        y={mid + L.fontOffset}
        className="wave-label"
        style={{ fill: labelColor, opacity: lastDriven ? 1 : 0.72 }}
      >
        {label}
      </text>
      <line x1={L.left} y1={mid} x2={L.svgW - L.right} y2={mid} className="wave-grid-line" />
      {runs.map((run) => {
        const runColor = colorFor ? colorFor(run) : (run.tone ?? color);
        const cx0 = x0 + run.start * L.cw;
        const cx1 = x0 + run.end * L.cw;
        const span = cx1 - cx0;
        if (run.value === null) {
          const text = span >= L.cw * 2 ? releasedText : releasedText === '—' ? '—' : 'Z';
          return (
            <g key={`${run.start}-${run.end}`}>
              <line
                x1={cx0 + 2}
                y1={mid}
                x2={cx1 - 2}
                y2={mid}
                stroke="var(--faint)"
                strokeWidth={L.expanded ? 1.8 : 1.2}
                strokeDasharray={L.expanded ? '5 4' : '3 3'}
                opacity={0.85}
              />
              {text && (
                <text
                  x={(cx0 + cx1) / 2}
                  y={mid + busTextOffset}
                  textAnchor="middle"
                  className="wave-bus-text"
                  style={{ fill: 'var(--faint)', fontWeight: 600 }}
                >
                  {text}
                </text>
              )}
            </g>
          );
        }
        const isLast = run === lastRun;
        const points = [
          `${cx0 + inset},${mid}`,
          `${cx0 + diamond},${mid - half}`,
          `${cx1 - diamond},${mid - half}`,
          `${cx1 - inset},${mid}`,
          `${cx1 - diamond},${mid + half}`,
          `${cx0 + diamond},${mid + half}`,
        ].join(' ');
        return (
          <g key={`${run.start}-${run.end}`}>
            <polygon
              points={points}
              fill={`color-mix(in srgb, ${runColor} ${isLast ? 24 : 14}%, var(--panel))`}
              stroke={runColor}
              strokeWidth={isLast ? (L.expanded ? 2.4 : 1.6) : L.expanded ? 1.8 : 1.15}
              strokeLinejoin="round"
            />
            <text
              x={(cx0 + cx1) / 2}
              y={mid + busTextOffset}
              textAnchor="middle"
              className="wave-bus-text"
              style={{ fill: runColor }}
            >
              {format(run.value)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function StateStrip({ samples, x0, L }: { samples: TraceSample[]; x0: number; L: Layout }) {
  interface StateRun {
    start: number;
    end: number;
    state: TraceSample['fsm']['state'];
    operation: TraceSample['fsm']['operation'];
  }
  const runs: StateRun[] = [];
  samples.forEach((sample, index) => {
    const prev = runs[runs.length - 1];
    if (prev && prev.state === sample.fsm.state && prev.operation === sample.fsm.operation) {
      prev.end = index + 1;
    } else {
      runs.push({
        start: index,
        end: index + 1,
        state: sample.fsm.state,
        operation: sample.fsm.operation,
      });
    }
  });

  return (
    <g>
      <text
        x={L.labelX}
        y={L.stripY + (L.expanded ? 17.5 : 9.3)}
        className="wave-label"
        style={{ fill: 'var(--muted)' }}
      >
        FSM
      </text>
      {runs.map((run) => {
        const color = toneForState(run.state, run.operation);
        const cx0 = x0 + run.start * L.cw;
        const cx1 = x0 + run.end * L.cw;
        const sw = cx1 - cx0;
        const showText = sw >= (L.expanded ? 32 : 22);
        return (
          <g key={`${run.start}-${run.end}`}>
            <title>{`${run.state}${run.operation ? ` (${run.operation})` : ''} · cycles ${samples[run.start]?.cycle}–${(samples[run.end - 1]?.cycle ?? 0) + 1}`}</title>
            <rect
              x={cx0 + 1}
              y={L.stripY}
              width={Math.max(2, sw - 2)}
              height={L.stripH}
              rx={L.expanded ? 6 : 3.5}
              fill={`color-mix(in srgb, ${color} 20%, var(--panel))`}
              stroke={`color-mix(in srgb, ${color} 60%, transparent)`}
              strokeWidth={1}
            />
            {showText && (
              <text
                x={(cx0 + cx1) / 2}
                y={L.stripY + (L.expanded ? 17.2 : 9.2)}
                textAnchor="middle"
                className="wave-fsm-label"
                style={{ fill: color }}
              >
                {FSM_SHORT[run.state]}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

export function TimingDiagram({
  state,
  expanded = false,
  onExpand,
}: {
  state: SimState;
  expanded?: boolean;
  onExpand?: () => void;
}) {
  const L = makeLayout(expanded, state.trace.length);
  const derived = deriveConfig(state.config);
  const trace = state.trace.slice(-L.window);
  const count = trace.length;
  const x0 = L.x0;
  const firstCycle = trace[0]?.cycle ?? 0;
  const lastCycle = trace[count - 1]?.cycle ?? 0;
  const addrDigits = derived.addressHexDigits;
  const dataDigits = derived.dataHexDigits;

  const bits = (getter: (sample: TraceSample) => boolean): Bit[] =>
    trace.map((sample) => (getter(sample) ? 1 : 0));

  const rows: Array<
    | { kind: 'bit'; label: string; color: string; activeHigh: boolean; values: Bit[] }
    | { kind: 'bus'; label: string; node: ReactNode }
  > = [
    { kind: 'bit', label: 'CLK', color: COLORS.clk, activeHigh: true, values: [] },
    {
      kind: 'bit',
      label: 'REQ',
      color: COLORS.req,
      activeHigh: true,
      values: bits((s) => s.signals.req),
    },
    {
      kind: 'bus',
      label: 'CMD',
      node: (
        <BusRow
          label="CMD"
          color={COLORS.cmd}
          samples={trace}
          getter={(s) => ({
            value: COMMAND_GLYPH[s.signals.command],
            tone: toneForState(s.fsm.state, s.fsm.operation),
          })}
          format={(v) => String(v)}
          row={2}
          x0={x0}
          releasedText="—"
          L={L}
        />
      ),
    },
    {
      kind: 'bit',
      label: 'CS_n',
      color: COLORS.cs,
      activeHigh: false,
      values: bits((s) => s.signals.csN === 1),
    },
    {
      kind: 'bit',
      label: 'RAS_n',
      color: COLORS.ras,
      activeHigh: false,
      values: bits((s) => s.signals.rasN === 1),
    },
    {
      kind: 'bit',
      label: 'CAS_n',
      color: COLORS.cas,
      activeHigh: false,
      values: bits((s) => s.signals.casN === 1),
    },
    {
      kind: 'bit',
      label: 'WE_n',
      color: COLORS.we,
      activeHigh: false,
      values: bits((s) => s.signals.weN === 1),
    },
    {
      kind: 'bus',
      label: 'A(11:0)',
      node: (
        <BusRow
          label="A(11:0)"
          color={COLORS.addr}
          samples={trace}
          getter={(s) => ({
            value: s.signals.addressBus.valid ? (s.signals.addressBus.value ?? 0) : null,
            tone: addressTone(s.signals.addressBus),
          })}
          format={(v) => `0x${formatHex(Number(v), addrDigits)}`}
          row={7}
          x0={x0}
          releasedText="—"
          L={L}
        />
      ),
    },
    {
      kind: 'bus',
      label: 'COL CTR',
      node: (
        <BusRow
          label="COL CTR"
          color={COLORS.col}
          samples={trace}
          getter={(s) => ({
            value: s.signals.columnCounter,
            owner: s.signals.columnCounter !== null ? 'dram' : null,
          })}
          format={(v) => `#${v}`}
          row={8}
          x0={x0}
          releasedText="—"
          colorFor={() => COLORS.col}
          L={L}
        />
      ),
    },
    {
      kind: 'bus',
      label: 'D(7:0)',
      node: (
        <BusRow
          label="D(7:0)"
          color={COLORS.data}
          samples={trace}
          getter={(s) => ({
            value: s.signals.dataBus.owner ? (s.signals.dataBus.value ?? 0) : null,
            owner: s.signals.dataBus.owner,
            tone: s.signals.dataBus.owner === 'controller' ? COLORS.we : COLORS.addr,
          })}
          format={(v) => formatHex(Number(v), dataDigits)}
          row={9}
          x0={x0}
          releasedText="High-Z"
          colorFor={(run) => (run.owner === 'controller' ? COLORS.we : COLORS.addr)}
          L={L}
        />
      ),
    },
    {
      kind: 'bit',
      label: 'ACK',
      color: COLORS.ack,
      activeHigh: true,
      values: bits((s) => s.signals.ack),
    },
    {
      kind: 'bit',
      label: 'BUSY',
      color: COLORS.busy,
      activeHigh: true,
      values: bits((s) => s.signals.busy),
    },
    {
      kind: 'bit',
      label: 'REFRESHING',
      color: COLORS.refreshing,
      activeHigh: true,
      values: bits((s) => s.signals.refreshing),
    },
    {
      kind: 'bit',
      label: 'REF_PEND',
      color: COLORS.pending,
      activeHigh: true,
      values: bits((s) => s.signals.refreshPending),
    },
  ];

  // CLK: one rising edge at the start of every cycle, high for half a period.
  const clkHi = L.top + L.rowH / 2 - L.bandH / 2;
  const clkLo = L.top + L.rowH / 2 + L.bandH / 2;
  let clkPath = '';
  if (count > 0) {
    let d = `M ${x0} ${clkLo}`;
    for (let index = 0; index < count; index += 1) {
      const x = x0 + index * L.cw;
      d += ` V ${clkHi} H ${x + L.cw / 2} V ${clkLo} H ${x + L.cw}`;
    }
    clkPath = d;
  }
  const currentTone = toneForState(state.fsm.state, state.fsm.operation);
  const plotBottom = L.stripY + L.stripH + 2;
  const topBarY = L.rulerTickY;
  const row1Mid = L.top + L.rowH / 2;

  return (
    <Panel
      index="04"
      title="Live timing diagram"
      titleId="panel-title-timing"
      expanded={expanded}
      onExpand={onExpand}
      accent={currentTone}
      meta={
        <>
          <span className="chip chip-xs">
            cycles <span className="mono text-ink">{firstCycle}–{lastCycle}</span>
          </span>
          <span className="chip chip-xs chip-hide-md">
            tRCD <span className="mono text-ink">{state.config.tRcd}</span> · CL{' '}
            <span className="mono text-ink">{state.config.casLatency}</span> · BL
            <span className="mono text-ink">{state.config.burstLength}</span> · tRC{' '}
            <span className="mono text-ink">{derived.access.tRC}</span>
          </span>
        </>
      }
      bodyClassName="px-1.5 pb-1 pt-0.5"
    >
      <div className="diagram-wrap">
        <svg
          viewBox={`0 0 ${L.svgW} ${L.svgH}`}
          preserveAspectRatio="xMidYMid meet"
          className={`svg-fit timing-svg ${expanded ? 'is-expanded-svg' : ''}`}
          role="img"
          aria-label={`Timing diagram from cycle ${firstCycle} to ${lastCycle}. Current outputs: command ${state.signals.command}, CS_n ${state.signals.csN}, RAS_n ${state.signals.rasN}, CAS_n ${state.signals.casN}, WE_n ${state.signals.weN}, ACK ${state.signals.ack ? 1 : 0}, BUSY ${state.signals.busy ? 1 : 0}, REFRESHING ${state.signals.refreshing ? 1 : 0}, refresh pending ${state.signals.refreshPending ? 1 : 0}.`}
        >
          {/* Column backgrounds, grid and cycle ruler */}
          {trace.map((sample, index) => {
            const x = x0 + index * L.cw;
            const isLast = index === count - 1;
            return (
              <g key={sample.cycle}>
                <rect
                  x={x}
                  y={L.top - 3}
                  width={L.cw}
                  height={plotBottom - (L.top - 3)}
                  fill={isLast ? 'var(--accent-soft)' : 'transparent'}
                />
                <line
                  x1={x}
                  y1={L.top - 1}
                  x2={x}
                  y2={plotBottom}
                  className="wave-grid-line"
                />
                {index % 2 === 0 && (
                  <>
                    <line
                      x1={x}
                      y1={L.rulerTickY}
                      x2={x}
                      y2={L.rulerTickY + 4}
                      className="wave-axis"
                    />
                    <text
                      x={x}
                      y={L.rulerLabelY}
                      textAnchor="middle"
                      className="wave-fsm-label"
                      style={{
                        fill: isLast ? 'var(--accent)' : 'var(--muted)',
                        fontWeight: 700,
                      }}
                    >
                      {sample.cycle}
                    </text>
                  </>
                )}
              </g>
            );
          })}
          <line
            x1={x0 + count * L.cw}
            y1={L.top - 1}
            x2={x0 + count * L.cw}
            y2={plotBottom}
            className="wave-grid-line"
          />
          {count > 1 && (count - 1) % 2 !== 0 && (
            <text
              x={x0 + (count - 1) * L.cw}
              y={L.rulerLabelY}
              textAnchor="middle"
              className="wave-fsm-label"
              style={{ fill: 'var(--accent)', fontWeight: 700 }}
            >
              {lastCycle}
            </text>
          )}
          {count > 0 && (
            <rect
              x={x0 + (count - 1) * L.cw}
              y={topBarY}
              width={L.cw}
              height={L.expanded ? 3.6 : 2.4}
              rx={1.4}
              fill="var(--accent)"
            />
          )}

          {/* Signal rows */}
          {rows.map((row, index) => {
            if (row.kind === 'bus') {
              return <g key={row.label}>{row.node}</g>;
            }
            if (index === 0) {
              return (
                <g key={row.label}>
                  <text
                    x={L.labelX}
                    y={row1Mid + L.fontOffset}
                    className="wave-label"
                    style={{ fill: row.color, opacity: 0.9 }}
                  >
                    {row.label}
                  </text>
                  <line
                    x1={L.left}
                    y1={clkLo}
                    x2={L.svgW - L.right}
                    y2={clkLo}
                    className="wave-grid-line"
                  />
                  <line
                    x1={L.left}
                    y1={clkHi}
                    x2={L.svgW - L.right}
                    y2={clkHi}
                    className="wave-grid-line"
                  />
                  {clkPath && (
                    <path
                      d={clkPath}
                      fill="none"
                      stroke={row.color}
                      strokeWidth={L.expanded ? 2.4 : 1.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      opacity={0.9}
                    />
                  )}
                  <title>RISING CLK edges sample the command pins</title>
                </g>
              );
            }
            return (
              <BitRow
                key={row.label}
                label={row.label}
                color={row.color}
                activeHigh={row.activeHigh}
                values={row.values}
                row={index}
                x0={x0}
                L={L}
              />
            );
          })}

          <line
            x1={L.left}
            y1={L.stripY - L.gapBeforeStrip / 2}
            x2={L.svgW - L.right}
            y2={L.stripY - L.gapBeforeStrip / 2}
            className="wave-axis"
          />

          <StateStrip samples={trace} x0={x0} L={L} />

          {/* Hover targets: one transparent column overlay with a tooltip. */}
          {trace.map((sample, index) => (
            <rect
              key={`hit-${sample.cycle}`}
              x={x0 + index * L.cw}
              y={L.top - 3}
              width={L.cw}
              height={plotBottom - (L.top - 3)}
              fill="transparent"
              style={{ cursor: 'crosshair' }}
            >
              <title>
                {`Cycle ${sample.cycle} · ${sample.fsm.state}${sample.fsm.operation ? ` (${sample.fsm.operation})` : ''}`
                  + `${sample.fsm.duration > 0 ? ` · ${sample.fsm.elapsed}/${sample.fsm.duration}` : ''}`
                  + ` · CMD ${sample.signals.command}`
                  + ` · A(11:0) ${sample.signals.addressBus.valid ? `0x${formatHex(sample.signals.addressBus.value ?? 0, addrDigits)} ${addressSourceLabel(sample.signals.addressBus)}` : 'released'}`
                  + ` · col ${sample.signals.columnCounter ?? '—'}`
                  + ` · CS_n ${sample.signals.csN} RAS_n ${sample.signals.rasN} CAS_n ${sample.signals.casN} WE_n ${sample.signals.weN}`
                  + ` · D ${sample.signals.dataBus.owner ? `0x${formatHex(sample.signals.dataBus.value ?? 0, dataDigits)} b${sample.signals.dataBus.beat ?? '?'} ${sample.signals.dataBus.owner}` : 'High-Z'}`
                  + ` · ACK ${sample.signals.ack ? 1 : 0} BUSY ${sample.signals.busy ? 1 : 0} REFRESHING ${sample.signals.refreshing ? 1 : 0} REF_PEND ${sample.signals.refreshPending ? 1 : 0}`}
              </title>
            </rect>
          ))}
        </svg>
      </div>

      <div className="panel-foot">
        <span className="foot-item">
          <span className="foot-swatch" style={{ backgroundColor: COLORS.ras }} />
          RAS_n
        </span>
        <span className="foot-item">
          <span className="foot-swatch" style={{ backgroundColor: COLORS.cas }} />
          CAS_n
        </span>
        <span className="foot-item">
          <span className="foot-swatch" style={{ backgroundColor: COLORS.we }} />
          WE_n / write D
        </span>
        <span className="foot-item">
          <span className="foot-swatch" style={{ backgroundColor: COLORS.addr }} />
          read D
        </span>
        <span className="foot-item">
          <span className="foot-swatch" style={{ backgroundColor: COLORS.ack }} />
          ACK
        </span>
        <span className="foot-item">
          <span className="foot-swatch" style={{ backgroundColor: COLORS.refreshing }} />
          refresh
        </span>
        <span className="foot-item foot-right foot-hide-md">
          Commands sampled on CLK ↑ · low = active · dashed = High-Z
        </span>
      </div>
    </Panel>
  );
}
