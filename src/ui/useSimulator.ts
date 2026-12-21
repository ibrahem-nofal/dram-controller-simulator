import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createInitialState,
  DEFAULT_CONFIG,
  deriveConfig,
  formatHex,
  hexDigitsForBits,
  step,
  validateConfig,
  type CpuRequest,
  type DramConfig,
  type PresetId,
  type Rv,
  type SimInputs,
  type SimState,
  type ValidationIssue,
} from '../core';
import {
  formatAddressForMode,
  formatDataValue,
  parseAddressInput,
  parseDataInput,
  sliderToSpeed,
  type AddressMode,
} from './format';

const INITIAL_SPEED = 4;
const MAX_SPEED = 1200;
const MAX_STEPS_PER_FRAME = 150;

interface Scenario {
  id: PresetId;
  triggerOnRefresh: boolean;
  request: CpuRequest | null;
  submitted: boolean;
  stopOn: 'ack' | 'corruption';
}

export interface SimulatorController {
  state: SimState;
  running: boolean;
  speed: number;
  refreshEnabled: boolean;
  addressMode: AddressMode;
  addressText: string;
  dataText: string;
  parsedAddress: number | null;
  parsedData: number | null;
  addressError: string | null;
  dataError: string | null;
  awaiting: CpuRequest | null;
  submitError: string | null;
  activePreset: PresetId | null;

  start: () => void;
  pause: () => void;
  stepOnce: () => void;
  resetSimulation: () => void;
  submitRead: () => void;
  submitWrite: () => void;
  applyConfig: (next: DramConfig) => ValidationIssue[];
  runPreset: (id: PresetId) => void;
  toggleRefresh: (enabled: boolean) => void;
  setSpeed: (cps: number) => void;
  setSpeedFromSlider: (value: number) => void;
  changeAddressMode: (mode: AddressMode) => void;
  updateAddressText: (text: string) => void;
  updateDataText: (text: string) => void;
}

function demoPattern(row: number, col: number): number {
  return ((row * 16 + col) * 7 + 0x21) & 0xff;
}

export function useSimulator(): SimulatorController {
  const [state, setState] = useState<SimState>(() => createInitialState());
  const [running, setRunning] = useState(false);
  const [speed, setSpeedState] = useState(INITIAL_SPEED);
  const [refreshEnabled, setRefreshEnabled] = useState(true);
  const [addressMode, setAddressMode] = useState<AddressMode>('hex');
  const [addressText, setAddressTextState] = useState(() =>
    formatAddressForMode(0x3a, 8, 'hex'),
  );
  const [dataText, setDataTextState] = useState(() => formatHex(0xa5, 2));
  const [awaiting, setAwaiting] = useState<CpuRequest | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<PresetId | null>(null);

  const stateRef = useRef(state);
  const runningRef = useRef(false);
  const speedRef = useRef(INITIAL_SPEED);
  const refreshEnabledRef = useRef(true);
  /** Request currently asserted on REQ and waiting for ACK. */
  const outstandingRef = useRef<CpuRequest | null>(null);
  /** New request waiting for the mandatory REQ-low cycle after an ACK. */
  const queuedRef = useRef<CpuRequest | null>(null);
  const rearmPendingRef = useRef(false);
  const scenarioRef = useRef<Scenario | null>(null);

  const commit = useCallback(() => {
    setState(stateRef.current);
    setAwaiting(outstandingRef.current ?? queuedRef.current);
  }, []);

  const stopClock = useCallback(() => {
    runningRef.current = false;
    setRunning(false);
  }, []);

  /** One clock cycle. Returns true when a scenario stop condition was reached. */
  const performStepCore = useCallback((): boolean => {
    const previous = stateRef.current;

    // While rearmPending is set this edge must present REQ low. Queued requests
    // are placed on the line on the following edge.
    if (!rearmPendingRef.current && !outstandingRef.current && queuedRef.current) {
      outstandingRef.current = queuedRef.current;
      queuedRef.current = null;
    }

    const request = outstandingRef.current;
    const inputs: SimInputs = request
      ? {
          req: true,
          rw: request.rw,
          addr: request.addr,
          data: request.data,
          refreshEnabled: refreshEnabledRef.current,
        }
      : {
          req: false,
          rw: 'read',
          addr: 0,
          data: 0,
          refreshEnabled: refreshEnabledRef.current,
        };

    const next = step(previous, inputs);

    if (rearmPendingRef.current) rearmPendingRef.current = false;

    // Rising edge of ACK: the CPU has its result and releases REQ.
    if (next.signals.ack && !previous.signals.ack && outstandingRef.current) {
      outstandingRef.current = null;
      rearmPendingRef.current = true;
    }

    stateRef.current = next;

    const scenario = scenarioRef.current;
    if (!scenario) return false;

    // Scenario hook: inject a CPU request while a refresh is in progress.
    if (
      scenario.triggerOnRefresh &&
      !scenario.submitted &&
      scenario.request &&
      next.fsm.operation === 'refresh' &&
      next.fsm.state === 'AUTO_REFRESH'
    ) {
      scenario.submitted = true;
      if (!outstandingRef.current && !queuedRef.current) {
        outstandingRef.current = scenario.request;
      }
    }

    let stop = false;
    if (scenario.stopOn === 'ack' && next.signals.ack && !previous.signals.ack) {
      stop = true;
    }
    if (
      scenario.stopOn === 'corruption' &&
      next.memory.some((row) => row.some((cell) => cell.corrupted))
    ) {
      stop = true;
    }

    if (stop) {
      scenarioRef.current = null;
      runningRef.current = false;
      setRunning(false);
    }
    return stop;
  }, []);

  // Animation / run loop: steps at `speed` cycles per second, batching per frame.
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    let accumulator = 0;

    const tick = (now: number) => {
      if (!runningRef.current) return;
      const dt = Math.min(Math.max(now - last, 0), 100);
      last = now;
      accumulator += (dt / 1000) * speedRef.current;

      const due = Math.floor(accumulator);
      accumulator -= due;
      const steps = Math.min(due, MAX_STEPS_PER_FRAME);
      if (due > MAX_STEPS_PER_FRAME) accumulator = 0;

      if (steps > 0) {
        let stopped = false;
        for (let i = 0; i < steps && !stopped; i += 1) {
          stopped = performStepCore();
        }
        commit();
        if (stopped || !runningRef.current) return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, performStepCore, commit]);

  const derived = useMemo(() => deriveConfig(state.config), [state.config]);
  const parsedAddressResult = useMemo(
    () => parseAddressInput(addressText, addressMode, derived.addressBits),
    [addressText, addressMode, derived.addressBits],
  );
  const parsedDataResult = useMemo(
    () => parseDataInput(dataText, state.config.dataBits),
    [dataText, state.config.dataBits],
  );

  const updateAddressText = useCallback((text: string) => {
    setAddressTextState(text);
    setSubmitError(null);
  }, []);

  const updateDataText = useCallback((text: string) => {
    setDataTextState(text);
    setSubmitError(null);
  }, []);

  const changeAddressMode = useCallback(
    (mode: AddressMode) => {
      if (mode === addressMode) return;
      const bits = deriveConfig(stateRef.current.config).addressBits;
      const value = parseAddressInput(addressText, addressMode, bits).value ?? 0;
      setAddressMode(mode);
      setAddressTextState(formatAddressForMode(value, bits, mode));
      setSubmitError(null);
    },
    [addressMode, addressText],
  );

  const setSpeed = useCallback((cps: number) => {
    const clamped = Math.max(1, Math.min(MAX_SPEED, cps));
    speedRef.current = clamped;
    setSpeedState(clamped);
  }, []);

  const setSpeedFromSlider = useCallback(
    (value: number) => {
      setSpeed(sliderToSpeed(value));
    },
    [setSpeed],
  );

  const start = useCallback(() => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
  }, []);

  const pause = useCallback(() => {
    stopClock();
  }, [stopClock]);

  const stepOnce = useCallback(() => {
    stopClock();
    performStepCore();
    commit();
  }, [commit, performStepCore, stopClock]);

  const submit = useCallback(
    (rw: Rv) => {
      const config = stateRef.current.config;
      const d = deriveConfig(config);
      const addressResult = parseAddressInput(addressText, addressMode, d.addressBits);
      const dataResult = parseDataInput(dataText, config.dataBits);

      if (addressResult.error || addressResult.value === null) {
        setSubmitError(addressResult.error ?? 'Enter a valid address.');
        return;
      }
      if (rw === 'write' && (dataResult.error || dataResult.value === null)) {
        setSubmitError(dataResult.error ?? 'Enter valid write data.');
        return;
      }
      if (outstandingRef.current || queuedRef.current) {
        setSubmitError('A previous CPU request is still waiting for ACK.');
        return;
      }

      // Any manual request takes over from a guided scenario.
      scenarioRef.current = null;
      setActivePreset(null);
      setSubmitError(null);

      const request: CpuRequest = {
        rw,
        addr: addressResult.value,
        data: rw === 'write' ? (dataResult.value ?? 0) : 0,
      };

      if (rearmPendingRef.current) {
        queuedRef.current = request;
      } else {
        outstandingRef.current = request;
      }
      setAwaiting(outstandingRef.current ?? queuedRef.current);
    },
    [addressMode, addressText, dataText],
  );

  const submitRead = useCallback(() => submit('read'), [submit]);
  const submitWrite = useCallback(() => submit('write'), [submit]);

  const resetSimulation = useCallback(() => {
    stopClock();
    scenarioRef.current = null;
    const next = createInitialState(stateRef.current.config, {
      refreshEnabled: refreshEnabledRef.current,
    });
    stateRef.current = next;
    outstandingRef.current = null;
    queuedRef.current = null;
    rearmPendingRef.current = false;
    setState(next);
    setAwaiting(null);
    setSubmitError(null);
    setActivePreset(null);
  }, [stopClock]);

  const applyConfig = useCallback(
    (nextConfig: DramConfig): ValidationIssue[] => {
      const issues = validateConfig(nextConfig);
      if (issues.length > 0) return issues;

      stopClock();
      scenarioRef.current = null;

      const nextDerived = deriveConfig(nextConfig);
      const addr = parseAddressInput(addressText, addressMode, nextDerived.addressBits).value;
      const safeAddr = addr === null ? 0 : addr & nextDerived.addressMask;
      const data = parseDataInput(dataText, nextConfig.dataBits).value;
      const safeData = data === null ? 0 : data & nextDerived.wordMask;

      setAddressTextState(formatAddressForMode(safeAddr, nextDerived.addressBits, addressMode));
      setDataTextState(formatDataValue(safeData, nextConfig.dataBits));

      const next = createInitialState(nextConfig, {
        refreshEnabled: refreshEnabledRef.current,
      });
      stateRef.current = next;
      outstandingRef.current = null;
      queuedRef.current = null;
      rearmPendingRef.current = false;
      setState(next);
      setAwaiting(null);
      setSubmitError(null);
      setActivePreset(null);
      return [];
    },
    [addressMode, addressText, dataText, stopClock],
  );

  const toggleRefresh = useCallback((enabled: boolean) => {
    refreshEnabledRef.current = enabled;
    setRefreshEnabled(enabled);
    if (scenarioRef.current) {
      scenarioRef.current = null;
      setActivePreset(null);
    }
  }, []);

  const runPreset = useCallback((id: PresetId) => {
    stopClock();
    setSubmitError(null);
    setAddressMode('hex');
    setActivePreset(id);

    let next: SimState;
    let immediate: CpuRequest | null = null;
    let scenario: Scenario;
    let nextSpeed: number;
    let nextRefresh = true;
    let nextAddress: string;
    let nextData: string;

    outstandingRef.current = null;
    queuedRef.current = null;
    rearmPendingRef.current = false;

    switch (id) {
      case 'single-write': {
        next = createInitialState(DEFAULT_CONFIG, { refreshEnabled: true });
        immediate = { rw: 'write', addr: 0x3a, data: 0xa5 };
        scenario = {
          id,
          triggerOnRefresh: false,
          request: null,
          submitted: true,
          stopOn: 'ack',
        };
        nextSpeed = 4;
        nextAddress = formatAddressForMode(0x3a, 8, 'hex');
        nextData = formatHex(0xa5, 2);
        break;
      }
      case 'single-read': {
        next = createInitialState(DEFAULT_CONFIG, {
          refreshEnabled: true,
          seeds: [{ row: 3, col: 10, value: 0xa5 }],
        });
        immediate = { rw: 'read', addr: 0x3a, data: 0 };
        scenario = {
          id,
          triggerOnRefresh: false,
          request: null,
          submitted: true,
          stopOn: 'ack',
        };
        nextSpeed = 4;
        nextAddress = formatAddressForMode(0x3a, 8, 'hex');
        nextData = formatHex(0xa5, 2);
        break;
      }
      case 'request-during-refresh': {
        next = createInitialState(DEFAULT_CONFIG, {
          refreshEnabled: true,
          countdown: 1,
          seeds: [{ row: 5, col: 2, value: 0x3c }],
        });
        scenario = {
          id,
          triggerOnRefresh: true,
          request: { rw: 'read', addr: 0x52, data: 0 },
          submitted: false,
          stopOn: 'ack',
        };
        nextSpeed = 6;
        nextAddress = formatAddressForMode(0x52, 8, 'hex');
        nextData = formatHex(0x3c, 2);
        break;
      }
      case 'data-loss': {
        nextRefresh = false;
        next = createInitialState(DEFAULT_CONFIG, {
          refreshEnabled: false,
          fill: demoPattern,
        });
        scenario = {
          id,
          triggerOnRefresh: false,
          request: null,
          submitted: true,
          stopOn: 'corruption',
        };
        nextSpeed = 900;
        nextAddress = formatAddressForMode(0x3a, 8, 'hex');
        nextData = formatDataValue(demoPattern(3, 10), 8);
        break;
      }
    }

    refreshEnabledRef.current = nextRefresh;
    setRefreshEnabled(nextRefresh);
    speedRef.current = nextSpeed;
    setSpeedState(nextSpeed);
    setAddressTextState(nextAddress);
    setDataTextState(nextData);
    outstandingRef.current = immediate;
    stateRef.current = next;
    scenarioRef.current = scenario;
    setState(next);
    setAwaiting(immediate);
    runningRef.current = true;
    setRunning(true);
  }, [stopClock]);

  return {
    state,
    running,
    speed,
    refreshEnabled,
    addressMode,
    addressText,
    dataText,
    parsedAddress: parsedAddressResult.value,
    parsedData: parsedDataResult.value,
    addressError: parsedAddressResult.error,
    dataError: parsedDataResult.error,
    awaiting,
    submitError,
    activePreset,
    start,
    pause,
    stepOnce,
    resetSimulation,
    submitRead,
    submitWrite,
    applyConfig,
    runPreset,
    toggleRefresh,
    setSpeed,
    setSpeedFromSlider,
    changeAddressMode,
    updateAddressText,
    updateDataText,
  };
}

export function formatBitsHint(bits: number): string {
  return `${bits} bits · ${hexDigitsForBits(bits)} hex digit${hexDigitsForBits(bits) === 1 ? '' : 's'}`;
}
