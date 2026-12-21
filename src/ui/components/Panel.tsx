import type { CSSProperties, ReactNode } from 'react';
import { CollapseIcon, ExpandIcon } from './icons';

export type PanelKey = 'block' | 'fsm' | 'memory' | 'timing';

export const PANEL_TITLES: Record<PanelKey, string> = {
  block: 'Block diagram',
  fsm: 'FSM state',
  memory: 'Memory array',
  timing: 'Live timing diagram',
};

interface PanelProps {
  index?: string;
  title: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  onExpand?: () => void;
  expanded?: boolean;
  accent?: string;
  titleId?: string;
}

/**
 * Shared dashboard panel chrome: compact header, optional live meta chips and
 * an expand button for presentation mode. The body is a flex column so inner
 * diagrams/grids can scale to the space available instead of forcing scroll.
 */
export function Panel({
  index,
  title,
  meta,
  children,
  className = '',
  bodyClassName = '',
  onExpand,
  expanded = false,
  accent = 'var(--accent)',
  titleId,
}: PanelProps) {
  return (
    <section
      className={`dash-panel ${expanded ? 'is-expanded' : ''} ${className}`}
      aria-labelledby={titleId}
      style={{ '--panel-accent': accent } as CSSProperties}
    >
      <header className="dash-panel-head">
        <div className="dash-panel-title-wrap">
          {index && <span className="dash-panel-index">{index}</span>}
          <h2 id={titleId} className="dash-panel-title">
            {title}
          </h2>
        </div>
        <div className="dash-panel-meta">
          {meta}
          {onExpand && (
            <button
              type="button"
              className="panel-expand"
              onClick={onExpand}
              title={expanded ? 'Exit expanded view (Esc)' : `Expand ${typeof title === 'string' ? title.toLowerCase() : 'panel'} for presentation`}
              aria-label={expanded ? 'Exit expanded view' : `Expand ${typeof title === 'string' ? title : 'panel'}`}
              autoFocus={expanded}
            >
              {expanded ? <CollapseIcon size={13} /> : <ExpandIcon size={13} />}
            </button>
          )}
        </div>
      </header>
      <div className={`dash-panel-body ${bodyClassName}`}>{children}</div>
    </section>
  );
}
