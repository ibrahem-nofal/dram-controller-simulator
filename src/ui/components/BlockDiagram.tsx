import type { CSSProperties, ReactNode } from 'react';
import {
  COMMAND_SHORT,
  deriveConfig,
  formatHex,
  getActiveBlocks,
  getMaStageLabel,
  type SimState,
} from '../../core';
import { stateTone } from '../colors';
import { FSM_FULL } from '../format';
import { Panel } from './Panel';

const TONE = {
  accent: 'var(--accent)',
  refresh: 'var(--refresh)',
  ok: 'var(--ok)',
  write: 'var(--write)',
  read: 'var(--read)',
  data: 'var(--data)',
  warn: 'var(--warn)',
  row: 'var(--row)',
  col: 'var(--col)',
} as const;

type Tone = keyof typeof TONE;
const WIRE_TONES: Tone[] = ['accent', 'refresh', 'ok', 'row', 'col', 'write', 'read', 'data'];

function toneKey(css: string): Tone {
  const found = (Object.keys(TONE) as Tone[]).find((key) => TONE[key] === css);
  return found ?? 'accent';
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface WireProps {
  d: string;
  live: boolean;
  tone: Tone;
  both?: boolean;
  dashed?: boolean;
}

function Wire({ d, live, tone, both = false, dashed = false }: WireProps) {
  return (
    <g>
      <path
        d={d}
        className="wire-base"
        strokeDasharray={dashed ? '3 3' : undefined}
        markerEnd="url(#bd-arrow-muted)"
        markerStart={both ? 'url(#bd-arrow-muted-start)' : undefined}
      />
      {live && (
        <path
          d={d}
          className="wire-live"
          strokeDasharray={dashed ? '3 3' : undefined}
          style={{ '--wire-color': TONE[tone] } as CSSProperties}
          markerEnd={`url(#bd-arrow-${tone})`}
          markerStart={both ? `url(#bd-arrow-${tone}-start)` : undefined}
        />
      )}
    </g>
  );
}

function WireLabel({
  x,
  y,
  live = false,
  tone = 'accent',
  anchor = 'middle',
  rotate,
  children,
}: {
  x: number;
  y: number;
  live?: boolean;
  tone?: Tone;
  anchor?: 'start' | 'middle' | 'end';
  rotate?: number;
  children: string;
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      className="wire-label"
      transform={rotate !== undefined ? `rotate(${rotate} ${x} ${y})` : undefined}
      style={live ? { fill: TONE[tone], fontWeight: 700 } : undefined}
    >
      {children}
    </text>
  );
}

function Block({
  box,
  color,
  active,
  title,
  subtitle,
  children,
}: {
  box: Box;
  color: string;
  active: boolean;
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <g style={{ '--block-color': color } as CSSProperties}>
      <title>{`${title}${active ? ' — active in this cycle' : ''}`}</title>
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        rx={10}
        className={`block-box ${active ? 'is-active' : ''}`}
      />
      <text x={box.x + 10} y={box.y + 18} className="block-title">
        {title}
      </text>
      {subtitle && (
        <text x={box.x + 10} y={box.y + 32} className="block-sub">
          {subtitle}
        </text>
      )}
      {children}
    </g>
  );
}

// Controller region (CPU side, outside the SDRAM chip).
const CTRL = { x: 6, y: 6, w: 296, h: 458 };
const CPU = { x: 18, y: 50, w: 122, h: 86 };
const ARB = { x: 154, y: 50, w: 132, h: 86 };
const FSM = { x: 18, y: 150, w: 142, h: 124 };
const ENC = { x: 172, y: 150, w: 122, h: 124 };
const TIMER = { x: 18, y: 288, w: 122, h: 80 };
const LIVE = { x: 154, y: 288, w: 140, h: 168 };

// SDRAM region and its internal blocks.
const CHIP = { x: 336, y: 6, w: 558, h: 458 };
const ADDR_REG = { x: 358, y: 42, w: 142, h: 56 };
const ROW_MUX = { x: 520, y: 42, w: 130, h: 56 };
const CTRL_LOGIC = { x: 358, y: 110, w: 142, h: 66 };
const REF_CTR = { x: 358, y: 190, w: 142, h: 62 };
const COL_CTR = { x: 520, y: 132, w: 130, h: 54 };
const COL_DEC = { x: 520, y: 200, w: 130, h: 48 };
const IO = { x: 520, y: 268, w: 130, h: 140 };
const DATA_IN = { x: 358, y: 298, w: 142, h: 54 };
const DATA_OUT = { x: 358, y: 372, w: 142, h: 54 };
const ROW_LATCH = { x: 670, y: 42, w: 132, h: 56 };
const ROW_DEC = { x: 670, y: 116, w: 132, h: 56 };
const ARRAY = { x: 672, y: 196, w: 206, h: 178 };

const CONTROL_PINS: Array<{ label: string; y: number }> = [
  { label: 'CLK', y: 116 },
  { label: 'CS_n', y: 130 },
  { label: 'WE_n', y: 144 },
  { label: 'RAS_n', y: 158 },
  { label: 'CAS_n', y: 172 },
];

export function BlockDiagram({
  state,
  expanded = false,
  onExpand,
}: {
  state: SimState;
  expanded?: boolean;
  onExpand?: () => void;
}) {
  const { fsm, signals: sig, refresh, config } = state;
  const derived = deriveConfig(config);
  const blocks = getActiveBlocks(state);
  const currentTone = stateTone(state);
  const controlTone = toneKey(currentTone);
  const maToneKey = toneKey(
    sig.addressBus.source === 'row'
      ? TONE.row
      : sig.addressBus.source === 'column'
        ? TONE.col
        : sig.addressBus.source === 'refresh'
          ? TONE.refresh
          : sig.addressBus.source === 'mode'
            ? TONE.ok
            : TONE.accent,
  );
  const pathTone: Tone = fsm.operation === 'refresh' ? 'refresh' : 'accent';

  const accessActive =
    (fsm.operation === 'read' || fsm.operation === 'write') && fsm.state !== 'IDLE';
  const refreshActive =
    fsm.operation === 'refresh' && refresh.currentRow !== null && fsm.state !== 'IDLE';
  const activeRow = refreshActive
    ? refresh.currentRow
    : accessActive && fsm.state !== 'MODE_SET'
      ? (state.transaction?.row ?? null)
      : null;
  const activeCol =
    accessActive && sig.addressBus.source === 'column'
      ? (sig.addressBus.value ?? state.transaction?.col ?? null)
      : null;

  const grantLive = fsm.state !== 'IDLE';
  const cpuReqLive = sig.req || state.cpu.pending !== null;
  const controlLive = sig.command !== 'NOP';
  const reloadLive = refreshActive && fsm.state === 'AUTO_REFRESH';
  const dataBusLive = sig.dataBus.owner !== null;
  const dataTone: Tone =
    sig.dataBus.owner === 'controller' ? 'write' : sig.dataBus.owner === 'dram' ? 'read' : 'data';
  const dataDigits = derived.dataHexDigits;
  const addrText = sig.addressBus.valid && sig.addressBus.value !== null
    ? `0x${formatHex(sig.addressBus.value, 3)}`
    : 'High-Z';
  const dataText =
    sig.dataBus.owner !== null && sig.dataBus.value !== null
      ? `0x${formatHex(sig.dataBus.value, dataDigits)}`
      : 'High-Z';

  const req = state.transaction ?? state.cpu.pending;
  const cpuLine2 = req
    ? `${req.rw === 'write' ? 'WR' : 'RD'} ${formatHex(req.addr, derived.addressHexDigits)}${
        req.rw === 'write' ? `·${formatHex(req.data, derived.dataHexDigits)}` : ''
      }`
    : 'no request';
  const cpuLine3 =
    sig.ack && state.lastResult
      ? `ACK·OUT ${formatHex(state.lastResult.data, derived.dataHexDigits)}`
      : sig.dataBus.owner === 'controller' && sig.dataBus.value !== null
        ? `DIN ${formatHex(sig.dataBus.value, derived.dataHexDigits)}→bus`
        : sig.dataBus.owner === 'dram' && sig.dataBus.value !== null
          ? `bus→DOUT ${formatHex(sig.dataBus.value, derived.dataHexDigits)}`
          : 'D bus High-Z';
  const arbLine2 = state.cpu.pending
    ? `CPU ${state.cpu.pending.rw === 'write' ? 'WR' : 'RD'} ${formatHex(
        state.cpu.pending.addr,
        derived.addressHexDigits,
      )}`
    : 'CPU: none';

  // Mini SDRAM array: 5 symbolic row bands x 8 symbolic column bands.
  const previewRows = 5;
  const previewCols = 8;
  const cellW = 18;
  const cellH = 14;
  const cellGap = 4;
  const gridX = ARRAY.x + (ARRAY.w - (previewCols * cellW + (previewCols - 1) * cellGap)) / 2;
  const gridY = ARRAY.y + 44;
  const seg = (value: number, count: number, buckets: number) =>
    Math.min(buckets - 1, Math.max(0, Math.floor((value * buckets) / count)));
  const rowBucket = activeRow !== null ? seg(activeRow, derived.rowCount, previewRows) : null;
  const colBucket = activeCol !== null ? seg(activeCol, derived.colCount, previewCols) : null;

  const rowMuxLive =
    sig.addressBus.source === 'row' ||
    sig.addressBus.source === 'mode' ||
    fsm.state === 'ACTIVE';
  const colCounterLive = sig.addressBus.source === 'column';
  const rowOpen = activeRow !== null;
  const ioActive =
    dataBusLive || fsm.state === 'COL_CMD' || fsm.state === 'CAS_WAIT' || blocks.ioLogic;

  return (
    <Panel
      index="01"
      title="Block diagram"
      titleId="panel-title-block"
      expanded={expanded}
      onExpand={onExpand}
      accent={currentTone}
      meta={
        <span className="chip chip-xs chip-tone" style={{ '--chip-tone': currentTone } as CSSProperties}>
          {FSM_FULL[fsm.state]}
          {fsm.operation ? ` · ${fsm.operation}` : ''}
        </span>
      }
      bodyClassName="p-1.5"
    >
      <div className="diagram-wrap">
        <svg
          viewBox="0 0 900 470"
          preserveAspectRatio="xMidYMid meet"
          className="svg-fit"
          role="img"
          aria-label="SDRAM block diagram: controller with CPU, arbiter, control logic, command encoder and refresh timer drives A(11:0), D(7:0) and CLK, CS_n, WE_n, RAS_n, CAS_n into the SDRAM chip, which contains the address register, control logic, refresh counter, row address mux, row address latches, row decoder, column address counter, column decoder, memory cell array, I/O logic, data input register and data output register"
        >
          <defs>
            <marker
              id="bd-arrow-muted"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 Z" fill="var(--border-strong)" />
            </marker>
            <marker
              id="bd-arrow-muted-start"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 Z" fill="var(--border-strong)" />
            </marker>
            {WIRE_TONES.map((tone) => (
              <marker
                key={tone}
                id={`bd-arrow-${tone}`}
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 Z" fill={TONE[tone]} />
              </marker>
            ))}
            {WIRE_TONES.map((tone) => (
              <marker
                key={`${tone}-start`}
                id={`bd-arrow-${tone}-start`}
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 Z" fill={TONE[tone]} />
              </marker>
            ))}
          </defs>

          {/* ---------------- Regions ---------------- */}
          <rect
            x={CTRL.x}
            y={CTRL.y}
            width={CTRL.w}
            height={CTRL.h}
            rx={14}
            fill="var(--panel)"
            stroke="var(--border)"
            strokeDasharray="5 4"
          />
          <text x={CTRL.x + 12} y={CTRL.y + 20} className="block-title">
            SDRAM CONTROLLER
          </text>

          <rect
            x={CHIP.x}
            y={CHIP.y}
            width={CHIP.w}
            height={CHIP.h}
            rx={14}
            fill="var(--panel-2)"
            stroke="var(--border-strong)"
            strokeWidth={1.4}
          />
          <text x={CHIP.x + 16} y={CHIP.y + 20} className="block-title">
            SDRAM
          </text>
          <text x={CHIP.x + 76} y={CHIP.y + 20} className="block-sub">
            commands sampled on rising CLK
          </text>
          <text x={CHIP.x + 16} y={CHIP.y + 34} className="block-sub">
            burst length 4 / 8 wraps within the open row
          </text>

          {/* ---------------- Controller internal wires ---------------- */}
          <Wire d="M 140 91 H 154" live={cpuReqLive} tone="accent" />

          <Wire d="M 224 136 V 150" live={grantLive} tone={pathTone} />
          <WireLabel x={230} y={146} live={grantLive} tone={pathTone} anchor="start">
            grant
          </WireLabel>

          <Wire d="M 160 208 H 172" live={grantLive} tone={pathTone} />

          <Wire d="M 224 50 V 38 H 79 V 50" live={sig.ack} tone="ok" />
          <WireLabel x={214} y={34} live={sig.ack} tone="ok" anchor="end">
            ACK
          </WireLabel>

          <Wire
            d="M 120 288 V 280 H 166 V 136"
            live={refresh.pending || reloadLive}
            tone="refresh"
          />
          <WireLabel x={176} y={284} live={refresh.pending} tone="refresh" anchor="start">
            due
          </WireLabel>

          {/* ---------------- Controller → SDRAM pins ---------------- */}
          {/* A(11:0) bus */}
          <Wire d="M 302 70 H 358" live={sig.addressBus.valid} tone={maToneKey} />
          <WireLabel x={330} y={62} live={sig.addressBus.valid} tone={maToneKey}>
            A(11:0)
          </WireLabel>
          <WireLabel x={330} y={84} live={sig.addressBus.valid} tone={maToneKey}>
            {sig.addressBus.valid ? formatHex(sig.addressBus.value ?? 0, 3) : '—'}
          </WireLabel>

          {/* Control pins CLK, CS_n, WE_n, RAS_n, CAS_n */}
          <Wire d="M 294 208 H 318 V 116" live={controlLive} tone={controlTone} />
          <Wire d="M 318 116 V 172" live={controlLive} tone={controlTone} />
          {CONTROL_PINS.map((pin) => (
            <g key={pin.label}>
              <Wire d={`M 318 ${pin.y} H 358`} live={controlLive} tone={controlTone} />
              <WireLabel x={338} y={pin.y - 3.2} live={controlLive} tone={controlTone}>
                {pin.label}
              </WireLabel>
            </g>
          ))}

          {/* D(7:0) data bus to input / from output registers */}
          <Wire d="M 302 325 H 358" live={sig.dataBus.owner === 'controller'} tone="write" />
          <WireLabel x={330} y={317} live={sig.dataBus.owner === 'controller'} tone="write">
            D(7:0)
          </WireLabel>
          <Wire d="M 358 399 H 302" live={sig.dataBus.owner === 'dram'} tone="read" />
          <WireLabel x={330} y={391} live={sig.dataBus.owner === 'dram'} tone="read">
            D(7:0)
          </WireLabel>

          {/* ---------------- SDRAM internal wires ---------------- */}
          <Wire d="M 500 70 H 520" live={rowMuxLive} tone={maToneKey} />
          <Wire d="M 500 90 H 510 V 158 H 520" live={colCounterLive} tone="col" />
          <Wire
            d="M 470 98 V 110"
            live={sig.addressBus.source === 'mode' || fsm.state === 'MODE_SET'}
            tone={maToneKey}
          />
          <Wire
            d="M 500 246 H 508 V 262 H 660 V 114 H 600 V 98"
            live={sig.addressBus.source === 'refresh' || refreshActive}
            tone="refresh"
          />
          <Wire d="M 650 70 H 670" live={rowOpen} tone={refreshActive ? 'refresh' : 'row'} />
          <Wire d="M 736 98 V 116" live={rowOpen} tone={refreshActive ? 'refresh' : 'row'} />
          <Wire d="M 736 172 V 196" live={rowOpen} tone={refreshActive ? 'refresh' : 'row'} />
          <Wire d="M 585 186 V 200" live={colCounterLive} tone="col" />
          <Wire d="M 585 248 V 268" live={ioActive} tone="col" />
          <Wire d="M 650 322 H 672" live={sig.dataBus.owner === 'controller'} tone="write" />
          <Wire d="M 672 352 H 650" live={sig.dataBus.owner === 'dram'} tone="read" />
          <Wire d="M 500 325 H 520" live={sig.dataBus.owner === 'controller'} tone="write" />
          <Wire d="M 520 399 H 500" live={sig.dataBus.owner === 'dram'} tone="read" />

          {/* ---------------- Controller blocks ---------------- */}
          <Block box={CPU} color={TONE.accent} active={blocks.cpu} title="CPU" subtitle="REQ → ACK">
            <text x={CPU.x + 10} y={CPU.y + 51} className="block-value">
              {`REQ${sig.req ? 1 : 0} · ACK${sig.ack ? 1 : 0}`}
            </text>
            <text x={CPU.x + 10} y={CPU.y + 65} className="block-sub">
              {cpuLine2}
            </text>
            <text
              x={CPU.x + 10}
              y={CPU.y + 79}
              className="block-sub"
              style={sig.dataBus.owner ? { fill: TONE[dataTone] } : undefined}
            >
              {cpuLine3}
            </text>
          </Block>

          <Block box={ARB} color={TONE.accent} active={blocks.arbiter} title="Arbiter" subtitle="refresh > CPU">
            <text x={ARB.x + 10} y={ARB.y + 51} className="block-value">
              {!sig.refreshEnabled
                ? 'ref: OFF'
                : refresh.pending
                  ? 'ref: PENDING'
                  : `ref: armed ${refresh.countdown}`}
            </text>
            <text x={ARB.x + 10} y={ARB.y + 65} className="block-sub">
              {arbLine2}
            </text>
            <text x={ARB.x + 10} y={ARB.y + 79} className="block-value">
              {`grant: ${sig.refreshing ? 'REF' : sig.active ? 'ACC' : sig.busy ? 'WAIT' : 'IDLE'}`}
            </text>
          </Block>

          <Block
            box={FSM}
            color={currentTone}
            active={blocks.control}
            title="Control logic"
            subtitle="SDRAM command FSM"
          >
            <text x={FSM.x + 10} y={FSM.y + 52} className="block-value">
              {FSM_FULL[fsm.state]}
            </text>
            <text x={FSM.x + 10} y={FSM.y + 68} className="block-sub">
              {fsm.state === 'IDLE'
                ? `op: ${refresh.pending ? 'REF due' : state.cpu.pending ? 'CPU queued' : '—'}`
                : `${fsm.elapsed}/${fsm.duration} · ${
                    fsm.operation === 'refresh' ? 'refresh' : (fsm.operation ?? 'idle')
                  }`}
            </text>
            <text x={FSM.x + 10} y={FSM.y + 84} className="block-sub">
              {`tRC ${derived.access.tRC} · tRCD ${config.tRcd}`}
            </text>
            <text x={FSM.x + 10} y={FSM.y + 98} className="block-sub">
              {`tRP ${config.tRp} · CL ${config.casLatency}`}
            </text>
            <text x={FSM.x + 10} y={FSM.y + 112} className="block-sub">
              {`BL${config.burstLength} · tRFC ${config.tRFC}`}
            </text>
          </Block>

          <Block
            box={ENC}
            color={controlTone}
            active={controlLive}
            title="Command encoder"
            subtitle="pin levels"
          >
            <text x={ENC.x + 10} y={ENC.y + 52} className="block-value">
              {`CMD ${COMMAND_SHORT[sig.command]}`}
            </text>
            <text x={ENC.x + 10} y={ENC.y + 68} className="block-sub">
              {`CS${sig.csN} RAS${sig.rasN} CAS${sig.casN}`}
            </text>
            <text x={ENC.x + 10} y={ENC.y + 84} className="block-sub">
              {`WE${sig.weN} · CLK ↑`}
            </text>
          </Block>

          <Block box={TIMER} color={TONE.refresh} active={blocks.refreshTimer} title="Refresh timer" subtitle="1 tick / cycle">
            <text x={TIMER.x + 10} y={TIMER.y + 51} className="block-value">
              {!sig.refreshEnabled
                ? 'OFF · paused'
                : refresh.pending
                  ? 'DUE · waiting'
                  : `left ${refresh.countdown} cyc`}
            </text>
            <text x={TIMER.x + 10} y={TIMER.y + 67} className="block-sub">
              {`interval ${config.refreshIntervalCycles} cyc`}
            </text>
          </Block>

          {/* Live interface readout */}
          <g>
            <rect
              x={LIVE.x}
              y={LIVE.y}
              width={LIVE.w}
              height={LIVE.h}
              rx={10}
              fill="var(--panel-2)"
              stroke="var(--border)"
              strokeDasharray="4 3"
            />
            <text x={LIVE.x + 10} y={LIVE.y + 20} className="block-title">
              Live interface
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 38} className="block-sub">
              {`CMD ${COMMAND_SHORT[sig.command]} · cyc ${state.cycle}`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 53} className="block-sub">
              {`A(11:0) = ${addrText}`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 68} className="block-sub">
              {`D(7:0) = ${dataText}${sig.dataBus.beat ? ` b${sig.dataBus.beat}` : ''}`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 83} className="block-sub">
              {`REQ=${sig.req ? 1 : 0} · ACK=${sig.ack ? 1 : 0}`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 98} className="block-sub">
              {`CS${sig.csN} RAS${sig.rasN} CAS${sig.casN} WE${sig.weN}`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 113} className="block-sub">
              {`ref ${!sig.refreshEnabled ? 'OFF' : refresh.pending ? 'PENDING' : `${refresh.countdown} cyc`}${
                sig.refreshing ? ' · busy' : ''
              }`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 128} className="block-sub">
              {`mode BL${state.modeRegister.burstLength} · CL${state.modeRegister.casLatency}`}
            </text>
            <text x={LIVE.x + 10} y={LIVE.y + 143} className="block-sub">
              {`READY=${sig.ready ? 1 : 0} · BUSY=${sig.busy ? 1 : 0}`}
            </text>
          </g>

          {/* ---------------- SDRAM blocks ---------------- */}
          <Block
            box={ADDR_REG}
            color={maToneKey}
            active={blocks.addressRegister}
            title="Address register"
            subtitle="A(11:0) latch"
          >
            <text x={ADDR_REG.x + 10} y={ADDR_REG.y + 46} className="block-value">
              {sig.addressBus.valid ? `A = 0x${formatHex(sig.addressBus.value ?? 0, 3)}` : 'A = High-Z'}
            </text>
          </Block>

          <Block
            box={ROW_MUX}
            color={maToneKey}
            active={blocks.rowMux}
            title="Row address mux"
            subtitle="row / ref select"
          >
            <text x={ROW_MUX.x + 10} y={ROW_MUX.y + 46} className="block-value">
              {`sel: ${getMaStageLabel(state)}`}
            </text>
          </Block>

          <Block
            box={CTRL_LOGIC}
            color={controlTone}
            active={blocks.control}
            title="Control logic"
            subtitle="command decoder"
          >
            <text x={CTRL_LOGIC.x + 10} y={CTRL_LOGIC.y + 47} className="block-value">
              {COMMAND_SHORT[sig.command] === 'NOP' ? 'NOP' : sig.command.replace(/_/g, ' ')}
            </text>
            <text x={CTRL_LOGIC.x + 10} y={CTRL_LOGIC.y + 60} className="block-sub">
              samples on CLK ↑
            </text>
          </Block>

          <Block
            box={REF_CTR}
            color={TONE.refresh}
            active={blocks.refreshCounter}
            title="Refresh counter"
            subtitle="row index · wraps"
          >
            <text x={REF_CTR.x + 10} y={REF_CTR.y + 46} className="block-value">
              {`next row ${refresh.rowCounter}`}
            </text>
            <text x={REF_CTR.x + 10} y={REF_CTR.y + 58} className="block-sub">
              {`active row ${refresh.currentRow ?? '—'}`}
            </text>
          </Block>

          <Block
            box={COL_CTR}
            color={TONE.col}
            active={blocks.columnCounter}
            title="Column addr ctr"
            subtitle="start col · ++"
          >
            <text x={COL_CTR.x + 10} y={COL_CTR.y + 46} className="block-value">
              {`col ${sig.columnCounter ?? '—'}`}
            </text>
          </Block>

          <Block
            box={COL_DEC}
            color={TONE.col}
            active={blocks.columnDecoder}
            title="Column decoder"
            subtitle="select bit line"
          />

          <Block
            box={IO}
            color={TONE.data}
            active={blocks.ioLogic}
            title="I/O logic"
            subtitle="data path"
          >
            <text x={IO.x + 10} y={IO.y + 54} className="block-value">
              {`D ${dataText}`}
            </text>
            <text x={IO.x + 10} y={IO.y + 70} className="block-value">
              {`beat ${sig.dataBus.beat ?? '—'} · ACK${sig.ack ? 1 : 0}`}
            </text>
            <text x={IO.x + 10} y={IO.y + 88} className="block-sub">
              {`drv: ${sig.dataBus.owner === 'controller' ? 'CPU' : (sig.dataBus.owner ?? 'High-Z')}`}
            </text>
            <text x={IO.x + 10} y={IO.y + 103} className="block-sub">
              rd: array → out
            </text>
            <text x={IO.x + 10} y={IO.y + 117} className="block-sub">
              wr: bus → array
            </text>
          </Block>

          <Block
            box={DATA_IN}
            color={TONE.write}
            active={blocks.dataIn}
            title="Data input register"
            subtitle="D(7:0) write data"
          >
            <text x={DATA_IN.x + 10} y={DATA_IN.y + 46} className="block-value">
              {sig.dataBus.owner === 'controller' && sig.dataBus.value !== null
                ? `D = 0x${formatHex(sig.dataBus.value, dataDigits)}`
                : 'D = —'}
            </text>
          </Block>

          <Block
            box={DATA_OUT}
            color={TONE.read}
            active={blocks.dataOut}
            title="Data output register"
            subtitle="D(7:0) read data"
          >
            <text x={DATA_OUT.x + 10} y={DATA_OUT.y + 46} className="block-value">
              {sig.dataBus.owner === 'dram' && sig.dataBus.value !== null
                ? `D = 0x${formatHex(sig.dataBus.value, dataDigits)}`
                : 'D = —'}
            </text>
          </Block>

          <Block
            box={ROW_LATCH}
            color={refreshActive ? TONE.refresh : TONE.row}
            active={blocks.rowLatches}
            title="Row addr latches"
            subtitle="hold open row"
          >
            <text x={ROW_LATCH.x + 10} y={ROW_LATCH.y + 46} className="block-value">
              {`row ${activeRow ?? '—'}`}
            </text>
          </Block>

          <Block
            box={ROW_DEC}
            color={refreshActive ? TONE.refresh : TONE.row}
            active={blocks.rowDecoder}
            title="Row decoder"
            subtitle="one-hot line"
          >
            <text x={ROW_DEC.x + 10} y={ROW_DEC.y + 46} className="block-value">
              {`WL row ${activeRow ?? '—'}`}
            </text>
          </Block>

          <Block
            box={ARRAY}
            color={refreshActive ? TONE.refresh : TONE.row}
            active={blocks.array}
            title="Memory cell array"
            subtitle={`${derived.rowCount}×${derived.colCount} · ${config.dataBits}-bit cells`}
          >
            {Array.from({ length: previewRows * previewCols }, (_, index) => {
              const r = Math.floor(index / previewCols);
              const c = index % previewCols;
              const rowHit = rowBucket === r;
              const colHit = colBucket === c;
              const stroke = rowHit
                ? refreshActive
                  ? TONE.refresh
                  : TONE.row
                : colHit
                  ? TONE.col
                  : 'var(--border-strong)';
              const fill = rowHit
                ? refreshActive
                  ? 'var(--refresh-soft)'
                  : 'var(--row-soft)'
                : colHit
                  ? 'var(--col-soft)'
                  : 'var(--panel)';
              return (
                <rect
                  key={index}
                  x={gridX + c * (cellW + cellGap)}
                  y={gridY + r * (cellH + cellGap)}
                  width={cellW}
                  height={cellH}
                  rx={2.5}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={rowHit || colHit ? 1.5 : 1}
                />
              );
            })}
            <text x={ARRAY.x + 12} y={ARRAY.y + 146} className="block-sub">
              word line selects row
            </text>
            <text x={ARRAY.x + 12} y={ARRAY.y + 161} className="block-sub">
              {rowOpen
                ? `${refreshActive ? 'refreshing' : 'open'} row ${activeRow}${activeCol !== null ? ` · col ${activeCol}` : ''}`
                : 'no row open'}
            </text>
          </Block>
        </svg>
      </div>
    </Panel>
  );
}
