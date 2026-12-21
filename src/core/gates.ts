import { encodeModeRegister } from './config';
import type { FsmState, SimState } from './types';

/** A single logic level: 0 (low) or 1 (high). */
export type Bit = 0 | 1;

export const asBit = (value: boolean): Bit => (value ? 1 : 0);
export const gateNot = (a: Bit): Bit => (a ? 0 : 1);
export const gateAnd = (a: Bit, b: Bit): Bit => (a && b ? 1 : 0);
export const gateOr = (a: Bit, b: Bit): Bit => (a || b ? 1 : 0);
export const gateXor = (a: Bit, b: Bit): Bit => (a !== b ? 1 : 0);
export const gateNand = (a: Bit, b: Bit): Bit => (a && b ? 0 : 1);
export const gateNor = (a: Bit, b: Bit): Bit => (a || b ? 0 : 1);

export const bitAt = (value: number, index: number): Bit =>
  ((value >>> index) & 1) === 1 ? 1 : 0;

// ---------------------------------------------------------------------------
// 1. Address multiplexer: A bus selects row, column counter, refresh row or MRS word
// ---------------------------------------------------------------------------

export type MuxSource = 'row' | 'column' | 'refresh' | 'mode' | null;

export interface MuxBitNets {
  index: number;
  rowBit: Bit;
  colBit: Bit;
  refBit: Bit;
  modeBit: Bit;
  rowSel: Bit;
  colSel: Bit;
  refSel: Bit;
  modeSel: Bit;
  /** AND(rowBit, rowSel) */
  rowTerm: Bit;
  /** AND(colBit, colSel) */
  colTerm: Bit;
  /** AND(refBit, refSel) */
  refTerm: Bit;
  /** AND(modeBit, modeSel) */
  modeTerm: Bit;
  /** OR of the four product terms */
  out: Bit;
}

export interface AddressMuxNets {
  bitCount: number;
  select: { row: Bit; col: Bit; ref: Bit; mode: Bit };
  source: MuxSource;
  valid: Bit;
  bits: MuxBitNets[];
  /** Value assembled from the gate outputs (LSB = bits[0]). */
  value: number;
  outBits: Bit[];
  modeWord: number;
}

export function deriveAddressMux(state: SimState): AddressMuxNets {
  const src = state.signals.addressBus.source;
  const rowSel = asBit(src === 'row');
  const colSel = asBit(src === 'column');
  const refSel = asBit(src === 'refresh');
  const modeSel = asBit(src === 'mode');

  const tx = state.transaction;
  const rowValue = tx?.row ?? 0;
  const colValue =
    state.signals.columnCounter ?? (src === 'column' ? (state.signals.addressBus.value ?? 0) : 0);
  const refValue = state.refresh.currentRow ?? state.refresh.rowCounter;
  const modeWord = encodeModeRegister(state.modeRegister);
  // Bits 0..6 cover the 5-bit logical address (up to 32 x 32 rows/cols) and the
  // mode word (A[2:0] burst code + A[6:4] CAS latency). Bits 11:7 stay zero.
  const bitCount = Math.max(state.config.rowBits, state.config.colBits, 7);

  const bits: MuxBitNets[] = [];
  for (let index = 0; index < bitCount; index += 1) {
    const rowBit = index < state.config.rowBits ? bitAt(rowValue, index) : 0;
    const colBit = index < state.config.colBits ? bitAt(colValue, index) : 0;
    const refBit = index < state.config.rowBits ? bitAt(refValue, index) : 0;
    const modeBit = bitAt(modeWord, index);
    const rowTerm = gateAnd(rowBit, rowSel);
    const colTerm = gateAnd(colBit, colSel);
    const refTerm = gateAnd(refBit, refSel);
    const modeTerm = gateAnd(modeBit, modeSel);
    const out = gateOr(gateOr(rowTerm, colTerm), gateOr(refTerm, modeTerm));
    bits.push({
      index,
      rowBit,
      colBit,
      refBit,
      modeBit,
      rowSel,
      colSel,
      refSel,
      modeSel,
      rowTerm,
      colTerm,
      refTerm,
      modeTerm,
      out,
    });
  }

  const outBits = bits.map((item) => item.out);
  const value = outBits.reduce<number>((acc, item, index) => acc | (item << index), 0);
  const valid = gateOr(gateOr(rowSel, colSel), gateOr(refSel, modeSel));
  return {
    bitCount,
    select: { row: rowSel, col: colSel, ref: refSel, mode: modeSel },
    source: src,
    valid,
    bits,
    value,
    outBits,
    modeWord,
  };
}

// ---------------------------------------------------------------------------
// 2. Row decoder: n-to-2^n one-hot word lines with an enable
// ---------------------------------------------------------------------------

const ROW_OPEN_STATES: FsmState[] = [
  'ACTIVE',
  'ROW_WAIT',
  'COL_CMD',
  'CAS_WAIT',
  'DATA',
  'PRECHARGE',
  'PRE_WAIT',
];
const REFRESH_OPEN_STATES: FsmState[] = ['AUTO_REFRESH', 'REF_WAIT'];

export interface RowDecoderNets {
  rowBits: number;
  rowCount: number;
  /** 1 while a row is latched/open (access active or refresh in progress). */
  valid: Bit;
  /** Row value presented to the latches. */
  row: number;
  inputBits: Bit[];
  complements: Bit[];
  wordLines: Bit[];
  /** Index of the word line that is high, or null. */
  activeWordLine: number | null;
}

export function deriveRowDecoder(state: SimState): RowDecoderNets {
  const rowBits = state.config.rowBits;
  const rowCount = 1 << rowBits;
  const accessOpen = ROW_OPEN_STATES.includes(state.fsm.state);
  const refreshOpen = REFRESH_OPEN_STATES.includes(state.fsm.state);
  const valid = asBit(accessOpen || refreshOpen);

  let rowValue = 0;
  if (accessOpen && state.transaction) rowValue = state.transaction.row;
  else if (refreshOpen) rowValue = state.refresh.currentRow ?? state.refresh.rowCounter;
  else rowValue = state.lastResult?.row ?? state.refresh.lastRefreshedRow ?? 0;
  rowValue &= rowCount - 1;

  const inputBits: Bit[] = [];
  const complements: Bit[] = [];
  for (let index = 0; index < rowBits; index += 1) {
    const value = bitAt(rowValue, index);
    inputBits.push(value);
    complements.push(gateNot(value));
  }

  const wordLines: Bit[] = [];
  for (let line = 0; line < rowCount; line += 1) {
    let enabled: Bit = valid;
    for (let index = 0; index < rowBits; index += 1) {
      const literal = ((line >> index) & 1) === 1 ? inputBits[index]! : complements[index]!;
      enabled = gateAnd(enabled, literal);
    }
    wordLines.push(enabled);
  }
  const activeIndex = wordLines.findIndex((line) => line === 1);
  return {
    rowBits,
    rowCount,
    valid,
    row: rowValue,
    inputBits,
    complements,
    wordLines,
    activeWordLine: activeIndex >= 0 ? activeIndex : null,
  };
}

// ---------------------------------------------------------------------------
// 3. Refresh counter: n-bit incrementer (NOT / XOR / AND carry chain) + D FFs
// ---------------------------------------------------------------------------

export interface RefreshCounterBit {
  index: number;
  /** Current flip-flop output Q. */
  q: Bit;
  /** Carry into this bit (bit 0 has carry-in 1). */
  carryIn: Bit;
  /** Next value D presented to the flip-flop. */
  d: Bit;
  /** Carry out = Q AND carry-in. */
  carryOut: Bit;
}

export interface RefreshCounterNets {
  bitCount: number;
  rowCount: number;
  bits: RefreshCounterBit[];
  /** Carry-in of the least significant bit (tied high). */
  countEnable: Bit;
  /** Current Q value. */
  qValue: number;
  /** Value assembled from the D inputs (Q + 1 modulo 2^bitCount). */
  dValue: number;
  /** High on the last REF_WAIT cycle, when the next rising edge increments the counter. */
  incrementPulse: Bit;
}

export function deriveRefreshCounter(state: SimState): RefreshCounterNets {
  const bitCount = state.config.rowBits;
  const rowCount = 1 << bitCount;
  const qValue = state.refresh.rowCounter & (rowCount - 1);
  const bits: RefreshCounterBit[] = [];
  let carry: Bit = 1;
  for (let index = 0; index < bitCount; index += 1) {
    const q = bitAt(qValue, index);
    const carryIn = carry;
    const d = index === 0 ? gateNot(q) : gateXor(q, carryIn);
    const carryOut = gateAnd(q, carryIn);
    bits.push({ index, q, carryIn, d, carryOut });
    carry = carryOut;
  }
  const dValue = bits.reduce<number>((acc, item, index) => acc | (item.d << index), 0);
  const incrementPulse = asBit(
    state.fsm.operation === 'refresh' &&
      state.fsm.state === 'REF_WAIT' &&
      state.fsm.elapsed >= state.fsm.duration,
  );
  return {
    bitCount,
    rowCount,
    bits,
    countEnable: 1,
    qValue,
    dValue,
    incrementPulse,
  };
}

// ---------------------------------------------------------------------------
// 4. Arbiter: refresh request has priority over a pending CPU request
// ---------------------------------------------------------------------------

export interface ArbiterNets {
  stateBusy: Bit;
  idle: Bit;
  cpuReq: Bit;
  refreshPending: Bit;
  refreshEnabled: Bit;
  /** NAND(refreshPending, refreshEnabled) = NOT(refreshReq). */
  refreshReqN: Bit;
  refreshReq: Bit;
  /** AND(cpuReq, refreshReqN) */
  cpuAllowed: Bit;
  grantRefresh: Bit;
  grantCpu: Bit;
  anyReq: Bit;
  /** NOR(refreshReq, cpuReq) */
  noneReq: Bit;
  ready: Bit;
  busy: Bit;
  /** Live status outputs of the controller (== state.signals.*). */
  refreshing: Bit;
  active: Bit;
  req: Bit;
  ack: Bit;
}

export function deriveArbiter(state: SimState): ArbiterNets {
  const stateBusy = asBit(state.fsm.state !== 'IDLE');
  const idle = gateNot(stateBusy);
  const cpuReq = asBit(state.cpu.pending !== null);
  const refreshPending = asBit(state.refresh.pending);
  const refreshEnabled = asBit(state.signals.refreshEnabled);
  const refreshReqN = gateNand(refreshPending, refreshEnabled);
  const refreshReq = gateNot(refreshReqN);
  const cpuAllowed = gateAnd(cpuReq, refreshReqN);
  const grantRefresh = gateAnd(idle, refreshReq);
  const grantCpu = gateAnd(idle, cpuAllowed);
  const anyReq = gateOr(refreshReq, cpuReq);
  const noneReq = gateNor(refreshReq, cpuReq);
  const ready = gateAnd(idle, noneReq);
  const busy = gateOr(stateBusy, anyReq);
  return {
    stateBusy,
    idle,
    cpuReq,
    refreshPending,
    refreshEnabled,
    refreshReqN,
    refreshReq,
    cpuAllowed,
    grantRefresh,
    grantCpu,
    anyReq,
    noneReq,
    ready,
    busy,
    refreshing: asBit(state.signals.refreshing),
    active: asBit(state.signals.active),
    req: asBit(state.signals.req),
    ack: asBit(state.signals.ack),
  };
}

// ---------------------------------------------------------------------------
// 5. Command encoder: state flags + operation -> CS_n, RAS_n, CAS_n, WE_n
// ---------------------------------------------------------------------------

export interface EncoderStateFlag {
  state: FsmState;
  on: Bit;
}

export interface CommandEncoderNets {
  flags: EncoderStateFlag[];
  opRead: Bit;
  opWrite: Bit;
  opRefresh: Bit;
  /** Decoded one-hot command terms. */
  activeCmd: Bit;
  colCmd: Bit;
  readCmd: Bit;
  writeCmd: Bit;
  preCmd: Bit;
  refCmd: Bit;
  mrsCmd: Bit;
  /** Active-low OR terms before inversion. */
  rasLow: Bit;
  casLow: Bit;
  weLow: Bit;
  /** Final command pins (CS_n, RAS_n, CAS_n, WE_n). */
  csN: Bit;
  rasN: Bit;
  casN: Bit;
  weN: Bit;
}

const ALL_STATES: FsmState[] = [
  'IDLE',
  'MODE_SET',
  'ACTIVE',
  'ROW_WAIT',
  'COL_CMD',
  'CAS_WAIT',
  'DATA',
  'PRECHARGE',
  'PRE_WAIT',
  'AUTO_REFRESH',
  'REF_WAIT',
];

function orMany(...values: Bit[]): Bit {
  return values.reduce<Bit>((acc, value) => gateOr(acc, value), 0);
}

export function deriveCommandEncoder(state: SimState): CommandEncoderNets {
  const current = state.fsm.state;
  const is = (name: FsmState): Bit => asBit(current === name);

  const flags = ALL_STATES.map((name) => ({ state: name, on: is(name) }));
  const opRead = asBit(state.fsm.operation === 'read');
  const opWrite = asBit(state.fsm.operation === 'write');
  const opRefresh = asBit(state.fsm.operation === 'refresh');

  const activeCmd = is('ACTIVE');
  const colCmd = is('COL_CMD');
  const readCmd = gateAnd(colCmd, opRead);
  const writeCmd = gateAnd(colCmd, opWrite);
  const preCmd = is('PRECHARGE');
  const refCmd = is('AUTO_REFRESH');
  const mrsCmd = is('MODE_SET');

  const rasLow = orMany(activeCmd, preCmd, refCmd, mrsCmd);
  const casLow = orMany(readCmd, writeCmd, refCmd, mrsCmd);
  const weLow = orMany(writeCmd, preCmd, mrsCmd);

  // Every lecture command (including NOP = L H H H) keeps CS_n low.
  const csN = asBit(false);
  const rasN = gateNot(rasLow);
  const casN = gateNot(casLow);
  const weN = gateNot(weLow);

  return {
    flags,
    opRead,
    opWrite,
    opRefresh,
    activeCmd,
    colCmd,
    readCmd,
    writeCmd,
    preCmd,
    refCmd,
    mrsCmd,
    rasLow,
    casLow,
    weLow,
    csN,
    rasN,
    casN,
    weN,
  };
}

// ---------------------------------------------------------------------------
// Combined gate-level netlist for the current simulation state
// ---------------------------------------------------------------------------

export interface GateNets {
  mux: AddressMuxNets;
  decoder: RowDecoderNets;
  counter: RefreshCounterNets;
  arbiter: ArbiterNets;
  encoder: CommandEncoderNets;
}

export function deriveGateNets(state: SimState): GateNets {
  return {
    mux: deriveAddressMux(state),
    decoder: deriveRowDecoder(state),
    counter: deriveRefreshCounter(state),
    arbiter: deriveArbiter(state),
    encoder: deriveCommandEncoder(state),
  };
}
