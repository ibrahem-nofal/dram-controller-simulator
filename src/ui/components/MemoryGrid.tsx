import type { CSSProperties } from 'react';
import {
  composeAddress,
  deriveConfig,
  formatHex,
  getBurstColumns,
  getSelectedCell,
  splitAddress,
  type SimState,
} from '../../core';
import { Panel } from './Panel';

interface MemoryGridProps {
  state: SimState;
  /** Parsed address input, used as a preview target when nothing is queued or active. */
  inputAddress: number | null;
  onPickCell?: (address: number) => void;
  expanded?: boolean;
  onExpand?: () => void;
}

interface TargetCell {
  row: number;
  col: number;
  source: 'active' | 'pending' | 'input';
  rw?: 'read' | 'write';
}

function LegendSwatch({ variant = '', label }: { variant?: string; label: string }) {
  return (
    <span className="mem-legend-item">
      <span className={`mem-swatch ${variant}`} aria-hidden />
      {label}
    </span>
  );
}

export function MemoryGrid({
  state,
  inputAddress,
  onPickCell,
  expanded = false,
  onExpand,
}: MemoryGridProps) {
  const config = state.config;
  const derived = deriveConfig(config);
  const { rowCount, colCount } = derived;

  const selected = getSelectedCell(state);
  const target: TargetCell | null = selected
    ? {
        row: selected.row,
        col: selected.col,
        source: selected.source,
        rw: selected.rw,
      }
    : inputAddress !== null
      ? (() => {
          const parts = splitAddress(inputAddress, config);
          return { row: parts.row, col: parts.col, source: 'input' as const };
        })()
      : null;

  const refreshingRow =
    state.signals.refreshing && state.refresh.currentRow !== null
      ? state.refresh.currentRow
      : null;
  const lastRefreshedRow = state.refresh.lastRefreshedRow;
  const burstColumns = new Set(getBurstColumns(state));
  const burstActive =
    burstColumns.size > 0 &&
    (state.fsm.operation === 'read' || state.fsm.operation === 'write') &&
    state.fsm.state !== 'IDLE';
  const corruptedCells = state.memory.reduce(
    (sum, row) => sum + row.filter((cell) => cell.corrupted).length,
    0,
  );
  const retention = config.retentionLimitCycles;
  const valueDigits = derived.dataHexDigits;

  const targetTone =
    target?.source === 'active'
      ? target.rw === 'write'
        ? 'var(--write)'
        : 'var(--read)'
      : 'var(--accent)';

  const targetLabel = target
    ? target.source === 'input'
      ? `preview R${target.row}·C${target.col}`
      : `${target.source === 'active' ? (target.rw === 'write' ? 'WR' : 'RD') : 'queued'} R${target.row}·C${target.col}`
    : 'no target';

  return (
    <Panel
      index="03"
      title="Memory array"
      titleId="panel-title-memory"
      expanded={expanded}
      onExpand={onExpand}
      accent={target?.source === 'active' ? targetTone : 'var(--accent)'}
      meta={
        <>
          <span
            className="chip chip-xs chip-tone chip-hide-sm"
            style={{ '--chip-tone': targetTone } as CSSProperties}
          >
            {targetLabel}
          </span>
          {burstActive && (
            <span
              className="chip chip-xs chip-tone chip-hide-md"
              style={{ '--chip-tone': targetTone } as CSSProperties}
              title={`Burst window BL${state.transaction?.burstLength ?? config.burstLength}: columns ${[...burstColumns].join(', ')} wrapped within row ${state.transaction?.row ?? '?'}`}
            >
              BL{state.transaction?.burstLength ?? config.burstLength} · cols{' '}
              {[...burstColumns].sort((a, b) => a - b).join(', ')}
            </span>
          )}
          {corruptedCells > 0 && (
            <span
              className="chip chip-xs chip-tone"
              style={{ '--chip-tone': 'var(--danger)' } as CSSProperties}
            >
              {corruptedCells} corrupt
            </span>
          )}
        </>
      }
      bodyClassName="gap-1.5 px-1.5 pb-1.5 pt-1"
    >
      {/* Scrollable grid fills the panel; only scrolls internally for large custom arrays. */}
      <div className="mem-scroll scroll-slim">
        <div
          className="mem-grid"
          style={
            {
              gridTemplateColumns: `var(--mem-head) repeat(${colCount}, minmax(11px, 1fr))`,
              gridTemplateRows: `var(--mem-top) repeat(${rowCount}, minmax(11px, 1fr))`,
            } as CSSProperties
          }
          role="grid"
          aria-label={`Memory array with ${rowCount} rows and ${colCount} columns`}
        >
          {/* Header row: column indices */}
          <div className="mem-corner" aria-hidden>
            r\c
          </div>
          {Array.from({ length: colCount }, (_, col) => {
            const colSelected = target?.col === col;
            const colBurst = burstActive && burstColumns.has(col);
            return (
              <div
                key={`ch-${col}`}
                className={`mem-colhead ${colSelected ? 'is-target' : ''} ${colBurst ? 'is-burst' : ''}`}
                title={`Column ${col}${colSelected ? ' — target column (col address)' : ''}${colBurst ? ' — inside the active burst window' : ''}`}
              >
                {col}
              </div>
            );
          })}

          {/* Rows */}
          {state.memory.map((row, r) => {
            const age = state.rowAges[r] ?? 0;
            const rowCorrupted = row.some((cell) => cell.corrupted);
            const rowSelected = target?.row === r;
            const inBurstRow = burstActive && rowSelected && target?.source === 'active';
            const rowRefreshing = refreshingRow === r;
            const rowLastRefreshed = lastRefreshedRow === r;
            const ageClass = rowCorrupted || age >= retention
              ? 'is-danger'
              : age >= retention * 0.75
                ? 'is-warn'
                : '';

            return (
              <div key={`row-${r}`} className="contents" role="row">
                {/* Row header: index + age */}
                <div
                  className={`mem-rowhead ${rowRefreshing ? 'is-refreshing' : ''} ${
                    rowSelected ? 'is-target' : ''
                  } ${rowLastRefreshed && !rowRefreshing ? 'is-last-refresh' : ''} ${
                    rowCorrupted ? 'is-corrupt' : ''
                  }`}
                  title={`Row ${r} · age ${age} cycles since last refresh or access${rowCorrupted ? ' · contains corrupted cells' : ''}`}
                >
                  <span className="mem-rowhead-id">R{r}</span>
                  <span className={`mem-rowhead-age ${ageClass}`}>{age}</span>
                </div>

                {row.map((cell, c) => {
                  const classes = ['mem-cell'];
                  if (cell.value === 0) classes.push('mem-cell-zero');
                  if (rowSelected) classes.push('mem-cell-row');
                  if (target?.col === c) classes.push('mem-cell-col');
                  if (inBurstRow && burstColumns.has(c)) classes.push('mem-cell-burst');
                  if (rowRefreshing) classes.push('mem-cell-refresh');
                  if (rowLastRefreshed && !rowRefreshing) classes.push('mem-cell-last-refresh');
                  const isTarget = rowSelected && target?.col === c;
                  if (isTarget && target?.source !== 'input') classes.push('mem-cell-selected');
                  else if (isTarget) classes.push('mem-cell-preview');
                  if (cell.corrupted) classes.push('mem-cell-corrupt');

                  const addr = composeAddress(r, c, config);
                  const valueText = formatHex(cell.value, valueDigits);
                  const ariaLabel = `Row ${r}, column ${c}, address 0x${formatHex(addr, derived.addressHexDigits)}, value 0x${valueText}${cell.corrupted ? ', corrupted' : ''}`;
                  const title = `${ariaLabel} · row age ${age}${cell.corrupted ? ' · data lost (write to repair)' : ''}`;

                  return (
                    <button
                      key={`c-${r}-${c}`}
                      type="button"
                      className={classes.join(' ')}
                      style={
                        isTarget && target?.source !== 'input'
                          ? ({ '--cell-tone': targetTone } as CSSProperties)
                          : undefined
                      }
                      title={title}
                      aria-label={ariaLabel}
                      onClick={() => onPickCell?.(addr)}
                    >
                      {valueText}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="mem-legend">
        <LegendSwatch variant="mem-cell-row" label="row" />
        <LegendSwatch variant="mem-cell-col" label="col" />
        <LegendSwatch variant="mem-cell-burst" label="burst window" />
        <LegendSwatch variant="mem-cell-selected mem-legend-active" label="target" />
        <LegendSwatch variant="mem-cell-preview" label="preview" />
        <LegendSwatch variant="mem-cell-refresh" label="refresh" />
        <LegendSwatch variant="mem-cell-corrupt" label="corrupt" />
        <span className="mem-legend-hint">A(11:0) · D(7:0) · click = copy</span>
      </div>
    </Panel>
  );
}
