import type { CommandName, CommandPins } from './commands';

export type Rv = 'read' | 'write';

export type FsmState =
  | 'IDLE'
  | 'MODE_SET'
  | 'ACTIVE'
  | 'ROW_WAIT'
  | 'COL_CMD'
  | 'CAS_WAIT'
  | 'DATA'
  | 'PRECHARGE'
  | 'PRE_WAIT'
  | 'AUTO_REFRESH'
  | 'REF_WAIT';

export type Operation = Rv | 'refresh' | null;

export type BurstLength = 4 | 8;

export interface ModeRegisterValue {
  burstLength: BurstLength;
  casLatency: number;
}

export interface DramConfig {
  /** Logical row address width; row count = 2^rowBits (display array is 16 x 16). */
  rowBits: number;
  /** Logical column address width; column count = 2^colBits. */
  colBits: number;
  /** Data bus width (8 bits = D(7:0) in the lecture). */
  dataBits: number;
  /** ACTIVE-to-READ/WRITE command delay, in clock cycles. */
  tRcd: number;
  /** READ-to-first-data-beat latency, in clock cycles. */
  casLatency: number;
  /** Burst length loaded through the mode register: 4 or 8. */
  burstLength: BurstLength;
  /** Minimum ACTIVE-to-PRECHARGE time, in clock cycles. */
  tRas: number;
  /** PRECHARGE duration, in clock cycles. */
  tRp: number;
  /** AUTO REFRESH cycle time (command through recovery), in clock cycles. */
  tRFC: number;
  /** Refresh request interval in cycles while refresh is enabled. */
  refreshIntervalCycles: number;
  /** A row is corrupted once it has gone untouched for more than this many cycles. */
  retentionLimitCycles: number;
  /** Clock period tCLK in nanoseconds, used for documentation and math. */
  clockPeriodNs: number;
}

export interface ValidationIssue {
  field: keyof DramConfig;
  message: string;
}

export interface CpuRequest {
  rw: Rv;
  addr: number;
  data: number;
}

export interface ActiveTransaction extends CpuRequest {
  row: number;
  /** Starting column of the burst. */
  col: number;
  /** Cycle at which the ACTIVE command is issued for this transaction. */
  activeCycle: number;
  /** Cycle of the first data beat (write: WRITE cycle; read: READ + CL). */
  burstStartCycle: number;
  /** Cycle at which PRECHARGE is issued. */
  prechargeCycle: number;
  /** Number of data beats in this burst (from the loaded mode register). */
  burstLength: BurstLength;
  /** CAS latency used for this burst (from the loaded mode register). */
  casLatency: number;
  /** Value of the first read beat; available once the first beat is captured. */
  readData: number | null;
  /** True when any beat of the read burst came from a corrupted cell. */
  dataCorrupted: boolean | null;
  /** Number of beats already transferred. */
  beatsDone: number;
}

export interface Cell {
  value: number;
  corrupted: boolean;
}

export interface FsmInfo {
  state: FsmState;
  operation: Operation;
  /** 1-based cycle within the current state (0 in IDLE). */
  elapsed: number;
  /** Total cycles configured/planned for the current state (0 in IDLE). */
  duration: number;
}

export interface AddressBusState {
  /** Multiplexed address value (logical bits, zero-extended towards A(11:0)). */
  value: number | null;
  source: 'row' | 'column' | 'refresh' | 'mode' | null;
  valid: boolean;
}

export interface DataBusState {
  owner: 'controller' | 'dram' | null;
  value: number | null;
  /** 1-based beat number within the burst, or null when the bus is High-Z. */
  beat: number | null;
}

export interface Signals {
  /** Sampled CPU request line. */
  req: boolean;
  /** Command decoded from the four pins for this rising clock edge. */
  command: CommandName;
  /** CS_n, RAS_n, CAS_n, WE_n levels for this rising clock edge. */
  commandPins: CommandPins;
  /** Address bus A(11:0): row, column counter, refresh row or mode word. */
  addressBus: AddressBusState;
  /** Column address counter output when a burst is active. */
  columnCounter: number | null;
  csN: 0 | 1;
  rasN: 0 | 1;
  casN: 0 | 1;
  weN: 0 | 1;
  dataBus: DataBusState;
  /** One-cycle pulse on the last data beat of a burst. */
  ack: boolean;
  ready: boolean;
  busy: boolean;
  active: boolean;
  refreshing: boolean;
  refreshPending: boolean;
  refreshEnabled: boolean;
}

export interface RefreshInfo {
  /** Cycles remaining until the next refresh request (0 while pending). */
  countdown: number;
  pending: boolean;
  rowCounter: number;
  /** Row currently being refreshed, non-null from AUTO REFRESH through REF_WAIT. */
  currentRow: number | null;
  lastRefreshedRow: number | null;
  refreshesCompleted: number;
}

export interface CpuState {
  pending: CpuRequest | null;
  /** REQ must return low before another rising assertion is recognised. */
  reqArmed: boolean;
}

export interface LastResult {
  rw: Rv;
  addr: number;
  row: number;
  /** Starting column of the burst. */
  col: number;
  /** First beat value for reads; written byte for writes. */
  data: number;
  corrupted: boolean;
  /** Cycle: last data beat for reads/writes, or corruption cycle for data loss. */
  cycle: number;
}

export type LogKind =
  | 'RESET'
  | 'REFRESH_DUE'
  | 'CPU_REQ'
  | 'ARB_REFRESH'
  | 'ARB_ACCESS'
  | 'MODE_SET'
  | 'ACCESS_START'
  | 'TIMING'
  | 'READ_CAPTURE'
  | 'WRITE_COMMIT'
  | 'CORRUPT_READ'
  | 'ACK'
  | 'PRECHARGE'
  | 'REFRESH_START'
  | 'REFRESH_ROW'
  | 'IDLE'
  | 'RETENTION_EXPIRED';

export interface LogEntry {
  id: number;
  cycle: number;
  kind: LogKind;
  message: string;
}

export interface TraceSample {
  cycle: number;
  fsm: FsmInfo;
  signals: Signals;
}

export interface SimInputs {
  req: boolean;
  rw: Rv;
  addr: number;
  data: number;
  refreshEnabled: boolean;
}

export interface SimState {
  config: DramConfig;
  cycle: number;
  fsm: FsmInfo;
  signals: Signals;
  /** Mode register contents currently loaded in the SDRAM. */
  modeRegister: ModeRegisterValue;
  transaction: ActiveTransaction | null;
  /** The CPU request held by the arbiter while the controller is busy. */
  cpu: CpuState;
  refresh: RefreshInfo;
  /** memory[row][col] */
  memory: Cell[][];
  /** Cycles since each row was last refreshed or accessed. */
  rowAges: number[];
  lastResult: LastResult | null;
  trace: TraceSample[];
  log: LogEntry[];
  nextLogId: number;
}

export interface SeedCell {
  row: number;
  col: number;
  value: number;
}

export interface InitialStateOptions {
  seeds?: SeedCell[];
  fill?: (row: number, col: number) => number;
  countdown?: number;
  rowCounter?: number;
  refreshEnabled?: boolean;
  /** Initial mode register contents; defaults to power-on BL4 / CL2. */
  modeRegister?: ModeRegisterValue;
}
