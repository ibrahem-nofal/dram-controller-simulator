import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import schematicUrl from '../../../dram/schematic.svg?url';
import { CloseIcon, DownloadIcon, LayersIcon } from './icons';

/**
 * Full-screen viewer for the original `dram` controller schematic.
 *
 * The SVG is imported as an untouched Vite asset and rendered through an
 * `<img>` at an explicit CSS size for the current zoom, so the browser always
 * rasterizes the vector source at the displayed resolution (crisp at 100% and
 * while zoomed) while keeping the original file byte-for-byte intact.
 */

/** Intrinsic dimensions declared on the root `<svg>` element. */
const SCHEMATIC_WIDTH = 3379;
const SCHEMATIC_HEIGHT = 3545.5;

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
const FIT_PADDING = 22;
const ZOOM_STEP = 1.25;

interface ViewState {
  /** Stage-space x/y of the schematic's top-left corner, in CSS px. */
  x: number;
  y: number;
  /** CSS px per schematic unit. */
  scale: number;
}

interface StageSize {
  w: number;
  h: number;
}

function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

function fitView(size: StageSize): ViewState {
  const w = Math.max(1, size.w - FIT_PADDING * 2);
  const h = Math.max(1, size.h - FIT_PADDING * 2);
  const scale = clampZoom(Math.min(w / SCHEMATIC_WIDTH, h / SCHEMATIC_HEIGHT));
  return {
    scale,
    x: (size.w - SCHEMATIC_WIDTH * scale) / 2,
    y: (size.h - SCHEMATIC_HEIGHT * scale) / 2,
  };
}

function viewAtStageCenter(prev: ViewState, size: StageSize, nextScale: number): ViewState {
  const scale = clampZoom(nextScale);
  const cx = size.w / 2;
  const cy = size.h / 2;
  const worldX = (cx - prev.x) / prev.scale;
  const worldY = (cy - prev.y) / prev.scale;
  return {
    scale,
    x: cx - worldX * scale,
    y: cy - worldY * scale,
  };
}

export interface SchematicViewProps {
  onClose: () => void;
}

export function SchematicView({ onClose }: SchematicViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    viewX: number;
    viewY: number;
  } | null>(null);
  const fitModeRef = useRef(true);
  const [view, setView] = useState<ViewState | null>(null);
  const [size, setSize] = useState<StageSize>({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [fitMode, setFitMode] = useState(true);

  const applyFit = useCallback((nextSize?: StageSize) => {
    const el = stageRef.current;
    const measured = nextSize ?? {
      w: el?.clientWidth ?? 0,
      h: el?.clientHeight ?? 0,
    };
    if (measured.w <= 0 || measured.h <= 0) return;
    fitModeRef.current = true;
    setFitMode(true);
    setView(fitView(measured));
  }, []);

  // Lock page scroll and listen for Esc.
  useEffect(() => {
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    rootRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.documentElement.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  // Measure the stage and keep the fitted view on resize while Fit is active.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (size.w === 0 || size.h === 0) return;
    if (!fitModeRef.current) return;
    setView(fitView(size));
  }, [size]);

  const markManual = useCallback(() => {
    fitModeRef.current = false;
    setFitMode(false);
  }, []);

  const zoomAt = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      markManual();
      setView((prev) => {
        if (!prev) return prev;
        const scale = clampZoom(prev.scale * factor);
        if (Math.abs(scale - prev.scale) < 1e-6) return prev;
        const worldX = (px - prev.x) / prev.scale;
        const worldY = (py - prev.y) / prev.scale;
        return {
          scale,
          x: px - worldX * scale,
          y: py - worldY * scale,
        };
      });
    },
    [markManual],
  );

  const zoomTo = useCallback(
    (nextScale: number) => {
      const el = stageRef.current;
      if (!el) return;
      markManual();
      const nextSize = { w: el.clientWidth, h: el.clientHeight };
      setView((prev) => (prev ? viewAtStageCenter(prev, nextSize, nextScale) : prev));
    },
    [markManual],
  );

  const zoomByButton = useCallback(
    (factor: number) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
    },
    [zoomAt],
  );

  // Native non-passive wheel listener so Ctrl+wheel / trackpad pinch zoom the
  // schematic instead of the browser page.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const raw = -event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0016);
      const factor = Math.min(2, Math.max(0.5, Math.exp(raw)));
      zoomAt(event.clientX, event.clientY, factor);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !view) return;
    event.preventDefault();
    const el = event.currentTarget;
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is best effort */
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      viewX: view.x,
      viewY: view.y,
    };
    markManual();
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    setView((prev) => (prev ? { ...prev, x: drag.viewX + dx, y: drag.viewY + dy } : prev));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* ignore */
    }
  };

  const zoomPercent = view ? Math.round(view.scale * 100) : 0;
  const canZoomIn = !view || view.scale < MAX_ZOOM - 1e-4;
  const canZoomOut = !view || view.scale > MIN_ZOOM + 1e-4;

  return (
    <div
      className="sch-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Schematic"
      ref={rootRef}
      tabIndex={-1}
      data-fit-mode={fitMode ? 'true' : 'false'}
      data-zoom={view ? view.scale.toFixed(4) : '0'}
    >
      <header className="sch-bar">
        <div className="sch-heading">
          <span className="sch-heading-mark" aria-hidden>
            <LayersIcon size={16} />
          </span>
          <div className="sch-heading-copy">
            <strong>Schematic</strong>
            <span>dram_controller · original gate-level schematic</span>
          </div>
        </div>

        <div className="sch-tools" role="toolbar" aria-label="Schematic view controls">
          <div className="sch-zoom-group" role="group" aria-label="Zoom controls">
            <button
              type="button"
              className="sch-btn sch-icon-btn"
              onClick={() => zoomByButton(1 / ZOOM_STEP)}
              disabled={!canZoomOut}
              aria-label="Zoom out"
              title="Zoom out"
            >
              -
            </button>
            <span className="sch-zoom-readout" aria-live="off" title="Current zoom">
              {zoomPercent}%
            </span>
            <button
              type="button"
              className="sch-btn sch-icon-btn"
              onClick={() => zoomByButton(ZOOM_STEP)}
              disabled={!canZoomIn}
              aria-label="Zoom in"
              title="Zoom in"
            >
              +
            </button>
            <span className="sch-tool-sep" aria-hidden />
            <button
              type="button"
              className="sch-btn"
              onClick={() => applyFit()}
              data-active={fitMode}
              title="Fit the whole schematic in the window"
            >
              Fit
            </button>
            <button
              type="button"
              className="sch-btn"
              onClick={() => zoomTo(1)}
              data-active={view !== null && Math.abs(view.scale - 1) < 0.0005}
              title="Show the schematic at 100% (actual pixels)"
            >
              100%
            </button>
          </div>

          <a
            className="sch-btn sch-download"
            href={schematicUrl}
            download="schematic.svg"
            title="Download the original schematic SVG"
          >
            <DownloadIcon size={14} />
            <span>Download SVG</span>
          </a>

          <button
            type="button"
            className="sch-btn sch-close"
            onClick={onClose}
            title="Close schematic (Esc)"
            aria-label="Close schematic"
          >
            <CloseIcon size={15} />
            <span>Close</span>
          </button>
        </div>
      </header>

      <div
        className={`sch-stage ${dragging ? 'is-dragging' : ''}`}
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        data-testid="schematic-stage"
      >
        {view ? (
          <div
            className="sch-canvas"
            style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0)` }}
            data-x={view.x.toFixed(2)}
            data-y={view.y.toFixed(2)}
          >
            <img
              className="sch-svg"
              src={schematicUrl}
              alt="DRAM controller gate-level schematic"
              width={SCHEMATIC_WIDTH}
              height={SCHEMATIC_HEIGHT}
              draggable={false}
              style={{
                width: `${SCHEMATIC_WIDTH * view.scale}px`,
                height: `${SCHEMATIC_HEIGHT * view.scale}px`,
              }}
            />
          </div>
        ) : null}

        <div className="sch-hint" aria-hidden>
          Wheel to zoom · Drag to pan · Esc to close
        </div>
      </div>
    </div>
  );
}
