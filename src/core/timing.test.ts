import { describe, expect, it } from 'vitest';
import { validateConfig } from './config';
import {
  createInitialState,
  DEFAULT_CONFIG,
  deriveConfig,
  encodeModeRegister,
  step,
  type DramConfig,
  type Rv,
  type SimState,
} from './index';
import { runAccessStates, stepIdle } from './testUtils';

function cyclesOf(states: SimState[]): SimState[] {
  return states.slice(1);
}

describe('burst 4 default waveform', () => {
  it('write: ACTIVE c1, WRITE c3, beats 1-4 on c3-c6, ACK c6', () => {
    const states = runAccessStates(DEFAULT_CONFIG, 'write', 0x3a, 0xa5);
    const cycles = cyclesOf(states);
    expect(cycles.map((s) => s.fsm.state)).toEqual([
      'ACTIVE',
      'ROW_WAIT',
      'COL_CMD',
      'DATA',
      'DATA',
      'DATA',
      'PRECHARGE',
      'PRE_WAIT',
      'IDLE',
    ]);
    expect(cycles.map((s) => s.signals.command)).toEqual([
      'ACTIVE',
      'NOP',
      'WRITE',
      'NOP',
      'NOP',
      'NOP',
      'PRECHARGE',
      'NOP',
      'NOP',
    ]);

    const byCycle = new Map(cycles.map((s) => [s.cycle, s]));
    expect(byCycle.get(1)!.signals.commandPins).toEqual({ csN: 0, rasN: 0, casN: 1, weN: 1 });
    expect(byCycle.get(1)!.signals.addressBus).toEqual({ value: 3, source: 'row', valid: true });
    expect(byCycle.get(3)!.signals.commandPins).toEqual({ csN: 0, rasN: 1, casN: 0, weN: 0 });
    expect(byCycle.get(3)!.signals.addressBus).toEqual({ value: 10, source: 'column', valid: true });
    expect(byCycle.get(7)!.signals.commandPins).toEqual({ csN: 0, rasN: 0, casN: 1, weN: 0 });

    // Data beats on cycles 3, 4, 5, 6; the controller drives 0xA5 on all four.
    const beatCycles = cycles.filter((s) => s.signals.dataBus.owner !== null).map((s) => s.cycle);
    expect(beatCycles).toEqual([3, 4, 5, 6]);
    for (const cycle of beatCycles) {
      expect(byCycle.get(cycle)!.signals.dataBus).toEqual({
        owner: 'controller',
        value: 0xa5,
        beat: cycle - 2,
      });
    }
    expect(byCycle.get(5)!.signals.columnCounter).toBe(12);
    // ACK is a one-cycle pulse on the last beat only.
    expect(cycles.filter((s) => s.signals.ack).map((s) => s.cycle)).toEqual([6]);
    // Burst writes four consecutive columns.
    expect(byCycle.get(6)!.memory[3]!.slice(10, 14).map((c) => c.value)).toEqual([
      0xa5, 0xa5, 0xa5, 0xa5,
    ]);
    expect(byCycle.get(6)!.memory[3]![14]!.value).toBe(0);
    expect(byCycle.get(6)!.lastResult).toMatchObject({
      rw: 'write',
      addr: 0x3a,
      row: 3,
      col: 10,
      data: 0xa5,
      cycle: 6,
    });
    // IDLE at c9 (one arbitration cycle after precharge completes at c8).
    expect(byCycle.get(8)!.signals.command).toBe('NOP');
    expect(byCycle.get(9)!.fsm.state).toBe('IDLE');
    expect(byCycle.get(9)!.signals).toMatchObject({ ready: true, busy: false, ack: false });
  });

  it('read: ACTIVE c1, READ c3, data beats on c5-c8, ACK c8, PRECHARGE c7 overlaps data', () => {
    const states = runAccessStates(DEFAULT_CONFIG, 'read', 0x3a, 0, {
      seeds: [
        { row: 3, col: 10, value: 0xa5 },
        { row: 3, col: 11, value: 0x11 },
        { row: 3, col: 12, value: 0x22 },
        { row: 3, col: 13, value: 0x33 },
      ],
    });
    const cycles = cyclesOf(states);
    expect(cycles.map((s) => s.fsm.state)).toEqual([
      'ACTIVE',
      'ROW_WAIT',
      'COL_CMD',
      'CAS_WAIT',
      'DATA',
      'DATA',
      'PRECHARGE',
      'PRE_WAIT',
      'IDLE',
    ]);
    expect(cycles.map((s) => s.signals.command)).toEqual([
      'ACTIVE',
      'NOP',
      'READ',
      'NOP',
      'NOP',
      'NOP',
      'PRECHARGE',
      'NOP',
      'NOP',
    ]);
    const byCycle = new Map(cycles.map((s) => [s.cycle, s]));
    expect(byCycle.get(3)!.signals.commandPins).toEqual({ csN: 0, rasN: 1, casN: 0, weN: 1 });

    const beatCycles = cycles.filter((s) => s.signals.dataBus.owner === 'dram').map((s) => s.cycle);
    expect(beatCycles).toEqual([5, 6, 7, 8]);
    expect(beatCycles.map((cycle) => byCycle.get(cycle)!.signals.dataBus.value)).toEqual([
      0xa5, 0x11, 0x22, 0x33,
    ]);
    expect(beatCycles.map((cycle) => byCycle.get(cycle)!.signals.dataBus.beat)).toEqual([1, 2, 3, 4]);
    expect(byCycle.get(7)!.signals.command).toBe('PRECHARGE');
    expect(byCycle.get(7)!.signals.dataBus).toEqual({ owner: 'dram', value: 0x22, beat: 3 });
    expect(byCycle.get(8)!.signals.dataBus).toEqual({ owner: 'dram', value: 0x33, beat: 4 });

    expect(cycles.filter((s) => s.signals.ack).map((s) => s.cycle)).toEqual([8]);
    expect(byCycle.get(8)!.lastResult).toMatchObject({
      rw: 'read',
      addr: 0x3a,
      row: 3,
      col: 10,
      data: 0xa5,
      corrupted: false,
      cycle: 8,
    });
    expect(byCycle.get(9)!.fsm.state).toBe('IDLE');
    expect(byCycle.get(9)!.signals.ready).toBe(true);
  });

  it('uses tRCD=2, CAS latency=2, tRAS=6, tRP=2 and tRC=8 derived defaults', () => {
    const d = deriveConfig(DEFAULT_CONFIG);
    expect(DEFAULT_CONFIG).toMatchObject({
      clockPeriodNs: 7.5,
      tRcd: 2,
      casLatency: 2,
      tRas: 6,
      tRp: 2,
      tRFC: 9,
      burstLength: 4,
      refreshIntervalCycles: 40,
      retentionLimitCycles: 800,
    });
    expect(d.access).toMatchObject({
      tRC: 8,
      prechargeOffset: 6,
      rowWait: 1,
      casWait: 1,
      dataRead: 2,
      dataWrite: 3,
      preWait: 1,
      burstStartOffset: { read: 4, write: 2 },
      ackOffset: { read: 7, write: 5 },
      idleOffset: 8,
    });
    expect(encodeModeRegister({ burstLength: 4, casLatency: 2 })).toBe(0x22);
    expect(encodeModeRegister({ burstLength: 8, casLatency: 2 })).toBe(0x23);
  });
});

describe('burst 8 and mode register set', () => {
  it('emits MODE REGISTER SET before the first ACTIVE when the loaded mode differs', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, burstLength: 8 };
    const states = runAccessStates(cfg, 'read', 0x3a, 0, {
      seeds: [{ row: 3, col: 10, value: 0xa5 }],
    });
    const cycles = cyclesOf(states);
    expect(cycles[0]!.signals.command).toBe('MODE_REGISTER_SET');
    expect(cycles[0]!.signals.commandPins).toEqual({ csN: 0, rasN: 0, casN: 0, weN: 0 });
    expect(cycles[0]!.signals.addressBus).toEqual({ value: 0x23, source: 'mode', valid: true });
    expect(cycles[0]!.fsm.state).toBe('MODE_SET');
    expect(cycles[1]!.signals.command).toBe('ACTIVE');
    expect(cycles[1]!.fsm.state).toBe('ACTIVE');
    expect(cycles[3]!.signals.command).toBe('READ');

    // With ACTIVE at c2: READ c4, data beats c6..c13, ACK c13.
    const byCycle = new Map(cycles.map((s) => [s.cycle, s]));
    const beatCycles = cycles.filter((s) => s.signals.dataBus.owner === 'dram').map((s) => s.cycle);
    expect(beatCycles).toEqual([6, 7, 8, 9, 10, 11, 12, 13]);
    expect(cycles.filter((s) => s.signals.ack).map((s) => s.cycle)).toEqual([13]);
    // PRECHARGE at c2 + (tRC 12 - tRP 2) = c12, ACK beat 8 at c13 during PRE_WAIT.
    expect(byCycle.get(12)!.signals.command).toBe('PRECHARGE');
    expect(byCycle.get(12)!.signals.dataBus.beat).toBe(7);
    expect(byCycle.get(13)!.signals.dataBus.beat).toBe(8);
    expect(byCycle.get(13)!.signals.ack).toBe(true);
    expect(DEFAULT_CONFIG.burstLength).toBe(4);
    expect(deriveConfig(cfg).access.tRC).toBe(12);
  });

  it('does not emit MRS on later accesses once loaded', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, burstLength: 8 };
    let s = createInitialState(cfg, { refreshEnabled: false });
    for (let i = 0; i < 11; i += 1) {
      s = step(s, {
        req: !s.signals.ack,
        rw: 'write',
        addr: 0x3a,
        data: 0x77,
        refreshEnabled: false,
      });
    }
    // Write with MRS c1, ACTIVE c2, WRITE c4, last beat/ACK c11.
    expect(s.signals.ack).toBe(true);
    while (s.fsm.state !== 'IDLE') s = stepIdle(s, false);
    expect(s.modeRegister).toEqual({ burstLength: 8, casLatency: 2 });
    // Drop REQ to re-arm, then issue a second write: ACTIVE is cycle 1 of the access.
    s = stepIdle(s, false);
    const states: SimState[] = [s];
    for (let i = 0; i < 11; i += 1) {
      s = step(s, {
        req: !s.signals.ack,
        rw: 'write',
        addr: 0x20,
        data: 0x55,
        refreshEnabled: false,
      });
      states.push(s);
    }
    expect(states[1]!.signals.command).toBe('ACTIVE');
    expect(states[1]!.signals.ack).toBe(false);
    expect(states[3]!.signals.command).toBe('WRITE');
    expect(states.some((st) => st.signals.command === 'MODE_REGISTER_SET')).toBe(false);
    // All 8 columns of row 2 receive 0x55; ACK lands on the 8th beat at cycle 10.
    const ackState = states.find((st) => st.signals.ack)!;
    expect(ackState.cycle).toBe(25);
    expect(ackState.memory[2]!.map((cell) => cell.value)).toEqual(
      Array.from({ length: 16 }, (_, col) => (col < 8 ? 0x55 : 0)),
    );
  });
});

describe('configurable timing parameters', () => {
  it('honours tRCD, CAS latency, tRP and tRFC', () => {
    const cfg: DramConfig = {
      ...DEFAULT_CONFIG,
      tRcd: 3,
      casLatency: 3,
      tRp: 3,
      tRFC: 5,
      tRas: 6,
    };
    const d = deriveConfig(cfg);
    expect(d.access.tRC).toBe(Math.max(6 + 3, 3 + 3 + 4));
    expect(d.access.rowWait).toBe(2);
    expect(d.access.casWait).toBe(2);
    const states = runAccessStates(cfg, 'read', 0x3a, 0, {
      modeRegister: { burstLength: 4, casLatency: 3 },
    });
    const cycles = cyclesOf(states);
    expect(cycles[0]!.signals.command).toBe('ACTIVE');
    expect(cycles[3]!.signals.command).toBe('READ');
    const firstBeat = cycles.find((s) => s.signals.dataBus.owner === 'dram')!;
    expect(firstBeat.cycle).toBe(1 + 3 + 3);
    expect(cycles.filter((s) => s.signals.ack)).toHaveLength(1);
  });

  it('validates invalid timings and burst lengths', () => {
    const bad: Array<Partial<DramConfig>> = [
      { burstLength: 6 as 4 },
      { casLatency: 0 },
      { tRcd: 0 },
      { tRp: 0 },
      { tRp: 5 },
      { tRFC: 1 },
      { tRas: 2, tRcd: 2 },
      { clockPeriodNs: 0 },
    ];
    for (const override of bad) {
      expect(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        validateConfig({ ...DEFAULT_CONFIG, ...override }).length > 0,
        JSON.stringify(override),
      ).toBe(true);
    }
  });

  it('keeps placement of read data independent of write timing', () => {
    const rw: Rv[] = ['read', 'write'];
    for (const mode of rw) {
      const states = runAccessStates(DEFAULT_CONFIG, mode, 0x21, 0x5a, {
        seeds: [{ row: 2, col: 1, value: 0x5a }],
      });
      for (const s of cyclesOf(states)) {
        expect(s.signals.ack).toBe(s.signals.dataBus.beat === 4);
      }
    }
  });
});



