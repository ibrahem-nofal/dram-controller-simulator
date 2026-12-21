import { useState } from 'react';
import type { CSSProperties } from 'react';
import { deriveConfig } from '../../core';
import type { SimState } from '../../core';
import { CheckIcon, ClockIcon, RefreshIcon, SlidersIcon } from './icons';

function parsePositive(text: string): number {
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : Number.NaN;
}

function mbps(bytes: number, ns: number): number {
  if (!Number.isFinite(bytes) || !Number.isFinite(ns) || ns <= 0) return Number.NaN;
  return (bytes * 1000) / ns;
}

function fmt(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function fmtInt(value: number): string {
  return Number.isFinite(value) ? String(Math.floor(value + 1e-9)) : '—';
}

interface NumInputProps {
  id: string;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  step?: number;
  hint?: string;
}

function NumInput({ id, label, unit, value, onChange, step = 1, hint }: NumInputProps) {
  return (
    <label htmlFor={id} className="calc-field">
      <span className="calc-field-label">
        {label}
        <span className="calc-field-unit">{unit}</span>
      </span>
      <input
        id={id}
        type="number"
        className="input calc-input"
        value={value}
        step={step}
        min={0}
        inputMode="decimal"
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      {hint && <span className="calc-field-hint">{hint}</span>}
    </label>
  );
}

function ResultCard({
  label,
  value,
  unit,
  formula,
  tone,
  active = false,
}: {
  label: string;
  value: string;
  unit: string;
  formula: string;
  tone: string;
  active?: boolean;
}) {
  return (
    <div
      className={`calc-result ${active ? 'is-highlight' : ''}`}
      style={{ '--calc-tone': tone } as CSSProperties}
    >
      <div className="calc-result-label">{label}</div>
      <div className="calc-result-value">
        {value}
        <span>{unit}</span>
      </div>
      <div className="calc-result-formula">{formula}</div>
    </div>
  );
}

function CalcReset({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="calc-reset" onClick={onClick}>
      Reset defaults
    </button>
  );
}

// ---------------------------------------------------------------------------
// Byte-rate calculator
// ---------------------------------------------------------------------------

const BYTE_DEFAULTS = {
  tClk: '7.5',
  dramAccess: '60',
  bl4Cycles: '8',
  bl8Cycles: '12',
  rowBytes: '2048',
  rowOverhead: '4',
};

type ByteDraft = typeof BYTE_DEFAULTS;

function ByteRateCalc() {
  const [draft, setDraft] = useState<ByteDraft>(BYTE_DEFAULTS);
  const set = (key: keyof ByteDraft) => (value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const tClk = parsePositive(draft.tClk);
  const dramAccess = parsePositive(draft.dramAccess);
  const bl4Cycles = parsePositive(draft.bl4Cycles);
  const bl8Cycles = parsePositive(draft.bl8Cycles);
  const rowBytes = parsePositive(draft.rowBytes);
  const rowOverhead = Number.isFinite(Number(draft.rowOverhead))
    ? Math.max(0, Number(draft.rowOverhead))
    : Number.NaN;

  const basic = mbps(1, dramAccess);
  const burst4 = mbps(4, bl4Cycles * tClk);
  const burst8 = mbps(8, bl8Cycles * tClk);
  const fullRow = mbps(rowBytes, (rowBytes + rowOverhead) * tClk);

  return (
    <section className="calc-card">
      <header className="calc-head">
        <div>
          <div className="eyebrow">Calculator 01</div>
          <h3 className="calc-title">Byte rate</h3>
          <p className="calc-lead">
            How many bytes per second can each DRAM style move? One byte is transferred per
            D(7:0) data beat; the burst and row options amortise the access over more bytes.
          </p>
        </div>
        <CalcReset onClick={() => setDraft(BYTE_DEFAULTS)} />
      </header>

      <div className="calc-inputs">
        <NumInput
          id="calc-tclk"
          label="Clock period tCLK"
          unit="ns"
          value={draft.tClk}
          onChange={set('tClk')}
          step={0.1}
        />
        <NumInput
          id="calc-dram-access"
          label="Basic DRAM access"
          unit="ns"
          value={draft.dramAccess}
          onChange={set('dramAccess')}
          hint="one byte per access"
        />
        <NumInput
          id="calc-bl4-cycles"
          label="BL4 row cycle"
          unit="cycles"
          value={draft.bl4Cycles}
          onChange={set('bl4Cycles')}
          hint="tRC for burst length 4 (default 8)"
        />
        <NumInput
          id="calc-bl8-cycles"
          label="BL8 row cycle"
          unit="cycles"
          value={draft.bl8Cycles}
          onChange={set('bl8Cycles')}
          hint="tRC for burst length 8 (default 12)"
        />
        <NumInput
          id="calc-row-bytes"
          label="Row size"
          unit="bytes"
          value={draft.rowBytes}
          onChange={set('rowBytes')}
          hint="2048-byte full row = 2^11 columns"
        />
        <NumInput
          id="calc-row-overhead"
          label="Row overhead"
          unit="cycles"
          value={draft.rowOverhead}
          onChange={set('rowOverhead')}
          hint="tRCD + CL before first beat (default 4)"
        />
      </div>

      <div className="calc-results">
        <ResultCard
          label="Basic DRAM"
          value={fmt(basic)}
          unit="MB/s"
          formula={`1 B / ${fmt(dramAccess, 1)} ns`}
          tone="var(--muted)"
        />
        <ResultCard
          label="SDRAM burst 4"
          value={fmt(burst4)}
          unit="MB/s"
          formula={`4 B / (${fmt(bl4Cycles, 0)} × ${fmt(tClk, 3)} ns)`}
          tone="var(--read)"
        />
        <ResultCard
          label="SDRAM burst 8"
          value={fmt(burst8)}
          unit="MB/s"
          formula={`8 B / (${fmt(bl8Cycles, 0)} × ${fmt(tClk, 3)} ns)`}
          tone="var(--write)"
        />
        <ResultCard
          label="Full row burst"
          value={fmt(fullRow)}
          unit="MB/s"
          formula={`${fmt(rowBytes, 0)} B / ((${fmt(rowBytes, 0)} + ${fmt(rowOverhead, 0)}) × ${fmt(tClk, 3)} ns)`}
          tone="var(--accent)"
        />
      </div>

      <p className="calc-note">
        With the lecture defaults: basic DRAM 1 B / 60 ns = <strong>16.67 MB/s</strong>; SDRAM
        burst 4 = 4 B / (8 × 7.5 ns) = <strong>66.67 MB/s</strong>; burst 8 = 8 B / (12 × 7.5 ns)
        = <strong>88.89 MB/s</strong>; a full 2048-byte row = 2048 B / ((2048 + 4) × 7.5 ns) ={' '}
        <strong>133.07 MB/s</strong>. A longer burst amortises the row activation and column
        command over more data beats, approaching the one-byte-per-tCLK peak (133.33 MB/s).
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Bandwidth calculator
// ---------------------------------------------------------------------------

const BANDWIDTH_DEFAULTS = { tClk: '7.5', busBits: '32' };

function BandwidthCalc() {
  const [draft, setDraft] = useState(BANDWIDTH_DEFAULTS);
  const tClk = parsePositive(draft.tClk);
  const busBits = parsePositive(draft.busBits);
  const busBytes = busBits / 8;
  const clockMHz = 1000 / tClk;
  const sdr = clockMHz * busBytes;
  const ddr = sdr * 2;

  return (
    <section className="calc-card">
      <header className="calc-head">
        <div>
          <div className="eyebrow">Calculator 02</div>
          <h3 className="calc-title">Memory bandwidth</h3>
          <p className="calc-lead">
            Peak data bandwidth = clock frequency × bus width × transfers per clock. SDR
            transfers once per rising edge; DDR transfers on both edges.
          </p>
        </div>
        <CalcReset onClick={() => setDraft(BANDWIDTH_DEFAULTS)} />
      </header>

      <div className="calc-inputs calc-inputs-2">
        <NumInput
          id="calc-bw-tclk"
          label="Clock period tCLK"
          unit="ns"
          value={draft.tClk}
          onChange={(value) => setDraft((prev) => ({ ...prev, tClk: value }))}
          step={0.1}
          hint={`clock ≈ ${fmt(clockMHz)} MHz`}
        />
        <NumInput
          id="calc-bw-bus"
          label="Data bus width"
          unit="bits"
          value={draft.busBits}
          onChange={(value) => setDraft((prev) => ({ ...prev, busBits: value }))}
          hint={`${fmt(busBytes, 1)} bytes per transfer (default 32-bit)`}
        />
      </div>

      <div className="calc-results calc-results-2">
        <ResultCard
          label="SDRAM (SDR, 1 transfer / clock)"
          value={fmtInt(sdr)}
          unit="MB/s"
          formula={`${fmt(clockMHz)} MHz × ${fmt(busBytes, 1)} B — exact ${fmt(sdr)} MB/s`}
          tone="var(--read)"
        />
        <ResultCard
          label="DDR SDRAM (2 transfers / clock)"
          value={fmtInt(ddr)}
          unit="MB/s"
          formula={`2 × ${fmt(clockMHz)} MHz × ${fmt(busBytes, 1)} B — exact ${fmt(ddr)} MB/s`}
          tone="var(--write)"
          active
        />
      </div>

      <p className="calc-note">
        With tCLK = 7.5 ns (≈ 133.33 MHz) and a 32-bit (4-byte) bus: SDRAM = 133.33 × 4 ={' '}
        <strong>533 MB/s</strong>; DDR doubles the transfer rate by using both clock edges: 2 ×
        133.33 × 4 = <strong>1066 MB/s</strong> (values shown truncated to whole MB/s).
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Refresh calculator
// ---------------------------------------------------------------------------

const REFRESH_DEFAULTS = { retentionMs: '128', rows: '4096', refreshNs: '60' };

function RefreshCalc({ state }: { state: SimState }) {
  const [draft, setDraft] = useState(REFRESH_DEFAULTS);
  const retentionMs = parsePositive(draft.retentionMs);
  const rows = parsePositive(draft.rows);
  const refreshNs = parsePositive(draft.refreshNs);

  const intervalUs = (retentionMs * 1000) / rows;
  const totalUs = (rows * refreshNs) / 1000;
  const overheadPct = (totalUs / (retentionMs * 1000)) * 100;
  const tClk = state.config.clockPeriodNs;
  const intervalCycles = (intervalUs * 1000) / tClk;
  const realRows = deriveConfig(state.config).rowCount;

  return (
    <section className="calc-card">
      <header className="calc-head">
        <div>
          <div className="eyebrow">Calculator 03</div>
          <h3 className="calc-title">Refresh schedule</h3>
          <p className="calc-lead">
            Every row must receive one AUTO REFRESH inside the retention window. Spread the rows
            evenly to find the time between refreshes, then multiply by the per-refresh time to
            get the total refresh cost.
          </p>
        </div>
        <CalcReset onClick={() => setDraft(REFRESH_DEFAULTS)} />
      </header>

      <div className="calc-inputs">
        <NumInput
          id="calc-ref-retention"
          label="Retention window"
          unit="ms"
          value={draft.retentionMs}
          onChange={(value) => setDraft((prev) => ({ ...prev, retentionMs: value }))}
          step={1}
        />
        <NumInput
          id="calc-ref-rows"
          label="Row count"
          unit="rows"
          value={draft.rows}
          onChange={(value) => setDraft((prev) => ({ ...prev, rows: value }))}
          hint="2^row-bits rows in the array"
        />
        <NumInput
          id="calc-ref-time"
          label="Time per refresh"
          unit="ns"
          value={draft.refreshNs}
          onChange={(value) => setDraft((prev) => ({ ...prev, refreshNs: value }))}
          hint="one AUTO REFRESH / tRFC"
        />
      </div>

      <div className="calc-results calc-results-2">
        <ResultCard
          label="Between refreshes"
          value={fmt(intervalUs, 2)}
          unit="µs"
          formula={`${fmt(retentionMs, 0)} ms / ${fmt(rows, 0)} rows`}
          tone="var(--refresh)"
          active
        />
        <ResultCard
          label="Total refresh time"
          value={fmt(totalUs, 2)}
          unit="µs"
          formula={`${fmt(rows, 0)} × ${fmt(refreshNs, 1)} ns`}
          tone="var(--ok)"
        />
      </div>

      <div className="calc-mini-grid">
        <div className="calc-mini">
          <span>Overhead in the window</span>
          <b>{fmt(overheadPct, 3)} %</b>
        </div>
        <div className="calc-mini">
          <span>Between refreshes at tCLK {fmt(tClk, 3)} ns</span>
          <b>{fmt(intervalCycles, 0)} cycles</b>
        </div>
        <div className="calc-mini">
          <span>Lecture SDRAM baseline</span>
          <b>64 ms / 4096 = 15.625 µs → 2083 cycles</b>
        </div>
        <div className="calc-mini">
          <span>This simulation</span>
          <b>
            {realRows} rows × interval {state.config.refreshIntervalCycles} cyc · tRFC{' '}
            {state.config.tRFC} cyc
          </b>
        </div>
      </div>

      <p className="calc-note">
        With 128 ms retention, 4096 rows and 60 ns per refresh: refreshes are issued every{' '}
        <strong>31.25 µs</strong> (128 ms / 4096), and the 4096 refreshes cost 4096 × 60 ns ={' '}
        <strong>245.76 µs</strong> in total — about 0.19 % of the retention window.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Interleaved memory / DDR / RDRAM comparison
// ---------------------------------------------------------------------------

const COMPARISONS = [
  {
    name: 'Interleaved memory',
    tag: 'latency hiding',
    tone: 'var(--row)',
    transfer: 'One word per access, spread across banks',
    what: 'Consecutive addresses live in different memory banks, so the memory controller overlaps the next bank’s access with the current one.',
    strength: 'Hides DRAM access latency and raises effective bandwidth without a faster cell array.',
    tradeoff: 'Needs multiple banks and wider bank/control wiring; the speed-up depends on the access pattern (sequential streams benefit most).',
  },
  {
    name: 'DDR SDRAM',
    tag: 'double data rate',
    tone: 'var(--write)',
    transfer: 'Two 8-byte / bus-width transfers per clock (both edges)',
    what: 'Evolved from SDR SDRAM: the same command/address structure with ACTIVE, READ/WRITE, PRECHARGE, AUTO REFRESH and MRS, but data moves on both the rising and falling clock edges.',
    strength: 'Doubles peak bandwidth with a modest clock increase — e.g. SDR 533 MB/s becomes DDR 1066 MB/s on the same 32-bit bus.',
    tradeoff: 'Higher signalling complexity and tighter timing; still bounded by core row-cycle timing (tRCD, CL, tRP, tRAS).',
  },
  {
    name: 'RDRAM',
    tag: 'packet bus',
    tone: 'var(--refresh)',
    transfer: 'Narrow, high-clock packetised channel (16/18-bit)',
    what: 'Rambus DRAM uses a high-frequency, packet-switched bus with a few narrow channels and strict request/response packets.',
    strength: 'Very high pin bandwidth from a narrow, fast channel; multiple channels can operate in parallel.',
    tradeoff: 'High latency, proprietary and costly; complex controller/serialisation, and lost in the PC market to commodity DDR SDRAM.',
  },
];

function ComparisonSection() {
  return (
    <section className="calc-card">
      <header className="calc-head">
        <div>
          <div className="eyebrow">Lecture notes</div>
          <h3 className="calc-title">Interleaved memory vs DDR vs RDRAM</h3>
          <p className="calc-lead">
            Three different answers to “memory is slower than the CPU”: overlap bank accesses,
            double the edge rate, or packetise a narrow high-speed channel.
          </p>
        </div>
      </header>
      <div className="cmp-list">
        {COMPARISONS.map((item) => (
          <article
            key={item.name}
            className="cmp-item"
            style={{ '--cmp-tone': item.tone } as CSSProperties}
          >
            <div className="cmp-head">
              <h4>{item.name}</h4>
              <span className="cmp-tag">{item.tag}</span>
            </div>
            <div className="cmp-row">
              <span>Transfer</span>
              <p>{item.transfer}</p>
            </div>
            <div className="cmp-row">
              <span>How it works</span>
              <p>{item.what}</p>
            </div>
            <div className="cmp-row">
              <span>Strength</span>
              <p>{item.strength}</p>
            </div>
            <div className="cmp-row">
              <span>Trade-off</span>
              <p>{item.tradeoff}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function LectureExamples({ state }: { state: SimState }) {
  return (
    <div className="drawer-pane calc-pane space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip chip-tone" style={{ '--chip-tone': 'var(--accent)' } as CSSProperties}>
          <SlidersIcon size={11} /> 3 interactive calculators
        </span>
        <span className="chip chip-tone" style={{ '--chip-tone': 'var(--ok)' } as CSSProperties}>
          <CheckIcon size={11} /> lecture defaults loaded
        </span>
        <span className="chip">
          live config tCLK <span className="font-mono text-ink">{state.config.clockPeriodNs} ns</span>
        </span>
      </div>
      <div className="calc-intro">
        <ClockIcon size={13} />
        <span>
          Edit any value to recompute instantly. The defaults reproduce every number from the
          Lecture Examples slide, then compare interleaved memory, DDR and RDRAM.
        </span>
      </div>
      <ByteRateCalc />
      <BandwidthCalc />
      <RefreshCalc state={state} />
      <ComparisonSection />
      <div className="calc-footnote">
        <RefreshIcon size={12} />
        <span>
          Units use decimal MB (10⁶ bytes) and µs (10⁻⁶ s), matching the lecture examples.
        </span>
      </div>
    </div>
  );
}
