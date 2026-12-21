import {
  createInitialState,
  step,
  type DramConfig,
  type InitialStateOptions,
  type Rv,
  type SimInputs,
  type SimState,
} from './index';

export function idleInputs(
  refreshEnabled = true,
  overrides: Partial<SimInputs> = {},
): SimInputs {
  return { req: false, rw: 'read', addr: 0, data: 0, refreshEnabled, ...overrides };
}

export function stepIdle(state: SimState, refreshEnabled = true): SimState {
  return step(state, idleInputs(refreshEnabled));
}

export function runIdle(state: SimState, cycles: number, refreshEnabled = true): SimState {
  let current = state;
  for (let i = 0; i < cycles; i += 1) current = stepIdle(current, refreshEnabled);
  return current;
}

/**
 * Drives one CPU request with REQ held high until the first ACK cycle (then low)
 * and stops when the controller returns to IDLE after that access.
 * states[0] is the initial IDLE state; states[k] is the state after k steps.
 */
export function runAccessStates(
  config: DramConfig,
  rw: Rv,
  addr: number,
  data: number,
  options: {
    seeds?: InitialStateOptions['seeds'];
    refreshEnabled?: boolean;
    countdown?: number;
    modeRegister?: InitialStateOptions['modeRegister'];
  } = {},
): SimState[] {
  const refreshEnabled = options.refreshEnabled ?? true;
  let current = createInitialState(config, {
    seeds: options.seeds,
    countdown: options.countdown,
    refreshEnabled,
    modeRegister: options.modeRegister,
  });
  const states: SimState[] = [current];
  let acknowledged = false;

  for (let i = 0; i < 500; i += 1) {
    const inputs: SimInputs = acknowledged
      ? idleInputs(refreshEnabled)
      : { req: true, rw, addr, data, refreshEnabled };
    current = step(current, inputs);
    if (current.signals.ack) acknowledged = true;
    states.push(current);
    if (i > 0 && current.fsm.state === 'IDLE') break;
  }
  return states;
}

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
