import { deriveConfig, encodeModeRegister } from './config';
import {
  asBit,
  bitAt,
  deriveGateNets,
  gateAnd,
  gateNot,
  gateOr,
  type Bit,
  type GateNets,
} from './gates';
import type { DramConfig, SimState } from './types';

/**
 * Pure derived circuit description for the single connected Gate Level view.
 *
 * It only reads the already-derived gate netlists (deriveGateNets) and adds
 * block / port / wire metadata. No simulation behaviour lives here.
 */

export type SignalGroup = 'request' | 'command' | 'address' | 'refresh' | 'status';

export type BlockId =
  | 'cpu'
  | 'timer'
  | 'counter'
  | 'arbiter'
  | 'fsm'
  | 'muxSelect'
  | 'encoder'
  | 'statusLogic'
  | 'mux'
  | 'decoder'
  | 'pinsCmd'
  | 'pinsStatus'
  | 'pinsAddr'
  | 'memory';

export type WideBlockId = 'mux' | 'decoder';

export interface CircuitPort {
  /** Globally unique port id: `${block}.${name}`. */
  id: string;
  block: BlockId;
  name: string;
  label: string;
  /** Visual side of the port: left inputs / right outputs, with feedback exceptions. */
  side: 'in' | 'out';
  /** Block edge the port sits on (defaults to left for inputs, right for outputs). */
  edge: 'left' | 'right';
  /** Row index within this edge's port stack (0 = top). */
  row: number;
  width: number;
  /** Live logic levels, LSB first (length === width). */
  bits: Bit[];
  /** External pad: not connected to an inter-block wire. */
  terminal: boolean;
}

export interface CircuitWire {
  id: string;
  /** Exactly one visible label per wire. */
  label: string;
  group: SignalGroup;
  from: { block: BlockId; port: string };
  to: { block: BlockId; port: string };
  /** Live logic levels, LSB first. */
  bits: Bit[];
  width: number;
  value: number;
  bus: boolean;
}

export type SchematicKind =
  | 'cpu'
  | 'timer'
  | 'counter'
  | 'arbiter'
  | 'fsm'
  | 'select'
  | 'encoder'
  | 'status'
  | 'mux'
  | 'decoder'
  | 'pins'
  | 'pinsStatus'
  | 'pinsAddr'
  | 'memory';

export interface CircuitBlock {
  id: BlockId;
  kind: SchematicKind;
  title: string;
  subtitle: string;
  /** Fixed left-to-right stage column. */
  stage: number;
  x: number;
  y: number;
  width: number;
  schematicHeight: number;
  height: number;
  /** Wide blocks expand their bit slice / word lines in place. */
  wide?: WideBlockId;
  expanded: boolean;
}

export interface CircuitModel {
  layoutKey: string;
  config: DramConfig;
  addressBits: number;
  rowBits: number;
  colBits: number;
  dataBits: number;
  rowCount: number;
  colCount: number;
  /** Physical A(11:0) bus width. */
  addressBusBits: number;
  /** Number of netlist bit slices derived by deriveAddressMux(). */
  muxBitCount: number;
  cycle: number;
  nets: GateNets;
  status: StatusLogicNets;
  blocks: CircuitBlock[];
  ports: CircuitPort[];
  portById: Record<string, CircuitPort>;
  wires: CircuitWire[];
  wireById: Record<string, CircuitWire>;
  /** Output ports that fan out to more than one wire (junction dots). */
  junctions: string[];
  expanded: { mux: boolean; decoder: boolean };
}

export interface BuildCircuitOptions {
  expandMux?: boolean;
  expandDecoder?: boolean;
}

// ---------------------------------------------------------------------------
// Fixed geometry constants (shared by layout and rendering)
// ---------------------------------------------------------------------------

export const CIRCUIT_GEOM = {
  header: 32,
  row: 22,
  rowTopGap: 8,
  rowCenter: 11,
  bottom: 8,
  schematicDefault: 48,
  schematicMuxCollapsed: 62,
  schematicMuxRow: 25,
  schematicMuxPad: 10,
  schematicDecoderCollapsed: 60,
  schematicDecoderRow: 25,
  schematicDecoderTop: 10,
  schematicMemory: 112,
} as const;

/** Physical A(11:0) bus, zero-extended above the logical row+col bits. */
export const ADDRESS_BUS_BITS = 12;

/** Mode word bits produced by encodeModeRegister (A[6:0]). */
export const MODE_WORD_BITS = 7;

export function portCenterY(block: Pick<CircuitBlock, 'schematicHeight'>, row: number): number {
  return (
    CIRCUIT_GEOM.header +
    block.schematicHeight +
    CIRCUIT_GEOM.rowTopGap +
    row * CIRCUIT_GEOM.row +
    CIRCUIT_GEOM.rowCenter
  );
}

// ---------------------------------------------------------------------------
// Status logic (FSM + arbiter request -> BUSY, ACTIVE, REFRESHING, READY)
// ---------------------------------------------------------------------------

export interface StatusLogicNets {
  stateBusy: Bit;
  opRead: Bit;
  opWrite: Bit;
  opRefresh: Bit;
  activeAny: Bit;
  active: Bit;
  refreshing: Bit;
  anyReq: Bit;
  busy: Bit;
  ready: Bit;
}

export function deriveStatusLogic(
  state: SimState,
  nets: GateNets = deriveGateNets(state),
): StatusLogicNets {
  const stateBusy = nets.arbiter.stateBusy;
  const activeAny = gateOr(nets.encoder.opRead, nets.encoder.opWrite);
  const active = gateAnd(stateBusy, activeAny);
  const refreshing = gateAnd(stateBusy, nets.encoder.opRefresh);
  const anyReq = nets.arbiter.anyReq;
  const busy = gateOr(stateBusy, anyReq);
  const ready = gateNot(busy);
  return {
    stateBusy,
    opRead: nets.encoder.opRead,
    opWrite: nets.encoder.opWrite,
    opRefresh: nets.encoder.opRefresh,
    activeAny,
    active,
    refreshing,
    anyReq,
    busy,
    ready,
  };
}

// ---------------------------------------------------------------------------
// Small bit helpers
// ---------------------------------------------------------------------------

export function intBits(value: number, width: number): Bit[] {
  return Array.from({ length: width }, (_, index) => bitAt(value, index));
}

export function bitsToValue(bits: Bit[]): number {
  return bits.reduce<number>((acc, bit, index) => acc | (bit << index), 0);
}

/** FSM state encoded as a 4-bit index (0 = IDLE). */
export function encodeFsmState(nets: GateNets): number {
  const index = nets.encoder.flags.findIndex((flag) => flag.on === 1);
  return index >= 0 ? index : 0;
}

/** Operation encoded as 2 bits: 0 none, 1 read, 2 write, 3 refresh. */
export function encodeFsmOperation(nets: GateNets): number {
  if (nets.encoder.opRefresh) return 3;
  if (nets.encoder.opWrite) return 2;
  if (nets.encoder.opRead) return 1;
  return 0;
}

/** Zero-extends mux netlist output bits to the physical A(11:0) bus. */
export function addressBusBits(nets: GateNets): Bit[] {
  return Array.from({ length: ADDRESS_BUS_BITS }, (_, index) =>
    index < nets.mux.outBits.length ? nets.mux.outBits[index]! : 0,
  );
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

interface PortSpec {
  name: string;
  label: string;
  side: 'in' | 'out';
  bits: Bit[];
  terminal?: boolean;
  /** Override the default edge (inputs left, outputs right), e.g. feedback. */
  edge?: 'left' | 'right';
}

interface BlockSpec {
  id: BlockId;
  kind: SchematicKind;
  title: string;
  subtitle: string;
  stage: number;
  width: number;
  schematicHeight: number;
  wide?: WideBlockId;
  expanded?: boolean;
  ports: PortSpec[];
}

interface WireSpec {
  id: string;
  label: string;
  group: SignalGroup;
  from: string;
  to: string;
}

export function buildCircuitModel(
  state: SimState,
  options: BuildCircuitOptions = {},
): CircuitModel {
  const config = state.config;
  const derived = deriveConfig(config);
  const nets = deriveGateNets(state);
  const status = deriveStatusLogic(state, nets);
  const rowBits = config.rowBits;
  const colBits = config.colBits;
  const dataBits = config.dataBits;
  const rowCount = 1 << rowBits;
  const colCount = 1 << colBits;
  const addressBits = derived.addressBits;
  const muxBitCount = nets.mux.bitCount;
  const expandMux = options.expandMux === true;
  const expandDecoder = options.expandDecoder === true;

  // --- Live port values -----------------------------------------------------
  const muxRowBits: Bit[] = Array.from(
    { length: rowBits },
    (_, index) => nets.mux.bits[index]?.rowBit ?? 0,
  );
  const muxColBits: Bit[] = Array.from(
    { length: colBits },
    (_, index) => nets.mux.bits[index]?.colBit ?? 0,
  );
  const modeWord = encodeModeRegister(state.modeRegister);
  const muxModeBits: Bit[] = Array.from(
    { length: MODE_WORD_BITS },
    (_, index) => nets.mux.bits[index]?.modeBit ?? bitAt(modeWord, index),
  );
  const counterBits: Bit[] = nets.counter.bits.map((item) => item.q);
  const stateBits = intBits(encodeFsmState(nets), 4);
  const opBits = intBits(encodeFsmOperation(nets), 2);
  const selectBits: Bit[] = [
    nets.mux.select.row,
    nets.mux.select.col,
    nets.mux.select.ref,
    nets.mux.select.mode,
  ];
  const busBits = addressBusBits(nets);
  const rowLatchBits: Bit[] = nets.decoder.inputBits.slice(0, rowBits);
  const wordLineBits: Bit[] = nets.decoder.wordLines.slice(0, rowCount);

  const pending = state.cpu.pending;
  const tx = state.transaction;
  const last = state.lastResult;
  const cpuAddrValue =
    pending?.addr ??
    (tx ? (tx.row << colBits) | tx.col : last ? (last.row << colBits) | last.col : 0);
  const cpuDataValue = pending?.data ?? tx?.data ?? last?.data ?? 0;
  const cpuRwWrite = (pending?.rw ?? tx?.rw ?? last?.rw) === 'write';
  const cpuReqLine = state.signals.req || pending !== null;

  // --- Block and port definitions ------------------------------------------
  const muxSchematicHeight = expandMux
    ? CIRCUIT_GEOM.schematicMuxPad + ADDRESS_BUS_BITS * CIRCUIT_GEOM.schematicMuxRow
    : CIRCUIT_GEOM.schematicMuxCollapsed;
  const decoderSchematicHeight = expandDecoder
    ? CIRCUIT_GEOM.schematicDecoderTop +
      rowCount * CIRCUIT_GEOM.schematicDecoderRow
    : CIRCUIT_GEOM.schematicDecoderCollapsed;

  const blocks: BlockSpec[] = [
    {
      id: 'cpu',
      kind: 'cpu',
      title: 'CPU inputs',
      subtitle: 'request pads & address split',
      stage: 0,
      width: 122,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'req', label: 'REQ', side: 'in', bits: [asBit(cpuReqLine)], terminal: true },
        { name: 'rw', label: 'RW', side: 'in', bits: [asBit(cpuRwWrite)], terminal: true },
        {
          name: 'addr',
          label: `A(${addressBits - 1}:0)`,
          side: 'in',
          bits: intBits(cpuAddrValue, addressBits),
          terminal: true,
        },
        {
          name: 'data',
          label: `D(${dataBits - 1}:0)`,
          side: 'in',
          bits: intBits(cpuDataValue, dataBits),
          terminal: true,
        },
        { name: 'cpuReq', label: 'cpuReq', side: 'out', bits: [nets.arbiter.cpuReq] },
        { name: 'row', label: `row[${rowBits - 1}:0]`, side: 'out', bits: muxRowBits },
        { name: 'col', label: `col[${colBits - 1}:0]`, side: 'out', bits: muxColBits },
        { name: 'mode', label: 'mode[6:0]', side: 'out', bits: muxModeBits },
      ],
    },
    {
      id: 'timer',
      kind: 'timer',
      title: 'Refresh timer',
      subtitle: 'countdown → pending request',
      stage: 0,
      width: 136,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        {
          name: 'clk',
          label: 'tick',
          side: 'in',
          bits: [asBit(state.fsm.state !== 'IDLE')],
          terminal: true,
        },
        {
          name: 'refreshPending',
          label: 'refPend',
          side: 'out',
          bits: [nets.arbiter.refreshPending],
        },
        {
          name: 'refreshEnabled',
          label: 'refEn',
          side: 'out',
          bits: [nets.arbiter.refreshEnabled],
        },
      ],
    },
    {
      id: 'counter',
      kind: 'counter',
      title: 'Refresh counter',
      subtitle: 'row counter FFs + incrementer',
      stage: 3,
      width: 156,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'clk', label: 'clk', side: 'in', bits: [1], terminal: true },
        { name: 'inc', label: 'inc', side: 'in', bits: [nets.counter.incrementPulse] },
        { name: 'q', label: `q[${rowBits - 1}:0]`, side: 'out', bits: counterBits },
      ],
    },
    {
      id: 'arbiter',
      kind: 'arbiter',
      title: 'Arbiter',
      subtitle: 'refresh wins over CPU request',
      stage: 1,
      width: 130,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'cpuReq', label: 'cpuReq', side: 'in', bits: [nets.arbiter.cpuReq] },
        {
          name: 'refreshPending',
          label: 'refPend',
          side: 'in',
          bits: [nets.arbiter.refreshPending],
        },
        {
          name: 'refreshEnabled',
          label: 'refEn',
          side: 'in',
          bits: [nets.arbiter.refreshEnabled],
        },
        { name: 'grantCpu', label: 'grantCpu', side: 'out', bits: [nets.arbiter.grantCpu] },
        {
          name: 'grantRefresh',
          label: 'grantRef',
          side: 'out',
          bits: [nets.arbiter.grantRefresh],
        },
        // Feedback input: stateBusy arrives from the FSM on the arbiter's right edge.
        {
          name: 'stateBusy',
          label: 'stateBusy',
          side: 'in',
          edge: 'right',
          bits: [nets.arbiter.stateBusy],
        },
        { name: 'anyReq', label: 'anyReq', side: 'out', bits: [nets.arbiter.anyReq] },
      ],
    },
    {
      id: 'fsm',
      kind: 'fsm',
      title: 'Control FSM',
      subtitle: 'state register & next-state logic',
      stage: 2,
      width: 130,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'grantCpu', label: 'grantCpu', side: 'in', bits: [nets.arbiter.grantCpu] },
        {
          name: 'grantRefresh',
          label: 'grantRef',
          side: 'in',
          bits: [nets.arbiter.grantRefresh],
        },
        // Feedback output to the arbiter leaves the FSM's left edge.
        {
          name: 'stateBusy',
          label: 'stateBusy',
          side: 'out',
          edge: 'left',
          bits: [nets.arbiter.stateBusy],
        },
        { name: 'state', label: 'state[3:0]', side: 'out', bits: stateBits },
        { name: 'op', label: 'op[1:0]', side: 'out', bits: opBits },
        {
          name: 'stateBusyStatus',
          label: 'stateBusy',
          side: 'out',
          bits: [nets.arbiter.stateBusy],
        },
        { name: 'inc', label: 'inc', side: 'out', bits: [nets.counter.incrementPulse] },
        { name: 'rowOpen', label: 'rowOpen', side: 'out', bits: [nets.decoder.valid] },
      ],
    },
    {
      id: 'muxSelect',
      kind: 'select',
      title: 'Mux select',
      subtitle: 'address-mux one-hot source decode',
      stage: 3,
      width: 148,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'state', label: 'state[3:0]', side: 'in', bits: stateBits },
        { name: 'op', label: 'op[1:0]', side: 'in', bits: opBits },
        { name: 'sel', label: 'sel[3:0]', side: 'out', bits: selectBits },
      ],
    },
    {
      id: 'encoder',
      kind: 'encoder',
      title: 'Command encoder',
      subtitle: 'state flags → active-low pins',
      stage: 3,
      width: 180,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'state', label: 'state[3:0]', side: 'in', bits: stateBits },
        { name: 'op', label: 'op[1:0]', side: 'in', bits: opBits },
        { name: 'rasN', label: 'RAS_n', side: 'out', bits: [nets.encoder.rasN] },
        { name: 'casN', label: 'CAS_n', side: 'out', bits: [nets.encoder.casN] },
        { name: 'weN', label: 'WE_n', side: 'out', bits: [nets.encoder.weN] },
        { name: 'csN', label: 'CS_n', side: 'out', bits: [nets.encoder.csN] },
      ],
    },
    {
      id: 'statusLogic',
      kind: 'status',
      title: 'Status logic',
      subtitle: 'active / refreshing / busy / ready',
      stage: 3,
      width: 130,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'stateBusy', label: 'stateBusy', side: 'in', bits: [status.stateBusy] },
        { name: 'op', label: 'op[1:0]', side: 'in', bits: opBits },
        { name: 'anyReq', label: 'anyReq', side: 'in', bits: [status.anyReq] },
        { name: 'busy', label: 'busy', side: 'out', bits: [status.busy] },
        { name: 'active', label: 'active', side: 'out', bits: [status.active] },
        { name: 'refreshing', label: 'refreshing', side: 'out', bits: [status.refreshing] },
        { name: 'ready', label: 'ready', side: 'out', bits: [status.ready] },
      ],
    },
    {
      id: 'mux',
      kind: 'mux',
      title: 'Address mux',
      subtitle: 'row / column / refresh / mode → A',
      stage: 4,
      width: expandMux ? 168 : 148,
      schematicHeight: muxSchematicHeight,
      wide: 'mux',
      expanded: expandMux,
      ports: [
        { name: 'sel', label: 'sel[3:0]', side: 'in', bits: selectBits },
        { name: 'row', label: `row[${rowBits - 1}:0]`, side: 'in', bits: muxRowBits },
        { name: 'col', label: `col[${colBits - 1}:0]`, side: 'in', bits: muxColBits },
        { name: 'mode', label: 'mode[6:0]', side: 'in', bits: muxModeBits },
        { name: 'ref', label: `ref[${rowBits - 1}:0]`, side: 'in', bits: counterBits },
        { name: 'A', label: 'A[11:0]', side: 'out', bits: busBits },
        { name: 'rowOut', label: `row[${rowBits - 1}:0]`, side: 'out', bits: rowLatchBits },
      ],
    },
    {
      id: 'decoder',
      kind: 'decoder',
      title: 'Row decoder',
      subtitle: 'row latches → word lines',
      stage: 5,
      width: expandDecoder ? 158 : 150,
      schematicHeight: decoderSchematicHeight,
      wide: 'decoder',
      expanded: expandDecoder,
      ports: [
        { name: 'row', label: `row[${rowBits - 1}:0]`, side: 'in', bits: rowLatchBits },
        { name: 'rowOpen', label: 'rowOpen', side: 'in', bits: [nets.decoder.valid] },
        { name: 'words', label: `WL[${rowCount - 1}:0]`, side: 'out', bits: wordLineBits },
      ],
    },
    {
      id: 'pinsCmd',
      kind: 'pins',
      title: 'SDRAM pins',
      subtitle: 'RAS_n · CAS_n · WE_n · CS_n',
      stage: 6,
      width: 128,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'in_rasN', label: 'RAS_n', side: 'in', bits: [nets.encoder.rasN] },
        { name: 'in_casN', label: 'CAS_n', side: 'in', bits: [nets.encoder.casN] },
        { name: 'in_weN', label: 'WE_n', side: 'in', bits: [nets.encoder.weN] },
        { name: 'in_csN', label: 'CS_n', side: 'in', bits: [nets.encoder.csN] },
        { name: 'RAS_n', label: 'RAS_n', side: 'out', bits: [nets.encoder.rasN], terminal: true },
        { name: 'CAS_n', label: 'CAS_n', side: 'out', bits: [nets.encoder.casN], terminal: true },
        { name: 'WE_n', label: 'WE_n', side: 'out', bits: [nets.encoder.weN], terminal: true },
        { name: 'CS_n', label: 'CS_n', side: 'out', bits: [nets.encoder.csN], terminal: true },
      ],
    },
    {
      id: 'pinsStatus',
      kind: 'pinsStatus',
      title: 'Status pins',
      subtitle: 'controller status outputs',
      stage: 6,
      width: 132,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'in_busy', label: 'busy', side: 'in', bits: [status.busy] },
        { name: 'in_active', label: 'active', side: 'in', bits: [status.active] },
        { name: 'in_refreshing', label: 'refreshing', side: 'in', bits: [status.refreshing] },
        { name: 'in_ready', label: 'ready', side: 'in', bits: [status.ready] },
        { name: 'BUSY', label: 'BUSY', side: 'out', bits: [status.busy], terminal: true },
        { name: 'ACTIVE', label: 'ACTIVE', side: 'out', bits: [status.active], terminal: true },
        {
          name: 'REFRESHING',
          label: 'REFRESHING',
          side: 'out',
          bits: [status.refreshing],
          terminal: true,
        },
        { name: 'READY', label: 'READY', side: 'out', bits: [status.ready], terminal: true },
      ],
    },
    {
      id: 'pinsAddr',
      kind: 'pinsAddr',
      title: 'Address pins',
      subtitle: 'A(11:0) = zero-extended mux bus',
      stage: 6,
      width: 132,
      schematicHeight: CIRCUIT_GEOM.schematicDefault,
      ports: [
        { name: 'in_A', label: 'A(11:0)', side: 'in', bits: busBits },
        {
          name: 'A',
          label: 'A(11:0)',
          side: 'out',
          bits: busBits,
          terminal: true,
        },
      ],
    },
    {
      id: 'memory',
      kind: 'memory',
      title: 'Memory array',
      subtitle: `${rowCount} rows × ${colCount} columns`,
      stage: 6,
      width: 142,
      schematicHeight: CIRCUIT_GEOM.schematicMemory,
      ports: [{ name: 'words', label: `WL[${rowCount - 1}:0]`, side: 'in', bits: wordLineBits }],
    },
  ];
  // --- Finalize blocks and ports -------------------------------------------
  const portRowCount = new Map<string, { left: number; right: number }>();
  for (const spec of blocks) {
    portRowCount.set(spec.id, { left: 0, right: 0 });
  }

  const ports: CircuitPort[] = [];
  const portById: Record<string, CircuitPort> = {};
  for (const spec of blocks) {
    for (const port of spec.ports) {
      const counts = portRowCount.get(spec.id)!;
      const edge = port.edge ?? (port.side === 'in' ? 'left' : 'right');
      const row = counts[edge];
      counts[edge] += 1;
      const id = `${spec.id}.${port.name}`;
      const full: CircuitPort = {
        id,
        block: spec.id,
        name: port.name,
        label: port.label,
        side: port.side,
        edge,
        row,
        width: port.bits.length,
        bits: port.bits.slice(),
        terminal: port.terminal === true,
      };
      ports.push(full);
      portById[id] = full;
    }
  }

  const wireSpecs: WireSpec[] = [
    { id: 'cpuReq', label: 'cpuReq', group: 'request', from: 'cpu.cpuReq', to: 'arbiter.cpuReq' },
    {
      id: 'refPending',
      label: 'refPend',
      group: 'refresh',
      from: 'timer.refreshPending',
      to: 'arbiter.refreshPending',
    },
    {
      id: 'refEnabled',
      label: 'refEn',
      group: 'refresh',
      from: 'timer.refreshEnabled',
      to: 'arbiter.refreshEnabled',
    },
    {
      id: 'stateBusy',
      label: 'stateBusy',
      group: 'status',
      from: 'fsm.stateBusy',
      to: 'arbiter.stateBusy',
    },
    {
      id: 'grantCpu',
      label: 'grantCpu',
      group: 'request',
      from: 'arbiter.grantCpu',
      to: 'fsm.grantCpu',
    },
    {
      id: 'grantRefresh',
      label: 'grantRef',
      group: 'refresh',
      from: 'arbiter.grantRefresh',
      to: 'fsm.grantRefresh',
    },
    {
      id: 'anyReq',
      label: 'anyReq',
      group: 'request',
      from: 'arbiter.anyReq',
      to: 'statusLogic.anyReq',
    },
    { id: 'inc', label: 'inc', group: 'refresh', from: 'fsm.inc', to: 'counter.inc' },
    {
      id: 'rowOpen',
      label: 'rowOpen',
      group: 'address',
      from: 'fsm.rowOpen',
      to: 'decoder.rowOpen',
    },
    {
      id: 'stateToEncoder',
      label: 'state[3:0]',
      group: 'command',
      from: 'fsm.state',
      to: 'encoder.state',
    },
    { id: 'opToEncoder', label: 'op[1:0]', group: 'command', from: 'fsm.op', to: 'encoder.op' },
    {
      id: 'stateToSelect',
      label: 'state[3:0]',
      group: 'address',
      from: 'fsm.state',
      to: 'muxSelect.state',
    },
    { id: 'opToSelect', label: 'op[1:0]', group: 'address', from: 'fsm.op', to: 'muxSelect.op' },
    {
      id: 'stateToStatus',
      label: 'stateBusy',
      group: 'status',
      from: 'fsm.stateBusyStatus',
      to: 'statusLogic.stateBusy',
    },
    { id: 'opToStatus', label: 'op[1:0]', group: 'status', from: 'fsm.op', to: 'statusLogic.op' },
    { id: 'sel', label: 'sel[3:0]', group: 'address', from: 'muxSelect.sel', to: 'mux.sel' },
    { id: 'rowMux', label: 'row[3:0]', group: 'address', from: 'cpu.row', to: 'mux.row' },
    { id: 'colMux', label: 'col[3:0]', group: 'address', from: 'cpu.col', to: 'mux.col' },
    { id: 'modeMux', label: 'mode[6:0]', group: 'address', from: 'cpu.mode', to: 'mux.mode' },
    { id: 'refMux', label: 'ref[3:0]', group: 'refresh', from: 'counter.q', to: 'mux.ref' },
    { id: 'rasN', label: 'RAS_n', group: 'command', from: 'encoder.rasN', to: 'pinsCmd.in_rasN' },
    { id: 'casN', label: 'CAS_n', group: 'command', from: 'encoder.casN', to: 'pinsCmd.in_casN' },
    { id: 'weN', label: 'WE_n', group: 'command', from: 'encoder.weN', to: 'pinsCmd.in_weN' },
    { id: 'csN', label: 'CS_n', group: 'command', from: 'encoder.csN', to: 'pinsCmd.in_csN' },
    { id: 'addrBus', label: 'A(11:0)', group: 'address', from: 'mux.A', to: 'pinsAddr.in_A' },
    {
      id: 'rowDecode',
      label: 'rowDec',
      group: 'address',
      from: 'mux.rowOut',
      to: 'decoder.row',
    },
    {
      id: 'wordLines',
      label: `WL[${rowCount - 1}:0]`,
      group: 'address',
      from: 'decoder.words',
      to: 'memory.words',
    },
    {
      id: 'busy',
      label: 'busy',
      group: 'status',
      from: 'statusLogic.busy',
      to: 'pinsStatus.in_busy',
    },
    {
      id: 'active',
      label: 'active',
      group: 'status',
      from: 'statusLogic.active',
      to: 'pinsStatus.in_active',
    },
    {
      id: 'refreshing',
      label: 'refreshing',
      group: 'status',
      from: 'statusLogic.refreshing',
      to: 'pinsStatus.in_refreshing',
    },
    {
      id: 'ready',
      label: 'ready',
      group: 'status',
      from: 'statusLogic.ready',
      to: 'pinsStatus.in_ready',
    },
  ];

  const wires: CircuitWire[] = [];
  const wireById: Record<string, CircuitWire> = {};
  const fanout = new Map<string, number>();

  for (const spec of wireSpecs) {
    const source = portById[spec.from];
    const target = portById[spec.to];
    if (!source) throw new Error(`Circuit wire ${spec.id}: unknown source port ${spec.from}`);
    if (!target) throw new Error(`Circuit wire ${spec.id}: unknown target port ${spec.to}`);
    if (source.side !== 'out') throw new Error(`Circuit wire ${spec.id}: source is not an output`);
    if (target.side !== 'in') throw new Error(`Circuit wire ${spec.id}: target is not an input`);
    if (source.width !== target.width) {
      throw new Error(
        `Circuit wire ${spec.id}: width mismatch ${source.width} -> ${target.width}`,
      );
    }
    const bits = source.bits.slice();
    const wire: CircuitWire = {
      id: spec.id,
      label: spec.label,
      group: spec.group,
      from: { block: source.block, port: source.name },
      to: { block: target.block, port: target.name },
      bits,
      width: bits.length,
      value: bitsToValue(bits),
      bus: bits.length > 1,
    };
    wires.push(wire);
    wireById[wire.id] = wire;
    fanout.set(source.id, (fanout.get(source.id) ?? 0) + 1);
  }

  const junctions = [...fanout.entries()]
    .filter(([, count]) => count > 1)
    .map(([portId]) => portId);

  const circuitBlocks: CircuitBlock[] = blocks.map((spec) => {
    const counts = portRowCount.get(spec.id)!;
    const maxRows = Math.max(counts.left, counts.right);
    const height =
      CIRCUIT_GEOM.header +
      spec.schematicHeight +
      CIRCUIT_GEOM.rowTopGap +
      maxRows * CIRCUIT_GEOM.row +
      CIRCUIT_GEOM.bottom;
    return {
      id: spec.id,
      kind: spec.kind,
      title: spec.title,
      subtitle: spec.subtitle,
      stage: spec.stage,
      x: 0,
      y: 0,
      width: spec.width,
      schematicHeight: spec.schematicHeight,
      height,
      wide: spec.wide,
      expanded: spec.expanded === true,
    };
  });

  const layoutKey = [
    rowBits,
    colBits,
    dataBits,
    expandMux ? 'mux+' : 'mux',
    expandDecoder ? 'dec+' : 'dec',
  ].join(':');

  return {
    layoutKey,
    config: { ...config },
    addressBits,
    rowBits,
    colBits,
    dataBits,
    rowCount,
    colCount,
    addressBusBits: ADDRESS_BUS_BITS,
    muxBitCount,
    cycle: state.cycle,
    nets,
    status,
    blocks: circuitBlocks,
    ports,
    portById,
    wires,
    wireById,
    junctions,
    expanded: { mux: expandMux, decoder: expandDecoder },
  };
}

/** All output ports of a block, top to bottom. */
export function blockPorts(
  model: Pick<CircuitModel, 'ports'>,
  block: BlockId,
  side: 'in' | 'out',
): CircuitPort[] {
  return model.ports.filter((port) => port.block === block && port.side === side);
}
