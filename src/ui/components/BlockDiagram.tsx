import type { CSSProperties } from 'react';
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

// Fixed 800 x 500 grid: controller (left) | pin bundle (centre) | SDRAM chip (right).
const VIEW = { w: 800, h: 500 };
const CTRL: Box = { x: 6, y: 6, w: 238, h: 488 };
const IFACE: Box = { x: 268, y: 6, w: 120, h: 488 };
const CHIP: Box = { x: 412, y: 6, w: 382, h: 488 };

const CTRL_COL: Box = { x: 14, y: 38, w: 222, h: 82 };
const CTRL_STEP = 90;
const CTRL_BOXES = {
  cpu: { ...CTRL_COL, y: CTRL_COL.y + 0 * CTRL_STEP },
  arbiter: { ...CTRL_COL, y: CTRL_COL.y + 1 * CTRL_STEP },
  control: { ...CTRL_COL, y: CTRL_COL.y + 2 * CTRL_STEP },
  encoder: { ...CTRL_COL, y: CTRL_COL.y + 3 * CTRL_STEP },
  timer: { ...CTRL_COL, y: CTRL_COL.y + 4 * CTRL_STEP },
};

// Chip grid: two columns (174 / 184 wide) with an 8 px routing lane between them.
const CHIP_LEFT = 418;
const CHIP_RIGHT = 600;
const CHIP_LEFT_W = 174;
const CHIP_RIGHT_W = 184;
const CHIP_H = 68;
const CHIP_Y = [38, 113, 188, 263, 338, 413] as const;
const CHIP_BOXES = {
  addrReg: { x: CHIP_LEFT, y: CHIP_Y[0], w: CHIP_LEFT_W, h: CHIP_H },
  rowMux: { x: CHIP_RIGHT, y: CHIP_Y[0], w: CHIP_RIGHT_W, h: CHIP_H },
  ctrlLogic: { x: CHIP_LEFT, y: CHIP_Y[1], w: CHIP_LEFT_W, h: CHIP_H },
  rowLatch: { x: CHIP_RIGHT, y: CHIP_Y[1], w: CHIP_RIGHT_W, h: CHIP_H },
  refCounter: { x: CHIP_LEFT, y: CHIP_Y[2], w: CHIP_LEFT_W, h: CHIP_H },
  rowDec: { x: CHIP_RIGHT, y: CHIP_Y[2], w: CHIP_RIGHT_W, h: CHIP_H },
  colCounter: { x: CHIP_LEFT, y: CHIP_Y[3], w: CHIP_LEFT_W, h: CHIP_H },
  array: { x: CHIP_RIGHT, y: CHIP_Y[3], w: CHIP_RIGHT_W, h: CHIP_H },
  colDec: { x: CHIP_LEFT, y: CHIP_Y[4], w: CHIP_LEFT_W, h: CHIP_H },
  io: { x: CHIP_RIGHT, y: CHIP_Y[4], w: CHIP_RIGHT_W, h: CHIP_H },
  dataIn: { x: CHIP_LEFT, y: CHIP_Y[5], w: CHIP_LEFT_W, h: CHIP_H },
  dataOut: { x: CHIP_RIGHT, y: CHIP_Y[5], w: CHIP_RIGHT_W, h: CHIP_H },
};

const PIN_LABELS = ['CLK', 'CS_n', 'RAS_n', 'CAS_n', 'WE_n', 'A(11:0)', 'D(7:0)'] as const;
const PIN_H = 50;
const PIN_GAP = 10;
const PIN_Y0 = 76;

function DiagramBox({
  id,
  box,
  title,
  detail1,
  detail2,
  color,
  active,
  detailTone,
}: {
  id: string;
  box: Box;
  title: string;
  detail1?: string;
  detail2?: string;
  color: string;
  active: boolean;
  detailTone?: 'value' | 'muted';
}) {
  const tall = box.h >= 76;
  return (
    <g
      className={`bd-block${active ? ' is-active' : ''}`}
      data-bd-box={id}
      data-block={id}
      style={{ '--block-color': color } as CSSProperties}
    >
      <title>{`${title}${active ? ' — active in this cycle' : ''}`}</title>
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        rx={9}
        className={`block-box${active ? ' is-active' : ''}`}
      />
      <text x={box.x + 7} y={box.y + (tall ? 25 : 21)} className="bd-title">
        {title}
      </text>
      {detail1 !== undefined && (
        <text
          x={box.x + 7}
          y={box.y + (tall ? 48 : 41)}
          className={`bd-detail${detailTone === 'value' ? ' is-value' : ''}`}
        >
          {detail1}
        </text>
      )}
      {detail2 !== undefined && (
        <text
          x={box.x + 7}
          y={box.y + (tall ? 66 : 58)}
          className={`bd-detail${detailTone === 'value' ? ' is-value' : ''}`}
        >
          {detail2}
        </text>
      )}
    </g>
  );
}

function Arrow({
  d,
  tone = 'accent',
  live = false,
  both = false,
}: {
  d: string;
  tone?: Tone;
  live?: boolean;
  both?: boolean;
}) {
  return (
    <path
      d={d}
      className={`bd-wire${live ? ' is-live' : ''}`}
      data-bd-wire=""
      style={{ '--wire-color': TONE[tone] } as CSSProperties}
      markerEnd={`url(#bd-arrow-${live ? tone : 'muted'})`}
      markerStart={both ? `url(#bd-arrow-${live ? tone : 'muted'}-start)` : undefined}
    />
  );
}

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
  const dataTone: Tone =
    sig.dataBus.owner === 'controller' ? 'write' : sig.dataBus.owner === 'dram' ? 'read' : 'data';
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

  const grantLive = fsm.state !== 'IDLE';
  const cpuReqLive = sig.req || state.cpu.pending !== null;
  const controlLive = sig.command !== 'NOP';
  const reloadLive = refreshActive && fsm.state === 'AUTO_REFRESH';
  const dataBusLive = sig.dataBus.owner !== null;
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
  const arbLine1 = !sig.refreshEnabled
    ? 'ref: OFF'
    : refresh.pending
      ? 'ref: PENDING'
      : `ref: armed ${refresh.countdown}`;
  const arbLine2 = `grant: ${sig.refreshing ? 'REF' : sig.active ? 'ACC' : sig.busy ? 'WAIT' : 'IDLE'}`;
  const fsmLine2 =
    fsm.state === 'IDLE'
      ? `op: ${refresh.pending ? 'REF due' : state.cpu.pending ? 'CPU queued' : '—'}`
      : `${fsm.elapsed}/${fsm.duration} · ${fsm.operation === 'refresh' ? 'refresh' : (fsm.operation ?? 'idle')}`;

  const pinState: Record<(typeof PIN_LABELS)[number], { tone: Tone; live: boolean }> = {
    CLK: { tone: 'accent', live: true },
    CS_n: { tone: controlTone, live: controlLive },
    RAS_n: { tone: controlTone, live: controlLive },
    CAS_n: { tone: controlTone, live: controlLive },
    WE_n: { tone: controlTone, live: controlLive },
    'A(11:0)': { tone: maToneKey, live: sig.addressBus.valid },
    'D(7:0)': { tone: dataTone, live: dataBusLive },
  };

  const ctrlMidX = CTRL_COL.x + CTRL_COL.w / 2;
  const ctrlArrowTones: Tone[] = ['accent', pathTone, 'accent', 'refresh'];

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
          viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}
          preserveAspectRatio="xMidYMid meet"
          className="svg-fit bd-svg"
          role="img"
          aria-label="SDRAM block diagram. SDRAM controller on the left with CPU, arbiter, control logic, command encoder and refresh timer; a labelled pin interface with CLK, CS_n, RAS_n, CAS_n, WE_n, A(11:0) and D(7:0) in the middle; and the SDRAM chip on the right with address register, control logic, row address mux, refresh counter, row address latches, row decoder, column address counter, memory cell array, column decoder, I/O logic, data input register and data output register."
        >
          <defs>
            <marker
              id="bd-arrow-muted"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 Z" fill="var(--border-strong)" />
            </marker>
            <marker
              id="bd-arrow-muted-start"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="5"
              markerHeight="5"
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
                markerWidth="5"
                markerHeight="5"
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
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 Z" fill={TONE[tone]} />
              </marker>
            ))}
          </defs>

          {/* Region frames and titles */}
          <rect
            x={CTRL.x}
            y={CTRL.y}
            width={CTRL.w}
            height={CTRL.h}
            rx={14}
            className="bd-region bd-region-controller"
            data-bd-region="controller"
          />
          <text x={CTRL.x + 12} y={CTRL.y + 24} className="bd-region-title" data-bd-region-label="controller">
            SDRAM CONTROLLER
          </text>

          <rect
            x={IFACE.x}
            y={IFACE.y}
            width={IFACE.w}
            height={IFACE.h}
            rx={14}
            className="bd-region bd-region-interface"
            data-bd-region="interface"
          />
          <text
            x={IFACE.x + IFACE.w / 2}
            y={IFACE.y + 21}
            textAnchor="middle"
            className="bd-interface-title"
            data-bd-region-label="interface"
          >
            SDRAM
          </text>
          <text
            x={IFACE.x + IFACE.w / 2}
            y={IFACE.y + 42}
            textAnchor="middle"
            className="bd-interface-title"
            data-bd-region-label="interface"
          >
            INTERFACE
          </text>

          <rect
            x={CHIP.x}
            y={CHIP.y}
            width={CHIP.w}
            height={CHIP.h}
            rx={14}
            className="bd-region bd-region-chip"
            data-bd-region="chip"
          />
          <text x={CHIP.x + 12} y={CHIP.y + 24} className="bd-region-title" data-bd-region-label="chip">
            SDRAM CHIP
          </text>

          {/* Controller internal flow arrows (gaps between rows) */}
          {ctrlArrowTones.map((tone, index) => {
            const fromY = CTRL_BOXES.cpu.y + index * CTRL_STEP + CTRL_COL.h;
            const live = index === 0 ? cpuReqLive : index === 1 ? grantLive : index === 2 ? blocks.control : refresh.pending || reloadLive;
            return (
              <Arrow
                key={`ctrl-arrow-${index}`}
                d={`M ${ctrlMidX} ${fromY} V ${fromY + 8}`}
                tone={index === 1 ? pathTone : index === 3 ? 'refresh' : tone}
                live={live}
              />
            );
          })}

          {/* Chip internal flow arrows (gaps between grid rows / columns) */}
          <Arrow
            d={`M ${CHIP_RIGHT + CHIP_RIGHT_W / 2} ${CHIP_Y[0] + CHIP_H} V ${CHIP_Y[1]}`}
            tone={maToneKey}
            live={sig.addressBus.source !== 'column'}
          />
          <Arrow
            d={`M ${CHIP_RIGHT + CHIP_RIGHT_W / 2} ${CHIP_Y[1] + CHIP_H} V ${CHIP_Y[2]}`}
            tone={refreshActive ? 'refresh' : 'row'}
            live={activeRow !== null}
          />
          <Arrow
            d={`M ${CHIP_RIGHT + CHIP_RIGHT_W / 2} ${CHIP_Y[2] + CHIP_H} V ${CHIP_Y[3]}`}
            tone={refreshActive ? 'refresh' : 'row'}
            live={activeRow !== null}
          />
          <Arrow
            d={`M ${CHIP_RIGHT + CHIP_RIGHT_W / 2} ${CHIP_Y[3] + CHIP_H} V ${CHIP_Y[4]}`}
            tone="col"
            live={dataBusLive}
            both
          />
          <Arrow
            d={`M ${CHIP_RIGHT + CHIP_RIGHT_W / 2} ${CHIP_Y[4] + CHIP_H} V ${CHIP_Y[5]}`}
            tone="read"
            live={sig.dataBus.owner === 'dram'}
          />
          <Arrow
            d={`M ${CHIP_LEFT + CHIP_LEFT_W / 2} ${CHIP_Y[0] + CHIP_H} V ${CHIP_Y[1]}`}
            tone={maToneKey}
            live={blocks.addressRegister || blocks.control}
          />
          <Arrow
            d={`M ${CHIP_LEFT + CHIP_LEFT_W / 2} ${CHIP_Y[3] + CHIP_H} V ${CHIP_Y[4]}`}
            tone="col"
            live={sig.addressBus.source === 'column'}
          />
          <Arrow
            d={`M ${CHIP_LEFT + CHIP_LEFT_W} ${CHIP_Y[0] + CHIP_H / 2} H ${CHIP_RIGHT}`}
            tone={maToneKey}
            live={blocks.addressRegister}
          />
          <Arrow
            d={`M ${CHIP_LEFT + CHIP_LEFT_W} ${CHIP_Y[2] + CHIP_H / 2} H ${CHIP_RIGHT}`}
            tone="refresh"
            live={refreshActive}
          />
          <Arrow
            d={`M ${CHIP_LEFT + CHIP_LEFT_W} ${CHIP_Y[4] + CHIP_H / 2} H ${CHIP_RIGHT}`}
            tone="col"
            live={blocks.columnDecoder}
          />

          {/* Interface pins + boundary arrows */}
          {PIN_LABELS.map((label, index) => {
            const y = PIN_Y0 + index * (PIN_H + PIN_GAP);
            const statePin = pinState[label];
            const midY = y + PIN_H / 2;
            return (
              <g key={label} data-bd-pin={label}>
                <rect
                  x={IFACE.x + 8}
                  y={y}
                  width={IFACE.w - 16}
                  height={PIN_H}
                  rx={8}
                  className={`bd-pin-box${statePin.live ? ' is-live' : ''}`}
                  data-bd-box={`pin-${label}`}
                  style={{ '--pin-color': TONE[statePin.tone] } as CSSProperties}
                />
                <text
                  x={IFACE.x + IFACE.w / 2}
                  y={y + 32}
                  textAnchor="middle"
                  className="bd-pin-text"
                  style={statePin.live ? { fill: TONE[statePin.tone] } : undefined}
                >
                  {label}
                </text>
                <Arrow
                  d={`M ${CTRL.x + CTRL.w} ${midY} H ${IFACE.x + 8}`}
                  tone={statePin.tone}
                  live={statePin.live}
                />
                <Arrow
                  d={`M ${IFACE.x + IFACE.w - 8} ${midY} H ${CHIP.x}`}
                  tone={statePin.tone}
                  live={statePin.live}
                  both={label === 'D(7:0)'}
                />
              </g>
            );
          })}

          {/* Controller blocks */}
          <DiagramBox
            id="cpu"
            box={CTRL_BOXES.cpu}
            title="CPU"
            detail1={`REQ ${sig.req ? 1 : 0} · ACK ${sig.ack ? 1 : 0}`}
            detail2={cpuLine2}
            color={TONE.accent}
            active={blocks.cpu}
            detailTone="value"
          />
          <DiagramBox
            id="arbiter"
            box={CTRL_BOXES.arbiter}
            title="Arbiter"
            detail1={arbLine1}
            detail2={arbLine2}
            color={TONE.accent}
            active={blocks.arbiter}
            detailTone="value"
          />
          <DiagramBox
            id="control-logic"
            box={CTRL_BOXES.control}
            title="Control logic"
            detail1={FSM_FULL[fsm.state]}
            detail2={fsmLine2}
            color={currentTone}
            active={blocks.control}
            detailTone="value"
          />
          <DiagramBox
            id="command-encoder"
            box={CTRL_BOXES.encoder}
            title="Command encoder"
            detail1={`CMD ${COMMAND_SHORT[sig.command]}`}
            detail2={`CS${sig.csN} RAS${sig.rasN} CAS${sig.casN} WE${sig.weN}`}
            color={TONE[controlTone]}
            active={controlLive}
            detailTone="value"
          />
          <DiagramBox
            id="refresh-timer"
            box={CTRL_BOXES.timer}
            title="Refresh timer"
            detail1={
              !sig.refreshEnabled
                ? 'OFF · paused'
                : refresh.pending
                  ? 'DUE · waiting'
                  : `left ${refresh.countdown} cyc`
            }
            detail2={`interval ${config.refreshIntervalCycles} cyc`}
            color={TONE.refresh}
            active={blocks.refreshTimer}
            detailTone="value"
          />

          {/* SDRAM chip blocks */}
          <DiagramBox
            id="address-register"
            box={CHIP_BOXES.addrReg}
            title="Address register"
            detail1={sig.addressBus.valid ? `A = ${addrText}` : 'A = High-Z'}
            color={TONE[maToneKey]}
            active={blocks.addressRegister}
            detailTone="value"
          />
          <DiagramBox
            id="row-address-mux"
            box={CHIP_BOXES.rowMux}
            title="Row address mux"
            detail1={`sel: ${getMaStageLabel(state)}`}
            color={TONE[maToneKey]}
            active={blocks.rowMux}
            detailTone="value"
          />
          <DiagramBox
            id="chip-control-logic"
            box={CHIP_BOXES.ctrlLogic}
            title="Control logic"
            detail1={`CMD ${COMMAND_SHORT[sig.command]}`}
            color={TONE[controlTone]}
            active={blocks.control}
            detailTone="value"
          />
          <DiagramBox
            id="row-address-latches"
            box={CHIP_BOXES.rowLatch}
            title="Row addr latches"
            detail1={`row ${activeRow ?? '—'}`}
            color={refreshActive ? TONE.refresh : TONE.row}
            active={blocks.rowLatches}
            detailTone="value"
          />
          <DiagramBox
            id="refresh-counter"
            box={CHIP_BOXES.refCounter}
            title="Refresh counter"
            detail1={`next row ${refresh.rowCounter}`}
            color={TONE.refresh}
            active={blocks.refreshCounter}
            detailTone="value"
          />
          <DiagramBox
            id="row-decoder"
            box={CHIP_BOXES.rowDec}
            title="Row decoder"
            detail1={`WL row ${activeRow ?? '—'}`}
            color={refreshActive ? TONE.refresh : TONE.row}
            active={blocks.rowDecoder}
            detailTone="value"
          />
          <DiagramBox
            id="column-address-counter"
            box={CHIP_BOXES.colCounter}
            title="Column addr ctr"
            detail1={`col ${sig.columnCounter ?? '—'}`}
            color={TONE.col}
            active={blocks.columnCounter}
            detailTone="value"
          />
          <DiagramBox
            id="memory-array"
            box={CHIP_BOXES.array}
            title="Memory cell array"
            detail1={`${derived.rowCount}×${derived.colCount} cells`}
            detail2={`${config.dataBits}-bit data`}
            color={refreshActive ? TONE.refresh : TONE.row}
            active={blocks.array}
            detailTone="value"
          />
          <DiagramBox
            id="column-decoder"
            box={CHIP_BOXES.colDec}
            title="Column decoder"
            detail1="select bit line"
            color={TONE.col}
            active={blocks.columnDecoder}
            detailTone="value"
          />
          <DiagramBox
            id="io-logic"
            box={CHIP_BOXES.io}
            title="I/O logic"
            detail1={`D ${dataText}`}
            color={TONE.data}
            active={blocks.ioLogic}
            detailTone="value"
          />
          <DiagramBox
            id="data-input-register"
            box={CHIP_BOXES.dataIn}
            title="Data input register"
            detail1={
              sig.dataBus.owner === 'controller' && sig.dataBus.value !== null
                ? `D = 0x${formatHex(sig.dataBus.value, dataDigits)}`
                : 'D = —'
            }
            color={TONE.write}
            active={blocks.dataIn}
            detailTone="value"
          />
          <DiagramBox
            id="data-output-register"
            box={CHIP_BOXES.dataOut}
            title="Data output register"
            detail1={
              sig.dataBus.owner === 'dram' && sig.dataBus.value !== null
                ? `D = 0x${formatHex(sig.dataBus.value, dataDigits)}`
                : 'D = —'
            }
            color={TONE.read}
            active={blocks.dataOut}
            detailTone="value"
          />
        </svg>
      </div>
    </Panel>
  );
}
