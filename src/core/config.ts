import type {
  BurstLength,
  DramConfig,
  ModeRegisterValue,
  ValidationIssue,
} from './types';

export const DEFAULT_MODE_REGISTER: ModeRegisterValue = Object.freeze({
  burstLength: 4,
  casLatency: 2,
});

export const DEFAULT_CONFIG: DramConfig = Object.freeze({
  rowBits: 4,
  colBits: 4,
  dataBits: 8,
  tRcd: 2,
  casLatency: 2,
  burstLength: 4,
  tRas: 6,
  tRp: 2,
  tRFC: 9,
  refreshIntervalCycles: 40,
  retentionLimitCycles: 800,
  clockPeriodNs: 7.5,
});

export const CONFIG_LIMITS = {
  gridBits: { min: 2, max: 5 },
  dataBits: { min: 4, max: 16 },
  tRcd: { min: 1, max: 10 },
  casLatency: { min: 1, max: 4 },
  burstLength: { min: 4, max: 8 },
  tRas: { min: 2, max: 20 },
  tRp: { min: 1, max: 4 },
  tRFC: { min: 2, max: 40 },
  refreshIntervalCycles: { min: 1, max: 1_000_000 },
  retentionLimitCycles: { min: 1, max: 10_000_000 },
  clockPeriodNs: { min: 0.001, max: 10_000 },
} as const;

export interface AccessTimings {
  /** Row cycle: ACTIVE to next ACTIVE minimum = max(tRAS + tRP, tRCD + CL + BL). */
  tRC: number;
  /** ACTIVE-to-PRECHARGE offset in cycles (PRECHARGE is issued at ACTIVE + offset). */
  prechargeOffset: number;
  /** NOP cycles between ACTIVE and the READ/WRITE command (tRCD - 1). */
  rowWait: number;
  /** NOP cycles between READ and the first read beat (CL - 1). */
  casWait: number;
  /** DATA-state cycles after a READ command (cycles before PRECHARGE). */
  dataRead: number;
  /** DATA-state cycles after the WRITE command cycle. */
  dataWrite: number;
  /** NOP cycles in PRE_WAIT after PRECHARGE (tRP - 1). */
  preWait: number;
  /** Data beats per burst. */
  burstLength: BurstLength;
  /** CAS latency in cycles (write latency is 0). */
  casLatency: number;
  /** Offsets from the ACTIVE cycle (0-based). */
  burstStartOffset: { read: number; write: number };
  /** Last-beat (ACK) offsets from the ACTIVE cycle (0-based). */
  ackOffset: { read: number; write: number };
  /** ACTIVE + tRC is the IDLE cycle after PRECHARGE/PRE_WAIT complete. */
  idleOffset: number;
}

export interface RefreshTimings {
  /** AUTO REFRESH command state length (1 cycle). */
  command: number;
  /** REF_WAIT cycles = tRFC - 1. */
  wait: number;
  /** AUTO REFRESH command to IDLE offset = tRFC. */
  idleOffset: number;
}

export interface DerivedConfig {
  rowCount: number;
  colCount: number;
  rowMask: number;
  colMask: number;
  addressBits: number;
  addressMask: number;
  wordMask: number;
  addressHexDigits: number;
  dataHexDigits: number;
  access: AccessTimings;
  refresh: RefreshTimings;
}

export function maskForBits(bits: number): number {
  if (bits >= 32) return 0xffffffff;
  return (1 << bits) - 1;
}

export function hexDigitsForBits(bits: number): number {
  return Math.max(1, Math.ceil(bits / 4));
}

/**
 * SDRAM command scheduler timings.
 *
 * Cycle convention (all offsets are 0-based from the ACTIVE command cycle):
 *   ACTIVE         offset 0
 *   ROW_WAIT       offsets 1 .. tRCD-1
 *   COL_CMD        offset tRCD       (READ or WRITE)
 *   write beats    offsets tRCD .. tRCD+BL-1   (write latency 0)
 *   read beats     offsets tRCD+CL .. tRCD+CL+BL-1
 *   PRECHARGE      offset tRC - tRP
 *   PRE_WAIT       offsets tRC-tRP+1 .. tRC-1
 *   IDLE           offset tRC
 *   next ACTIVE    offset tRC+1 (one IDLE arbitration cycle)
 *
 * tRC = max(tRAS + tRP, tRCD + CL + BL), so the burst and the precharge
 * timing are both respected. PRECHARGE can overlap the tail of a read burst
 * because the read pipeline keeps streaming beats from the same burst.
 */
export function deriveConfig(config: DramConfig): DerivedConfig {
  const rowCount = 1 << config.rowBits;
  const colCount = 1 << config.colBits;
  const addressBits = config.rowBits + config.colBits;
  const casLatency = Math.max(1, config.casLatency);
  const burstLength = config.burstLength;
  const tRC = Math.max(config.tRas + config.tRp, config.tRcd + casLatency + burstLength);
  const prechargeOffset = tRC - config.tRp;

  return {
    rowCount,
    colCount,
    rowMask: rowCount - 1,
    colMask: colCount - 1,
    addressBits,
    addressMask: maskForBits(addressBits),
    wordMask: maskForBits(config.dataBits),
    addressHexDigits: hexDigitsForBits(addressBits),
    dataHexDigits: hexDigitsForBits(config.dataBits),
    access: {
      tRC,
      prechargeOffset,
      rowWait: Math.max(0, config.tRcd - 1),
      casWait: Math.max(0, casLatency - 1),
      dataRead: Math.max(0, prechargeOffset - (config.tRcd + casLatency)),
      dataWrite: Math.max(0, prechargeOffset - (config.tRcd + 1)),
      preWait: Math.max(0, config.tRp - 1),
      burstLength,
      casLatency,
      burstStartOffset: {
        read: config.tRcd + casLatency,
        write: config.tRcd,
      },
      ackOffset: {
        read: config.tRcd + casLatency + burstLength - 1,
        write: config.tRcd + burstLength - 1,
      },
      idleOffset: tRC,
    },
    refresh: {
      command: 1,
      wait: Math.max(1, config.tRFC - 1),
      idleOffset: Math.max(2, config.tRFC),
    },
  };
}

/**
 * Mode register word driven on the address bus during MODE REGISTER SET.
 * Encoding used in this project: A[2:0] = burst-length code (010 = 4, 011 = 8),
 * A[6:4] = CAS latency. All other bits are zero.
 */
export function encodeModeRegister(mode: ModeRegisterValue): number {
  const burstCode = mode.burstLength === 8 ? 3 : 2;
  const casCode = Math.max(0, Math.min(7, mode.casLatency));
  return (casCode << 4) | burstCode;
}

export function modeRegisterMatches(a: ModeRegisterValue, b: ModeRegisterValue): boolean {
  return a.burstLength === b.burstLength && a.casLatency === b.casLatency;
}

export function validateConfig(config: DramConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (field: keyof DramConfig, message: string) => issues.push({ field, message });

  const checkInteger = (
    field: keyof DramConfig,
    label: string,
    min: number,
    max: number,
  ): boolean => {
    const value = config[field];
    if (!Number.isInteger(value)) {
      add(field, `${label} must be a whole number.`);
      return false;
    }
    if (value < min || value > max) {
      add(field, `${label} must be between ${min} and ${max}.`);
      return false;
    }
    return true;
  };

  checkInteger(
    'rowBits',
    'Row address width',
    CONFIG_LIMITS.gridBits.min,
    CONFIG_LIMITS.gridBits.max,
  );
  checkInteger(
    'colBits',
    'Column address width',
    CONFIG_LIMITS.gridBits.min,
    CONFIG_LIMITS.gridBits.max,
  );
  checkInteger('dataBits', 'Data width', CONFIG_LIMITS.dataBits.min, CONFIG_LIMITS.dataBits.max);

  const tRcdOk = checkInteger('tRcd', 'tRCD', CONFIG_LIMITS.tRcd.min, CONFIG_LIMITS.tRcd.max);
  checkInteger(
    'casLatency',
    'CAS latency',
    CONFIG_LIMITS.casLatency.min,
    CONFIG_LIMITS.casLatency.max,
  );
  checkInteger('tRas', 'tRAS', CONFIG_LIMITS.tRas.min, CONFIG_LIMITS.tRas.max);
  checkInteger('tRp', 'tRP', CONFIG_LIMITS.tRp.min, CONFIG_LIMITS.tRp.max);
  checkInteger('tRFC', 'tRFC', CONFIG_LIMITS.tRFC.min, CONFIG_LIMITS.tRFC.max);

  if (config.burstLength !== 4 && config.burstLength !== 8) {
    add('burstLength', 'Burst length must be 4 or 8 (the two mode-register values).');
  }

  if (tRcdOk) {
    const minimum = config.tRcd + 1;
    if (Number.isInteger(config.tRas) && config.tRas < minimum) {
      add('tRas', `tRAS must be at least tRCD + 1 = ${minimum} so PRECHARGE follows the column command.`);
    }
  }

  checkInteger(
    'refreshIntervalCycles',
    'Refresh interval',
    CONFIG_LIMITS.refreshIntervalCycles.min,
    CONFIG_LIMITS.refreshIntervalCycles.max,
  );
  checkInteger(
    'retentionLimitCycles',
    'Retention limit',
    CONFIG_LIMITS.retentionLimitCycles.min,
    CONFIG_LIMITS.retentionLimitCycles.max,
  );

  const clock = config.clockPeriodNs;
  if (
    !Number.isFinite(clock) ||
    clock < CONFIG_LIMITS.clockPeriodNs.min ||
    clock > CONFIG_LIMITS.clockPeriodNs.max
  ) {
    add(
      'clockPeriodNs',
      `Clock period must be between ${CONFIG_LIMITS.clockPeriodNs.min} and ${CONFIG_LIMITS.clockPeriodNs.max} ns.`,
    );
  }

  return issues;
}

export function assertValidConfig(config: DramConfig): void {
  const issues = validateConfig(config);
  if (issues.length > 0) {
    throw new Error(`Invalid SDRAM configuration: ${issues.map((issue) => issue.message).join(' ')}`);
  }
}
