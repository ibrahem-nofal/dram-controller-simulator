import { describe, expect, it } from 'vitest';
import {
  composeAddress,
  DEFAULT_CONFIG,
  deriveConfig,
  formatBinary,
  formatHex,
  splitAddress,
  validateConfig,
  type DramConfig,
} from './index';
import { runAccessStates } from './testUtils';

describe('address splitting', () => {
  it('splits the default 8-bit address into row A[7:4] and column A[3:0]', () => {
    const parts = splitAddress(0x3a, DEFAULT_CONFIG);
    expect(parts).toMatchObject({ masked: 0x3a, row: 3, col: 0x0a });
    expect(splitAddress(0xff, DEFAULT_CONFIG)).toMatchObject({ row: 0x0f, col: 0x0f });
    expect(splitAddress(0x00, DEFAULT_CONFIG)).toMatchObject({ row: 0, col: 0 });
    expect(composeAddress(3, 0x0a, DEFAULT_CONFIG)).toBe(0x3a);
  });

  it('supports alternative geometries', () => {
    const cfg = { ...DEFAULT_CONFIG, rowBits: 3, colBits: 5 };
    expect(splitAddress(0b101_01101, cfg)).toMatchObject({ row: 0b101, col: 0b01101 });
    expect(composeAddress(5, 13, cfg)).toBe(0xad);
    expect(deriveConfig(cfg)).toMatchObject({ rowCount: 8, colCount: 32, addressBits: 8 });
  });

  it('masks addresses wider than the configured bus', () => {
    const cfg = { ...DEFAULT_CONFIG, rowBits: 3, colBits: 3 };
    const parts = splitAddress(0b111_110_101, cfg);
    expect(parts.masked).toBe(0b110_101);
    expect(parts.row).toBe(0b110);
    expect(parts.col).toBe(0b101);
  });

  it('formats hex and binary values with fixed widths', () => {
    expect(formatHex(0x3a, 2)).toBe('3A');
    expect(formatHex(5, 2)).toBe('05');
    expect(formatBinary(0x3a, 8)).toBe('00111010');
  });
});

describe('memory geometry configuration', () => {
  it('maps an alternate geometry access to the correct DRAM cell', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, rowBits: 3, colBits: 5 };
    const states = runAccessStates(cfg, 'write', 0xad, 0x5c);
    const last = states[states.length - 1]!;
    expect(last.memory).toHaveLength(8);
    expect(last.memory[0]).toHaveLength(32);
    // BL4 burst from col 13 fills cols 13..16 with the CPU write byte.
    expect(last.memory[5]![13]).toEqual({ value: 0x5c, corrupted: false });
    expect(last.memory[5]!.slice(13, 17).map((cell) => cell.value)).toEqual([
      0x5c, 0x5c, 0x5c, 0x5c,
    ]);
    expect(last.memory[5]![12]!.value).toBe(0);
    expect(last.memory[5]![17]!.value).toBe(0);
  });

  it('multiplexes row, column and burst column addresses on A(11:0)', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, rowBits: 3, colBits: 5 };
    const states = runAccessStates(cfg, 'read', 0xad, 0);
    const a = states.slice(1, 9).map((s) => s.signals.addressBus);
    // ACTIVE row 5, tRCD NOP, READ col 13, CAS wait, data beats from cols 13..16.
    expect(a).toEqual([
      { value: 5, source: 'row', valid: true },
      { value: null, source: null, valid: false },
      { value: 13, source: 'column', valid: true },
      { value: 13, source: 'column', valid: true },
      { value: 13, source: 'column', valid: true },
      { value: 14, source: 'column', valid: true },
      // PRECHARGE is command-only: A is idle while the read pipeline still streams.
      { value: null, source: null, valid: false },
      { value: 16, source: 'column', valid: true },
    ]);
    expect(states.slice(1, 9).map((s) => s.signals.command)).toEqual([
      'ACTIVE',
      'NOP',
      'READ',
      'NOP',
      'NOP',
      'NOP',
      'PRECHARGE',
      'NOP',
    ]);
  });
});

describe('configuration validation and derived timings', () => {
  it('accepts the default configuration', () => {
    expect(validateConfig(DEFAULT_CONFIG)).toEqual([]);
  });

  it('derives the required default SDRAM timings', () => {
    const d = deriveConfig(DEFAULT_CONFIG);
    expect(d.access).toEqual({
      tRC: 8,
      prechargeOffset: 6,
      rowWait: 1,
      casWait: 1,
      dataRead: 2,
      dataWrite: 3,
      preWait: 1,
      burstLength: 4,
      casLatency: 2,
      burstStartOffset: { read: 4, write: 2 },
      ackOffset: { read: 7, write: 5 },
      idleOffset: 8,
    });
    expect(d.refresh).toEqual({ command: 1, wait: 8, idleOffset: 9 });
    // BL8 stretches the row cycle to tRCD + CL + 8 = 12 cycles.
    expect(deriveConfig({ ...DEFAULT_CONFIG, burstLength: 8 }).access.tRC).toBe(12);
  });

  it('rejects invalid individual values', () => {
    const cases: Array<[Partial<DramConfig>, keyof DramConfig]> = [
      [{ tRcd: 0 }, 'tRcd'],
      [{ casLatency: 0 }, 'casLatency'],
      [{ burstLength: 6 as 4 }, 'burstLength'],
      [{ tRp: 0 }, 'tRp'],
      [{ tRp: 5 }, 'tRp'],
      [{ tRas: 2, tRcd: 2 }, 'tRas'],
      [{ tRFC: 1 }, 'tRFC'],
      [{ refreshIntervalCycles: 0 }, 'refreshIntervalCycles'],
      [{ retentionLimitCycles: 0 }, 'retentionLimitCycles'],
      [{ clockPeriodNs: 0 }, 'clockPeriodNs'],
      [{ rowBits: 1 }, 'rowBits'],
      [{ colBits: 9 }, 'colBits'],
      [{ dataBits: 2 }, 'dataBits'],
      [{ casLatency: 2.5 }, 'casLatency'],
    ];
    for (const [override, field] of cases) {
      const issues = validateConfig({ ...DEFAULT_CONFIG, ...override });
      expect(issues.some((issue) => issue.field === field), JSON.stringify(override)).toBe(true);
    }
  });

  it('enforces tRAS >= tRCD + 1 so PRECHARGE follows the column command', () => {
    const issues = validateConfig({ ...DEFAULT_CONFIG, tRcd: 6 });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.field).toBe('tRas');
    expect(issues[0]!.message).toContain('7');
    expect(validateConfig({ ...DEFAULT_CONFIG, tRcd: 6, tRas: 7 })).toEqual([]);
  });
});
