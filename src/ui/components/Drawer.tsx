import type { ReactNode } from 'react';
import {
  AddressIcon,
  BoltIcon,
  CloseIcon,
  LayersIcon,
  ListIcon,
  RefreshIcon,
  SlidersIcon,
} from './icons';

export type DrawerTab = 'log' | 'settings' | 'math' | 'address' | 'examples' | 'gates';

export const DRAWER_TABS: Array<{
  id: DrawerTab;
  label: string;
  title: string;
  icon: ReactNode;
}> = [
  { id: 'log', label: 'Event log', title: 'Event log', icon: <ListIcon size={13} /> },
  {
    id: 'examples',
    label: 'Lecture Examples',
    title: 'Lecture Examples — byte rate, bandwidth & refresh calculators',
    icon: <BoltIcon size={13} />,
  },
  {
    id: 'gates',
    label: 'Gate Level',
    title: 'Gate Level — live logic schematics of the SDRAM controller',
    icon: <LayersIcon size={13} />,
  },
  { id: 'address', label: 'Address', title: 'Address breakdown', icon: <AddressIcon size={13} /> },
  {
    id: 'math',
    label: 'Refresh & math',
    title: 'Refresh control, math & scenarios',
    icon: <RefreshIcon size={13} />,
  },
  { id: 'settings', label: 'Settings', title: 'Timing & geometry', icon: <SlidersIcon size={13} /> },
];

interface DrawerProps {
  open: boolean;
  tab: DrawerTab;
  onTab: (tab: DrawerTab) => void;
  onClose: () => void;
  children: ReactNode;
}

/** Slide-over inspector that hosts the log, settings, refresh math and address breakdown. */
export function Drawer({ open, tab, onTab, onClose, children }: DrawerProps) {
  const current = DRAWER_TABS.find((item) => item.id === tab) ?? DRAWER_TABS[0]!;
  return (
    <>
      <div
        className={`drawer-backdrop ${open ? 'is-open' : ''}`}
        onClick={onClose}
        aria-hidden
      />
      <aside
        className={`drawer ${open ? 'is-open' : ''}`}
        role="dialog"
        aria-modal={open ? 'true' : undefined}
        aria-hidden={!open}
        aria-labelledby="drawer-title"
        {...(!open ? { inert: '' } : {})}
      >
        <header className="drawer-head">
          <div className="min-w-0">
            <div className="eyebrow">Inspector drawer</div>
            <h2 id="drawer-title" className="drawer-title">
              {current.title}
            </h2>
          </div>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close inspector drawer"
            title="Close (Esc)"
          >
            <CloseIcon size={15} />
          </button>
        </header>

        <div className="drawer-tabs" role="tablist" aria-label="Inspector sections">
          {DRAWER_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className="drawer-tab"
              data-active={tab === item.id}
              onClick={() => onTab(item.id)}
              title={item.title}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="drawer-body scroll-slim" role="tabpanel">
          {children}
        </div>
      </aside>
    </>
  );
}
