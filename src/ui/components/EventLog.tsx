import { useMemo, useState } from 'react';
import { LOG_LIMIT, type LogKind, type SimState } from '../../core';

type Filter = 'all' | 'access' | 'refresh' | 'warnings';

interface KindMeta {
  label: string;
  tone: string;
  filter: Filter;
}

const KIND_META: Record<LogKind, KindMeta> = {
  RESET: { label: 'reset', tone: 'var(--muted)', filter: 'all' },
  REFRESH_DUE: { label: 'ref due', tone: 'var(--refresh)', filter: 'refresh' },
  CPU_REQ: { label: 'cpu req', tone: 'var(--accent)', filter: 'access' },
  ARB_REFRESH: { label: 'arb: ref', tone: 'var(--refresh)', filter: 'refresh' },
  ARB_ACCESS: { label: 'arb: acc', tone: 'var(--accent)', filter: 'access' },
  MODE_SET: { label: 'mrs', tone: 'var(--ok)', filter: 'access' },
  ACCESS_START: { label: 'access', tone: 'var(--accent)', filter: 'access' },
  TIMING: { label: 'timing', tone: 'var(--muted)', filter: 'access' },
  READ_CAPTURE: { label: 'read', tone: 'var(--read)', filter: 'access' },
  WRITE_COMMIT: { label: 'write', tone: 'var(--write)', filter: 'access' },
  CORRUPT_READ: { label: 'corrupt', tone: 'var(--danger)', filter: 'warnings' },
  ACK: { label: 'ack', tone: 'var(--ok)', filter: 'access' },
  PRECHARGE: { label: 'precharge', tone: 'var(--muted)', filter: 'access' },
  REFRESH_START: { label: 'refresh', tone: 'var(--refresh)', filter: 'refresh' },
  REFRESH_ROW: { label: 'ref row', tone: 'var(--refresh)', filter: 'refresh' },
  IDLE: { label: 'idle', tone: 'var(--muted)', filter: 'access' },
  RETENTION_EXPIRED: { label: 'data loss', tone: 'var(--danger)', filter: 'warnings' },
};

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'access', label: 'Access' },
  { id: 'refresh', label: 'Refresh' },
  { id: 'warnings', label: 'Warnings' },
];

const MAX_VISIBLE = 200;

function matchesFilter(kind: LogKind, filter: Filter): boolean {
  if (filter === 'all') return true;
  return KIND_META[kind].filter === filter;
}

/** Event log pane designed for the inspector drawer (fills the drawer height). */
export function EventLog({ state }: { state: SimState }) {
  const [filter, setFilter] = useState<Filter>('all');

  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: state.log.length, access: 0, refresh: 0, warnings: 0 };
    for (const entry of state.log) {
      const category = KIND_META[entry.kind].filter;
      if (category !== 'all') result[category] += 1;
    }
    return result;
  }, [state.log]);

  const visible = useMemo(() => {
    const filtered = state.log.filter((entry) => matchesFilter(entry.kind, filter));
    return filtered.slice(-MAX_VISIBLE).reverse();
  }, [state.log, filter]);

  return (
    <div className="log-pane">
      <div className="log-toolbar">
        <div className="segmented" role="group" aria-label="Filter event log">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-active={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              <span className="ml-1 font-mono opacity-70">{counts[item.id]}</span>
            </button>
          ))}
        </div>
        <span className="text-[11px] text-ink-faint">
          {state.log.length} / {LOG_LIMIT} stored
          {counts.warnings > 0 ? ` · ${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}` : ''}
        </span>
      </div>

      <div className="log-scroll panel-inset log-list">
        {visible.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-ink-faint">
            No {filter === 'warnings' ? 'warnings' : filter === 'all' ? 'events' : `${filter} events`}{' '}
            yet.
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {visible.map((entry) => {
              const meta = KIND_META[entry.kind];
              const isNew = entry.cycle === state.cycle;
              return (
                <li
                  key={entry.id}
                  className={`flex items-start gap-2 px-3 py-1.5 text-[11.5px] leading-snug ${
                    isNew ? 'animate-fade-slide bg-accent-soft' : ''
                  }`}
                >
                  <span className="mt-px w-10 shrink-0 text-right font-mono text-[10.5px] font-semibold tabular-nums text-ink-faint">
                    #{entry.cycle}
                  </span>
                  <span
                    className="mt-px inline-flex w-[4.6rem] shrink-0 items-center justify-center rounded-md border px-1 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.05em]"
                    style={{
                      color: meta.tone,
                      borderColor: `color-mix(in srgb, ${meta.tone} 40%, transparent)`,
                      backgroundColor: `color-mix(in srgb, ${meta.tone} 10%, transparent)`,
                    }}
                  >
                    {meta.label}
                  </span>
                  <span
                    className={`min-w-0 break-words ${
                      entry.kind === 'RETENTION_EXPIRED' || entry.kind === 'CORRUPT_READ'
                        ? 'font-medium text-danger'
                        : 'text-ink'
                    }`}
                  >
                    {entry.message}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {state.log.length > visible.length && (
        <p className="text-[10.5px] text-ink-faint">
          Showing the newest {visible.length} of {state.log.length} stored entries.
        </p>
      )}
    </div>
  );
}
