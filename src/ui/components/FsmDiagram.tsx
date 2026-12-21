import type { CSSProperties } from 'react';
import {
  deriveConfig,
  getActivePath,
  getMaStageLabel,
  type FsmState,
  type SimState,
} from '../../core';
import { stateTone } from '../colors';
import { FSM_FULL } from '../format';
import { Panel } from './Panel';

const TONES = {
  accent: 'var(--accent)',
  refresh: 'var(--refresh)',
  row: 'var(--row)',
  col: 'var(--col)',
  write: 'var(--write)',
  read: 'var(--read)',
  ok: 'var(--ok)',
} as const;

type ToneKey = keyof typeof TONES;

interface NodeSpec {
  key: string;
  state: FsmState;
  lane: 'access' | 'refresh' | 'idle';
  x: number;
  y: number;
  label: string;
  line1: string;
  line2: string;
  tone: ToneKey;
}

interface EdgeSpec {
  key: string;
  d: string;
  from: FsmState;
  lane: 'access' | 'refresh';
  tone: ToneKey;
  dashed?: boolean;
}

const NODE_W = 104;
const NODE_H = 48;
const X_A = 18;
const X_B = 146;
const X_C = 274;
const Y_1 = 28;
const Y_2 = 98;
const Y_3 = 168;
const Y_4 = 238;

export function FsmDiagram({
  state,
  expanded = false,
  onExpand,
}: {
  state: SimState;
  expanded?: boolean;
  onExpand?: () => void;
}) {
  const d = deriveConfig(state.config);
  const fsm = state.fsm;
  const lane = getActivePath(state);
  const activeState = fsm.state;
  const laneActive = lane !== 'idle';
  const currentTone = stateTone(state);
  const casTone: ToneKey = fsm.operation === 'write' ? 'write' : 'read';
  const burstLength = state.transaction?.burstLength ?? d.access.burstLength;

  const nodes: NodeSpec[] = [
    {
      key: 'idle',
      state: 'IDLE',
      lane: 'idle',
      x: X_A,
      y: Y_1,
      label: 'IDLE',
      line1: 'arbitrate',
      line2: 'READY = !BUSY',
      tone: 'accent',
    },
    {
      key: 'mode',
      state: 'MODE_SET',
      lane: 'access',
      x: X_B,
      y: Y_1,
      label: 'MODE_SET',
      line1: '1 cycle',
      line2: 'A = mode word',
      tone: 'ok',
    },
    {
      key: 'active',
      state: 'ACTIVE',
      lane: 'access',
      x: X_C,
      y: Y_1,
      label: 'ACTIVE',
      line1: '1 cycle',
      line2: 'A = row · RAS low',
      tone: 'row',
    },
    {
      key: 'cas-wait',
      state: 'CAS_WAIT',
      lane: 'access',
      x: X_A,
      y: Y_2,
      label: 'CAS_WAIT',
      line1: `CL-1 = ${d.access.casWait}`,
      line2: 'read only · NOP',
      tone: 'read',
    },
    {
      key: 'col-cmd',
      state: 'COL_CMD',
      lane: 'access',
      x: X_B,
      y: Y_2,
      label: 'COL_CMD',
      line1: '1 cycle',
      line2:
        fsm.operation === 'write'
          ? 'WRITE · A = col'
          : fsm.operation === 'read'
            ? 'READ · A = col'
            : 'READ/WRITE · col',
      tone: casTone,
    },
    {
      key: 'row-wait',
      state: 'ROW_WAIT',
      lane: 'access',
      x: X_C,
      y: Y_2,
      label: 'ROW_WAIT',
      line1: `tRCD-1 = ${d.access.rowWait}`,
      line2: 'NOP · row open',
      tone: 'row',
    },
    {
      key: 'data',
      state: 'DATA',
      lane: 'access',
      x: X_A,
      y: Y_3,
      label: 'DATA',
      line1: `BL${burstLength} beats`,
      line2:
        fsm.operation === 'write'
          ? 'write beats · col++'
          : fsm.operation === 'read'
            ? 'read beats · col++'
            : 'burst beats · col++',
      tone: casTone,
    },
    {
      key: 'precharge',
      state: 'PRECHARGE',
      lane: 'access',
      x: X_B,
      y: Y_3,
      label: 'PRECHARGE',
      line1: '1 cycle',
      line2: 'close row · tRP',
      tone: 'accent',
    },
    {
      key: 'pre-wait',
      state: 'PRE_WAIT',
      lane: 'access',
      x: X_C,
      y: Y_3,
      label: 'PRE_WAIT',
      line1: `tRP-1 = ${d.access.preWait}`,
      line2: 'NOP · then IDLE',
      tone: 'accent',
    },
    {
      key: 'auto-refresh',
      state: 'AUTO_REFRESH',
      lane: 'refresh',
      x: X_A,
      y: Y_4,
      label: 'AUTO_REFRESH',
      line1: '1 cycle',
      line2: 'A = row ctr',
      tone: 'refresh',
    },
    {
      key: 'ref-wait',
      state: 'REF_WAIT',
      lane: 'refresh',
      x: X_B,
      y: Y_4,
      label: 'REF_WAIT',
      line1: `tRFC-1 = ${d.refresh.wait}`,
      line2: 'NOP · row protected',
      tone: 'refresh',
    },
  ];

  const edges: EdgeSpec[] = [
    {
      key: 'e-idle-mode',
      d: 'M 122 52 H 146',
      from: 'IDLE',
      lane: 'access',
      tone: 'ok',
      dashed: true,
    },
    {
      key: 'e-mode-active',
      d: 'M 250 52 H 274',
      from: 'MODE_SET',
      lane: 'access',
      tone: 'ok',
    },
    {
      key: 'e-idle-active',
      d: 'M 122 64 H 136 V 86 H 300 V 76',
      from: 'IDLE',
      lane: 'access',
      tone: 'accent',
      dashed: true,
    },
    {
      key: 'e-active-row',
      d: 'M 326 76 V 98',
      from: 'ACTIVE',
      lane: 'access',
      tone: 'row',
    },
    {
      key: 'e-row-col',
      d: 'M 274 122 H 250',
      from: 'ROW_WAIT',
      lane: 'access',
      tone: 'row',
    },
    {
      key: 'e-col-cas',
      d: 'M 146 122 H 122',
      from: 'COL_CMD',
      lane: 'access',
      tone: 'read',
    },
    {
      key: 'e-cas-data',
      d: 'M 94 146 V 168',
      from: 'CAS_WAIT',
      lane: 'access',
      tone: 'read',
    },
    {
      key: 'e-col-data',
      d: 'M 170 146 V 158 H 46 V 168',
      from: 'COL_CMD',
      lane: 'access',
      tone: 'write',
    },
    {
      key: 'e-data-pre',
      d: 'M 122 192 H 146',
      from: 'DATA',
      lane: 'access',
      tone: casTone,
    },
    {
      key: 'e-pre-prewait',
      d: 'M 250 192 H 274',
      from: 'PRECHARGE',
      lane: 'access',
      tone: 'accent',
    },
    {
      key: 'e-prewait-idle',
      d: 'M 378 192 H 396 V 14 H 70 V 28',
      from: 'PRE_WAIT',
      lane: 'access',
      tone: 'accent',
    },
    {
      key: 'e-idle-ref',
      d: 'M 18 40 H 6 V 262 H 18',
      from: 'IDLE',
      lane: 'refresh',
      tone: 'refresh',
    },
    {
      key: 'e-ref-refwait',
      d: 'M 122 262 H 146',
      from: 'AUTO_REFRESH',
      lane: 'refresh',
      tone: 'refresh',
    },
    {
      key: 'e-refwait-idle',
      d: 'M 250 262 H 388 V 7 H 86 V 28',
      from: 'REF_WAIT',
      lane: 'refresh',
      tone: 'refresh',
    },
  ];

  return (
    <Panel
      index="02"
      title="FSM state"
      titleId="panel-title-fsm"
      expanded={expanded}
      onExpand={onExpand}
      accent={currentTone}
      meta={
        <>
          <span className="chip chip-xs chip-tone" style={{ '--chip-tone': currentTone } as CSSProperties}>
            {FSM_FULL[fsm.state]}
          </span>
          <span className="chip chip-xs chip-hide-sm">
            {fsm.state === 'IDLE' ? 'waiting' : `${fsm.elapsed}/${fsm.duration}`}
          </span>
        </>
      }
      bodyClassName="p-1.5"
    >
      <div className="diagram-wrap">
        <svg
          viewBox="0 0 402 386"
          preserveAspectRatio="xMidYMid meet"
          className="svg-fit"
          role="img"
          aria-label={`FSM diagram. Current state ${FSM_FULL[fsm.state]}, operation ${fsm.operation ?? 'idle'}.`}
        >
          <defs>
            {(Object.keys(TONES) as ToneKey[]).map((tone) => (
              <marker
                key={tone}
                id={`fsm-arrow-${tone}`}
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 Z" fill={TONES[tone]} />
              </marker>
            ))}
          </defs>

          {/* Edges */}
          {edges.map((edge) => {
            const live = laneActive && edge.lane === lane && edge.from === activeState;
            const color = TONES[edge.tone];
            return (
              <path
                key={edge.key}
                d={edge.d}
                className={`fsm-edge ${live ? 'is-live' : ''}`}
                strokeDasharray={edge.dashed ? '4 3' : undefined}
                style={
                  {
                    '--node-color': color,
                    stroke: color,
                    opacity: live ? 1 : laneActive ? (edge.lane === lane ? 0.75 : 0.28) : 0.55,
                  } as CSSProperties
                }
                markerEnd={`url(#fsm-arrow-${edge.tone})`}
              />
            );
          })}

          {/* Nodes */}
          {nodes.map((node) => {
            const isActive = node.state === activeState;
            const onPath = !isActive && node.lane !== 'idle' && node.lane === lane;
            const color = TONES[node.tone];
            return (
              <g key={node.key} style={{ '--node-color': color } as CSSProperties}>
                <title>{`${node.label} — ${FSM_FULL[node.state]}${isActive ? ' (current state)' : ''}`}</title>
                <rect
                  x={node.x}
                  y={node.y}
                  width={NODE_W}
                  height={NODE_H}
                  rx={10}
                  className={`fsm-node ${isActive ? 'is-active' : ''} ${onPath ? 'is-path' : ''}`}
                />
                <text x={node.x + NODE_W / 2} y={node.y + 17} textAnchor="middle" className="fsm-node-label">
                  {node.label}
                </text>
                <text
                  x={node.x + NODE_W / 2}
                  y={node.y + 30}
                  textAnchor="middle"
                  className="fsm-node-sub"
                  style={isActive ? { fill: 'var(--text)' } : undefined}
                >
                  {node.line1}
                </text>
                <text x={node.x + NODE_W / 2} y={node.y + 41} textAnchor="middle" className="fsm-node-sub">
                  {node.line2}
                </text>
              </g>
            );
          })}

          {/* Rules box */}
          <g>
            <rect
              x={18}
              y={308}
              width={360}
              height={70}
              rx={10}
              fill="var(--panel-2)"
              stroke="var(--border)"
              strokeDasharray="4 3"
            />
            <text x={30} y={325} className="fsm-title">
              SDRAM rules
            </text>
            <text x={30} y={340} className="fsm-rule">
              • pending AUTO REFRESH wins IDLE over a waiting CPU request
            </text>
            <text x={30} y={353} className="fsm-rule">
              • a burst is never interrupted; one IDLE cycle between operations
            </text>
            <text x={30} y={366} className="fsm-rule">
              • dashed: MRS only when loaded mode ≠ config; IDLE → ACTIVE otherwise
            </text>
          </g>
        </svg>
      </div>

      <div className="panel-foot">
        <span className="foot-item">
          <span className="foot-dot" style={{ backgroundColor: TONES.accent }} />
          access lane
        </span>
        <span className="foot-item">
          <span className="foot-dot" style={{ backgroundColor: TONES.refresh }} />
          refresh lane
        </span>
        <span className="foot-item foot-hide-sm">
          active node ={' '}
          <span className="mono" style={{ color: currentTone }}>
            {FSM_FULL[fsm.state]}
          </span>
        </span>
        <span className="foot-item foot-right">
          A(11:0): <span className="mono text-ink">{getMaStageLabel(state)}</span>
        </span>
      </div>
    </Panel>
  );
}
