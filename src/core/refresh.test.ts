import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  DEFAULT_CONFIG,
  deriveConfig,
  step,
  type DramConfig,
  type SimInputs,
  type SimState,
} from './index';
import { idleInputs, runAccessStates, stepIdle } from './testUtils';

describe('AUTO REFRESH timing and row counter', () => {
  it('issues AUTO REFRESH every 40 idle cycles (cycles 40, 80, ...)', () => {
    let s = createInitialState();
    const starts: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      const prev = s;
      s = stepIdle(s);
      if (s.fsm.state === 'AUTO_REFRESH' && prev.fsm.state === 'IDLE') starts.push(s.cycle);
    }
    expect(starts).toEqual([40, 80]);
  });

  it('runs AUTO REFRESH at c40, REF_WAIT tRFC=9 cycles (c41-c48), IDLE c49', () => {
    let s = createInitialState();
    const states: SimState[] = [s];
    for (let i = 0; i < 55; i += 1) {
      s = stepIdle(s);
      states.push(s);
    }
    const byCycle = new Map(states.map((st) => [st.cycle, st]));

    // AUTO REFRESH command cycle c40: row counter on A, pins CS_n=0 RAS_n=0 CAS_n=0 WE_n=1.
    expect(byCycle.get(40)).toMatchObject({
      fsm: { state: 'AUTO_REFRESH', operation: 'refresh', elapsed: 1, duration: 1 },
      refresh: { currentRow: 0, rowCounter: 0, lastRefreshedRow: null, refreshesCompleted: 0, countdown: 40 },
      signals: {
        command: 'AUTO_REFRESH',
        commandPins: { csN: 0, rasN: 0, casN: 0, weN: 1 },
        addressBus: { value: 0, source: 'refresh', valid: true },
        dataBus: { owner: null, value: null, beat: null },
        refreshing: true,
        active: false,
        ack: false,
        ready: false,
        busy: true,
      },
    });
    // REF_WAIT lasts tRFC-1 = 8 cycles c41..c48; all commands are NOP (L H H H),
    // CAS_n stays high while row 0 is protected.
    for (let cycle = 41; cycle <= 48; cycle += 1) {
      const st = byCycle.get(cycle)!;
      expect(st.fsm.state).toBe('REF_WAIT');
      expect(st.fsm.elapsed).toBe(cycle - 40);
      expect(st.signals).toMatchObject({
        command: 'NOP',
        commandPins: { csN: 0, rasN: 1, casN: 1, weN: 1 },
        refreshing: true,
        ack: false,
        dataBus: { owner: null, value: null, beat: null },
      });
      expect(st.signals.casN).toBe(1);
    }
    // c49: IDLE, counter advanced to row 1, refresh completed and timer reloaded at c40.
    expect(byCycle.get(49)).toMatchObject({
      fsm: { state: 'IDLE', operation: null },
      refresh: {
        currentRow: null,
        lastRefreshedRow: 0,
        rowCounter: 1,
        refreshesCompleted: 1,
      },
      signals: { ready: true, busy: false, refreshing: false, refreshPending: false },
    });
  });

  it('advances through rows and wraps the refresh counter', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, rowBits: 2, refreshIntervalCycles: 20 };
    let s = createInitialState(cfg);
    const starts: Array<{ cycle: number; row: number }> = [];
    for (let i = 0; i < 130; i += 1) {
      const prev = s;
      s = stepIdle(s);
      if (s.fsm.state === 'AUTO_REFRESH' && prev.fsm.state === 'IDLE') {
        starts.push({ cycle: s.cycle, row: s.refresh.currentRow ?? -1 });
      }
    }
    expect(starts).toEqual([
      { cycle: 20, row: 0 },
      { cycle: 40, row: 1 },
      { cycle: 60, row: 2 },
      { cycle: 80, row: 3 },
      { cycle: 100, row: 0 },
      { cycle: 120, row: 1 },
    ]);
    expect(s.refresh.refreshesCompleted).toBe(6);
  });

  it('keeps all cells intact when refresh is enabled for 900 cycles', () => {
    let s = createInitialState(DEFAULT_CONFIG, {
      fill: (row, col) => (row * 16 + col) & 0xff,
    });
    for (let i = 0; i < 900; i += 1) {
      s = stepIdle(s);
      expect(s.memory.some((row) => row.some((cell) => cell.corrupted))).toBe(false);
    }
    expect(s.refresh.refreshesCompleted).toBeGreaterThanOrEqual(22);
    expect(s.memory[5]![7]!.value).toBe((5 * 16 + 7) & 0xff);
    expect(deriveConfig(DEFAULT_CONFIG).refresh).toEqual({ command: 1, wait: 8, idleOffset: 9 });
    expect(16 * DEFAULT_CONFIG.refreshIntervalCycles).toBeLessThan(DEFAULT_CONFIG.retentionLimitCycles + 1);
  });
});

describe('refresh arbitration', () => {
  it('gives a pending refresh priority over a waiting CPU request in IDLE', () => {
    const base = createInitialState();
    const bothPending: SimState = {
      ...base,
      refresh: { ...base.refresh, pending: true, countdown: 0 },
      cpu: { ...base.cpu, pending: { rw: 'write', addr: 0x3a, data: 0xa5 } },
    };
    let s = step(bothPending, idleInputs());
    expect(s.cycle).toBe(1);
    expect(s.fsm).toMatchObject({ state: 'AUTO_REFRESH', operation: 'refresh' });

    const states: SimState[] = [s];
    for (let i = 0; i < 20; i += 1) {
      s = stepIdle(s);
      states.push(s);
    }
    const byCycle = new Map(states.map((st) => [st.cycle, st]));
    // Refresh occupies c1 AUTO_REFRESH, c2..c9 REF_WAIT, c10 IDLE.
    expect(byCycle.get(9)!.fsm.state).toBe('REF_WAIT');
    expect(byCycle.get(10)!.fsm).toMatchObject({ state: 'IDLE', operation: null });
    expect(byCycle.get(10)!.cpu.pending).not.toBeNull();
    expect(byCycle.get(10)!.signals).toMatchObject({ ready: false, busy: true });
    // Held CPU write: ACTIVE c11, WRITE c13, beats c13..16, ACK c16.
    expect(byCycle.get(11)!.fsm).toMatchObject({ state: 'ACTIVE', operation: 'write' });
    expect(byCycle.get(13)!.signals.command).toBe('WRITE');
    expect(byCycle.get(16)!.signals.ack).toBe(true);
    expect(byCycle.get(16)!.memory[3]!.slice(10, 14).map((c) => c.value)).toEqual([0xa5, 0xa5, 0xa5, 0xa5]);
  });

  it('never interrupts a burst: a refresh request during an access waits for IDLE', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, refreshIntervalCycles: 3 };
    let s = createInitialState(cfg);
    const states: SimState[] = [s];
    for (let i = 0; i < 16; i += 1) {
      const inputs: SimInputs = s.signals.ack
        ? idleInputs()
        : { req: true, rw: 'read', addr: 0x3a, data: 0, refreshEnabled: true };
      s = step(s, inputs);
      states.push(s);
    }
    const byCycle = new Map(states.map((st) => [st.cycle, st]));
    expect(byCycle.get(3)!.signals.refreshPending).toBe(true);
    for (let cycle = 3; cycle <= 8; cycle += 1) {
      const st = byCycle.get(cycle)!;
      expect(st.fsm.operation).not.toBe('refresh');
      expect(st.signals.active).toBe(true);
      expect(st.signals.refreshPending).toBe(true);
    }
    // c1 ACTIVE, c3 READ, beats c5..c8, ACK c8, IDLE c9.
    expect(byCycle.get(8)!.signals.ack).toBe(true);
    expect(byCycle.get(9)!.fsm.state).toBe('IDLE');
    expect(byCycle.get(9)!.signals).toMatchObject({
      ready: false,
      busy: true,
      refreshPending: true,
      active: false,
      refreshing: false,
    });
    // Refresh starts at c10, not before.
    expect(byCycle.get(10)!.fsm.state).toBe('AUTO_REFRESH');
    expect(byCycle.get(10)!.signals).toMatchObject({
      refreshing: true,
      refreshPending: false,
      command: 'AUTO_REFRESH',
    });
  });

  it('holds a CPU request arriving during refresh and serves it after: P3 trace ends ACK c18', () => {
    let s = createInitialState(DEFAULT_CONFIG, {
      countdown: 1,
      seeds: [{ row: 5, col: 2, value: 0x3c }],
    });
    const states: SimState[] = [s];

    // c1: AUTO REFRESH row 0.
    s = stepIdle(s);
    states.push(s);
    expect(s.cycle).toBe(1);
    expect(s.fsm.state).toBe('AUTO_REFRESH');

    // c2: CPU request arrives while REF_WAIT is in progress.
    for (let i = 0; i < 25; i += 1) {
      const inputs: SimInputs = s.signals.ack
        ? idleInputs()
        : { req: true, rw: 'read', addr: 0x52, data: 0, refreshEnabled: true };
      s = step(s, inputs);
      states.push(s);
      if (s.signals.ack) break;
    }
    // One more idle edge shows the controller back in IDLE.
    s = stepIdle(s);
    states.push(s);
    const byCycle = new Map(states.map((st) => [st.cycle, st]));

    expect(byCycle.get(2)).toMatchObject({
      fsm: { state: 'REF_WAIT', operation: 'refresh' },
      cpu: { pending: { rw: 'read', addr: 0x52, data: 0 } },
      signals: { refreshing: true, active: false, req: true },
    });
    expect(byCycle.get(9)!.fsm.state).toBe('REF_WAIT');
    expect(byCycle.get(10)).toMatchObject({
      fsm: { state: 'IDLE', operation: null },
      refresh: { refreshesCompleted: 1, lastRefreshedRow: 0, rowCounter: 1 },
      signals: { ready: false, busy: true, refreshing: false, active: false },
    });
    expect(byCycle.get(10)!.cpu.pending).not.toBeNull();
    expect(byCycle.get(11)).toMatchObject({
      fsm: { state: 'ACTIVE', operation: 'read', elapsed: 1, duration: 1 },
      signals: { command: 'ACTIVE', addressBus: { value: 5, source: 'row', valid: true } },
    });
    expect(byCycle.get(13)!.signals.command).toBe('READ');
    expect(byCycle.get(13)!.signals.addressBus).toEqual({ value: 2, source: 'column', valid: true });

    const beatCycles = states
      .filter((st) => st.signals.dataBus.owner === 'dram')
      .map((st) => st.cycle);
    expect(beatCycles).toEqual([15, 16, 17, 18]);
    expect(byCycle.get(15)!.signals.dataBus.value).toBe(0x3c);
    expect(byCycle.get(17)!.signals.command).toBe('PRECHARGE');
    expect(byCycle.get(18)).toMatchObject({
      fsm: { state: 'PRE_WAIT' },
      signals: {
        command: 'NOP',
        ack: true,
        dataBus: { owner: 'dram', beat: 4 },
      },
      lastResult: { rw: 'read', addr: 0x52, row: 5, col: 2, data: 0x3c, corrupted: false, cycle: 18 },
    });
    expect(states.filter((st) => st.signals.ack).map((st) => st.cycle)).toEqual([18]);
    expect(byCycle.get(19)!.fsm.state).toBe('IDLE');
    expect(states.every((st) => !st.memory[5]![2]!.corrupted)).toBe(true);
  });

  it('cancels a pending refresh when disabled mid-access and never starts it', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, refreshIntervalCycles: 3 };
    let s = createInitialState(cfg);
    const readReq: SimInputs = { req: true, rw: 'read', addr: 0x3a, data: 0, refreshEnabled: true };
    s = step(s, readReq);
    s = step(s, readReq);
    s = step(s, readReq);
    expect(s.fsm.state).toBe('COL_CMD');
    expect(s.refresh.pending).toBe(true);

    s = step(s, { ...readReq, refreshEnabled: false });
    expect(s.fsm.state).toBe('CAS_WAIT');
    expect(s.refresh.pending).toBe(false);
    expect(s.signals.refreshEnabled).toBe(false);
    expect(s.log.some((entry) => entry.message.includes('pending refresh request was cancelled'))).toBe(true);

    let ackSeen = false;
    for (let i = 0; i < 15; i += 1) {
      s = step(s, ackSeen ? idleInputs(false) : { ...readReq, refreshEnabled: false });
      if (s.signals.ack) ackSeen = true;
    }
    expect(ackSeen).toBe(true);
    expect(s.fsm.state).toBe('IDLE');
    expect(s.refresh.refreshesCompleted).toBe(0);
    expect(s.log.some((entry) => entry.kind === 'REFRESH_START')).toBe(false);
  });

  it('uses tRFC for refresh recovery', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, countdown: 1, tRFC: 5 } as DramConfig;
    let s = createInitialState({ ...DEFAULT_CONFIG, tRFC: 5 }, { countdown: 1 });
    s = stepIdle(s);
    expect(s.fsm.state).toBe('AUTO_REFRESH');
    const seen: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      s = stepIdle(s);
      seen.push(s.fsm.state);
    }
    // REF_WAIT c2..c5 (tRFC-1 = 4), IDLE c6.
    expect(seen).toEqual(['REF_WAIT', 'REF_WAIT', 'REF_WAIT', 'REF_WAIT', 'IDLE', 'IDLE', 'IDLE', 'IDLE']);
    expect(deriveConfig(cfg).refresh).toEqual({ command: 1, wait: 4, idleOffset: 5 });
  });
});

describe('P1/P2 presets timing', () => {
  it('P1 write ACK at cycle 6 and fills cols 10-13; P2 read data at c5-c8 and ACK c8', () => {
    const write = runAccessStates(DEFAULT_CONFIG, 'write', 0x3a, 0xa5);
    expect(write.filter((st) => st.signals.ack).map((st) => st.cycle)).toEqual([6]);
    expect(write[write.length - 1]!.memory[3]!.slice(10, 14).map((c) => c.value)).toEqual([
      0xa5, 0xa5, 0xa5, 0xa5,
    ]);

    const read = runAccessStates(DEFAULT_CONFIG, 'read', 0x3a, 0, {
      seeds: [{ row: 3, col: 10, value: 0xa5 }],
    });
    expect(read.filter((st) => st.signals.dataBus.owner === 'dram').map((st) => st.cycle)).toEqual([
      5, 6, 7, 8,
    ]);
    expect(read.filter((st) => st.signals.ack).map((st) => st.cycle)).toEqual([8]);
  });
});
