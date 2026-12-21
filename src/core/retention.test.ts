import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  DEFAULT_CONFIG,
  step,
  type DramConfig,
  type SimInputs,
  type SimState,
} from './index';
import { idleInputs, runIdle, stepIdle } from './testUtils';

function corruptAllDefault(): SimState {
  let s = createInitialState(DEFAULT_CONFIG, {
    fill: (row, col) => (row * 16 + col) & 0xff,
    seeds: [
      { row: 0, col: 0, value: 0x11 },
      { row: 0, col: 1, value: 0x22 },
      { row: 3, col: 10, value: 0xa5 },
    ],
  });
  s = runIdle(s, 801, false);
  return s;
}

function issueRequest(
  state: SimState,
  rw: 'read' | 'write',
  addr: number,
  data: number,
  refreshEnabled = false,
): SimState[] {
  let s = state;
  const states: SimState[] = [];
  for (let i = 0; i < 40; i += 1) {
    const inputs: SimInputs = s.signals.ack
      ? idleInputs(refreshEnabled)
      : { req: true, rw, addr, data, refreshEnabled };
    s = step(s, inputs);
    states.push(s);
    if (s.signals.ack) break;
  }
  return states;
}

describe('retention limit and data corruption', () => {
  it('keeps data intact at age 800 and corrupts untouched rows at age 801 with refresh disabled', () => {
    let s = createInitialState(DEFAULT_CONFIG, {
      fill: (row, col) => (row * 16 + col) & 0xff,
    });

    // Turning refresh off at the first edge pauses the timer.
    s = runIdle(s, 800, false);
    expect(s.cycle).toBe(800);
    expect(s.rowAges).toEqual(Array.from({ length: 16 }, () => 800));
    expect(s.memory.some((row) => row.some((cell) => cell.corrupted))).toBe(false);
    expect(s.refresh.refreshesCompleted).toBe(0);
    expect(s.signals.refreshEnabled).toBe(false);
    expect(s.signals.refreshPending).toBe(false);

    s = stepIdle(s, false);
    expect(s.cycle).toBe(801);
    expect(s.rowAges).toEqual(Array.from({ length: 16 }, () => 801));
    for (const row of s.memory) {
      for (const cell of row) expect(cell.corrupted).toBe(true);
    }
    // Values are retained for inspection even though they are no longer trustworthy.
    expect(s.memory[3]![10]!.value).toBe((3 * 16 + 10) & 0xff);

    const expired = s.log.filter((entry) => entry.kind === 'RETENTION_EXPIRED');
    expect(expired).toHaveLength(16);
    expect(expired[0]).toMatchObject({ cycle: 801 });
    expect(expired[0]!.message).toContain('801');
    expect(expired.some((entry) => entry.message.startsWith('Row 3 '))).toBe(true);

    // The event is logged once per row when the threshold is crossed.
    s = runIdle(s, 5, false);
    expect(s.log.filter((entry) => entry.kind === 'RETENTION_EXPIRED')).toHaveLength(16);
    expect(s.memory[0]![0]!.corrupted).toBe(true);
  });

  it('logs a disabled-refresh warning and pauses the countdown', () => {
    const states: SimState[] = [createInitialState()];
    let s = states[0]!;
    for (let i = 0; i < 10; i += 1) {
      s = stepIdle(s, false);
      states.push(s);
    }
    expect(states[1]!.log.some((entry) => entry.message.includes('Refresh disabled'))).toBe(true);
    expect(s.refresh.countdown).toBe(40);

    // Re-enabling resumes the original countdown and never resurrects data.
    let enabled = s;
    for (let i = 0; i < 40; i += 1) enabled = stepIdle(enabled, true);
    expect(enabled.fsm.state).toBe('AUTO_REFRESH');
    expect(enabled.signals.refreshing).toBe(true);
  });

  it('reports a corrupted read and does not repair the cell', () => {
    const before = corruptAllDefault();
    const expectedValue = before.memory[3]![10]!.value;
    const states = issueRequest(before, 'read', 0x3a, 0);
    const ack = states[states.length - 1]!;

    expect(ack.fsm.state).toBe('PRE_WAIT');
    expect(ack.signals.ack).toBe(true);
    expect(ack.transaction).toMatchObject({
      row: 3,
      col: 10,
      readData: expectedValue,
      dataCorrupted: true,
    });
    expect(ack.lastResult).toMatchObject({
      rw: 'read',
      addr: 0x3a,
      data: expectedValue,
      corrupted: true,
    });
    expect(ack.memory[3]![10]).toEqual({ value: expectedValue, corrupted: true });
    expect(ack.log.some((entry) => entry.kind === 'CORRUPT_READ')).toBe(true);
    expect(
      ack.log.some(
        (entry) =>
          entry.kind === 'ACK' && entry.message.includes('CORRUPTED'),
      ),
    ).toBe(true);
    // Reading counts as an access and resets only that row's age.
    expect(ack.rowAges[3]).toBe(0);
    expect(ack.rowAges[4]).toBeGreaterThan(DEFAULT_CONFIG.retentionLimitCycles);
  });

  it('keeps corrupted flags after refresh and stops further age growth', () => {
    let s = corruptAllDefault();
    const config: DramConfig = { ...DEFAULT_CONFIG, refreshIntervalCycles: 40, tRp: 3 };
    s = createInitialState(config, {
      seeds: [{ row: 0, col: 0, value: 0x11 }],
    });
    s = runIdle(s, 801, false);
    expect(s.memory.every((row) => row.every((cell) => cell.corrupted))).toBe(true);

    // Re-enable refresh and let every row be refreshed.
    for (let i = 0; i < 700 && s.refresh.refreshesCompleted < 16; i += 1) {
      s = stepIdle(s, true);
    }
    expect(s.refresh.refreshesCompleted).toBeGreaterThanOrEqual(16);
    expect(s.memory.every((row) => row.every((cell) => cell.corrupted))).toBe(true);
    expect(Math.max(...s.rowAges)).toBeLessThan(DEFAULT_CONFIG.retentionLimitCycles);
    expect(s.memory[0]![0]!.corrupted).toBe(true);
  });

  it('writing one burst repairs only the cells the burst touches', () => {
    const corrupted = corruptAllDefault();
    const writeStates = issueRequest(corrupted, 'write', 0x00, 0x33);
    const writeAck = writeStates[writeStates.length - 1]!;

    expect(writeAck.signals.ack).toBe(true);
    // BL4 starting at col 0 writes cols 0-3 of row 0 with the CPU byte; those
    // cells are repaired. Everything else in the corrupted memory stays bad.
    for (let col = 0; col < 4; col += 1) {
      expect(writeAck.memory[0]![col]).toEqual({ value: 0x33, corrupted: false });
    }
    expect(writeAck.memory[0]![4]).toEqual({
      value: (0 * 16 + 4) & 0xff,
      corrupted: true,
    });
    expect(writeAck.memory[1]![0]!.corrupted).toBe(true);
    expect(writeAck.lastResult).toMatchObject({ rw: 'write', addr: 0, data: 0x33, corrupted: false });

    // Finish the write cycle and read the repaired cell back.
    let s = writeAck;
    for (let i = 0; i < 6; i += 1) s = stepIdle(s, false);
    expect(s.fsm.state).toBe('IDLE');
    const readStates = issueRequest(s, 'read', 0x00, 0, false);
    const readAck = readStates[readStates.length - 1]!;
    expect(readAck.transaction).toMatchObject({ readData: 0x33, dataCorrupted: false });
    expect(readAck.lastResult).toMatchObject({ rw: 'read', addr: 0, data: 0x33, corrupted: false });
  });

  it('an access keeps the accessed row fresh while untouched rows expire', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, retentionLimitCycles: 15 };
    let s = createInitialState(cfg, {
      seeds: [{ row: 0, col: 0, value: 0xab }],
    });
    s = runIdle(s, 10, false);
    expect(s.memory.some((row) => row.some((cell) => cell.corrupted))).toBe(false);

    const states = issueRequest(s, 'read', 0x00, 0, false);
    const ack = states[states.length - 1]!;
    // ACTIVE c11, READ c13, beats c15..c18, ACK c18.
    expect(ack.cycle).toBe(18);
    // Row 0 was accessed and remains valid; all other rows crossed 15 at cycle 16.
    expect(ack.transaction).toMatchObject({ readData: 0xab, dataCorrupted: false });
    expect(ack.memory[0]![0]).toEqual({ value: 0xab, corrupted: false });
    expect(ack.memory[1]![0]!.corrupted).toBe(true);
    expect(ack.log.some((entry) => entry.kind === 'CORRUPT_READ')).toBe(false);
  });

  it('uses a custom retention limit and corrupts exactly at limit + 1', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, retentionLimitCycles: 12 };
    let s = createInitialState(cfg);
    s = runIdle(s, 12, false);
    expect(s.memory[0]![0]!.corrupted).toBe(false);
    expect(s.rowAges[0]).toBe(12);
    s = stepIdle(s, false);
    expect(s.rowAges[0]).toBe(13);
    expect(s.memory[0]![0]!.corrupted).toBe(true);
  });
});
