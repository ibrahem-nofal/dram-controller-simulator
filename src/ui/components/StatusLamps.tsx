import type { CSSProperties } from 'react';
import type { SimState } from '../../core';

interface LampSpec {
  label: string;
  full: string;
  sub: string;
  on: boolean;
  tone: string;
}

export function getStatusLamps(state: SimState): LampSpec[] {
  const sig = state.signals;
  return [
    {
      label: 'READY',
      full: 'READY',
      sub: '!BUSY — controller accepts a new CPU request',
      on: sig.ready,
      tone: 'var(--ok)',
    },
    {
      label: 'BUSY',
      full: 'BUSY',
      sub: 'access, refresh, pending request or latched CPU request',
      on: sig.busy,
      tone: 'var(--warn)',
    },
    {
      label: 'ACTIVE',
      full: 'ACTIVE',
      sub: 'serving a read or write access',
      on: sig.active,
      tone: 'var(--accent)',
    },
    {
      label: 'REFRESHING',
      full: 'REFRESHING',
      sub: 'refresh FSM in progress (AUTO REFRESH tRFC, pins command it)',
      on: sig.refreshing,
      tone: 'var(--refresh)',
    },
    {
      label: 'REF_PEND',
      full: 'REFRESH_PENDING',
      sub: 'refresh timer expired and is waiting for IDLE; wins over the CPU',
      on: sig.refreshPending,
      tone: 'var(--danger)',
    },
  ];
}

/** Five compact status lamps designed to sit inside the dashboard top bar. */
export function StatusLamps({ state }: { state: SimState }) {
  const lamps = getStatusLamps(state);
  return (
    <div className="tb-lamps">
      <div className="tb-micro">Status lamps</div>
      <div className="tb-lamps-grid" role="group" aria-label="Controller status lamps">
        {lamps.map((lamp) => (
          <div
            key={lamp.label}
            className={`tb-lamp ${lamp.on ? 'is-on' : ''}`}
            style={{ '--lamp': lamp.tone } as CSSProperties}
            title={`${lamp.full}: ${lamp.on ? 'ON' : 'OFF'} — ${lamp.sub}`}
            aria-label={`${lamp.full} ${lamp.on ? 'on' : 'off'}`}
          >
            <span className="tb-lamp-dot" aria-hidden />
            <span className="tb-lamp-label">{lamp.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
