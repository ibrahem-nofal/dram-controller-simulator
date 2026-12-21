/** SDRAM command encoding. Commands are sampled on the rising clock edge. */
export type CommandName =
  | 'NOP'
  | 'ACTIVE'
  | 'READ'
  | 'WRITE'
  | 'PRECHARGE'
  | 'AUTO_REFRESH'
  | 'MODE_REGISTER_SET';

/** Logic levels driven on the four command pins: CS_n RAS_n CAS_n WE_n. */
export interface CommandPins {
  csN: 0 | 1;
  rasN: 0 | 1;
  casN: 0 | 1;
  weN: 0 | 1;
}

/**
 * Truth table from the lecture. Level order is CS_n, RAS_n, CAS_n, WE_n.
 * Note that NOP is listed with CS_n low in the course table (L H H H).
 */
export const COMMAND_TABLE: Record<CommandName, CommandPins> = Object.freeze({
  NOP: { csN: 0, rasN: 1, casN: 1, weN: 1 },
  ACTIVE: { csN: 0, rasN: 0, casN: 1, weN: 1 },
  READ: { csN: 0, rasN: 1, casN: 0, weN: 1 },
  WRITE: { csN: 0, rasN: 1, casN: 0, weN: 0 },
  PRECHARGE: { csN: 0, rasN: 0, casN: 1, weN: 0 },
  AUTO_REFRESH: { csN: 0, rasN: 0, casN: 0, weN: 1 },
  MODE_REGISTER_SET: { csN: 0, rasN: 0, casN: 0, weN: 0 },
});

export const COMMAND_ORDER: CommandName[] = [
  'NOP',
  'ACTIVE',
  'READ',
  'WRITE',
  'PRECHARGE',
  'AUTO_REFRESH',
  'MODE_REGISTER_SET',
];

export function encodeCommand(command: CommandName): CommandPins {
  return { ...COMMAND_TABLE[command] };
}

/** Decode pin levels back to the command name, or null for an undefined code. */
export function decodeCommand(pins: CommandPins): CommandName | null {
  for (const name of COMMAND_ORDER) {
    const code = COMMAND_TABLE[name];
    if (
      code.csN === pins.csN &&
      code.rasN === pins.rasN &&
      code.casN === pins.casN &&
      code.weN === pins.weN
    ) {
      return name;
    }
  }
  return null;
}

/** Human-readable level string in CS_n RAS_n CAS_n WE_n order (H/L). */
export function commandLevels(pins: CommandPins): string {
  return [pins.csN, pins.rasN, pins.casN, pins.weN]
    .map((level) => (level === 0 ? 'L' : 'H'))
    .join(' ');
}

/** Human-readable command names for tables and diagrams. */
export const COMMAND_LABEL: Record<CommandName, string> = {
  NOP: 'NOP',
  ACTIVE: 'ACTIVE',
  READ: 'READ',
  WRITE: 'WRITE',
  PRECHARGE: 'PRECHARGE',
  AUTO_REFRESH: 'AUTO REFRESH',
  MODE_REGISTER_SET: 'MODE REGISTER SET',
};

export const COMMAND_SHORT: Record<CommandName, string> = {
  NOP: 'NOP',
  ACTIVE: 'ACT',
  READ: 'RD',
  WRITE: 'WR',
  PRECHARGE: 'PRE',
  AUTO_REFRESH: 'REF',
  MODE_REGISTER_SET: 'MRS',
};

/** Compact symbols used in the timing diagram. */
export const COMMAND_GLYPH: Record<CommandName, string> = {
  NOP: 'NOP',
  ACTIVE: 'ACT',
  READ: 'RD',
  WRITE: 'WR',
  PRECHARGE: 'PRE',
  AUTO_REFRESH: 'REF',
  MODE_REGISTER_SET: 'MRS',
};
