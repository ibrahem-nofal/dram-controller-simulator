import { formatHex, splitAddress } from './address';
import { encodeCommand, type CommandName, type CommandPins } from './commands';
import {
  assertValidConfig,
  DEFAULT_CONFIG,
  DEFAULT_MODE_REGISTER,
  deriveConfig,
  encodeModeRegister,
  modeRegisterMatches,
  type DerivedConfig,
} from './config';
import { corruptRow, readCell, writeCell } from './memory';
import type {
  ActiveTransaction,
  AddressBusState,
  BurstLength,
  CpuRequest,
  CpuState,
  DataBusState,
  DramConfig,
  FsmInfo,
  FsmState,
  InitialStateOptions,
  LastResult,
  LogEntry,
  LogKind,
  ModeRegisterValue,
  Operation,
  RefreshInfo,
  Rv,
  Signals,
  SimInputs,
  SimState,
  TraceSample,
} from './types';

export const TRACE_LIMIT = 96;
export const LOG_LIMIT = 240;

const IDLE_FSM: FsmInfo = Object.freeze({
  state: 'IDLE',
  operation: null,
  elapsed: 0,
  duration: 0,
});

function normalizeAddress(value: number, mask: number): number {
  const n = Number.isFinite(value) ? Math.trunc(value) : 0;
  return n & mask;
}

function normalizeData(value: number, mask: number): number {
  const n = Number.isFinite(value) ? Math.trunc(value) : 0;
  return n & mask;
}

function commandForState(fsm: FsmInfo, transaction: ActiveTransaction | null): CommandName {
  switch (fsm.state) {
    case 'IDLE':
    case 'ROW_WAIT':
    case 'CAS_WAIT':
    case 'DATA':
    case 'PRE_WAIT':
    case 'REF_WAIT':
      return 'NOP';
    case 'MODE_SET':
      return 'MODE_REGISTER_SET';
    case 'ACTIVE':
      return 'ACTIVE';
    case 'COL_CMD':
      return transaction?.rw === 'write' ? 'WRITE' : 'READ';
    case 'PRECHARGE':
      return 'PRECHARGE';
    case 'AUTO_REFRESH':
      return 'AUTO_REFRESH';
  }
}

interface SignalArgs {
  config: DramConfig;
  derived: DerivedConfig;
  newCycle: number;
  fsm: FsmInfo;
  transaction: ActiveTransaction | null;
  refresh: RefreshInfo;
  modeRegister: ModeRegisterValue;
  memory: SimState['memory'];
  req: boolean;
  refreshEnabled: boolean;
  cpuPending: boolean;
  ack: boolean;
}

function buildSignals(args: SignalArgs): Signals {
  const {
    derived,
    newCycle,
    fsm,
    transaction,
    refresh,
    modeRegister,
    memory,
    req,
    refreshEnabled,
    cpuPending,
    ack,
  } = args;

  const command = commandForState(fsm, transaction);
  const pins: CommandPins = encodeCommand(command);

  const tx = transaction;
  const burstEnd = tx ? tx.burstStartCycle + tx.burstLength - 1 : -1;
  const beatActive = Boolean(tx && newCycle >= tx.burstStartCycle && newCycle <= burstEnd);
  const beatNumber = beatActive && tx ? newCycle - tx.burstStartCycle + 1 : null;
  const beatCol =
    beatActive && tx && beatNumber !== null
      ? (tx.col + beatNumber - 1) % derived.colCount
      : null;

  // ---------------- Address bus A(11:0) ----------------
  let addressBus: AddressBusState = { value: null, source: null, valid: false };
  switch (fsm.state) {
    case 'MODE_SET':
      addressBus = {
        value: encodeModeRegister(modeRegister),
        source: 'mode',
        valid: true,
      };
      break;
    case 'ACTIVE':
      if (tx) addressBus = { value: tx.row, source: 'row', valid: true };
      break;
    case 'COL_CMD':
      if (tx) addressBus = { value: tx.col, source: 'column', valid: true };
      break;
    case 'AUTO_REFRESH':
      addressBus = {
        value: refresh.currentRow ?? refresh.rowCounter,
        source: 'refresh',
        valid: true,
      };
      break;
    case 'PRECHARGE':
      // PRECHARGE is a command-only cycle; the multiplexed address bus is idle.
      break;
    case 'CAS_WAIT':
      if (tx) addressBus = { value: tx.col, source: 'column', valid: true };
      break;
    case 'DATA':
    case 'PRE_WAIT':
      if (beatActive && beatCol !== null) {
        addressBus = { value: beatCol, source: 'column', valid: true };
      }
      break;
    default:
      break;
  }

  const columnCounter =
    tx && beatCol !== null
      ? beatCol
      : tx && (fsm.state === 'COL_CMD' || fsm.state === 'CAS_WAIT')
        ? tx.col
        : null;

  // ---------------- Data bus D(7:0) ----------------
  let dataBus: DataBusState = { owner: null, value: null, beat: null };
  if (beatActive && tx && beatNumber !== null && beatCol !== null) {
    if (tx.rw === 'write') {
      dataBus = { owner: 'controller', value: tx.data, beat: beatNumber };
    } else {
      const cell = memory[tx.row]?.[beatCol];
      dataBus = { owner: 'dram', value: cell ? cell.value : 0, beat: beatNumber };
    }
  }

  const active =
    (fsm.operation === 'read' || fsm.operation === 'write') && fsm.state !== 'IDLE';
  const refreshing = fsm.operation === 'refresh' && fsm.state !== 'IDLE';
  const busy = active || refreshing || refresh.pending || cpuPending || fsm.state !== 'IDLE';

  return {
    req,
    command,
    commandPins: pins,
    addressBus,
    columnCounter,
    csN: pins.csN,
    rasN: pins.rasN,
    casN: pins.casN,
    weN: pins.weN,
    dataBus,
    ack,
    ready: !busy,
    busy,
    active,
    refreshing,
    refreshPending: refresh.pending,
    refreshEnabled,
  };
}

export function createInitialState(
  config: DramConfig = DEFAULT_CONFIG,
  options: InitialStateOptions = {},
): SimState {
  assertValidConfig(config);
  const derived = deriveConfig(config);

  const memory = Array.from({ length: derived.rowCount }, (_, row) =>
    Array.from({ length: derived.colCount }, (_, col) => {
      const raw = options.fill ? options.fill(row, col) : 0;
      return {
        value: normalizeData(raw, derived.wordMask),
        corrupted: false,
      };
    }),
  );

  for (const seed of options.seeds ?? []) {
    if (
      Number.isInteger(seed.row) &&
      Number.isInteger(seed.col) &&
      seed.row >= 0 &&
      seed.row < derived.rowCount &&
      seed.col >= 0 &&
      seed.col < derived.colCount
    ) {
      memory[seed.row]![seed.col] = {
        value: normalizeData(seed.value, derived.wordMask),
        corrupted: false,
      };
    }
  }

  const countdown =
    options.countdown !== undefined
      ? Math.max(0, Math.floor(options.countdown))
      : config.refreshIntervalCycles;
  const rowCounter =
    (((options.rowCounter ?? 0) % derived.rowCount) + derived.rowCount) % derived.rowCount;
  const refresh: RefreshInfo = {
    countdown,
    pending: false,
    rowCounter,
    currentRow: null,
    lastRefreshedRow: null,
    refreshesCompleted: 0,
  };
  const refreshEnabled = options.refreshEnabled ?? true;
  const modeRegister: ModeRegisterValue = {
    burstLength: options.modeRegister?.burstLength ?? DEFAULT_MODE_REGISTER.burstLength,
    casLatency: options.modeRegister?.casLatency ?? DEFAULT_MODE_REGISTER.casLatency,
  };
  const fsm: FsmInfo = { ...IDLE_FSM };
  const signals = buildSignals({
    config,
    derived,
    newCycle: 0,
    fsm,
    transaction: null,
    refresh,
    modeRegister,
    memory,
    req: false,
    refreshEnabled,
    cpuPending: false,
    ack: false,
  });
  const trace: TraceSample[] = [{ cycle: 0, fsm: { ...fsm }, signals }];
  const resetLog: LogEntry = {
    id: 1,
    cycle: 0,
    kind: 'RESET',
    message: refreshEnabled
      ? `SDRAM controller reset. READY=1. Clock ${config.clockPeriodNs} ns, BL${modeRegister.burstLength}, CL${modeRegister.casLatency}. First refresh request in ${countdown} cycles.`
      : 'SDRAM controller reset. Refresh is disabled — untouched rows will expire after the retention limit.',
  };

  return {
    config: { ...config },
    cycle: 0,
    fsm,
    signals,
    modeRegister,
    transaction: null,
    cpu: { pending: null, reqArmed: true },
    refresh,
    memory,
    rowAges: Array.from({ length: derived.rowCount }, () => 0),
    lastResult: null,
    trace,
    log: [resetLog],
    nextLogId: 2,
  };
}

function makeTransaction(
  request: CpuRequest,
  activeCycle: number,
  burstLength: BurstLength,
  casLatency: number,
  config: DramConfig,
): ActiveTransaction {
  const parts = splitAddress(request.addr, config);
  const access = deriveConfig({ ...config, burstLength, casLatency }).access;
  return {
    rw: request.rw,
    addr: parts.masked,
    data: request.data,
    row: parts.row,
    col: parts.col,
    activeCycle,
    burstStartCycle:
      activeCycle + (request.rw === 'read' ? access.burstStartOffset.read : access.burstStartOffset.write),
    prechargeCycle: activeCycle + access.prechargeOffset,
    burstLength,
    casLatency,
    readData: null,
    dataCorrupted: null,
    beatsDone: 0,
  };
}

/**
 * Advances the SDRAM controller by exactly one rising clock edge.
 * Pure and deterministic: the input state is never modified.
 */
export function step(state: SimState, inputs: SimInputs): SimState {
  const config = state.config;
  const derived = deriveConfig(config);
  const newCycle = state.cycle + 1;

  // Work on a private copy; the caller's state stays untouched.
  const memory = state.memory.map((row) => row.map((cell) => ({ ...cell })));
  const refresh: RefreshInfo = { ...state.refresh };
  const cpu: CpuState = { ...state.cpu };
  const rowAges = [...state.rowAges];
  let fsm: FsmInfo = { ...state.fsm };
  let modeRegister: ModeRegisterValue = { ...state.modeRegister };
  let transaction: ActiveTransaction | null = state.transaction
    ? { ...state.transaction }
    : null;
  let lastResult: LastResult | null = state.lastResult;

  const newLogs: LogEntry[] = [];
  let logSequence = state.nextLogId;
  const pushLog = (kind: LogKind, message: string) => {
    newLogs.push({ id: logSequence, cycle: newCycle, kind, message });
    logSequence += 1;
  };

  const enter = (nextState: FsmState, operation: Operation, duration: number) => {
    fsm = { state: nextState, operation, elapsed: 1, duration: Math.max(1, duration) };
  };
  const stay = () => {
    fsm = { ...fsm, elapsed: fsm.elapsed + 1 };
  };
  const touchedRows = new Set<number>();

  // ---------------------------------------------------------------------
  // 1. Refresh timer and pending request
  // ---------------------------------------------------------------------
  const refreshEnabled = inputs.refreshEnabled;
  if (!refreshEnabled) {
    const wasEnabled = state.signals.refreshEnabled;
    const hadPending = refresh.pending;
    refresh.pending = false;
    if (wasEnabled) {
      pushLog(
        'IDLE',
        hadPending
          ? 'Refresh disabled: timer paused and the pending refresh request was cancelled.'
          : 'Refresh disabled: timer paused. Untouched rows will expire after the retention limit.',
      );
    }
  } else if (!refresh.pending) {
    if (refresh.countdown > 0) refresh.countdown -= 1;
    if (refresh.countdown <= 0) {
      refresh.countdown = 0;
      refresh.pending = true;
      pushLog(
        'REFRESH_DUE',
        `Refresh timer expired: row ${refresh.rowCounter} queued${
          fsm.state === 'IDLE' ? '' : ` while controller is busy in ${fsm.state}`
        }.`,
      );
    }
  }

  // ---------------------------------------------------------------------
  // 2. CPU request latch (REQ is level-sensitive and re-arms after going low)
  // ---------------------------------------------------------------------
  if (!inputs.req) cpu.reqArmed = true;
  if (inputs.req && cpu.reqArmed) {
    cpu.reqArmed = false;
    if (!cpu.pending) {
      const rw: Rv = inputs.rw === 'write' ? 'write' : 'read';
      const addr = normalizeAddress(inputs.addr, derived.addressMask);
      const data = normalizeData(inputs.data, derived.wordMask);
      const request: CpuRequest = { rw, addr, data };
      cpu.pending = request;
      const parts = splitAddress(addr, config);
      pushLog(
        'CPU_REQ',
        `CPU ${rw.toUpperCase()} latched: addr 0x${formatHex(addr, derived.addressHexDigits)} → row ${
          parts.row
        }, col ${parts.col}${rw === 'write' ? `, data 0x${formatHex(data, derived.dataHexDigits)}` : ''}.`,
      );
    }
  }

  // ---------------------------------------------------------------------
  // 3. Timing / command FSM
  // ---------------------------------------------------------------------
  const enterDataOrPrecharge = (operation: Rv) => {
    if (!transaction) {
      fsm = { ...IDLE_FSM };
      return;
    }
    const dataCycles =
      operation === 'read' ? derived.access.dataRead : derived.access.dataWrite;
    if (dataCycles > 0) {
      enter('DATA', operation, dataCycles);
    } else {
      enter('PRECHARGE', operation, 1);
      pushLog(
        'PRECHARGE',
        `PRECHARGE command at cycle ${newCycle}: close row ${transaction.row} for tRP = ${config.tRp} cycles.`,
      );
    }
  };

  switch (fsm.state) {
    case 'IDLE': {
      if (refresh.pending) {
        refresh.pending = false;
        refresh.countdown = config.refreshIntervalCycles;
        const row = refresh.rowCounter;
        refresh.currentRow = row;
        transaction = null;
        touchedRows.add(row);
        enter('AUTO_REFRESH', 'refresh', derived.refresh.command);
        pushLog(
          'ARB_REFRESH',
          `Arbiter: AUTO REFRESH row ${row} wins${
            cpu.pending ? ' over the waiting CPU request' : ''
          } in IDLE.`,
        );
        pushLog(
          'REFRESH_START',
          `AUTO REFRESH row ${row}: RAS_n=CAS_n=0, WE_n=1. Refresh timer reloaded to ${config.refreshIntervalCycles} cycles; tRFC = ${config.tRFC} cycles.`,
        );
      } else if (cpu.pending) {
        const request = cpu.pending;
        cpu.pending = null;
        const mrsNeeded = !modeRegisterMatches(modeRegister, {
          burstLength: config.burstLength,
          casLatency: config.casLatency,
        });
        const activeCycle = newCycle + (mrsNeeded ? 1 : 0);
        const effectiveMode: ModeRegisterValue = mrsNeeded
          ? { burstLength: config.burstLength, casLatency: config.casLatency }
          : modeRegister;
        transaction = makeTransaction(
          request,
          activeCycle,
          effectiveMode.burstLength,
          effectiveMode.casLatency,
          config,
        );
        touchedRows.add(transaction.row);
        pushLog(
          'ARB_ACCESS',
          `Arbiter: CPU ${request.rw.toUpperCase()} granted for row ${transaction.row}, col ${transaction.col} (BL${transaction.burstLength}, CL${transaction.casLatency}).`,
        );
        if (mrsNeeded) {
          modeRegister = {
            burstLength: config.burstLength,
            casLatency: config.casLatency,
          };
          enter('MODE_SET', request.rw, 1);
          pushLog(
            'MODE_SET',
            `MODE REGISTER SET at cycle ${newCycle}: A = 0x${formatHex(
              encodeModeRegister(modeRegister),
              3,
            )} (burst length ${modeRegister.burstLength}, CAS latency ${modeRegister.casLatency}).`,
          );
        } else {
          enter('ACTIVE', request.rw, 1);
          pushLog(
            'ACCESS_START',
            `ACTIVE at cycle ${newCycle}: row ${transaction.row} on A; RAS_n falls. tRCD = ${config.tRcd} cycles until the column command.`,
          );
        }
      } else {
        fsm = { ...IDLE_FSM };
      }
      break;
    }

    case 'MODE_SET': {
      const operation = fsm.operation;
      if (operation === 'read' || operation === 'write') {
        enter('ACTIVE', operation, 1);
        pushLog(
          'ACCESS_START',
          `ACTIVE at cycle ${newCycle}: row ${transaction?.row ?? 0} on A; RAS_n falls. tRCD = ${config.tRcd} cycles until the column command.`,
        );
      }
      break;
    }

    case 'ACTIVE': {
      const operation = fsm.operation;
      if (operation === 'read' || operation === 'write') {
        if (derived.access.rowWait > 0) {
          enter('ROW_WAIT', operation, derived.access.rowWait);
        } else {
          enter('COL_CMD', operation, 1);
          pushLog(
            'TIMING',
            `${operation === 'write' ? 'WRITE' : 'READ'} command at cycle ${newCycle}: column ${
              transaction?.col ?? 0
            } on A, CAS_n falls.`,
          );
        }
      }
      break;
    }

    case 'ROW_WAIT': {
      if (fsm.elapsed < fsm.duration) {
        stay();
      } else {
        const operation = fsm.operation;
        if (operation === 'read' || operation === 'write') {
          enter('COL_CMD', operation, 1);
          pushLog(
            'TIMING',
            `${operation === 'write' ? 'WRITE' : 'READ'} command at cycle ${newCycle}: column ${
              transaction?.col ?? 0
            } on A, CAS_n falls.`,
          );
        }
      }
      break;
    }

    case 'COL_CMD': {
      const operation = fsm.operation;
      if (operation === 'read') {
        if (derived.access.casWait > 0) {
          enter('CAS_WAIT', 'read', derived.access.casWait);
        } else {
          enterDataOrPrecharge('read');
        }
      } else if (operation === 'write') {
        enterDataOrPrecharge('write');
      }
      break;
    }

    case 'CAS_WAIT': {
      if (fsm.elapsed < fsm.duration) stay();
      else enterDataOrPrecharge('read');
      break;
    }

    case 'DATA': {
      if (fsm.elapsed < fsm.duration) {
        stay();
      } else {
        const operation = fsm.operation;
        if (operation === 'read' || operation === 'write') {
          enter('PRECHARGE', operation, 1);
          pushLog(
            'PRECHARGE',
            `PRECHARGE command at cycle ${newCycle}: close row ${transaction?.row ?? 0} for tRP = ${config.tRp} cycles${
              transaction &&
              newCycle <= transaction.burstStartCycle + transaction.burstLength - 1
                ? ' while the read pipeline still streams data'
                : ''
            }.`,
          );
        }
      }
      break;
    }

    case 'PRECHARGE': {
      const operation = fsm.operation;
      if (operation === 'refresh') {
        if (derived.refresh.wait > 0) {
          enter('REF_WAIT', 'refresh', derived.refresh.wait);
        } else {
          finishRefresh();
        }
      } else if (operation === 'read' || operation === 'write') {
        if (derived.access.preWait > 0) {
          enter('PRE_WAIT', operation, derived.access.preWait);
        } else {
          transaction = null;
          fsm = { ...IDLE_FSM };
          pushLog('IDLE', 'PRECHARGE complete. Controller returns to IDLE.');
        }
      }
      break;
    }

    case 'PRE_WAIT': {
      if (fsm.elapsed < fsm.duration) {
        stay();
      } else {
        transaction = null;
        fsm = { ...IDLE_FSM };
        pushLog('IDLE', 'PRECHARGE complete. Controller returns to IDLE.');
      }
      break;
    }

    case 'AUTO_REFRESH': {
      // AUTO REFRESH is sampled at this rising edge; the SDRAM now waits tRFC.
      if (derived.refresh.wait > 0) {
        enter('REF_WAIT', 'refresh', derived.refresh.wait);
      } else {
        finishRefresh();
      }
      break;
    }

    case 'REF_WAIT': {
      if (fsm.elapsed < fsm.duration) {
        stay();
      } else {
        finishRefresh();
      }
      break;
    }
  }

  function finishRefresh() {
    const row = refresh.currentRow ?? refresh.rowCounter;
    refresh.lastRefreshedRow = row;
    refresh.rowCounter = (refresh.rowCounter + 1) % derived.rowCount;
    refresh.refreshesCompleted += 1;
    refresh.currentRow = null;
    fsm = { ...IDLE_FSM };
    pushLog(
      'REFRESH_ROW',
      `Refresh row ${row} complete. Refresh counter → ${refresh.rowCounter}.`,
    );
    pushLog('IDLE', 'AUTO REFRESH recovery complete. Controller returns to IDLE.');
  }

  // ---------------------------------------------------------------------
  // 4. Burst pipeline (data beats + ACK)
  // ---------------------------------------------------------------------
  let ack = false;
  if (transaction) {
    const tx = transaction;
    const burstEnd = tx.burstStartCycle + tx.burstLength - 1;
    if (newCycle >= tx.burstStartCycle && newCycle <= burstEnd) {
      const beat = newCycle - tx.burstStartCycle + 1;
      const col = (tx.col + beat - 1) % derived.colCount;
      const hexData = (value: number) => formatHex(value, derived.dataHexDigits);

      if (tx.rw === 'write') {
        writeCell(memory, tx.row, col, tx.data);
        tx.beatsDone = beat;
        pushLog(
          'WRITE_COMMIT',
          `Write beat ${beat}/${tx.burstLength}: cell (row ${tx.row}, col ${col}) ← 0x${hexData(tx.data)}.`,
        );
      } else {
        const cell = readCell(memory, tx.row, col);
        tx.beatsDone = beat;
        if (beat === 1) {
          tx.readData = cell.value;
          tx.dataCorrupted = cell.corrupted;
        } else if (cell.corrupted) {
          tx.dataCorrupted = true;
        }
        if (cell.corrupted) {
          pushLog(
            'CORRUPT_READ',
            `Read beat ${beat}/${tx.burstLength}: 0x${hexData(cell.value)} from (row ${tx.row}, col ${col}) — cell is CORRUPTED, data is not trustworthy.`,
          );
        } else {
          pushLog(
            'READ_CAPTURE',
            `Read beat ${beat}/${tx.burstLength}: 0x${hexData(cell.value)} from (row ${tx.row}, col ${col}).`,
          );
        }
      }

      if (beat === tx.burstLength) {
        ack = true;
        lastResult =
          tx.rw === 'write'
            ? {
                rw: 'write',
                addr: tx.addr,
                row: tx.row,
                col: tx.col,
                data: tx.data,
                corrupted: false,
                cycle: newCycle,
              }
            : {
                rw: 'read',
                addr: tx.addr,
                row: tx.row,
                col: tx.col,
                data: tx.readData ?? 0,
                corrupted: tx.dataCorrupted ?? false,
                cycle: newCycle,
              };
        if (tx.rw === 'write') {
          pushLog(
            'ACK',
            `ACK pulse at cycle ${newCycle}: burst write of 0x${hexData(tx.data)} to row ${tx.row}, cols ${tx.col}–${
              (tx.col + tx.burstLength - 1) % derived.colCount
            } complete (${tx.burstLength} beats).`,
          );
        } else {
          pushLog(
            'ACK',
            `ACK pulse at cycle ${newCycle}: burst read complete (${tx.burstLength} beats); first beat 0x${hexData(
              tx.readData ?? 0,
            )} from row ${tx.row}, col ${tx.col}${
              tx.dataCorrupted ? ' (CORRUPTED)' : ''
            }.`,
          );
        }
      }
    }
  }

  // ---------------------------------------------------------------------
  // 5. Retention aging and corruption
  // ---------------------------------------------------------------------
  const protectedAccessRow =
    transaction &&
    (fsm.operation === 'read' || fsm.operation === 'write') &&
    fsm.state !== 'IDLE'
      ? transaction.row
      : null;
  const protectedRefreshRow =
    fsm.operation === 'refresh' && refresh.currentRow !== null ? refresh.currentRow : null;

  for (let row = 0; row < derived.rowCount; row += 1) {
    const isActive =
      touchedRows.has(row) || row === protectedAccessRow || row === protectedRefreshRow;
    if (isActive) {
      rowAges[row] = 0;
      continue;
    }
    const nextAge = (rowAges[row] ?? 0) + 1;
    rowAges[row] = nextAge;
    if (nextAge === config.retentionLimitCycles + 1) {
      const changed = corruptRow(memory, row);
      pushLog(
        'RETENTION_EXPIRED',
        `Row ${row} untouched for ${nextAge} cycles (> ${config.retentionLimitCycles}). ${
          changed > 0 ? `${changed} cells marked CORRUPTED.` : 'Data remains CORRUPTED.'
        }`,
      );
    }
  }

  // ---------------------------------------------------------------------
  // 6. Outputs, trace and log
  // ---------------------------------------------------------------------
  const signals = buildSignals({
    config,
    derived,
    newCycle,
    fsm,
    transaction,
    refresh,
    modeRegister,
    memory,
    req: inputs.req,
    refreshEnabled,
    cpuPending: cpu.pending !== null,
    ack,
  });

  const sample: TraceSample = {
    cycle: newCycle,
    fsm: { ...fsm },
    signals,
  };
  const trace = [...state.trace, sample].slice(-TRACE_LIMIT);
  const mergedLog = [...state.log, ...newLogs];
  const log = mergedLog.length > LOG_LIMIT ? mergedLog.slice(-LOG_LIMIT) : mergedLog;

  return {
    config,
    cycle: newCycle,
    fsm,
    signals,
    modeRegister,
    transaction,
    cpu,
    refresh,
    memory,
    rowAges,
    lastResult,
    trace,
    log,
    nextLogId: logSequence,
  };
}
