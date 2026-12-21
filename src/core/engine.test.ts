import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  decodeCommand,
  DEFAULT_CONFIG,
  getActiveBlocks,
  getActivePath,
  getMaStageLabel,
  getSelectedCell,
  LOG_LIMIT,
  step,
  TRACE_LIMIT,
  type SimInputs,
  type SimState,
} from './index';
import { idleInputs, runIdle, stepIdle } from './testUtils';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

describe('purity and determinism', () => {
  it('does not mutate a deeply frozen input state', () => {
    const initial = deepFreeze(createInitialState());
    const snapshot = JSON.stringify(initial);
    const next = step(initial, {
      req: true,
      rw: 'write',
      addr: 0x3a,
      data: 0xa5,
      refreshEnabled: true,
    });
    expect(JSON.stringify(initial)).toBe(snapshot);
    expect(next).not.toBe(initial);
    expect(next.memory).not.toBe(initial.memory);
    expect(next.memory[3]![10]).not.toBe(initial.memory[3]![10]);
    expect(next.cycle).toBe(1);
  });

  it('produces identical states for identical input sequences', () => {
    const sequence: SimInputs[] = [
      { req: true, rw: 'write', addr: 0x3a, data: 0xa5, refreshEnabled: true },
      { req: true, rw: 'write', addr: 0x3a, data: 0xa5, refreshEnabled: true },
      ...Array.from({ length: 14 }, () => idleInputs(true)),
      { req: true, rw: 'read', addr: 0x3a, data: 0, refreshEnabled: true },
      ...Array.from({ length: 15 }, () => idleInputs(true, { rw: 'read', addr: 0x3a })),
    ];
    const run = () => {
      let s = createInitialState();
      for (const input of sequence) s = step(s, input);
      return s;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});

describe('bounded history and status invariants', () => {
  it('caps the trace and event log lengths', () => {
    let s = runIdle(createInitialState(), 1200, true);
    expect(s.trace).toHaveLength(TRACE_LIMIT);
    expect(s.trace[s.trace.length - 1]!.cycle).toBe(1200);
    expect(s.trace[0]!.cycle).toBe(1200 - TRACE_LIMIT + 1);
    expect(s.log.length).toBeLessThanOrEqual(LOG_LIMIT);
    const ids = s.log.map((entry) => entry.id);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never violates READY/BUSY/ACTIVE/REFRESHING invariants', () => {
    let s = createInitialState({ ...DEFAULT_CONFIG, refreshIntervalCycles: 12 });
    for (let i = 0; i < 180; i += 1) {
      const phase = i % 45;
      const inputs: SimInputs =
        phase >= 2 && phase <= 3
          ? { req: true, rw: i % 2 === 0 ? 'write' : 'read', addr: i & 0xff, data: i & 0xff, refreshEnabled: true }
          : idleInputs(true);
      s = step(s, inputs);
      const sig = s.signals;
      expect(sig.ready).toBe(!sig.busy);
      expect(sig.active && sig.refreshing).toBe(false);
      if (sig.active || sig.refreshing) expect(sig.busy).toBe(true);
      expect(sig.rasN === 0 || sig.rasN === 1).toBe(true);
      expect(sig.casN === 0 || sig.casN === 1).toBe(true);
      expect(sig.weN === 0 || sig.weN === 1).toBe(true);
      // Pins always decode back to the named command.
      expect(
        decodeCommand({ csN: sig.csN, rasN: sig.rasN, casN: sig.casN, weN: sig.weN }),
      ).toBe(sig.command);
      // ACK is a one-cycle pulse on the last beat of the burst.
      if (sig.ack) {
        expect(s.fsm.state).not.toBe('IDLE');
        expect(s.transaction).not.toBeNull();
        expect(sig.dataBus.beat).toBe(s.transaction!.burstLength);
        expect(sig.ack).toBe(true);
      } else if (sig.dataBus.beat !== null) {
        expect(sig.dataBus.beat).toBeLessThan(s.transaction!.burstLength);
      }
      // The refresh timer never preempts an in-flight burst.
      if (sig.active) expect(sig.refreshing).toBe(false);
      expect(s.signals).toEqual(s.trace[s.trace.length - 1]!.signals);
      expect(s.trace[s.trace.length - 1]!.cycle).toBe(s.cycle);
    }
  });
});

describe('selectors used by the UI', () => {
  it('reports the selected cell for pending and active requests', () => {
    const initial = createInitialState();
    expect(getSelectedCell(initial)).toBeNull();
    const pending: SimState = {
      ...initial,
      cpu: { ...initial.cpu, pending: { rw: 'read', addr: 0x3a, data: 0 } },
    };
    expect(getSelectedCell(pending)).toEqual({
      row: 3,
      col: 10,
      addr: 0x3a,
      rw: 'read',
      source: 'pending',
    });

    let s = step(initial, { req: true, rw: 'write', addr: 0x3a, data: 0xa5, refreshEnabled: true });
    expect(getSelectedCell(s)).toEqual({
      row: 3,
      col: 10,
      addr: 0x3a,
      rw: 'write',
      source: 'active',
    });
    s = step(s, idleInputs());
    expect(getSelectedCell(s)?.source).toBe('active');
  });

  it('highlights the expected blocks and FSM path', () => {
    let s = createInitialState();
    expect(getActivePath(s)).toBe('idle');
    expect(Object.values(getActiveBlocks(s)).every((on) => !on)).toBe(true);

    s = step(s, { req: true, rw: 'write', addr: 0x3a, data: 0xa5, refreshEnabled: true });
    expect(s.fsm.state).toBe('ACTIVE');
    expect(getActivePath(s)).toBe('access');
    expect(getSelectedCell(s)?.row).toBe(3);
    expect(getActiveBlocks(s)).toEqual({
      cpu: true,
      controller: true,
      arbiter: false,
      control: true,
      addressRegister: true,
      refreshTimer: false,
      refreshCounter: false,
      rowMux: true,
      rowLatches: true,
      rowDecoder: true,
      columnCounter: false,
      columnDecoder: false,
      ioLogic: false,
      array: true,
      dataIn: true,
      dataOut: false,
    });
    expect(getMaStageLabel(s)).toBe('ROW');

    s = stepIdle(stepIdle(s)); // ROW_WAIT -> COL_CMD (WRITE c3)
    expect(s.fsm.state).toBe('COL_CMD');
    expect(getActiveBlocks(s)).toMatchObject({
      rowMux: false,
      rowLatches: true,
      columnCounter: true,
      columnDecoder: true,
      ioLogic: true,
      dataIn: true,
    });
    expect(getMaStageLabel(s)).toBe('COL');

    s = stepIdle(s); // DATA beat 2 (c4)
    expect(s.fsm.state).toBe('DATA');
    expect(s.signals.dataBus).toEqual({ owner: 'controller', value: 0xa5, beat: 2 });
    expect(getMaStageLabel(s)).toBe('COL');

    let idle = createInitialState(DEFAULT_CONFIG, { countdown: 2 });
    idle = stepIdle(idle);
    idle = stepIdle(idle);
    expect(idle.fsm.state).toBe('AUTO_REFRESH');
    expect(getActivePath(idle)).toBe('refresh');
    expect(getActiveBlocks(idle)).toEqual({
      cpu: false,
      controller: true,
      arbiter: false,
      control: true,
      addressRegister: false,
      refreshTimer: true,
      refreshCounter: true,
      rowMux: true,
      rowLatches: false,
      rowDecoder: true,
      columnCounter: false,
      columnDecoder: false,
      ioLogic: false,
      array: true,
      dataIn: false,
      dataOut: false,
    });
    expect(getMaStageLabel(idle)).toBe('REF ROW');
    idle = stepIdle(idle);
    expect(idle.fsm.state).toBe('REF_WAIT');
    expect(getActiveBlocks(idle)).toMatchObject({
      refreshCounter: true,
      rowMux: false,
      rowDecoder: true,
      controller: true,
    });
    expect(getMaStageLabel(idle)).toBe('—');

    const waiting: SimState = {
      ...idle,
      cpu: { ...idle.cpu, pending: { rw: 'read', addr: 0x21, data: 0 } },
    };
    expect(getSelectedCell(waiting)).toMatchObject({ row: 2, col: 1, source: 'pending' });
    expect(getActiveBlocks(waiting).cpu).toBe(true);
  });
});
