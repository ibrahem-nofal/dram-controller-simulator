import type { CSSProperties } from 'react';
import { deriveConfig, formatHex, PRESETS, splitAddress, type PresetInfo } from '../../core';
import { describeCycle } from '../describe';
import { formatSpeed, speedToSlider } from '../format';
import type { SimulatorController } from '../useSimulator';
import {
  BoltIcon,
  ChipIcon,
  ClockIcon,
  LayersIcon,
  ListIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  ReadIcon,
  RefreshIcon,
  ResetIcon,
  SlidersIcon,
  StepIcon,
  SunIcon,
  WriteIcon,
} from './icons';
import { StatusLamps } from './StatusLamps';

export type DrawerTab = 'log' | 'settings' | 'math' | 'address' | 'examples';

const PRESET_TONE: Record<PresetInfo['accent'], string> = {
  write: 'var(--write)',
  read: 'var(--read)',
  refresh: 'var(--refresh)',
  danger: 'var(--danger)',
};

const PRESET_SHORT: Record<PresetInfo['id'], string> = {
  'single-write': 'Write',
  'single-read': 'Read',
  'request-during-refresh': 'Ref + CPU',
  'data-loss': 'Data loss',
};

interface TopBarProps {
  sim: SimulatorController;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenDrawer: (tab: DrawerTab) => void;
  onOpenGates: () => void;
}

export function TopBar({ sim, theme, onToggleTheme, onOpenDrawer, onOpenGates }: TopBarProps) {
  const { state } = sim;
  const config = state.config;
  const derived = deriveConfig(config);
  const addressParts = splitAddress(sim.parsedAddress ?? 0, config);
  const sliderValue = speedToSlider(sim.speed);
  const explanation = describeCycle(state);

  const inputError = sim.addressError
    ? `Address: ${sim.addressError}`
    : sim.dataError && sim.dataText.trim() !== ''
      ? `Data: ${sim.dataError}`
      : null;
  const lineText = inputError ?? sim.submitError ?? explanation.text;
  const lineTone = inputError || sim.submitError ? 'var(--danger)' : explanation.tone;
  const isError = Boolean(inputError || sim.submitError);
  const pendingCount = state.log.length;
  const warnings = state.log.filter(
    (entry) => entry.kind === 'RETENTION_EXPIRED' || entry.kind === 'CORRUPT_READ',
  ).length;

  return (
    <header className="panel topbar">
      {/* Row 1: brand, the one-line explanation of the cycle, and inspector shortcuts */}
      <div className="topbar-row topbar-row-main">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <ChipIcon size={16} />
          </span>
          <div className="brand-copy">
            <h1 className="brand-title">
              SDRAM Controller <span>Simulator</span>
            </h1>
            <div className="brand-sub">Synchronous · rising-edge commands · BL4 / BL8</div>
          </div>
        </div>

        <div
          className={`cycle-line ${isError ? 'is-error' : ''}`}
          style={{ '--line-tone': lineTone } as CSSProperties}
          role="status"
          aria-live="polite"
          title={lineText}
        >
          <span className="cycle-line-dot" aria-hidden />
          <span className="cycle-line-text">{lineText}</span>
        </div>

        <div className="topbar-meta">
          <div className="cycle-badge" title={`Simulation cycle ${state.cycle}`}>
            <span>CYCLE</span>
            <strong>#{state.cycle}</strong>
          </div>
          <button
            type="button"
            className="tb-action"
            onClick={() => onOpenDrawer('log')}
            title="Open the event log drawer"
          >
            <ListIcon size={13} />
            <span>Log</span>
            {warnings > 0 ? <i className="tb-action-badge">{warnings}</i> : null}
          </button>
          <button
            type="button"
            className="tb-action"
            onClick={() => onOpenDrawer('examples')}
            title="Open Lecture Examples: byte rate, bandwidth and refresh calculators"
          >
            <BoltIcon size={13} />
            <span>Examples</span>
          </button>
          <button
            type="button"
            className="tb-action"
            onClick={onOpenGates}
            title="Open the full-screen connected Gate Level circuit driven by the live simulation"
          >
            <LayersIcon size={13} />
            <span>Gate level</span>
          </button>
          <button
            type="button"
            className="tb-action"
            onClick={() => onOpenDrawer('settings')}
            title="Open timing, geometry and retention settings"
          >
            <SlidersIcon size={13} />
            <span>Settings</span>
          </button>
          <button
            type="button"
            className="tb-action"
            onClick={() => onOpenDrawer('math')}
            title="Open refresh control, real-world math and scenario guide"
          >
            <RefreshIcon size={13} />
            <span>Refresh math</span>
          </button>
          <button
            type="button"
            className="tb-icon-btn"
            onClick={onToggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <SunIcon size={14} /> : <MoonIcon size={14} />}
          </button>
        </div>
      </div>

      {/* Row 2: inputs, transport controls, speed, scenarios and lamps */}
      <div className="topbar-row topbar-row-controls">
        <div className="tb-inputs">
          <div className="tb-field tb-field-address">
            <div className="tb-field-head">
              <label htmlFor="address-input">
                Address <span className="tb-addr-bits">A[{derived.addressBits - 1}:0]</span>
              </label>
              <div className="segmented segmented-xs" role="group" aria-label="Address input base">
                <button
                  type="button"
                  data-active={sim.addressMode === 'hex'}
                  onClick={() => sim.changeAddressMode('hex')}
                >
                  HEX
                </button>
                <button
                  type="button"
                  data-active={sim.addressMode === 'bin'}
                  onClick={() => sim.changeAddressMode('bin')}
                >
                  BIN
                </button>
              </div>
            </div>
            <div className="tb-input-wrap">
              <div className="tb-input-shell">
                <span className="tb-prefix" aria-hidden>
                  {sim.addressMode === 'hex' ? '0x' : '0b'}
                </span>
                <input
                  id="address-input"
                  className={`input tb-input ${
                    sim.addressMode === 'bin' ? 'tracking-[0.08em]' : 'uppercase'
                  } ${sim.addressError ? 'input-error' : ''}`}
                  value={sim.addressText}
                  onChange={(event) => sim.updateAddressText(event.target.value)}
                  placeholder={sim.addressMode === 'hex' ? '3A' : '00111010'}
                  spellCheck={false}
                  autoComplete="off"
                  inputMode={sim.addressMode === 'hex' ? 'text' : 'numeric'}
                  aria-invalid={Boolean(sim.addressError)}
                  aria-label="CPU address"
                  title={`row ${addressParts.row}, col ${addressParts.col}`}
                />
              </div>
              <button
                type="button"
                className="tb-addr-meta"
                onClick={() => onOpenDrawer('address')}
                title={`Address 0x${formatHex(sim.parsedAddress ?? 0, derived.addressHexDigits)} = row ${addressParts.row}, col ${addressParts.col}. Open address breakdown.`}
              >
                R{addressParts.row}·C{addressParts.col}
              </button>
            </div>
          </div>

          <div className="tb-field tb-field-data">
            <div className="tb-field-head">
              <label htmlFor="data-input">
                Data <span className="tb-addr-bits">{config.dataBits}-bit</span>
              </label>
            </div>
            <div className="tb-input-wrap">
              <div className="tb-input-shell flex-1">
                <span className="tb-prefix" aria-hidden>
                  0x
                </span>
                <input
                  id="data-input"
                  className={`input tb-input uppercase ${sim.dataError ? 'input-error' : ''}`}
                  value={sim.dataText}
                  onChange={(event) => sim.updateDataText(event.target.value)}
                  placeholder="A5"
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={Boolean(sim.dataError)}
                  aria-label="Write data in hex"
                  title="Used by Write. Reads return the stored cell value."
                />
              </div>
            </div>
          </div>
        </div>

        <div className="tb-actions" role="group" aria-label="CPU requests and simulation clock">
          <button
            type="button"
            className="btn btn-sm btn-read"
            onClick={sim.submitRead}
            disabled={sim.awaiting !== null}
            title={
              sim.awaiting
                ? 'Wait for the current request to be acknowledged'
                : 'Queue a CPU read request (then Run or Step)'
            }
          >
            <ReadIcon size={13} /> Read
          </button>
          <button
            type="button"
            className="btn btn-sm btn-write"
            onClick={sim.submitWrite}
            disabled={sim.awaiting !== null}
            title={
              sim.awaiting
                ? 'Wait for the current request to be acknowledged'
                : 'Queue a CPU write request (then Run or Step)'
            }
          >
            <WriteIcon size={13} /> Write
          </button>
          <span className="tb-sep" aria-hidden />
          <button
            type="button"
            className="btn btn-sm btn-run"
            onClick={sim.start}
            disabled={sim.running}
            title={
              sim.awaiting
                ? 'Run the simulation clock'
                : 'Run the simulation clock (Space)'
            }
          >
            <PlayIcon size={13} /> Run
          </button>
          <button
            type="button"
            className="btn btn-sm btn-pause"
            onClick={sim.pause}
            disabled={!sim.running}
            title="Pause the simulation clock (Space)"
          >
            <PauseIcon size={13} /> Pause
          </button>
          <button
            type="button"
            className="btn btn-sm btn-step"
            onClick={sim.stepOnce}
            disabled={sim.running}
            title="Advance exactly one clock cycle (→ or S)"
          >
            <StepIcon size={13} /> Step
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={sim.resetSimulation}
            title="Reset the controller and memory (R)"
          >
            <ResetIcon size={13} /> Reset
          </button>
        </div>

        <div className="tb-speed">
          <div className="tb-speed-head">
            <label htmlFor="speed-slider" className="tb-micro flex items-center gap-1">
              <ClockIcon size={11} /> Speed
            </label>
            <span className="tb-speed-val">{formatSpeed(sim.speed)}</span>
          </div>
          <input
            id="speed-slider"
            type="range"
            min={0}
            max={100}
            step={1}
            value={sliderValue}
            onChange={(event) => sim.setSpeedFromSlider(Number(event.target.value))}
            className="slider slider-sm"
            style={{ '--fill': `${sliderValue}%` } as CSSProperties}
            aria-valuetext={formatSpeed(sim.speed)}
            title={`Simulation speed: ${formatSpeed(sim.speed)} (1 cycle = ${config.clockPeriodNs} ns)`}
          />
        </div>

        <div className="tb-scenarios">
          <div className="tb-micro">Scenarios</div>
          <div className="tb-scenario-row">
            <div className="tb-presets" role="group" aria-label="Guided scenarios">
              {PRESETS.map((preset, index) => {
                const active = sim.activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="tb-preset"
                    data-active={active}
                    onClick={() => sim.runPreset(preset.id)}
                    style={{ '--tone': PRESET_TONE[preset.accent] } as CSSProperties}
                    title={`${preset.title} — ${preset.tagline}. ${preset.description}`}
                    aria-pressed={active}
                  >
                    <span className="tb-preset-id">P{index + 1}</span>
                    <span className="tb-preset-name">{PRESET_SHORT[preset.id]}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={sim.refreshEnabled}
              aria-label="Toggle automatic refresh"
              className="tb-toggle"
              data-on={sim.refreshEnabled}
              onClick={() => sim.toggleRefresh(!sim.refreshEnabled)}
              title={
                sim.refreshEnabled
                  ? 'Automatic refresh ON — click to disable it and demonstrate data loss'
                  : 'Automatic refresh OFF — click to resume periodic refresh'
              }
            >
              <span className="tb-toggle-label">{sim.refreshEnabled ? 'REF ON' : 'REF OFF'}</span>
              <span className="switch switch-sm" data-checked={sim.refreshEnabled} aria-hidden>
                <span className="switch-thumb" />
              </span>
            </button>
          </div>
        </div>

        <StatusLamps state={state} />
      </div>
      <span className="sr-only" aria-live="polite">
        {pendingCount} log entries stored. Cycle {state.cycle}.
      </span>
    </header>
  );
}
