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

const NODE_W = 120;
const NODE_H = 52;
const X_A = 10;
const X_B = 140;
const X_C = 270;
const Y_1 = 18;
const Y_2 = 78;
const Y_3 = 138;
const Y_4 = 198;

const RULES: Array<{ text: string; indent?: boolean }> = [
  { text: '• refresh wins IDLE over a CPU request' },
  { text: '• burst never interrupted; 1 IDLE cycle' },
  { text: '• dashed MRS only when mode ≠ config' },
  { text: 'else IDLE → ACTIVE directly', indent: true },
];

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
      line2: 'READY=!BUSY',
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
      line2: 'A=mode word',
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
      line2: 'A=row · RAS↓',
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
      line2: 'read · NOP',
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
          ? 'WRITE · A=col'
          : fsm.operation === 'read'
            ? 'READ · A=col'
            : 'col access',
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
      line2: 'NOP·row open',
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
          ? 'write · col++'
          : fsm.operation === 'read'
            ? 'read · col++'
            : 'burst · col++',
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
      line2: 'close · tRP',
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
      line2: 'NOP → IDLE',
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
      line2: 'A=row ctr',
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
      line2: 'row protected',
      tone: 'refresh',
    },
  ];

  const edges: EdgeSpec[] = [
    {
      key: 'e-idle-mode',
      d: 'M 130 43 H 140',
      from: 'IDLE',
      lane: 'access',
      tone: 'ok',
      dashed: true,
    },
    {
      key: 'e-mode-active',
      d: 'M 260 43 H 270',
      from: 'MODE_SET',
      lane: 'access',
      tone: 'ok',
    },
    {
      key: 'e-idle-active',
      d: 'M 130 60 H 136 V 73 H 330 V 70',
      from: 'IDLE',
      lane: 'access',
      tone: 'accent',
      dashed: true,
    },
    {
      key: 'e-active-row',
      d: 'M 330 70 V 78',
      from: 'ACTIVE',
      lane: 'access',
      tone: 'row',
    },
    {
      key: 'e-row-col',
      d: 'M 270 103 H 260',
      from: 'ROW_WAIT',
      lane: 'access',
      tone: 'row',
    },
    {
      key: 'e-col-cas',
      d: 'M 140 103 H 130',
      from: 'COL_CMD',
      lane: 'access',
      tone: 'read',
    },
    {
      key: 'e-cas-data',
      d: 'M 70 130 V 138',
      from: 'CAS_WAIT',
      lane: 'access',
      tone: 'read',
    },
    {
      key: 'e-col-data',
      d: 'M 200 130 V 134 H 100 V 138',
      from: 'COL_CMD',
      lane: 'access',
      tone: 'write',
    },
    {
      key: 'e-data-pre',
      d: 'M 130 163 H 140',
      from: 'DATA',
      lane: 'access',
      tone: casTone,
    },
    {
      key: 'e-pre-prewait',
      d: 'M 260 163 H 270',
      from: 'PRECHARGE',
      lane: 'access',
      tone: 'accent',
    },
    {
      key: 'e-prewait-idle',
      d: 'M 390 170 H 396 V 9 H 72 V 18',
      from: 'PRE_WAIT',
      lane: 'access',
      tone: 'accent',
    },
    {
      key: 'e-idle-ref',
      d: 'M 10 34 H 4 V 223 H 10',
      from: 'IDLE',
      lane: 'refresh',
      tone: 'refresh',
    },
    {
      key: 'e-ref-refwait',
      d: 'M 130 223 H 140',
      from: 'AUTO_REFRESH',
      lane: 'refresh',
      tone: 'refresh',
    },
    {
      key: 'e-refwait-idle',
      d: 'M 260 223 H 402 V 4 H 56 V 18',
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
          viewBox="0 0 408 368"
          preserveAspectRatio="xMidYMid meet"
          className="svg-fit fsm-svg"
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
                markerWidth="5"
                markerHeight="5"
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
              <g
                key={node.key}
                data-fsm-node={node.key}
                data-fsm-box={`${node.x},${node.y},${NODE_W},${NODE_H}`}
                style={{ '--node-color': color } as CSSProperties}
              >
                <title>{`${node.label} — ${FSM_FULL[node.state]}${isActive ? ' (current state)' : ''}`}</title>
                <rect
                  x={node.x}
                  y={node.y}
                  width={NODE_W}
                  height={NODE_H}
                  rx={10}
                  className={`fsm-node ${isActive ? 'is-active' : ''} ${onPath ? 'is-path' : ''}`}
                />
                <text x={node.x + NODE_W / 2} y={node.y + 16} textAnchor="middle" className="fsm-node-label">
                  {node.label}
                </text>
                <text
                  x={node.x + NODE_W / 2}
                  y={node.y + 32}
                  textAnchor="middle"
                  className="fsm-node-sub"
                  style={isActive ? { fill: 'var(--text)' } : undefined}
                >
                  {node.line1}
                </text>
                <text x={node.x + NODE_W / 2} y={node.y + 46} textAnchor="middle" className="fsm-node-sub">
                  {node.line2}
                </text>
              </g>
            );
          })}

          {/* Rules box */}
          <g>
            <rect
              x={12}
              y={256}
              width={384}
              height={104}
              rx={10}
              fill="var(--panel-2)"
              stroke="var(--border)"
              strokeDasharray="4 3"
              data-fsm-rules-box=""
            />
            <text x={24} y={275} className="fsm-title">
              SDRAM rules
            </text>
            {RULES.map((rule, index) => (
              <text key={rule.text} x={24} y={294 + index * 17} className="fsm-rule">
                {rule.indent ? `  ${rule.text}` : rule.text}
              </text>
            ))}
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
