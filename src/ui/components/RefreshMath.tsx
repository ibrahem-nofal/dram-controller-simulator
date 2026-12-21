import type { CSSProperties } from 'react';
import { deriveConfig, PRESETS, type PresetInfo } from '../../core';
import { formatDurationNs } from '../format';
import type { SimulatorController } from '../useSimulator';
import { AlertIcon, RefreshIcon } from './icons';

const PRESET_TONE: Record<PresetInfo['accent'], string> = {
  write: 'var(--write)',
  read: 'var(--read)',
  refresh: 'var(--refresh)',
  danger: 'var(--danger)',
};

/** Drawer pane: refresh switch, refresh timing math and the guided scenario guide. */
export function RefreshMath({ sim }: { sim: SimulatorController }) {
  const { state } = sim;
  const config = state.config;
  const derived = deriveConfig(config);
  const intervalNs = config.refreshIntervalCycles * config.clockPeriodNs;
  const sweepNs = intervalNs * derived.rowCount;
  const retentionNs = (config.retentionLimitCycles + 1) * config.clockPeriodNs;
  const sweepTooLong = config.refreshIntervalCycles * derived.rowCount > config.retentionLimitCycles;

  return (
    <div className="drawer-pane space-y-4">
      {/* Automatic refresh */}
      <section className="panel-inset p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span
              className="mt-0.5 inline-flex h-8 w-8 flex-none items-center justify-center rounded-lg border"
              style={{
                color: sim.refreshEnabled ? 'var(--refresh)' : 'var(--danger)',
                borderColor: sim.refreshEnabled
                  ? 'color-mix(in srgb, var(--refresh) 45%, transparent)'
                  : 'color-mix(in srgb, var(--danger) 45%, transparent)',
                backgroundColor: sim.refreshEnabled ? 'var(--refresh-soft)' : 'var(--danger-soft)',
              }}
            >
              {sim.refreshEnabled ? <RefreshIcon size={16} /> : <AlertIcon size={16} />}
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[13px] font-bold text-ink">Automatic refresh</h3>
                <span
                  className="chip chip-tone !py-0.5 !text-[10px]"
                  style={
                    { '--chip-tone': sim.refreshEnabled ? 'var(--refresh)' : 'var(--danger)' } as CSSProperties
                  }
                >
                  {sim.refreshEnabled ? 'ENABLED' : 'DISABLED'}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                {sim.refreshEnabled
                  ? `A refresh is requested every ${config.refreshIntervalCycles} cycles. Pending refreshes win over the CPU in IDLE but never interrupt an access.`
                  : `The timer is paused and pending requests are cancelled. Untouched rows corrupt at age ${config.retentionLimitCycles + 1}; a running refresh still finishes.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={sim.refreshEnabled}
            aria-label="Toggle automatic refresh"
            className="switch mt-1"
            data-checked={sim.refreshEnabled}
            onClick={() => sim.toggleRefresh(!sim.refreshEnabled)}
            title={
              sim.refreshEnabled
                ? 'Turn automatic refresh off to demonstrate data loss'
                : 'Turn automatic refresh back on'
            }
          >
            <span className="switch-thumb" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-line bg-panel px-2.5 py-1.5">
            <div className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-ink-faint">
              Countdown
            </div>
            <div className="font-mono text-[12px] font-semibold text-ink">
              {sim.refreshEnabled
                ? state.refresh.pending
                  ? 'pending'
                  : `${state.refresh.countdown} cyc`
                : 'paused'}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-panel px-2.5 py-1.5">
            <div className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-ink-faint">
              Refreshes done
            </div>
            <div className="font-mono text-[12px] font-semibold text-ink">
              {state.refresh.refreshesCompleted}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-panel px-2.5 py-1.5">
            <div className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-ink-faint">
              Next row
            </div>
            <div className="font-mono text-[12px] font-semibold text-ink">
              {state.refresh.rowCounter} / {derived.rowCount}
            </div>
          </div>
        </div>
      </section>

      {/* Real-world calculation */}
      <section className="panel-inset p-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ink">Real-world refresh math</h3>
          <span className="chip !py-0.5 !text-[10px]">64 ms retention · 4096 rows · 7.5 ns clock</span>
        </div>
        <div className="mt-2.5 grid gap-2">
          <div className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-[11px] leading-relaxed text-ink">
            <div>
              <span className="text-ink-faint">64 ms / 4096 rows = </span>15.625 µs
            </div>
            <div>
              <span className="text-ink-faint">15.625 µs / 7.5 ns = </span>2083.33
            </div>
            <div>
              <span className="text-ink-faint">→ rounded down = </span>
              <strong className="text-refresh">2083 cycles</strong>
            </div>
            <div>
              <span className="text-ink-faint">2083 × 7.5 ns = </span>15.6225 µs → 4096-row sweep ≈ 63.99 ms
            </div>
          </div>
          <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            Each of the 4096 rows must get an AUTO REFRESH once per 64 ms of retention, so one
            row refresh is issued every 15.625 µs. Rounding down to 2083 clock cycles at tCLK =
            7.5 ns keeps the full sweep inside the 64 ms window: 2083 × 4096 × 7.5 ns ≈ 63.99 ms.
          </div>
        </div>
        <div className="mt-2.5 flex flex-col gap-1 text-[11px] text-ink-muted">
          <span>
            This run (interval {config.refreshIntervalCycles} cyc ={' '}
            <span className="font-mono font-semibold text-ink">{formatDurationNs(intervalNs)}</span>
            , tRFC {config.tRFC} cyc):
          </span>
          <span>
            sweep of {derived.rowCount} rows ={' '}
            <span className="font-mono font-semibold text-ink">{formatDurationNs(sweepNs)}</span> ·
            retention {config.retentionLimitCycles + 1} cyc ={' '}
            <span className="font-mono font-semibold text-ink">{formatDurationNs(retentionNs)}</span>
          </span>
        </div>
        {sweepTooLong ? (
          <p
            className="mt-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug"
            style={{
              borderColor: 'color-mix(in srgb, var(--danger) 40%, transparent)',
              backgroundColor: 'var(--danger-soft)',
              color: 'var(--danger)',
            }}
          >
            <AlertIcon size={13} className="mt-0.5 flex-none" />
            <span>
              With these settings a full sweep takes longer than retention — scrub faster or
              refresh more often, otherwise some rows corrupt even with refresh enabled.
            </span>
          </p>
        ) : (
          <p className="mt-2 text-[11px] leading-snug text-ink-faint">
            Rule of thumb: refresh interval × number of rows must stay below the retention limit
            (here {config.refreshIntervalCycles} × {derived.rowCount} ={' '}
            {config.refreshIntervalCycles * derived.rowCount} ≤ {config.retentionLimitCycles + 1}).
          </p>
        )}
      </section>

      {/* Guided scenarios */}
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ink">Guided scenarios</h3>
          <span className="text-[10.5px] text-ink-faint">
            each preset restores the default 16×16×8 config
          </span>
        </div>
        <div className="space-y-2">
          {PRESETS.map((preset, index) => {
            const tone = PRESET_TONE[preset.accent];
            const isActive = sim.activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => sim.runPreset(preset.id)}
                className="block w-full rounded-xl border p-2.5 text-left transition-all hover:-translate-y-0.5"
                style={{
                  borderColor: isActive ? tone : `color-mix(in srgb, ${tone} 30%, var(--border))`,
                  backgroundColor: isActive
                    ? `color-mix(in srgb, ${tone} 10%, var(--panel-2))`
                    : 'var(--panel-2)',
                }}
                title={`Run preset: ${preset.title}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em]" style={{ color: tone }}>
                    P{index + 1} · preset
                  </span>
                  {isActive && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                      style={{ color: tone, backgroundColor: `color-mix(in srgb, ${tone} 15%, transparent)` }}
                    >
                      {sim.running ? 'running' : 'paused'}
                    </span>
                  )}
                </span>
                <span className="mt-1 block text-[12.5px] font-bold leading-tight text-ink">
                  {preset.title}
                </span>
                <span
                  className="mt-0.5 block font-mono text-[10px] leading-snug"
                  style={{ color: `color-mix(in srgb, ${tone} 78%, var(--text))` }}
                >
                  {preset.tagline}
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-ink-muted">
                  {preset.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
