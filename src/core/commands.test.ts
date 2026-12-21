import { describe, expect, it } from 'vitest';
import {
  COMMAND_ORDER,
  COMMAND_TABLE,
  commandLevels,
  decodeCommand,
  encodeCommand,
  type CommandPins,
} from './index';

describe('SDRAM command truth table (CS_n RAS_n CAS_n WE_n)', () => {
  it('matches the lecture table exactly', () => {
    expect(COMMAND_TABLE).toEqual({
      NOP: { csN: 0, rasN: 1, casN: 1, weN: 1 },
      ACTIVE: { csN: 0, rasN: 0, casN: 1, weN: 1 },
      READ: { csN: 0, rasN: 1, casN: 0, weN: 1 },
      WRITE: { csN: 0, rasN: 1, casN: 0, weN: 0 },
      PRECHARGE: { csN: 0, rasN: 0, casN: 1, weN: 0 },
      AUTO_REFRESH: { csN: 0, rasN: 0, casN: 0, weN: 1 },
      MODE_REGISTER_SET: { csN: 0, rasN: 0, casN: 0, weN: 0 },
    });
  });

  it('prints level strings in the lecture order', () => {
    expect(commandLevels(COMMAND_TABLE.NOP)).toBe('L H H H');
    expect(commandLevels(COMMAND_TABLE.ACTIVE)).toBe('L L H H');
    expect(commandLevels(COMMAND_TABLE.READ)).toBe('L H L H');
    expect(commandLevels(COMMAND_TABLE.WRITE)).toBe('L H L L');
    expect(commandLevels(COMMAND_TABLE.PRECHARGE)).toBe('L L H L');
    expect(commandLevels(COMMAND_TABLE.AUTO_REFRESH)).toBe('L L L H');
    expect(commandLevels(COMMAND_TABLE.MODE_REGISTER_SET)).toBe('L L L L');
  });

  it('round-trips every command through encode/decode', () => {
    const seen = new Set<string>();
    for (const name of COMMAND_ORDER) {
      const pins: CommandPins = encodeCommand(name);
      expect(decodeCommand(pins)).toBe(name);
      seen.add(commandLevels(pins));
    }
    expect(seen.size).toBe(7);
  });

  it('returns null for undefined pin combinations', () => {
    expect(decodeCommand({ csN: 1, rasN: 1, casN: 1, weN: 1 })).toBeNull();
    expect(decodeCommand({ csN: 1, rasN: 0, casN: 1, weN: 1 })).toBeNull();
  });
});
