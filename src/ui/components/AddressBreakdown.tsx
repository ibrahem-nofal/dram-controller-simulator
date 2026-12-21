import type { CSSProperties } from 'react';
import {
  deriveConfig,
  formatBinary,
  formatHex,
  getMaStageLabel,
  getSelectedCell,
  splitAddress,
} from '../../core';
import type { SimState } from '../../core';

interface AddressBreakdownProps {
  state: SimState;
  /** Parsed value of the address input field, or null when the field is invalid. */
  inputAddress: number | null;
}

export function AddressBreakdown({ state, inputAddress }: AddressBreakdownProps) {
  const config = state.config;
  const derived = deriveConfig(config);
  const selected = getSelectedCell(state);
  const address = selected ? selected.addr : (inputAddress ?? 0);
  const parts = splitAddress(address, config);
  const addressBits = derived.addressBits;

  const rowBitIndices: number[] = [];
  for (let b = config.colBits; b < addressBits; b += 1) rowBitIndices.push(b);
  const colBitIndices: number[] = [];
  for (let b = config.colBits - 1; b >= 0; b -= 1) colBitIndices.push(b);

  const sourceLabel = selected
    ? selected.source === 'active'
      ? `${selected.rw.toUpperCase()} in progress`
      : `CPU ${selected.rw.toUpperCase()} queued`
    : 'From input field';
  const sourceTone = selected
    ? selected.rw === 'write'
      ? 'var(--write)'
      : 'var(--read)'
    : 'var(--muted)';

  const renderBits = (indices: number[], tone: 'row' | 'col') => (
    <div className="flex flex-wrap gap-1">
      {indices.map((bit) => {
        const one = ((address >>> bit) & 1) === 1;
        return (
          <div key={bit} className="flex w-7 flex-col items-center gap-1">
            <span
              className="flex h-8 w-full items-center justify-center rounded-lg border font-mono text-sm font-bold transition-colors"
              style={
                one
                  ? {
                      backgroundColor: `var(--${tone})`,
                      borderColor: `var(--${tone})`,
                      color: tone === 'row' ? '#1a1203' : '#031512',
                    }
                  : {
                      backgroundColor: 'var(--panel)',
                      borderColor: `color-mix(in srgb, var(--${tone}) 42%, var(--border))`,
                      color: `var(--${tone})`,
                    }
              }
            >
              {one ? '1' : '0'}
            </span>
            <span className="font-mono text-[9.5px] text-ink-faint">{bit}</span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="drawer-pane space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="chip chip-tone"
          style={{ '--chip-tone': sourceTone } as CSSProperties}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: sourceTone }} />
          {sourceLabel}
        </span>
        <span className="chip">
          address bus <span className="font-mono text-ink">{addressBits}-bit</span>
        </span>
      </div>

      <div className="panel-inset flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3.5 py-3">
        <div>
          <div className="eyebrow">Address</div>
          <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-ink">
            0x{formatHex(address, derived.addressHexDigits)}
          </div>
        </div>
        <div className="text-right">
          <div className="eyebrow">Binary A[{addressBits - 1}:0]</div>
          <div className="mt-1 font-mono text-sm font-semibold tracking-[0.14em] text-ink-muted">
            {formatBinary(address, addressBits)}
          </div>
        </div>
        <div className="text-right">
          <div className="eyebrow">row / col</div>
          <div className="mt-1 font-mono text-sm font-semibold text-ink">
            {parts.row}
            <span className="text-ink-faint"> / </span>
            {parts.col}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-x-5 gap-y-4">
        {/* Row slice */}
        <div className="min-w-0">
          <div className="mb-1.5 flex items-baseline gap-2">
            <span
              className="text-[11px] font-bold uppercase tracking-[0.12em]"
              style={{ color: 'var(--row)' }}
            >
              Row address
            </span>
            <span className="font-mono text-[10.5px] text-ink-faint">
              A[{addressBits - 1}:{config.colBits}]
            </span>
          </div>
          {renderBits(rowBitIndices, 'row')}
        </div>

        {/* Column slice */}
        <div className="min-w-0">
          <div className="mb-1.5 flex items-baseline gap-2">
            <span
              className="text-[11px] font-bold uppercase tracking-[0.12em]"
              style={{ color: 'var(--col)' }}
            >
              Column address
            </span>
            <span className="font-mono text-[10.5px] text-ink-faint">
              A[{config.colBits - 1}:0]
            </span>
          </div>
          {renderBits(colBitIndices, 'col')}
        </div>
      </div>

      <div className="grid gap-2">
        <div
          className="rounded-xl border px-3.5 py-2.5"
          style={{
            borderColor: 'color-mix(in srgb, var(--row) 32%, var(--border))',
            backgroundColor: 'var(--row-soft)',
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span
              className="text-[10px] font-bold uppercase tracking-[0.14em]"
              style={{ color: 'var(--row)' }}
            >
              Row = {parts.row}
            </span>
            <span className="font-mono text-[10.5px] text-ink-muted">
              {formatBinary(parts.row, config.rowBits)}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-ink-muted">
            Selects wordline <span className="font-mono text-ink">{parts.row}</span> of{' '}
            {derived.rowCount}: the row address is driven on{' '}
            <span className="font-mono">A(11:0)</span> during the one-cycle ACTIVE command
            (RAS_n low) and latched by the row address latches.
          </p>
        </div>
        <div
          className="rounded-xl border px-3.5 py-2.5"
          style={{
            borderColor: 'color-mix(in srgb, var(--col) 32%, var(--border))',
            backgroundColor: 'var(--col-soft)',
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span
              className="text-[10px] font-bold uppercase tracking-[0.14em]"
              style={{ color: 'var(--col)' }}
            >
              Column = {parts.col}
            </span>
            <span className="font-mono text-[10.5px] text-ink-muted">
              {formatBinary(parts.col, config.colBits)}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-ink-muted">
            Selects bitline / column <span className="font-mono text-ink">{parts.col}</span> of{' '}
            {derived.colCount}: the starting column is driven on{' '}
            <span className="font-mono">A(11:0)</span> with the READ/WRITE command (CAS_n low).
            The column address counter then supplies the following {config.burstLength - 1}{' '}
            columns of the BL{config.burstLength} burst.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex items-center gap-2 text-[11.5px] text-ink-muted">
          <span className="eyebrow">A(11:0) now</span>
          <span
            className={`chip font-mono ${state.signals.addressBus.valid ? '!border-accent !text-accent' : ''}`}
          >
            {state.signals.addressBus.valid
              ? `0x${formatHex(state.signals.addressBus.value ?? 0, derived.addressHexDigits)} (${state.signals.addressBus.value ?? 0}) · ${getMaStageLabel(state)}`
              : '— released'}
          </span>
        </div>
        <code className="font-mono text-[10.5px] text-ink-faint">
          row = (A &gt;&gt; {config.colBits}) &amp; {(1 << config.rowBits) - 1}; col = A &amp;{' '}
          {(1 << config.colBits) - 1}
        </code>
      </div>
    </div>
  );
}
