import type { FsmState, SimState } from '../core';

/** Semantic colour token for each controller state (shared by all panels). */
export function stateTone(state: SimState): string {
  return toneForState(state.fsm.state, state.fsm.operation);
}

/** Semantic colour token for any FSM state name. */
export function toneForState(state: FsmState, operation: SimState['fsm']['operation']): string {
  switch (state) {
    case 'MODE_SET':
      return 'var(--ok)';
    case 'ACTIVE':
    case 'ROW_WAIT':
      return 'var(--row)';
    case 'COL_CMD':
    case 'DATA':
      return operation === 'write' ? 'var(--write)' : 'var(--read)';
    case 'CAS_WAIT':
      return 'var(--read)';
    case 'PRECHARGE':
      return operation === 'refresh' ? 'var(--refresh)' : 'var(--accent)';
    case 'AUTO_REFRESH':
    case 'REF_WAIT':
      return 'var(--refresh)';
    case 'PRE_WAIT':
      return 'var(--accent)';
    default:
      return 'var(--accent)';
  }
}

/** Colour token for whatever the multiplexed address bus A(11:0) carries. */
export function maPhaseTone(state: SimState): string {
  switch (state.signals.addressBus.source) {
    case 'row':
      return 'var(--row)';
    case 'column':
      return 'var(--col)';
    case 'refresh':
      return 'var(--refresh)';
    case 'mode':
      return 'var(--ok)';
    default:
      return 'var(--accent)';
  }
}
