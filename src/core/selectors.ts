import { splitAddress } from './address';
import type { FsmState, Rv, SimState } from './types';

export type BlockKey =
  | 'cpu'
  | 'controller'
  | 'arbiter'
  | 'control'
  | 'addressRegister'
  | 'refreshTimer'
  | 'refreshCounter'
  | 'rowMux'
  | 'rowLatches'
  | 'rowDecoder'
  | 'columnCounter'
  | 'columnDecoder'
  | 'ioLogic'
  | 'array'
  | 'dataIn'
  | 'dataOut';

export type ActiveBlocks = Record<BlockKey, boolean>;

export interface SelectedCell {
  row: number;
  col: number;
  addr: number;
  rw: Rv;
  source: 'active' | 'pending';
}

/** The cell the controller is currently accessing, or the queued CPU target. */
export function getSelectedCell(state: SimState): SelectedCell | null {
  if (
    state.transaction &&
    (state.fsm.operation === 'read' || state.fsm.operation === 'write') &&
    state.fsm.state !== 'IDLE'
  ) {
    return {
      row: state.transaction.row,
      col: state.transaction.col,
      addr: state.transaction.addr,
      rw: state.transaction.rw,
      source: 'active',
    };
  }
  if (state.cpu.pending) {
    const parts = splitAddress(state.cpu.pending.addr, state.config);
    return {
      row: parts.row,
      col: parts.col,
      addr: state.cpu.pending.addr,
      rw: state.cpu.pending.rw,
      source: 'pending',
    };
  }
  return null;
}

/** Which FSM lane should be highlighted: access path, refresh path, or IDLE. */
export function getActivePath(state: SimState): 'access' | 'refresh' | 'idle' {
  const operation = state.fsm.operation;
  if (operation === null) return 'idle';
  return operation === 'refresh' ? 'refresh' : 'access';
}

const ACCESS_STATES: FsmState[] = [
  'MODE_SET',
  'ACTIVE',
  'ROW_WAIT',
  'COL_CMD',
  'CAS_WAIT',
  'DATA',
  'PRECHARGE',
  'PRE_WAIT',
];

const REFRESH_STATES: FsmState[] = ['AUTO_REFRESH', 'REF_WAIT'];

export function getActiveBlocks(state: SimState): ActiveBlocks {
  const st: FsmState = state.fsm.state;
  const sig = state.signals;
  const op = state.fsm.operation;
  const accessOp = op === 'read' || op === 'write';
  const accessState = accessOp && ACCESS_STATES.includes(st);
  const refreshState = op === 'refresh' && REFRESH_STATES.includes(st);
  const beat = sig.dataBus.owner !== null;
  const drivingWrite = sig.dataBus.owner === 'controller';
  const drivingRead = sig.dataBus.owner === 'dram';
  const addressSource = sig.addressBus.source;

  return {
    cpu: sig.req || state.cpu.pending !== null || accessState || sig.ack,
    controller:
      accessState || refreshState || state.refresh.pending || state.cpu.pending !== null || sig.req,
    arbiter: st === 'IDLE' && (state.refresh.pending || state.cpu.pending !== null),
    control: st !== 'IDLE',
    addressRegister: accessState || addressSource === 'mode',
    refreshTimer: state.refresh.pending || refreshState,
    refreshCounter: refreshState || addressSource === 'refresh',
    rowMux: addressSource === 'row' || addressSource === 'refresh',
    rowLatches: st === 'ACTIVE' || addressSource === 'row' || st === 'ROW_WAIT' || st === 'COL_CMD',
    rowDecoder:
      (accessState && st !== 'MODE_SET' && st !== 'PRE_WAIT') ||
      refreshState,
    columnCounter:
      addressSource === 'column' ||
      sig.columnCounter !== null ||
      st === 'COL_CMD' ||
      st === 'CAS_WAIT',
    columnDecoder: st === 'COL_CMD' || st === 'CAS_WAIT' || beat,
    ioLogic: beat || st === 'COL_CMD' || st === 'CAS_WAIT',
    array: accessState || refreshState,
    dataIn: drivingWrite || op === 'write',
    dataOut: drivingRead || op === 'read' || sig.ack,
  };
}

/** Label describing what the multiplexed address bus currently carries. */
export function getMaStageLabel(state: SimState): string {
  switch (state.signals.addressBus.source) {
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

export function isBusyDoing(state: SimState, operation: 'access' | 'refresh'): boolean {
  return operation === 'refresh' ? state.signals.refreshing : state.signals.active;
}

/** Burst window [startCol, startCol + burstLength) for the active transaction. */
export function getBurstColumns(state: SimState): number[] {
  const tx = state.transaction;
  if (!tx) return [];
  const colCount = 1 << state.config.colBits;
  return Array.from({ length: tx.burstLength }, (_, index) => (tx.col + index) % colCount);
}
