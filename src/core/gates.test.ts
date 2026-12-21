import { describe, expect, it } from 'vitest';
import {
  asBit,
  bitAt,
  COMMAND_TABLE,
  createInitialState,
  decodeCommand,
  DEFAULT_CONFIG,
  deriveAddressMux,
  deriveArbiter,
  deriveCommandEncoder,
  deriveGateNets,
  deriveRefreshCounter,
  deriveRowDecoder,
  encodeCommand,
  gateAnd,
  gateNand,
  gateNor,
  gateNot,
  gateOr,
  gateXor,
  step,
  type Bit,
  type DramConfig,
  type SimState,
} from './index';
import { idleInputs, runAccessStates, stepIdle } from './testUtils';

const ALL_BITS: Bit[] = [0, 1];

function cyclesOf(states: SimState[]): SimState[] {
  return states.slice(1);
}

/** Every state visited by a write, a read, a BL8 mode-set access and an idle refresh. */
function sceneStates(): SimState[] {
  const states: SimState[] = [];
  states.push(...runAccessStates(DEFAULT_CONFIG, 'write', 0x3a, 0xa5));
  states.push(
    ...runAccessStates(DEFAULT_CONFIG, 'read', 0x3a, 0, {
      seeds: [
        { row: 3, col: 10, value: 0xa5 },
        { row: 3, col: 11, value: 0x11 },
        { row: 3, col: 12, value: 0x22 },
        { row: 3, col: 13, value: 0x33 },
      ],
    }),
  );
  const bl8: DramConfig = { ...DEFAULT_CONFIG, burstLength: 8 };
  states.push(
    ...runAccessStates(bl8, 'read', 0x3a, 0, {
      seeds: [{ row: 3, col: 10, value: 0xa5 }],
    }),
  );
  let idle = createInitialState(DEFAULT_CONFIG, { countdown: 3 });
  states.push(idle);
  for (let i = 0; i < 60; i += 1) {
    idle = stepIdle(idle);
    states.push(idle);
  }
  return states;
}

describe('gate primitives', () => {
  it('NOT swaps 0 and 1', () => {
    expect(gateNot(0)).toBe(1);
    expect(gateNot(1)).toBe(0);
  });

  it('AND, OR, XOR, NAND and NOR match their truth tables', () => {
    const tables: Array<[string, (a: Bit, b: Bit) => Bit, Bit[]]> = [
      ['AND', gateAnd, [0, 0, 0, 1]],
      ['OR', gateOr, [0, 1, 1, 1]],
      ['XOR', gateXor, [0, 1, 1, 0]],
      ['NAND', gateNand, [1, 1, 1, 0]],
      ['NOR', gateNor, [1, 0, 0, 0]],
    ];
    for (const [, fn, expected] of tables) {
      const outputs = ALL_BITS.flatMap((a) => ALL_BITS.map((b) => fn(a, b)));
      expect(outputs).toEqual(expected);
    }
  });

  it('Every derived net is a logic 0 or 1', () => {
    for (const state of sceneStates()) {
      const nets = deriveGateNets(state);
      expect([0, 1]).toContain(nets.mux.valid);
      for (const bit of nets.mux.bits) {
        for (const value of [
          bit.rowBit,
          bit.colBit,
          bit.refBit,
          bit.modeBit,
          bit.rowTerm,
          bit.colTerm,
          bit.refTerm,
          bit.modeTerm,
          bit.out,
        ]) {
          expect(value === 0 || value === 1).toBe(true);
        }
      }
    }
  });
});

describe('address multiplexer netlist', () => {
  it('routes the row, column, refresh and mode inputs through AND-OR product terms', () => {
    for (const state of sceneStates()) {
      const mux = deriveAddressMux(state);
      const bus = state.signals.addressBus;
      expect(mux.source).toBe(bus.source);
      expect(mux.valid).toBe(asBit(bus.source !== null));
      expect(mux.value).toBe(bus.value ?? 0);
      expect(mux.select.row).toBe(asBit(bus.source === 'row'));
      expect(mux.select.col).toBe(asBit(bus.source === 'column'));
      expect(mux.select.ref).toBe(asBit(bus.source === 'refresh'));
      expect(mux.select.mode).toBe(asBit(bus.source === 'mode'));
      // The four source selects are one-hot (or all zero when no source is driving).
      const selected = mux.select.row + mux.select.col + mux.select.ref + mux.select.mode;
      expect(selected).toBe(bus.source === null ? 0 : 1);

      for (const bit of mux.bits) {
        expect(bit.rowTerm).toBe(gateAnd(bit.rowBit, mux.select.row));
        expect(bit.colTerm).toBe(gateAnd(bit.colBit, mux.select.col));
        expect(bit.refTerm).toBe(gateAnd(bit.refBit, mux.select.ref));
        expect(bit.modeTerm).toBe(gateAnd(bit.modeBit, mux.select.mode));
        expect(bit.rowSel).toBe(mux.select.row);
        expect(bit.colSel).toBe(mux.select.col);
        expect(bit.refSel).toBe(mux.select.ref);
        expect(bit.modeSel).toBe(mux.select.mode);
        expect(bit.out).toBe(
          gateOr(gateOr(bit.rowTerm, bit.colTerm), gateOr(bit.refTerm, bit.modeTerm)),
        );
        expect(bit.out).toBe(bitAt(mux.value, bit.index));
      }
      // A disabled mux drives every output bit to 0.
      if (bus.source === null) {
        expect(mux.outBits.every((bit) => bit === 0)).toBe(true);
      }
    }
  });

  it('presents the row at ACTIVE, the column during READ and the mode word at MRS', () => {
    const cfg: DramConfig = { ...DEFAULT_CONFIG, burstLength: 8 };
    const states = runAccessStates(cfg, 'read', 0x3a, 0, {
      seeds: [{ row: 3, col: 10, value: 0xa5 }],
    });
    const cycles = cyclesOf(states);
    const mrs = deriveAddressMux(cycles[0]!);
    expect(mrs.source).toBe('mode');
    expect(mrs.select).toEqual({ row: 0, col: 0, ref: 0, mode: 1 });
    expect(mrs.value).toBe(0x23);
    expect(mrs.modeWord).toBe(0x23);
    expect(mrs.bits[0]!.modeBit).toBe(1);
    expect(mrs.bits[1]!.modeBit).toBe(1);
    expect(mrs.bits[5]!.modeBit).toBe(1);
    expect(mrs.bits[2]!.modeBit).toBe(0);

    const active = deriveAddressMux(cycles[1]!);
    expect(active.source).toBe('row');
    expect(active.value).toBe(3);

    const read = deriveAddressMux(cycles[3]!);
    expect(read.source).toBe('column');
    expect(read.value).toBe(10);
  });

  it('presents the refresh row at AUTO REFRESH', () => {
    let state = createInitialState(DEFAULT_CONFIG, { countdown: 1 });
    state = stepIdle(state);
    expect(state.fsm.state).toBe('AUTO_REFRESH');
    const mux = deriveAddressMux(state);
    expect(mux.source).toBe('refresh');
    expect(mux.select).toEqual({ row: 0, col: 0, ref: 1, mode: 0 });
    expect(mux.value).toBe(state.refresh.currentRow);
  });
});

describe('row decoder netlist', () => {
  it('keeps the complements as NOT of the row bits and the word lines one-hot while enabled', () => {
    for (const state of sceneStates()) {
      const decoder = deriveRowDecoder(state);
      expect(decoder.rowBits).toBe(state.config.rowBits);
      expect(decoder.rowCount).toBe(1 << state.config.rowBits);
      expect(decoder.wordLines).toHaveLength(decoder.rowCount);
      for (let i = 0; i < decoder.rowBits; i += 1) {
        expect(decoder.complements[i]).toBe(gateNot(decoder.inputBits[i]!));
      }
      const high = decoder.wordLines
        .map((value, index) => (value === 1 ? index : -1))
        .filter((index) => index >= 0);
      if (decoder.valid) {
        expect(high).toEqual([decoder.row]);
        expect(decoder.activeWordLine).toBe(decoder.row);
      } else {
        expect(high).toEqual([]);
        expect(decoder.activeWordLine).toBeNull();
      }
    }
  });

  it('opens the transaction row during ACTIVE..PRE_WAIT and the refresh row during REFRESH states', () => {
    const states = runAccessStates(DEFAULT_CONFIG, 'write', 0x3a, 0xa5, {
      refreshEnabled: false,
    });
    const write = cyclesOf(states);
    const decoder = (cycle: SimState) => deriveRowDecoder(cycle);
    // states[0] is the initial IDLE before the request is sampled: no row is open.
    expect(decoder(states[0]!).valid).toBe(0);
    expect(decoder(states[0]!).activeWordLine).toBeNull();
    // c1 ACTIVE .. c8 PRE_WAIT keep row 3 open; c9 IDLE closes it.
    for (const cycle of write.slice(0, 8)) {
      expect(decoder(cycle).valid).toBe(1);
      expect(decoder(cycle).activeWordLine).toBe(3);
      expect(decoder(cycle).wordLines.filter((line) => line === 1)).toHaveLength(1);
    }
    expect(write[6]!.fsm.state).toBe('PRECHARGE');
    expect(write[7]!.fsm.state).toBe('PRE_WAIT');
    expect(decoder(write[8]!).valid).toBe(0);
    expect(decoder(write[8]!).activeWordLine).toBeNull();
    expect(decoder(write[8]!).wordLines.every((line) => line === 0)).toBe(true);

    let state = createInitialState(DEFAULT_CONFIG, { countdown: 1 });
    state = stepIdle(state); // AUTO_REFRESH
    expect(deriveRowDecoder(state)).toMatchObject({ valid: 1, row: 0, activeWordLine: 0 });
    state = stepIdle(state); // REF_WAIT
    expect(deriveRowDecoder(state)).toMatchObject({ valid: 1, row: 0, activeWordLine: 0 });
    while (state.fsm.state === 'REF_WAIT') {
      state = stepIdle(state);
      if (state.fsm.state === 'REF_WAIT') {
        const nets = deriveRowDecoder(state);
        expect(nets.valid).toBe(1);
        expect(nets.activeWordLine).toBe(state.refresh.currentRow);
      }
    }
    expect(deriveRowDecoder(state).valid).toBe(0);
  });
});

describe('refresh counter netlist', () => {
  it('computes D = Q + 1 through NOT, XOR and AND with a ripple carry chain', () => {
    for (const state of sceneStates()) {
      const counter = deriveRefreshCounter(state);
      const { bitCount, rowCount } = counter;
      expect(bitCount).toBe(state.config.rowBits);
      expect(counter.countEnable).toBe(1);
      expect(counter.qValue).toBe(state.refresh.rowCounter & (rowCount - 1));
      expect(counter.dValue).toBe((counter.qValue + 1) % rowCount);
      expect(counter.bits).toHaveLength(bitCount);
      let carry: Bit = 1;
      for (let i = 0; i < bitCount; i += 1) {
        const stage = counter.bits[i]!;
        expect(stage.index).toBe(i);
        expect(stage.q).toBe(bitAt(counter.qValue, i));
        expect(stage.carryIn).toBe(carry);
        if (i === 0) expect(stage.d).toBe(gateNot(stage.q));
        else expect(stage.d).toBe(gateXor(stage.q, stage.carryIn));
        expect(stage.carryOut).toBe(gateAnd(stage.q, stage.carryIn));
        carry = stage.carryOut;
      }
    }
  });

  it('asserts the increment pulse only on the last REF_WAIT cycle and captures D on that edge', () => {
    let state = createInitialState(DEFAULT_CONFIG, { countdown: 1 });
    const pulses: Array<{ cycle: number; q: number; d: number }> = [];
    const idleCounter: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      state = stepIdle(state);
      const counter = deriveRefreshCounter(state);
      if (counter.incrementPulse) {
        pulses.push({ cycle: state.cycle, q: counter.qValue, d: counter.dValue });
      } else if (state.fsm.operation === 'refresh') {
        // During every other refresh cycle Q holds and no increment edge is enabled.
        expect(counter.dValue).toBe((counter.qValue + 1) % counter.rowCount);
        expect(state.fsm.elapsed).toBeGreaterThanOrEqual(0);
      }
      if (state.fsm.state === 'IDLE') idleCounter.push(counter.qValue);
    }
    expect(pulses.length).toBeGreaterThan(0);
    expect(pulses[0]).toEqual({ cycle: 0 + 1 + 8, q: 0, d: 1 });
    // Each pulse's D must equal the Q at the start of the next IDLE (captured on the edge).
    const first = pulses[0]!;
    expect(idleCounter).toContain(first.d);
    expect(first.d).toBe(1);
  });

  it('wraps the counter from all-ones back to zero', () => {
    const config: DramConfig = { ...DEFAULT_CONFIG, rowBits: 2, colBits: 2 };
    let state = createInitialState(config, { refreshEnabled: true });
    const seen: number[] = [];
    let pulses = 0;
    for (let i = 0; i < 40 * 8; i += 1) {
      state = stepIdle(state);
      if (state.fsm.state === 'IDLE') {
        const q = deriveRefreshCounter(state).qValue;
        if (seen[seen.length - 1] !== q) seen.push(q);
      }
      if (deriveRefreshCounter(state).incrementPulse) {
        pulses += 1;
        const counter = deriveRefreshCounter(state);
        expect(counter.dValue).toBe((counter.qValue + 1) % 4);
      }
    }
    expect(pulses).toBeGreaterThanOrEqual(1);
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(4);
  });
});

describe('arbiter netlist', () => {
  it('reproduces the controller READY/BUSY/status outputs and one-hot grants', () => {
    for (const state of sceneStates()) {
      const arb = deriveArbiter(state);
      const sig = state.signals;
      expect(arb.refreshing).toBe(asBit(sig.refreshing));
      expect(arb.active).toBe(asBit(sig.active));
      expect(arb.req).toBe(asBit(sig.req));
      expect(arb.ack).toBe(asBit(sig.ack));
      expect(arb.ready).toBe(asBit(sig.ready));
      expect(arb.busy).toBe(asBit(sig.busy));

      expect(arb.stateBusy).toBe(asBit(state.fsm.state !== 'IDLE'));
      expect(arb.idle).toBe(gateNot(arb.stateBusy));
      expect(arb.cpuReq).toBe(asBit(state.cpu.pending !== null));
      expect(arb.refreshPending).toBe(asBit(state.refresh.pending));
      expect(arb.refreshEnabled).toBe(asBit(sig.refreshEnabled));
      expect(arb.refreshReqN).toBe(gateNand(arb.refreshPending, arb.refreshEnabled));
      expect(arb.refreshReq).toBe(gateNot(arb.refreshReqN));
      expect(arb.cpuAllowed).toBe(gateAnd(arb.cpuReq, arb.refreshReqN));
      expect(arb.grantRefresh).toBe(gateAnd(arb.idle, arb.refreshReq));
      expect(arb.grantCpu).toBe(gateAnd(arb.idle, arb.cpuAllowed));
      expect(arb.anyReq).toBe(gateOr(arb.refreshReq, arb.cpuReq));
      expect(arb.noneReq).toBe(gateNor(arb.refreshReq, arb.cpuReq));
      // The two grants are never asserted together.
      expect(arb.grantRefresh + arb.grantCpu).toBeLessThanOrEqual(1);
    }
  });

  it('lets a pending refresh win over a waiting CPU request in IDLE', () => {
    const base = createInitialState(DEFAULT_CONFIG);
    const bothPending: SimState = {
      ...base,
      refresh: { ...base.refresh, pending: true, countdown: 0 },
      cpu: { ...base.cpu, pending: { rw: 'write', addr: 0x3a, data: 0xa5 } },
    };
    const arb = deriveArbiter(bothPending);
    expect(arb.idle).toBe(1);
    expect(arb.cpuReq).toBe(1);
    expect(arb.refreshPending).toBe(1);
    expect(arb.refreshReq).toBe(1);
    expect(arb.cpuAllowed).toBe(0);
    expect(arb.grantRefresh).toBe(1);
    expect(arb.grantCpu).toBe(0);
    expect(arb.anyReq).toBe(1);
    expect(arb.noneReq).toBe(0);
    expect(arb.ready).toBe(0);
    expect(arb.busy).toBe(1);

    // Refresh grant starts AUTO REFRESH; the CPU request remains queued.
    const started = step(bothPending, idleInputs());
    expect(started.fsm).toMatchObject({ state: 'AUTO_REFRESH', operation: 'refresh' });
    expect(started.cpu.pending).not.toBeNull();
    const during = deriveArbiter(started);
    expect(during.idle).toBe(0);
    expect(during.grantRefresh).toBe(0);
    expect(during.grantCpu).toBe(0);
    expect(during.refreshing).toBe(1);
    expect(during.cpuReq).toBe(1);
    expect(during.active).toBe(0);
    expect(during.req).toBe(0);
    expect(deriveGateNets(started).mux.source).toBe('refresh');
  });

  it('grants the CPU only when idle and no refresh request is active', () => {
    const base = createInitialState(DEFAULT_CONFIG);
    const cpuOnly: SimState = {
      ...base,
      cpu: { ...base.cpu, pending: { rw: 'write', addr: 0x3a, data: 0xa5 } },
    };
    const arb = deriveArbiter(cpuOnly);
    expect(arb.idle).toBe(1);
    expect(arb.cpuReq).toBe(1);
    expect(arb.refreshPending).toBe(0);
    expect(arb.refreshReq).toBe(0);
    expect(arb.cpuAllowed).toBe(1);
    expect(arb.grantCpu).toBe(1);
    expect(arb.grantRefresh).toBe(0);
    expect(arb.ready).toBe(0);
    expect(arb.busy).toBe(1);

    // With neither request pending, IDLE is READY and BUSY is low.
    const idle = deriveArbiter(base);
    expect(idle.idle).toBe(1);
    expect(idle.anyReq).toBe(0);
    expect(idle.noneReq).toBe(1);
    expect(idle.ready).toBe(1);
    expect(idle.busy).toBe(0);
    expect(idle.grantCpu).toBe(0);
    expect(idle.grantRefresh).toBe(0);

    // The CPU grant starts the write at c1.
    const started = step(cpuOnly, idleInputs());
    expect(started.fsm).toMatchObject({ state: 'ACTIVE', operation: 'write' });
    expect(deriveArbiter(started)).toMatchObject({ active: 1, grantCpu: 0, ready: 0, busy: 1 });
  });
});

describe('command encoder netlist', () => {
  it('matches the encoded command pins on every simulated cycle', () => {
    const seen = new Set<string>();
    for (const state of sceneStates()) {
      const enc = deriveCommandEncoder(state);
      const pins = state.signals.commandPins;
      expect({ csN: enc.csN, rasN: enc.rasN, casN: enc.casN, weN: enc.weN }).toEqual(pins);
      expect(pins).toEqual(encodeCommand(state.signals.command));
      expect(decodeCommand(pins)).toBe(state.signals.command);
      expect(COMMAND_TABLE[state.signals.command]).toEqual(pins);
      // CS_n is tied low for every lecture command, including NOP.
      expect(enc.csN).toBe(0);
      // The current state flag and the operation bits are what the schematic shows.
      const onFlags = enc.flags.filter((flag) => flag.on === 1).map((flag) => flag.state);
      expect(onFlags).toEqual([state.fsm.state]);
      expect(enc.opRead).toBe(asBit(state.fsm.operation === 'read'));
      expect(enc.opWrite).toBe(asBit(state.fsm.operation === 'write'));
      expect(enc.opRefresh).toBe(asBit(state.fsm.operation === 'refresh'));
      // OR planes then NOT gates produce the active-low pins.
      expect(enc.rasN).toBe(gateNot(enc.rasLow));
      expect(enc.casN).toBe(gateNot(enc.casLow));
      expect(enc.weN).toBe(gateNot(enc.weLow));
      seen.add(state.signals.command);
    }
    // The scenes together exercise all seven lecture commands.
    expect([...seen].sort()).toEqual(
      [
        'ACTIVE',
        'AUTO_REFRESH',
        'MODE_REGISTER_SET',
        'NOP',
        'PRECHARGE',
        'READ',
        'WRITE',
      ].sort(),
    );
  });

  it('decodes NOP with all RAS/CAS/WE high and CS_n low', () => {
    const state = createInitialState(DEFAULT_CONFIG, { refreshEnabled: false });
    const enc = deriveCommandEncoder(state);
    expect(enc.flags.find((flag) => flag.state === 'IDLE')?.on).toBe(1);
    expect(enc.rasLow).toBe(0);
    expect(enc.casLow).toBe(0);
    expect(enc.weLow).toBe(0);
    expect({ csN: enc.csN, rasN: enc.rasN, casN: enc.casN, weN: enc.weN }).toEqual({
      csN: 0,
      rasN: 1,
      casN: 1,
      weN: 1,
    });
  });

  it('asserts the one-hot command term for ACTIVE, READ, WRITE, PRECHARGE, REFRESH and MRS', () => {
    const write = cyclesOf(runAccessStates(DEFAULT_CONFIG, 'write', 0x3a, 0xa5, { refreshEnabled: false }));
    // write c1 = ACTIVE, c3 = WRITE, c7 = PRECHARGE
    const active = deriveCommandEncoder(write[0]!);
    expect([active.activeCmd, active.readCmd, active.writeCmd, active.preCmd, active.refCmd, active.mrsCmd]).toEqual([1, 0, 0, 0, 0, 0]);
    expect([active.rasLow, active.casLow, active.weLow]).toEqual([1, 0, 0]);
    const wr = deriveCommandEncoder(write[2]!);
    expect([wr.activeCmd, wr.readCmd, wr.writeCmd, wr.preCmd, wr.refCmd, wr.mrsCmd]).toEqual([0, 0, 1, 0, 0, 0]);
    expect([wr.rasLow, wr.casLow, wr.weLow]).toEqual([0, 1, 1]);
    const pre = deriveCommandEncoder(write[6]!);
    expect([pre.activeCmd, pre.readCmd, pre.writeCmd, pre.preCmd, pre.refCmd, pre.mrsCmd]).toEqual([0, 0, 0, 1, 0, 0]);
    expect([pre.rasLow, pre.casLow, pre.weLow]).toEqual([1, 0, 1]);

    const read = cyclesOf(
      runAccessStates(DEFAULT_CONFIG, 'read', 0x3a, 0, {
        seeds: [{ row: 3, col: 10, value: 0xa5 }],
        refreshEnabled: false,
      }),
    );
    const rd = deriveCommandEncoder(read[2]!);
    expect([rd.activeCmd, rd.readCmd, rd.writeCmd, rd.preCmd, rd.refCmd, rd.mrsCmd]).toEqual([0, 1, 0, 0, 0, 0]);
    expect([rd.rasLow, rd.casLow, rd.weLow]).toEqual([0, 1, 0]);

    let refresh = createInitialState(DEFAULT_CONFIG, { countdown: 1 });
    refresh = stepIdle(refresh);
    expect(refresh.fsm.state).toBe('AUTO_REFRESH');
    const rf = deriveCommandEncoder(refresh);
    expect([rf.activeCmd, rf.readCmd, rf.writeCmd, rf.preCmd, rf.refCmd, rf.mrsCmd]).toEqual([0, 0, 0, 0, 1, 0]);
    expect([rf.rasLow, rf.casLow, rf.weLow]).toEqual([1, 1, 0]);
    expect([rf.opRead, rf.opWrite, rf.opRefresh]).toEqual([0, 0, 1]);

    const bl8: DramConfig = { ...DEFAULT_CONFIG, burstLength: 8 };
    let mrs = createInitialState(bl8, { refreshEnabled: false });
    mrs = step(mrs, { req: true, rw: 'write', addr: 0x3a, data: 0x77, refreshEnabled: false });
    expect(mrs.fsm.state).toBe('MODE_SET');
    const mr = deriveCommandEncoder(mrs);
    expect([mr.activeCmd, mr.readCmd, mr.writeCmd, mr.preCmd, mr.refCmd, mr.mrsCmd]).toEqual([0, 0, 0, 0, 0, 1]);
    expect([mr.rasLow, mr.casLow, mr.weLow]).toEqual([1, 1, 1]);
    expect({ csN: mr.csN, rasN: mr.rasN, casN: mr.casN, weN: mr.weN }).toEqual({
      csN: 0,
      rasN: 0,
      casN: 0,
      weN: 0,
    });
  });
});

describe('deriveGateNets', () => {
  it('bundles the five schematics for the current state', () => {
    const state = cyclesOf(runAccessStates(DEFAULT_CONFIG, 'write', 0x3a, 0xa5))[2]!;
    const nets = deriveGateNets(state);
    expect(nets.mux.value).toBe(10);
    expect(nets.decoder.activeWordLine).toBe(3);
    expect(nets.encoder.writeCmd).toBe(1);
    expect(nets.arbiter.active).toBe(1);
    expect(nets.counter.qValue).toBe(0);
    expect(nets.counter.incrementPulse).toBe(0);
  });
});
