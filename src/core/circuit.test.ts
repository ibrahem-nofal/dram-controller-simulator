import { describe, expect, it } from 'vitest';
import {
  ADDRESS_BUS_BITS,
  buildCircuitModel,
  CIRCUIT_GEOM,
  createInitialState,
  DEFAULT_CONFIG,
  deriveGateNets,
  deriveStatusLogic,
  encodeFsmState,
  encodeFsmOperation,
  portCenterY,
  step,
  type Bit,
  type CircuitModel,
  type SimState,
} from '../core';
import { idleInputs, runAccessStates, stepIdle } from '../core/testUtils';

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
  let idle = createInitialState(DEFAULT_CONFIG, { countdown: 3 });
  states.push(idle);
  for (let i = 0; i < 55; i += 1) {
    idle = stepIdle(idle);
    states.push(idle);
  }
  return states;
}

const ALL_BLOCK_IDS = [
  'cpu',
  'timer',
  'counter',
  'arbiter',
  'fsm',
  'muxSelect',
  'encoder',
  'statusLogic',
  'mux',
  'decoder',
  'pinsCmd',
  'pinsStatus',
  'pinsAddr',
  'memory',
];

describe('derived circuit model', () => {
  const model: CircuitModel = buildCircuitModel(createInitialState());

  it('has every planned block on one fixed stage column', () => {
    expect(model.blocks.map((block) => block.id)).toEqual(ALL_BLOCK_IDS);
    const stages = new Map(model.blocks.map((block) => [block.id, block.stage]));
    expect(stages.get('cpu')).toBe(0);
    expect(stages.get('timer')).toBe(0);
    expect(stages.get('arbiter')).toBe(1);
    expect(stages.get('fsm')).toBe(2);
    expect(stages.get('counter')).toBe(3);
    expect(stages.get('muxSelect')).toBe(3);
    expect(stages.get('encoder')).toBe(3);
    expect(stages.get('statusLogic')).toBe(3);
    expect(stages.get('mux')).toBe(4);
    expect(stages.get('decoder')).toBe(5);
    expect(stages.get('pinsCmd')).toBe(6);
    expect(stages.get('pinsStatus')).toBe(6);
    expect(stages.get('pinsAddr')).toBe(6);
    expect(stages.get('memory')).toBe(6);
  });

  it('connects every non-terminal port and every wire ends at a real port', () => {
    const portIds = new Set(model.ports.map((port) => port.id));
    const outputUsed = new Set<string>();
    const inputUsed = new Set<string>();
    const wireIds = new Set<string>();
    for (const wire of model.wires) {
      expect(wireIds.has(wire.id)).toBe(false);
      wireIds.add(wire.id);
      // One label per wire.
      expect(wire.label.length).toBeGreaterThan(0);
      expect(model.wireById[wire.id]).toBe(wire);
      const from = `${wire.from.block}.${wire.from.port}`;
      const to = `${wire.to.block}.${wire.to.port}`;
      expect(portIds.has(from)).toBe(true);
      expect(portIds.has(to)).toBe(true);
      if (outputUsed.has(from)) expect(model.junctions).toContain(from);
      outputUsed.add(from);
      inputUsed.add(to);
      expect(model.portById[to]!.side).toBe('in');
      expect(model.portById[from]!.side).toBe('out');
      expect(wire.bits).toEqual(model.portById[from]!.bits);
      expect(wire.bits).toEqual(model.portById[to]!.bits);
      expect(wire.width).toBe(wire.bits.length);
      expect(wire.bus).toBe(wire.width > 1);
    }
    for (const port of model.ports) {
      if (port.terminal) {
        expect(inputUsed.has(port.id) && outputUsed.has(port.id)).toBe(false);
      } else if (port.side === 'in') {
        expect(inputUsed.has(port.id)).toBe(true);
      } else {
        expect(outputUsed.has(port.id)).toBe(true);
      }
    }
    // Junction dots exist exactly at fan-out output ports.
    for (const portId of model.junctions) {
      const port = model.portById[portId]!;
      expect(port.side).toBe('out');
      expect(model.wires.filter((w) => `${w.from.block}.${w.from.port}` === portId).length).toBeGreaterThan(1);
    }
    expect(model.wires).toHaveLength(31);
    expect(model.junctions.length).toBeGreaterThan(0);
  });

  it('places feedback ports on the opposite block edge and stacks rows per edge', () => {
    // Default rule: inputs on the left edge, outputs on the right edge.
    for (const port of model.ports) {
      const defaultEdge = port.side === 'in' ? 'left' : 'right';
      if (port.id === 'fsm.stateBusy') expect(port.edge).toBe('left');
      else if (port.id === 'arbiter.stateBusy') expect(port.edge).toBe('right');
      else expect(port.edge).toBe(defaultEdge);
    }
    for (const block of model.blocks) {
      for (const edge of ['left', 'right'] as const) {
        const rows = model.ports
          .filter((port) => port.block === block.id && port.edge === edge)
          .map((port) => port.row)
          .sort((a, b) => a - b);
        expect(rows).toEqual(rows.map((_, index) => index));
      }
      expect(block.width).toBeGreaterThanOrEqual(122);
    }
  });

  it('places external inputs on the left-edge input blocks and outputs on the right-edge pin blocks', () => {
    const terminalInputs = model.ports.filter((port) => port.terminal && port.side === 'in');
    const terminalOutputs = model.ports.filter((port) => port.terminal && port.side === 'out');
    expect(terminalInputs.every((port) => port.block === 'cpu' || port.block === 'timer' || port.block === 'counter')).toBe(true);
    expect(terminalOutputs.map((port) => port.label).sort()).toEqual(
      ['A(11:0)', 'ACTIVE', 'BUSY', 'CAS_n', 'CS_n', 'RAS_n', 'READY', 'REFRESHING', 'WE_n'].sort(),
    );
    const outputBlocks = new Set(terminalOutputs.map((port) => port.block));
    for (const block of outputBlocks) {
      expect(model.blocks.find((item) => item.id === block)!.stage).toBe(6);
    }
    // Wire endpoints that feed the right-edge pins.
    for (const id of ['pinsCmd.in_rasN', 'pinsCmd.in_casN', 'pinsCmd.in_weN', 'pinsCmd.in_csN', 'pinsAddr.in_A', 'pinsStatus.in_busy', 'pinsStatus.in_active', 'pinsStatus.in_refreshing', 'pinsStatus.in_ready']) {
      const [block, name] = id.split('.');
      expect(model.ports.some((port) => port.block === block && port.name === name)).toBe(true);
    }
  });

  it('carries live netlist values on the wires', () => {
    const nets = deriveGateNets(createInitialState());
    const wire = (id: string) => model.wireById[id]!;
    expect(wire('cpuReq').bits).toEqual([nets.arbiter.cpuReq]);
    expect(wire('refPending').bits).toEqual([nets.arbiter.refreshPending]);
    expect(wire('refEnabled').bits).toEqual([nets.arbiter.refreshEnabled]);
    expect(wire('grantCpu').bits).toEqual([nets.arbiter.grantCpu]);
    expect(wire('grantRefresh').bits).toEqual([nets.arbiter.grantRefresh]);
    expect(wire('anyReq').bits).toEqual([nets.arbiter.anyReq]);
    expect(wire('inc').bits).toEqual([nets.counter.incrementPulse]);
    expect(wire('rowOpen').bits).toEqual([nets.decoder.valid]);
    expect(wire('stateToEncoder').bits).toEqual([0, 0, 0, 0]);
    expect(wire('opToEncoder').bits).toEqual([0, 0]);
    expect(wire('sel').bits).toEqual([
      nets.mux.select.row,
      nets.mux.select.col,
      nets.mux.select.ref,
      nets.mux.select.mode,
    ]);
    expect(wire('refMux').bits).toEqual(nets.counter.bits.map((item) => item.q));
    expect(wire('rasN').bits).toEqual([nets.encoder.rasN]);
    expect(wire('casN').bits).toEqual([nets.encoder.casN]);
    expect(wire('weN').bits).toEqual([nets.encoder.weN]);
    expect(wire('csN').bits).toEqual([nets.encoder.csN]);
    expect(wire('wordLines').width).toBe(16);
    expect(wire('wordLines').bits).toEqual(nets.decoder.wordLines);
    // A(11:0) is a 12-bit bus zero-extended above the derived mux bits.
    expect(wire('addrBus').width).toBe(ADDRESS_BUS_BITS);
    expect(wire('addrBus').bits.slice(0, nets.mux.bitCount)).toEqual(nets.mux.outBits);
    expect(wire('addrBus').bits.slice(nets.mux.bitCount).every((bit) => bit === 0)).toBe(true);
    // Mode word is the 7-bit mode register encoding.
    expect(wire('modeMux').width).toBe(7);
    // The row tap into the decoder carries the latched decoder row bits.
    expect(wire('rowDecode').bits).toEqual(nets.decoder.inputBits);
  });

  it('status logic matches the live controller status signals over every visited state', () => {
    for (const state of sceneStates()) {
      const status = deriveStatusLogic(state);
      expect(status.active).toBe(Number(state.signals.active) as Bit);
      expect(status.refreshing).toBe(Number(state.signals.refreshing) as Bit);
      expect(status.busy).toBe(Number(state.signals.busy) as Bit);
      expect(status.ready).toBe(Number(state.signals.ready) as Bit);
      const m = buildCircuitModel(state);
      expect(m.wireById.busy!.bits).toEqual([Number(state.signals.busy) as Bit]);
      expect(m.wireById.active!.bits).toEqual([Number(state.signals.active) as Bit]);
      expect(m.wireById.refreshing!.bits).toEqual([Number(state.signals.refreshing) as Bit]);
      expect(m.wireById.ready!.bits).toEqual([Number(state.signals.ready) as Bit]);
    }
  });

  it('FSM state and operation encodings follow the live FSM and encoder nets', () => {
    const states = sceneStates();
    const seenStates = new Set<number>();
    const seenOps = new Set<number>();
    for (const state of states) {
      const nets = deriveGateNets(state);
      const encoded = encodeFsmState(nets);
      const flags = nets.encoder.flags;
      expect(flags[encoded]!.on).toBe(1);
      expect(flags[encoded]!.state).toBe(state.fsm.state);
      expect(flags.filter((flag) => flag.on === 1)).toHaveLength(1);
      expect(encodeFsmOperation(nets)).toBe(
        state.fsm.operation === 'read' ? 1 : state.fsm.operation === 'write' ? 2 : state.fsm.operation === 'refresh' ? 3 : 0,
      );
      seenStates.add(encoded);
      seenOps.add(encodeFsmOperation(nets));
    }
    expect(seenStates.size).toBeGreaterThanOrEqual(9);
    expect([...seenOps].sort()).toEqual([0, 1, 2, 3]);
  });

  it('wire values stay consistent with the nets they name for every scene cycle', () => {
    for (const state of sceneStates()) {
      const m = buildCircuitModel(state);
      const nets = m.nets;
      expect(m.wireById.stateToEncoder!.bits).toEqual(m.portById['fsm.state']!.bits);
      expect(m.wireById.stateToSelect!.bits).toEqual(m.portById['fsm.state']!.bits);
      expect(m.wireById.stateToStatus!.bits).toEqual(m.portById['fsm.stateBusy']!.bits);
      expect(m.portById['fsm.op']!.bits).toEqual(m.portById['encoder.op']!.bits);
      expect(m.wireById.sel!.bits).toEqual(m.portById['muxSelect.sel']!.bits);
      expect(m.wireById.refMux!.bits).toEqual(nets.counter.bits.map((item) => item.q));
      expect(m.wireById.rowDecode!.bits).toEqual(nets.decoder.inputBits);
      expect(m.wireById.wordLines!.bits).toEqual(nets.decoder.wordLines);
      expect(m.wireById.addrBus!.bits.slice(0, nets.mux.bitCount)).toEqual(nets.mux.outBits);
      expect(m.portById['pinsCmd.RAS_n']!.bits).toEqual([nets.encoder.rasN]);
    }
  });

  it('wide blocks expand in place and change the structural layout key', () => {
    const state = createInitialState();
    const collapsed = buildCircuitModel(state);
    const muxOpen = buildCircuitModel(state, { expandMux: true });
    const bothOpen = buildCircuitModel(state, { expandMux: true, expandDecoder: true });
    const muxBlock = (m: CircuitModel) => m.blocks.find((block) => block.id === 'mux')!;
    const decoderBlock = (m: CircuitModel) => m.blocks.find((block) => block.id === 'decoder')!;
    expect(muxBlock(muxOpen).height).toBeGreaterThan(muxBlock(collapsed).height);
    expect(muxBlock(muxOpen).width).toBeGreaterThan(muxBlock(collapsed).width);
    expect(muxBlock(muxOpen).expanded).toBe(true);
    expect(muxBlock(collapsed).expanded).toBe(false);
    expect(decoderBlock(bothOpen).height).toBeGreaterThan(decoderBlock(collapsed).height);
    expect(decoderBlock(bothOpen).width).toBeGreaterThan(decoderBlock(collapsed).width);
    // Collapsed wide blocks still show a readable bit slice / word-line band.
    expect(muxBlock(collapsed).schematicHeight).toBe(CIRCUIT_GEOM.schematicMuxCollapsed);
    expect(decoderBlock(collapsed).schematicHeight).toBe(CIRCUIT_GEOM.schematicDecoderCollapsed);
    expect(muxBlock(muxOpen).schematicHeight).toBe(
      CIRCUIT_GEOM.schematicMuxPad + ADDRESS_BUS_BITS * CIRCUIT_GEOM.schematicMuxRow,
    );
    expect(decoderBlock(bothOpen).schematicHeight).toBe(
      CIRCUIT_GEOM.schematicDecoderTop + 16 * CIRCUIT_GEOM.schematicDecoderRow,
    );
    expect(new Set([collapsed.layoutKey, muxOpen.layoutKey, bothOpen.layoutKey]).size).toBe(3);
    // Port rows move down with the expanded schematic band but stay inside the block.
    for (const m of [collapsed, muxOpen, bothOpen]) {
      for (const block of m.blocks) {
        expect(block.height).toBeGreaterThan(portCenterY(block, 0));
        for (const port of m.ports.filter((item) => item.block === block.id)) {
          const y = portCenterY(block, port.row);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(block.height);
        }
      }
    }
  });

  it('works with other configured geometries (row/column widths)', () => {
    const config = { ...DEFAULT_CONFIG, rowBits: 5, colBits: 3, dataBits: 16 };
    let state = createInitialState(config, { countdown: 2 });
    for (let i = 0; i < 20; i += 1) state = stepIdle(state);
    const m = buildCircuitModel(state);
    expect(m.wireById.addrBus!.width).toBe(12);
    expect(m.wireById.wordLines!.width).toBe(32);
    expect(m.wireById.rowDecode!.width).toBe(5);
    expect(m.wireById.refMux!.width).toBe(5);
    expect(m.wireById.colMux!.width).toBe(3);
    expect(m.portById['cpu.addr']!.width).toBe(8);
    expect(m.portById['cpu.data']!.width).toBe(16);
    // 32 word lines still fit the decoder's fixed expanded rows.
    const open = buildCircuitModel(state, { expandDecoder: true });
    expect(open.blocks.find((b) => b.id === 'decoder')!.height).toBeGreaterThan(
      m.blocks.find((b) => b.id === 'decoder')!.height,
    );
  });
});

describe('simulation step helper sanity', () => {
  it('idle step stays IDLE', () => {
    const s = step(createInitialState(), idleInputs());
    expect(s.fsm.state).toBe('IDLE');
  });
});
