import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  CONFIG_LIMITS,
  DEFAULT_CONFIG,
  deriveConfig,
  validateConfig,
  type BurstLength,
  type DramConfig,
  type ValidationIssue,
} from '../../core';
import type { SimulatorController } from '../useSimulator';

type FieldKey = keyof DramConfig;
type Draft = Record<FieldKey, string>;
type ErrorMap = Partial<Record<FieldKey, string>>;

function draftFromConfig(config: DramConfig): Draft {
  return {
    rowBits: String(config.rowBits),
    colBits: String(config.colBits),
    dataBits: String(config.dataBits),
    tRcd: String(config.tRcd),
    casLatency: String(config.casLatency),
    burstLength: String(config.burstLength),
    tRas: String(config.tRas),
    tRp: String(config.tRp),
    tRFC: String(config.tRFC),
    refreshIntervalCycles: String(config.refreshIntervalCycles),
    retentionLimitCycles: String(config.retentionLimitCycles),
    clockPeriodNs: String(config.clockPeriodNs),
  };
}

function parseNumber(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? Number.NaN : Number(trimmed);
}

function draftToConfig(draft: Draft): DramConfig {
  return {
    rowBits: parseNumber(draft.rowBits),
    colBits: parseNumber(draft.colBits),
    dataBits: parseNumber(draft.dataBits),
    tRcd: parseNumber(draft.tRcd),
    casLatency: parseNumber(draft.casLatency),
    burstLength: parseNumber(draft.burstLength) as BurstLength,
    tRas: parseNumber(draft.tRas),
    tRp: parseNumber(draft.tRp),
    tRFC: parseNumber(draft.tRFC),
    refreshIntervalCycles: parseNumber(draft.refreshIntervalCycles),
    retentionLimitCycles: parseNumber(draft.retentionLimitCycles),
    clockPeriodNs: parseNumber(draft.clockPeriodNs),
  };
}

function issuesToMap(issues: ValidationIssue[]): ErrorMap {
  const map: ErrorMap = {};
  for (const issue of issues) {
    map[issue.field] = map[issue.field] ? `${map[issue.field]} ${issue.message}` : issue.message;
  }
  return map;
}

interface NumberFieldProps {
  id: string;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint: string;
  min?: number;
  max?: number;
  step?: number;
  inputMode?: 'numeric' | 'decimal';
}

function NumberField({
  id,
  label,
  unit,
  value,
  onChange,
  error,
  hint,
  min,
  max,
  step = 1,
  inputMode = 'numeric',
}: NumberFieldProps) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-ink">
          {label}
        </label>
        <span className="font-mono text-[10px] text-ink-faint">{unit}</span>
      </div>
      <input
        id={id}
        type="number"
        className={`input ${error ? 'input-error' : ''}`}
        value={value}
        min={min}
        max={max}
        step={step}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-help`}
        spellCheck={false}
        autoComplete="off"
      />
      <p
        id={`${id}-help`}
        className={`mt-1.5 text-[10.5px] leading-snug ${error ? 'text-danger' : 'text-ink-faint'}`}
        role={error ? 'alert' : undefined}
      >
        {error ?? hint}
      </p>
    </div>
  );
}

const KEPT_DATA_BITS = DEFAULT_CONFIG.dataBits;

export function TimingSettings({ sim }: { sim: SimulatorController }) {
  const activeConfig = sim.state.config;
  const [draft, setDraft] = useState<Draft>(() => draftFromConfig(activeConfig));
  const [errors, setErrors] = useState<ErrorMap>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Re-sync the form whenever a new configuration is committed (apply, preset, reset).
  useEffect(() => {
    setDraft(draftFromConfig(activeConfig));
    setErrors({});
  }, [activeConfig]);

  const update = (field: FieldKey, value: string) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setFeedback(null);
  };

  const dirty = (Object.keys(draft) as FieldKey[]).some(
    (field) => field !== 'dataBits' && draft[field] !== String(activeConfig[field]),
  );

  // Derived numbers for hints; invalid intermediate drafts fall back to safe parses.
  const parsed = useMemo(
    () => draftToConfig({ ...draft, dataBits: String(KEPT_DATA_BITS) }),
    [draft],
  );
  const safeTcd = Number.isFinite(parsed.tRcd) ? Math.max(0, parsed.tRcd) : 0;
  const minTRas = safeTcd + 1;

  const candidateValid = useMemo(() => validateConfig(parsed).length === 0, [parsed]);

  const preview = useMemo(() => {
    const config = candidateValid ? parsed : activeConfig;
    const derived = deriveConfig(config);
    return {
      rowCount: derived.rowCount,
      colCount: derived.colCount,
      addressBits: derived.addressBits,
      tRC: derived.access.tRC,
      // ACTIVE (offset 0) through the IDLE edge at offset tRC = tRC + 1 cycles.
      accessLatency: derived.access.idleOffset + 1,
      refreshDuration: config.tRFC + 1,
      sweep: config.refreshIntervalCycles * derived.rowCount,
      interval: config.refreshIntervalCycles,
      retention: config.retentionLimitCycles,
      usingActive: !candidateValid,
    };
  }, [activeConfig, candidateValid, parsed]);

  const apply = () => {
    const candidate: DramConfig = {
      ...parsed,
      dataBits: activeConfig.dataBits,
    };
    const issues = validateConfig(candidate);
    if (issues.length > 0) {
      setErrors(issuesToMap(issues));
      setFeedback({ ok: false, text: 'Not applied — fix the highlighted fields first.' });
      return;
    }
    const result = sim.applyConfig(candidate);
    if (result.length > 0) {
      setErrors(issuesToMap(result));
      setFeedback({ ok: false, text: 'Not applied — fix the highlighted fields first.' });
      return;
    }
    setErrors({});
    setFeedback({
      ok: true,
      text: 'Applied. The controller, timers and memory were reset with the new configuration.',
    });
  };

  const loadDefaults = () => {
    setDraft(draftFromConfig(DEFAULT_CONFIG));
    setErrors({});
    setFeedback(null);
  };

  const geoValues = Array.from(
    { length: CONFIG_LIMITS.gridBits.max - CONFIG_LIMITS.gridBits.min + 1 },
    (_, index) => CONFIG_LIMITS.gridBits.min + index,
  );

  return (
    <div className="drawer-pane space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {dirty && (
          <span className="chip chip-tone" style={{ '--chip-tone': 'var(--row)' } as CSSProperties}>
            unapplied changes
          </span>
        )}
        <span className="chip">
          data bus <span className="font-mono text-ink">{KEPT_DATA_BITS}-bit</span>
        </span>
      </div>
      <p className="text-[11.5px] leading-relaxed text-ink-muted">
        Every parameter is validated before it is committed. Applying a new configuration stops
        the clock and resets the simulation; the memory array is re-initialized with zeros. The
        mode register powers up at BL4 / CL2 and receives a MODE REGISTER SET command before the
        first access when the burst length or CAS latency differs.
      </p>

      {/* Geometry */}
      <div className="panel-inset p-3.5">
        <div className="eyebrow mb-2">Array geometry</div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <label htmlFor="cfg-rowBits" className="text-xs font-semibold text-ink">
                Row bits
              </label>
              <span className="font-mono text-[10px] text-ink-faint">row address</span>
            </div>
            <select
              id="cfg-rowBits"
              className={`select w-full ${errors.rowBits ? 'input-error' : ''}`}
              value={draft.rowBits}
              onChange={(event) => update('rowBits', event.target.value)}
              aria-invalid={Boolean(errors.rowBits)}
            >
              {geoValues.map((bits) => (
                <option key={bits} value={bits}>
                  {bits} bits → {1 << bits} rows
                </option>
              ))}
            </select>
            <p className={`mt-1.5 text-[10.5px] leading-snug ${errors.rowBits ? 'text-danger' : 'text-ink-faint'}`}>
              {errors.rowBits ??
                `row = A[${Math.max(preview.addressBits - 1, Number(draft.colBits) || 0)}:${Number(draft.colBits) || 0}] (high bits)`}
            </p>
          </div>
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <label htmlFor="cfg-colBits" className="text-xs font-semibold text-ink">
                Column bits
              </label>
              <span className="font-mono text-[10px] text-ink-faint">column address</span>
            </div>
            <select
              id="cfg-colBits"
              className={`select w-full ${errors.colBits ? 'input-error' : ''}`}
              value={draft.colBits}
              onChange={(event) => update('colBits', event.target.value)}
              aria-invalid={Boolean(errors.colBits)}
            >
              {geoValues.map((bits) => (
                <option key={bits} value={bits}>
                  {bits} bits → {1 << bits} columns
                </option>
              ))}
            </select>
            <p className={`mt-1.5 text-[10.5px] leading-snug ${errors.colBits ? 'text-danger' : 'text-ink-faint'}`}>
              {errors.colBits ??
                `col = A[${Math.max(0, (Number(draft.colBits) || 1) - 1)}:0] (low bits)`}
            </p>
          </div>
          <div className="col-span-2 flex flex-col justify-center rounded-lg border border-line bg-panel px-3 py-2.5">
            <div className="eyebrow">Array preview</div>
            <div className="mt-1 font-mono text-sm font-semibold text-ink">
              {preview.rowCount} rows × {preview.colCount} cols × {KEPT_DATA_BITS} bits
              <span className="text-ink-faint"> = </span>
              {preview.rowCount * preview.colCount} cells
            </div>
            <p className="mt-1 text-[11px] leading-snug text-ink-muted">
              Address bus: <span className="font-mono">{preview.addressBits}</span> bits (row = high{' '}
              {draft.rowBits || '?'} bits, column = low {draft.colBits || '?'} bits). A burst wraps
              within the row when it runs past the last column.
            </p>
          </div>
        </div>
      </div>

      {/* Access timing */}
      <div className="panel-inset p-3.5">
        <div className="eyebrow mb-2">Burst &amp; access timing (clock cycles)</div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
          <NumberField
            id="cfg-tRcd"
            label="tRCD"
            unit="cycles"
            value={draft.tRcd}
            onChange={(value) => update('tRcd', value)}
            error={errors.tRcd}
            hint="ACTIVE → READ/WRITE delay (≥ 1)"
            min={CONFIG_LIMITS.tRcd.min}
            max={CONFIG_LIMITS.tRcd.max}
          />
          <NumberField
            id="cfg-casLatency"
            label="CAS latency"
            unit="cycles"
            value={draft.casLatency}
            onChange={(value) => update('casLatency', value)}
            error={errors.casLatency}
            hint="READ command → first data beat (≥ 1)"
            min={CONFIG_LIMITS.casLatency.min}
            max={CONFIG_LIMITS.casLatency.max}
          />
          <div className="min-w-0">
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <label htmlFor="cfg-burstLength" className="text-xs font-semibold text-ink">
                Burst length
              </label>
              <span className="font-mono text-[10px] text-ink-faint">mode register</span>
            </div>
            <select
              id="cfg-burstLength"
              className={`select w-full ${errors.burstLength ? 'input-error' : ''}`}
              value={draft.burstLength}
              onChange={(event) => update('burstLength', event.target.value)}
              aria-invalid={Boolean(errors.burstLength)}
            >
              <option value="4">BL4 → 4 beats</option>
              <option value="8">BL8 → 8 beats</option>
            </select>
            <p
              className={`mt-1.5 text-[10.5px] leading-snug ${errors.burstLength ? 'text-danger' : 'text-ink-faint'}`}
            >
              {errors.burstLength ?? 'Loaded via MODE REGISTER SET before the first access'}
            </p>
          </div>
          <NumberField
            id="cfg-tRas"
            label="tRAS"
            unit="cycles"
            value={draft.tRas}
            onChange={(value) => update('tRas', value)}
            error={errors.tRas}
            hint={`≥ tRCD + 1 = ${minTRas} so PRECHARGE follows the column command`}
            min={CONFIG_LIMITS.tRas.min}
            max={CONFIG_LIMITS.tRas.max}
          />
          <NumberField
            id="cfg-tRp"
            label="tRP"
            unit="cycles"
            value={draft.tRp}
            onChange={(value) => update('tRp', value)}
            error={errors.tRp}
            hint="PRECHARGE duration (≥ 1)"
            min={CONFIG_LIMITS.tRp.min}
            max={CONFIG_LIMITS.tRp.max}
          />
          <NumberField
            id="cfg-tRFC"
            label="tRFC"
            unit="cycles"
            value={draft.tRFC}
            onChange={(value) => update('tRFC', value)}
            error={errors.tRFC}
            hint="AUTO REFRESH recovery (≥ 2)"
            min={CONFIG_LIMITS.tRFC.min}
            max={CONFIG_LIMITS.tRFC.max}
          />
        </div>
        <p className="mt-3 text-[10.5px] leading-snug text-ink-faint">
          Row cycle tRC = max(tRAS + tRP, tRCD + CL + BL). Writes drive data with the WRITE command
          (write latency 0); reads deliver data after CL cycles. PRECHARGE can overlap the tail of a
          read burst while the pipeline keeps streaming beats. ACK pulses once on the last beat.
        </p>
      </div>

      {/* Refresh timing */}
      <div className="panel-inset p-3.5">
        <div className="eyebrow mb-2">Refresh, retention &amp; clock</div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
          <NumberField
            id="cfg-refreshInterval"
            label="Refresh interval"
            unit="cycles"
            value={draft.refreshIntervalCycles}
            onChange={(value) => update('refreshIntervalCycles', value)}
            error={errors.refreshIntervalCycles}
            hint="Cycles between AUTO REFRESH requests (≥ 1)"
            min={CONFIG_LIMITS.refreshIntervalCycles.min}
            max={CONFIG_LIMITS.refreshIntervalCycles.max}
          />
          <NumberField
            id="cfg-retention"
            label="Retention limit"
            unit="cycles"
            value={draft.retentionLimitCycles}
            onChange={(value) => update('retentionLimitCycles', value)}
            error={errors.retentionLimitCycles}
            hint="Unrefreshed row corrupts at limit + 1"
            min={CONFIG_LIMITS.retentionLimitCycles.min}
            max={CONFIG_LIMITS.retentionLimitCycles.max}
          />
          <NumberField
            id="cfg-clock"
            label="Clock period"
            unit="ns"
            value={draft.clockPeriodNs}
            onChange={(value) => update('clockPeriodNs', value)}
            error={errors.clockPeriodNs}
            hint="tCLK; 7.5 ns ≈ 133 MHz · display and math only"
            min={CONFIG_LIMITS.clockPeriodNs.min}
            max={CONFIG_LIMITS.clockPeriodNs.max}
            step={0.001}
            inputMode="decimal"
          />
        </div>
      </div>

      {/* Derived summary */}
      <div className="panel-inset flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3.5 py-2.5 text-[11.5px] text-ink-muted">
        <span>
          Row cycle tRC:{' '}
          <span className="font-mono font-bold text-ink">{preview.tRC} cycles</span>
        </span>
        <span>
          ACTIVE → IDLE:{' '}
          <span className="font-mono font-bold text-ink">{preview.accessLatency} cycles</span>
        </span>
        <span>
          Refresh AUTO REFRESH → IDLE:{' '}
          <span className="font-mono font-bold text-ink">{preview.refreshDuration} cycles</span>
        </span>
        <span>
          Full sweep of {preview.rowCount} rows:{' '}
          <span className="font-mono font-bold text-ink">{preview.sweep} cycles</span>
          <span className="text-ink-faint"> (interval × rows)</span>
        </span>
        {preview.sweep > preview.retention && (
          <span className="font-semibold text-danger">
            Sweep exceeds retention ({preview.retention}) — some rows will corrupt even with
            refresh ON.
          </span>
        )}
        {preview.usingActive && (
          <span className="text-ink-faint">preview uses the active valid config</span>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
        <button type="button" className="btn btn-primary" onClick={apply}>
          Apply &amp; reset
        </button>
        <button type="button" className="btn btn-ghost" onClick={loadDefaults}>
          Load defaults
        </button>
        <span
          className="text-[11.5px] leading-snug"
          style={{
            color: feedback ? (feedback.ok ? 'var(--ok)' : 'var(--danger)') : 'var(--text-faint)',
          }}
          role="status"
        >
          {feedback
            ? feedback.text
            : dirty
              ? 'Press “Apply & reset” to commit the edited values.'
              : 'Values match the active configuration.'}
        </span>
      </div>
    </div>
  );
}
