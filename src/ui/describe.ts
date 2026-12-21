import {
  deriveConfig,
  encodeModeRegister,
  formatHex,
  hexDigitsForBits,
  type SimState,
} from '../core';

export interface CycleExplanation {
  /** One-line, presentation-ready description including the cycle number. */
  text: string;
  /** CSS color token describing the dominant signal/action of this cycle. */
  tone: string;
}

function rowHex(state: SimState, row: number): string {
  return `0x${formatHex(row, hexDigitsForBits(state.config.rowBits))}`;
}

function colHex(state: SimState, col: number): string {
  return `0x${formatHex(col, hexDigitsForBits(state.config.colBits))}`;
}

/**
 * Pure UI helper: turns the current SimState into a single sentence that
 * explains what the controller is doing during this clock cycle.
 */
export function describeCycle(state: SimState): CycleExplanation {
  const { fsm, signals: sig, transaction: t, refresh, config, cycle } = state;
  const derived = deriveConfig(config);
  const prefix = `Cycle ${cycle}: `;

  if (cycle === 0) {
    return {
      text: `${prefix}IDLE — controller ready${
        sig.refreshEnabled ? `; first refresh request in ${refresh.countdown} cycles.` : '; automatic refresh is OFF.'
      }`,
      tone: sig.refreshEnabled ? 'var(--accent)' : 'var(--danger)',
    };
  }

  switch (fsm.state) {
    case 'IDLE': {
      if (refresh.pending) {
        return {
          text: `${prefix}IDLE — refresh row ${refresh.rowCounter} is pending and wins the arbiter next cycle.`,
          tone: 'var(--refresh)',
        };
      }
      if (state.cpu.pending) {
        const p = state.cpu.pending;
        return {
          text: `${prefix}IDLE — arbiter will grant the held CPU ${p.rw.toUpperCase()} 0x${formatHex(
            p.addr,
            derived.addressHexDigits,
          )}.`,
          tone: p.rw === 'write' ? 'var(--write)' : 'var(--read)',
        };
      }
      if (!sig.refreshEnabled) {
        return {
          text: `${prefix}IDLE — refresh is off; untouched rows corrupt at age ${config.retentionLimitCycles + 1}.`,
          tone: 'var(--danger)',
        };
      }
      return {
        text: `${prefix}IDLE — controller is ready; next refresh in ${refresh.countdown} cycles.`,
        tone: 'var(--accent)',
      };
    }

    case 'MODE_SET': {
      const word = encodeModeRegister(state.modeRegister);
      return {
        text: `${prefix}MODE REGISTER SET — all four command pins are low; A = 0x${formatHex(
          word,
          3,
        )} loads burst length ${state.modeRegister.burstLength} and CAS latency ${state.modeRegister.casLatency}.`,
        tone: 'var(--ok)',
      };
    }

    case 'ACTIVE': {
      if (!t) break;
      return {
        text: `${prefix}ACTIVE — RAS_n falls with row ${rowHex(state, t.row)} on A; the row decoder opens that word line for the burst.`,
        tone: 'var(--row)',
      };
    }

    case 'ROW_WAIT': {
      if (!t) break;
      return {
        text: `${prefix}ROW_WAIT — NOP while tRCD counts down (${fsm.elapsed}/${fsm.duration}); the ${t.rw.toUpperCase()} command follows.`,
        tone: 'var(--row)',
      };
    }

    case 'COL_CMD': {
      if (!t) break;
      return t.rw === 'write'
        ? {
            text: `${prefix}WRITE — CAS_n and WE_n fall with column ${colHex(state, t.col)} on A; the controller drives 0x${formatHex(
              t.data,
              derived.dataHexDigits,
            )} for ${t.burstLength} beats starting on this edge.`,
            tone: 'var(--write)',
          }
        : {
            text: `${prefix}READ — CAS_n falls with column ${colHex(state, t.col)} on A; the first data beat appears after CAS latency ${t.casLatency}.`,
            tone: 'var(--read)',
          };
    }

    case 'CAS_WAIT': {
      if (!t) break;
      return {
        text: `${prefix}CAS_WAIT — NOP while CAS latency counts down (${fsm.elapsed}/${fsm.duration}); the column pipeline fetches cols ${t.col}–${
          (t.col + t.burstLength - 1) % derived.colCount
        }.`,
        tone: 'var(--read)',
      };
    }

    case 'DATA': {
      if (!t) break;
      const beat = sig.dataBus.beat ?? t.beatsDone;
      if (t.rw === 'write') {
        return {
          text: `${prefix}DATA — write beat ${beat}/${t.burstLength}: controller drives 0x${formatHex(
            t.data,
            derived.dataHexDigits,
          )} on D for column ${sig.addressBus.value ?? t.col}; the column counter advances each beat.`,
          tone: 'var(--write)',
        };
      }
      const value = sig.dataBus.value ?? t.readData ?? 0;
      const col = sig.addressBus.value ?? t.col;
      return {
        text: `${prefix}DATA — read beat ${beat}/${t.burstLength}: SDRAM drives 0x${formatHex(
          value,
          derived.dataHexDigits,
        )} from (row ${t.row}, col ${col})${
          sig.dataBus.owner === 'dram' && t.dataCorrupted ? ' — CORRUPTED cell' : ''
        }.`,
        tone: t.dataCorrupted ? 'var(--danger)' : 'var(--read)',
      };
    }

    case 'PRECHARGE': {
      if (fsm.operation === 'refresh') {
        const row = refresh.currentRow ?? refresh.rowCounter;
        return {
          text: `${prefix}PRECHARGE — close refresh row ${rowHex(state, row)}; the refresh counter advances when precharge ends.`,
          tone: 'var(--refresh)',
        };
      }
      return {
        text: `${prefix}PRECHARGE — command-only cycle: RAS_n falls with A low, closing row ${t?.row ?? 0} for tRP = ${config.tRp} cycles${
          t && t.rw === 'read' ? '; the read pipeline still streams the remaining beats.' : '.'
        }`,
        tone: 'var(--accent)',
      };
    }

    case 'PRE_WAIT': {
      return {
        text: `${prefix}PRE_WAIT — NOP while tRP counts down (${fsm.elapsed}/${fsm.duration}); next edge returns the controller to IDLE.`,
        tone: 'var(--accent)',
      };
    }

    case 'AUTO_REFRESH': {
      const row = refresh.currentRow ?? refresh.rowCounter;
      return {
        text: `${prefix}AUTO REFRESH — RAS_n and CAS_n fall with refresh-counter row ${rowHex(
          state,
          row,
        )} on A; the timer reloads to ${config.refreshIntervalCycles} cycles and tRFC = ${config.tRFC} follows.`,
        tone: 'var(--refresh)',
      };
    }

    case 'REF_WAIT': {
      const row = refresh.currentRow ?? refresh.rowCounter;
      return {
        text: `${prefix}REF_WAIT — NOP for tRFC recovery (${fsm.elapsed}/${fsm.duration}); row ${rowHex(
          state,
          row,
        )} is protected and any CPU request stays latched.`,
        tone: 'var(--refresh)',
      };
    }
  }

  return {
    text: `${prefix}${fsm.state} — operation ${fsm.operation ?? 'idle'}.`,
    tone: 'var(--accent)',
  };
}
