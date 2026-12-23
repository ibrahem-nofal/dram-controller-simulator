import { useEffect, useRef, useState } from 'react';
import { deriveConfig } from './core';
import { AddressBreakdown } from './ui/components/AddressBreakdown';
import { BlockDiagram } from './ui/components/BlockDiagram';
import { Drawer } from './ui/components/Drawer';
import { EventLog } from './ui/components/EventLog';
import { FsmDiagram } from './ui/components/FsmDiagram';
import { LectureExamples } from './ui/components/LectureExamples';
import { MemoryGrid } from './ui/components/MemoryGrid';
import { PANEL_TITLES, type PanelKey } from './ui/components/Panel';
import { RefreshMath } from './ui/components/RefreshMath';
import { SchematicView } from './ui/components/SchematicView';
import { TimingDiagram } from './ui/components/TimingDiagram';
import { TimingSettings } from './ui/components/TimingSettings';
import { TopBar, type DrawerTab } from './ui/components/TopBar';
import { formatAddressForMode } from './ui/format';
import { useSimulator } from './ui/useSimulator';

type Theme = 'dark' | 'light';

function getInitialTheme(): Theme {
  try {
    const stored = window.localStorage.getItem('dram-sim-theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* localStorage may be unavailable (private mode, file://) */
  }
  return 'dark';
}

export default function App() {
  const sim = useSimulator();
  const { state } = sim;
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [expanded, setExpanded] = useState<PanelKey | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('log');
  const [schematicOpen, setSchematicOpen] = useState(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#060a13' : '#f1f5fb');
    try {
      window.localStorage.setItem('dram-sim-theme', theme);
    } catch {
      /* ignore persistence errors */
    }
  }, [theme]);

  const { running, start, pause, stepOnce, resetSimulation } = sim;

  const openDrawer = (tab: DrawerTab) => {
    lastTriggerRef.current = document.activeElement as HTMLElement | null;
    setExpanded(null);
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    const trigger = lastTriggerRef.current;
    lastTriggerRef.current = null;
    if (trigger && document.contains(trigger)) trigger.focus();
  };

  const openSchematic = () => {
    lastTriggerRef.current = document.activeElement as HTMLElement | null;
    setExpanded(null);
    setDrawerOpen(false);
    setSchematicOpen(true);
  };

  const closeSchematic = () => {
    setSchematicOpen(false);
    const trigger = lastTriggerRef.current;
    lastTriggerRef.current = null;
    if (trigger && document.contains(trigger)) trigger.focus();
  };

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.documentElement.style.overflow;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setExpanded(null);
      }
    };
    document.documentElement.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (expanded || drawerOpen || schematicOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'BUTTON' ||
          target.tagName === 'A' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        if (running) pause();
        else start();
      } else if (event.key === 'ArrowRight' || event.key === 's' || event.key === 'S') {
        event.preventDefault();
        stepOnce();
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        resetSimulation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, start, pause, stepOnce, resetSimulation, expanded, drawerOpen, schematicOpen]);

  const derived = deriveConfig(state.config);
  const handlePickCell = (address: number) => {
    sim.updateAddressText(formatAddressForMode(address, derived.addressBits, sim.addressMode));
  };

  const panelProps = (key: PanelKey) => ({
    expanded: expanded === key,
    onExpand: () => {
      lastTriggerRef.current = document.activeElement as HTMLElement | null;
      setDrawerOpen(false);
      setExpanded(expanded === key ? null : key);
    },
  });

  const titleFor = expanded ? PANEL_TITLES[expanded] : null;

  return (
    <div className="dash-app">
      <TopBar
        sim={sim}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onOpenDrawer={openDrawer}
        onOpenSchematic={openSchematic}
      />

      <main className="dash-grid" aria-label="Simulator dashboard">
        <div className="dash-cell dash-cell-block">
          <BlockDiagram state={state} {...panelProps('block')} />
        </div>
        <div className="dash-cell dash-cell-fsm">
          <FsmDiagram state={state} {...panelProps('fsm')} />
        </div>
        <div className="dash-cell dash-cell-memory">
          <MemoryGrid
            state={state}
            inputAddress={sim.parsedAddress}
            onPickCell={handlePickCell}
            {...panelProps('memory')}
          />
        </div>
        <div className="dash-cell dash-cell-timing">
          <TimingDiagram state={state} {...panelProps('timing')} />
        </div>
      </main>

      {expanded && (
        <div
          className="expand-backdrop"
          onClick={() => setExpanded(null)}
          aria-label={`Exit expanded ${titleFor} view`}
        />
      )}

      <Drawer
        open={drawerOpen}
        tab={drawerTab}
        onTab={setDrawerTab}
        onClose={closeDrawer}
      >
        <div className="drawer-pane-host" hidden={drawerTab !== 'log'}>
          <EventLog state={state} />
        </div>
        <div className="drawer-pane-host" hidden={drawerTab !== 'math'}>
          <RefreshMath sim={sim} />
        </div>
        <div className="drawer-pane-host" hidden={drawerTab !== 'examples'}>
          <LectureExamples state={state} />
        </div>
        <div className="drawer-pane-host" hidden={drawerTab !== 'address'}>
          <AddressBreakdown state={state} inputAddress={sim.parsedAddress} />
        </div>
        <div className="drawer-pane-host" hidden={drawerTab !== 'settings'}>
          <TimingSettings sim={sim} />
        </div>
      </Drawer>

      {schematicOpen && <SchematicView onClose={closeSchematic} />}
    </div>
  );
}

