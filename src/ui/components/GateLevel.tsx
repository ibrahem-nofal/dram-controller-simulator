import type { CSSProperties, ReactNode } from 'react';
import {
  COMMAND_LABEL,
  COMMAND_ORDER,
  COMMAND_TABLE,
  deriveConfig,
  deriveGateNets,
  formatHex,
  type AddressMuxNets,
  type ArbiterNets,
  type Bit,
  type CommandEncoderNets,
  type FsmState,
  type RefreshCounterNets,
  type RowDecoderNets,
  type SimState,
} from '../../core';

// ---------------------------------------------------------------------------
// Shared SVG primitives: live bits, wires and real gate symbols
// ---------------------------------------------------------------------------

type GateKind = 'AND' | 'OR' | 'XOR' | 'NOT' | 'NAND' | 'NOR';

const bitFill = (bit: Bit): string => (bit ? 'var(--accent)' : 'var(--faint)');

function GateBit({
  x,
  y,
  bit,
  anchor = 'middle',
}: {
  x: number;
  y: number;
  bit: Bit;
  anchor?: 'start' | 'middle' | 'end';
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      className="gate-bit"
      style={{ fill: bitFill(bit), fontWeight: bit ? 800 : 600 }}
    >
      {bit}
    </text>
  );
}

function Wire({
  d,
  bit,
  arrow = false,
}: {
  d: string;
  bit: Bit;
  arrow?: boolean;
}) {
  return (
    <path
      d={d}
      className={`gate-wire ${bit ? 'is-one' : 'is-zero'}`}
      markerEnd={arrow ? 'url(#gate-arrow)' : undefined}
    />
  );
}

interface GateProps {
  kind: GateKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Output bit of the gate; 1 illuminates the symbol. */
  on: Bit;
  label?: boolean;
}

/** Draws a real logic-gate symbol inside the bounding box (x, y, w, h). */
function Gate({ kind, x, y, w, h, on, label = true }: GateProps) {
  const inverted = kind === 'NAND' || kind === 'NOR' || kind === 'NOT';
  const r = inverted ? Math.min(h * 0.16, 3.2) : 0;
  const bw = inverted ? w - 2 * r : w;
  let shape = '';
  let extra = '';
  if (kind === 'AND' || kind === 'NAND') {
    shape = `M ${x} ${y} H ${x + bw - h / 2} A ${h / 2} ${h / 2} 0 0 1 ${x + bw - h / 2} ${
      y + h
    } H ${x} Z`;
  } else if (kind === 'NOT') {
    shape = `M ${x} ${y} L ${x + bw} ${y + h / 2} L ${x} ${y + h} Z`;
  } else {
    shape = `M ${x} ${y} Q ${x + bw * 0.55} ${y} ${x + bw} ${y + h / 2} Q ${
      x + bw * 0.55
    } ${y + h} ${x} ${y + h} Q ${x + bw * 0.3} ${y + h / 2} ${x} ${y} Z`;
    if (kind === 'XOR') {
      extra = `M ${x - 4.5} ${y} Q ${x + bw * 0.3 - 4.5} ${y + h / 2} ${x - 4.5} ${y + h}`;
    }
  }
  const stroke = on ? 'var(--accent)' : 'var(--border-strong)';
  const fill = on
    ? 'color-mix(in srgb, var(--accent) 20%, var(--panel))'
    : 'var(--panel-2)';

  return (
    <g className="gate-sym">
      <path d={shape} fill={fill} stroke={stroke} strokeWidth={1.3} strokeLinejoin="round" />
      {extra && (
        <path d={extra} fill="none" stroke={stroke} strokeWidth={1.3} strokeLinecap="round" />
      )}
      {inverted && (
        <circle
          cx={x + bw + r}
          cy={y + h / 2}
          r={r - 0.25}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.3}
        />
      )}
      {label && (
        <text x={x + w / 2} y={y - 3} textAnchor="middle" className="gate-kind">
          {kind}
        </text>
      )}
    </g>
  );
}

/** D flip-flop with D on the left, Q on the right and a rising-edge clock input. */
function DFlipFlop({
  x,
  y,
  w,
  h,
  index,
  d,
  q,
  capture,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  index: number;
  d: Bit;
  q: Bit;
  capture: Bit;
}) {
  const mid = y + h / 2;
  const stroke = capture ? 'var(--accent)' : 'var(--border-strong)';
  const fill = capture
    ? 'color-mix(in srgb, var(--accent) 20%, var(--panel))'
    : 'var(--panel-2)';
  return (
    <g className="gate-ff">
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={4}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.4}
      />
      <text x={x + 8} y={mid + 3} className="gate-pin" style={{ fill: bitFill(d) }}>
        D
      </text>
      <text x={x + w - 8} y={mid + 3} textAnchor="end" className="gate-pin" style={{ fill: bitFill(q) }}>
        Q
      </text>
      <text x={x + w / 2} y={y - 4} textAnchor="middle" className="gate-kind">
        D-FF {index}
      </text>
      <text x={x + w / 2} y={y + 15} textAnchor="middle" className="gate-ff-tag">
        bit {index}
      </text>
      {/* rising-edge clock triangle */}
      <path
        d={`M ${x} ${mid + 11} l 6 -4 v 8 Z`}
        fill="none"
        stroke={capture ? 'var(--accent)' : 'var(--border-strong)'}
        strokeWidth={1.2}
      />
    </g>
  );
}

function GateCard({
  index,
  title,
  subtitle,
  meta,
  children,
}: {
  index: string;
  title: string;
  subtitle: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="gate-card">
      <header className="gate-card-head">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="gate-card-index">{index}</span>
            <h3 className="gate-card-title">{title}</h3>
          </div>
          <p className="gate-card-sub">{subtitle}</p>
        </div>
        {meta && <div className="gate-card-meta">{meta}</div>}
      </header>
      <div className="gate-svg-wrap">{children}</div>
    </section>
  );
}

function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span
      className="gate-pill"
      style={{ '--gate-tone': tone } as CSSProperties}
    >
      {children}
    </span>
  );
}

function SvgDefs() {
  return (
    <defs>
      <marker
        id="gate-arrow"
        viewBox="0 0 10 10"
        refX="8"
        refY="5"
        markerWidth="5"
        markerHeight="5"
        orient="auto-start-reverse"
      >
        <path d="M0 0 L10 5 L0 10 Z" fill="var(--accent)" />
      </marker>
    </defs>
  );
}

// ---------------------------------------------------------------------------
// 1. Address multiplexer
// ---------------------------------------------------------------------------

function MuxSvg({ nets }: { nets: AddressMuxNets }) {
  const rows = [...nets.bits].reverse();
  const rowH = 44;
  const top = 48;
  const height = top + rows.length * rowH + 26;
  const sx = [22, 76, 130, 184];
  const selectBits = [nets.select.row, nets.select.col, nets.select.ref, nets.select.mode];
  const headers = ['ROW', 'COL', 'REF', 'MODE'];
  const outY = height - 10;

  return (
    <svg
      viewBox={`0 0 500 ${height}`}
      className="gate-svg"
      role="img"
      aria-label={`Address multiplexer gate schematic. Active source ${nets.source ?? 'none'}, gate output value ${nets.value}.`}
    >
      <SvgDefs />
      {headers.map((label, index) => (
        <g key={label}>
          <text x={sx[index]! + 38} y={16} textAnchor="middle" className="gate-column">
            {label}
          </text>
          <text x={sx[index]! + 38} y={29} textAnchor="middle" className="gate-sig">
            sel=
            <tspan style={{ fill: bitFill(selectBits[index]!) }} fontWeight={800}>
              {selectBits[index]}
            </tspan>
          </text>
        </g>
      ))}
      <text x={294} y={16} textAnchor="middle" className="gate-column">
        4-input OR
      </text>
      <text x={384} y={16} textAnchor="middle" className="gate-column">
        A bus bit
      </text>

      {rows.map((row, rowIndex) => {
        const mid = top + rowIndex * rowH + 20;
        const bits = [row.rowBit, row.colBit, row.refBit, row.modeBit];
        const terms = [row.rowTerm, row.colTerm, row.refTerm, row.modeTerm];
        const orTop = mid - 17;
        const orInputs = [mid - 12, mid - 4, mid + 4, mid + 12];
        const isOne = row.out === 1;
        return (
          <g key={row.index}>
            <rect
              x={2}
              y={mid - 21}
              width={496}
              height={42}
              rx={7}
              fill={isOne ? 'var(--accent-soft)' : 'transparent'}
              opacity={isOne ? 0.65 : 0.35}
            />
            <text x={10} y={mid + 3} className="gate-index">
              b{row.index}
            </text>
            {bits.map((bit, sourceIndex) => {
              const x0 = sx[sourceIndex]!;
              const gateX = x0 + 28;
              const inputBit = bit;
              const selBit = selectBits[sourceIndex]!;
              return (
                <g key={sourceIndex}>
                  <Wire d={`M ${x0 + 6} ${mid - 4} H ${gateX}`} bit={inputBit} />
                  <Wire d={`M ${x0 + 6} ${mid + 4} H ${gateX}`} bit={selBit} />
                  <GateBit x={x0 + 18} y={mid - 7.5} bit={inputBit} />
                  <GateBit x={x0 + 18} y={mid + 14.5} bit={selBit} />
                  <Gate
                    kind="AND"
                    x={gateX}
                    y={mid - 10}
                    w={24}
                    h={20}
                    on={terms[sourceIndex]!}
                  />
                  <Wire
                    d={`M ${gateX + 24} ${mid} H 266 V ${orInputs[sourceIndex]} H 278`}
                    bit={terms[sourceIndex]!}
                  />
                </g>
              );
            })}
            <Gate kind="OR" x={278} y={orTop} w={34} h={34} on={row.out} />
            <Wire d={`M 312 ${mid} H 360`} bit={row.out} arrow />
            <GateBit x={372} y={mid + 3} bit={row.out} />
            <text x={386} y={mid + 3} className="gate-sig">
              A[{row.index}]
            </text>
          </g>
        );
      })}

      <text x={10} y={outY} className="gate-sig">
        {`row=${nets.bits.map((b) => b.rowBit).reverse().join('')}  col=${nets.bits
          .map((b) => b.colBit)
          .reverse()
          .join('')}  ref=${nets.bits
          .map((b) => b.refBit)
          .reverse()
          .join('')}  mode=${nets.bits
          .map((b) => b.modeBit)
          .reverse()
          .join('')}  →  A = 0x${formatHex(nets.value, 2)} (${nets.value})`}
      </text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 2. Row decoder
// ---------------------------------------------------------------------------

function DecoderSvg({ nets }: { nets: RowDecoderNets }) {
  const { rowBits, rowCount, wordLines, activeWordLine } = nets;
  const colCount = 2;
  const perCol = Math.ceil(rowCount / colCount);
  const top = 72;
  const rowH = 42;
  const height = top + perCol * rowH + 18;
  const regionW = 248;

  return (
    <svg
      viewBox={`0 0 500 ${height}`}
      className="gate-svg"
      role="svg"
      aria-label={`Row decoder schematic with ${rowBits} bit lines, ${rowBits} NOT gates and ${rowCount} AND word-line gates. Active word line ${activeWordLine ?? 'none'}.`}
    >
      <SvgDefs />
      {/* Bit lines and their NOT gates (complements) */}
      {nets.inputBits.map((bit, index) => {
        const x = 10 + index * 122;
        const comp = nets.complements[index]!;
        return (
          <g key={index}>
            <text x={x} y={15} className="gate-column">
              row bit {index}
            </text>
            <text x={x} y={34} className="gate-sig">
              r{index}=
              <tspan style={{ fill: bitFill(bit) }} fontWeight={800}>
                {bit}
              </tspan>
            </text>
            <Wire d={`M ${x + 28} 31 H ${x + 44}`} bit={bit} />
            <Gate kind="NOT" x={x + 44} y={24} w={20} h={14} on={comp} label={false} />
            <Wire d={`M ${x + 64} 31 H ${x + 104}`} bit={comp} />
            <text x={x + 68} y={45} className="gate-sig">
              r{index}&apos;=
              <tspan style={{ fill: bitFill(comp) }} fontWeight={800}>
                {comp}
              </tspan>
            </text>
          </g>
        );
      })}

      {Array.from({ length: colCount }, (_, col) => {
        const regionX = col * regionW;
        return Array.from({ length: perCol }, (_, row) => {
          const line = col * perCol + row;
          if (line >= rowCount) return null;
          const mid = top + row * rowH + 18;
          const gateX = regionX + 150;
          const out = wordLines[line]!;
          const active = line === activeWordLine;
          return (
            <g key={line}>
              {active && (
                <rect
                  x={regionX + 2}
                  y={mid - 18}
                  width={regionW - 8}
                  height={38}
                  rx={6}
                  fill="var(--accent-soft)"
                  stroke="var(--accent)"
                  strokeWidth={1}
                />
              )}
              <text x={regionX + 8} y={mid - 5} className="gate-index">
                {String(line).padStart(2, '0')}
              </text>
              {[0, 1, 2, 3].slice(0, rowBits).map((k) => {
                const literal = ((line >> k) & 1) === 1;
                const bit = literal ? nets.inputBits[k]! : nets.complements[k]!;
                const inY = mid + (k - (rowBits - 1) / 2) * 8;
                return (
                  <g key={k}>
                    <Wire d={`M ${gateX - 14} ${inY} H ${gateX}`} bit={bit} />
                    <GateBit x={gateX - 20} y={inY + 2.6} bit={bit} />
                  </g>
                );
              })}
              <Gate kind="AND" x={gateX} y={mid - 17} w={30} h={34} on={out} label={false} />
              <Wire
                d={`M ${gateX + 30} ${mid} H ${regionX + 224}`}
                bit={out}
                arrow={out === 1}
              />
              <text
                x={regionX + 190}
                y={mid - 4}
                className="gate-sig"
                style={{ fill: out ? 'var(--accent)' : undefined }}
              >
                WL{line}
              </text>
              <GateBit x={regionX + 214} y={mid + 3} bit={out} />
            </g>
          );
        });
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 3. Refresh counter (ripple carry incrementer + D flip-flops)
// ---------------------------------------------------------------------------

function RefreshCounterSvg({ nets }: { nets: RefreshCounterNets }) {
  const stageH = 86;
  const top = 12;
  const height = top + nets.bits.length * stageH + 8;
  const railX = 492;

  return (
    <svg
      viewBox={`0 0 500 ${height}`}
      className="gate-svg"
      role="img"
      aria-label={`Refresh counter schematic with ${nets.bitCount} D flip-flops, NOT, XOR and AND gates. Current value ${nets.qValue}, next value ${nets.dValue}, increment pulse ${nets.incrementPulse}.`}
    >
      <SvgDefs />
      {nets.bits.map((stage) => {
        const i = stage.index;
        const y0 = top + i * stageH;
        const mid = y0 + 42;
        const last = i === nets.bits.length - 1;
        const laneY = mid + 34;
        const xorY = mid - 9;
        const andY = mid + 22;
        const feedbackY = y0 + 4;
        return (
          <g key={i}>
            <rect
              x={2}
              y={y0 + 2}
              width={496}
              height={stageH - 4}
              rx={8}
              fill={stage.q ? 'var(--accent-soft)' : 'var(--panel)'}
              opacity={stage.q ? 0.55 : 0.35}
            />
            <DFlipFlop
              x={28}
              y={y0 + 20}
              w={60}
              h={44}
              index={i}
              d={stage.d}
              q={stage.q}
              capture={nets.incrementPulse}
            />
            {/* clock stub */}
            <Wire d={`M 10 ${mid + 13} H 28`} bit={nets.incrementPulse} />
            <text x={10} y={mid + 25} className="gate-sig">
              CLK↑
            </text>

            {/* Q fan-out: NOT input for bit 0, XOR inputs for the other bits */}
            <Wire d={`M 88 ${mid} H 106`} bit={stage.q} />
            <GateBit x={96} y={mid - 4} bit={stage.q} />
            <text x={116} y={mid - 16} className="gate-sig">
              Q{i}
            </text>
            {i === 0 ? (
              <>
                <Wire d={`M 106 ${xorY} V ${mid + 17}`} bit={stage.q} />
                <Wire d={`M 106 ${xorY} H 142`} bit={stage.q} />
                <Wire d={`M 106 ${mid + 17} H 142`} bit={stage.q} />
              </>
            ) : (
              <>
                <Wire d={`M 106 ${mid - 13} V ${mid + 17}`} bit={stage.q} />
                <Wire d={`M 106 ${mid - 13} H 142`} bit={stage.q} />
                <Wire d={`M 106 ${mid + 17} H 142`} bit={stage.q} />
              </>
            )}

            {/* D logic: bit 0 = NOT(Q0), higher bits = Q_i XOR carry */}
            {i === 0 ? (
              <g>
                <Gate kind="NOT" x={142} y={xorY - 8} w={20} h={16} on={stage.d} />
                <Wire d={`M 162 ${xorY} H 176 V ${feedbackY} H 10 V ${mid} H 28`} bit={stage.d} />
              </g>
            ) : (
              <g>
                <Gate kind="XOR" x={142} y={xorY - 9} w={28} h={18} on={stage.d} />
                <Wire d={`M 170 ${xorY} H 178 V ${feedbackY} H 10 V ${mid} H 28`} bit={stage.d} />
              </g>
            )}
            <text x={64} y={feedbackY - 1} className="gate-sig">
              D{i}=
              <tspan style={{ fill: bitFill(stage.d) }} fontWeight={800}>
                {stage.d}
              </tspan>
            </text>

            {/* carryOut = Q_i AND carryIn */}
            <Gate kind="AND" x={142} y={andY - 9} w={28} h={18} on={stage.carryOut} />
            <Wire
              d={`M 170 ${andY} H ${railX}${last ? '' : ` V ${laneY + stageH}`}`}
              bit={stage.carryOut}
            />
            <text x={214} y={andY - 4} className="gate-sig">
              {`c${i + 1} = Q${i}·c${i} = `}
              <tspan style={{ fill: bitFill(stage.carryOut) }} fontWeight={800}>
                {stage.carryOut}
              </tspan>
            </text>

            {/* carryIn into XOR (bits > 0) and AND (all bits); c0 is tied high */}
            {i === 0 ? (
              <g>
                <Wire d={`M 100 ${laneY} H 126 V ${mid + 27} H 142`} bit={stage.carryIn} />
                <text x={94} y={laneY + 3} textAnchor="end" className="gate-sig">
                  count enable c0=
                  <tspan style={{ fill: bitFill(stage.carryIn) }} fontWeight={800}>
                    {stage.carryIn}
                  </tspan>
                </text>
              </g>
            ) : (
              <g>
                <Wire
                  d={`M ${railX} ${y0 - stageH + 42 + 22} V ${laneY} H 126 V ${mid - 5} H 142`}
                  bit={stage.carryIn}
                />
                <Wire d={`M 126 ${mid + 27} H 142`} bit={stage.carryIn} />
                <text x={300} y={y0 - stageH + 42 + 18} className="gate-sig">
                  carry c{i} ={' '}
                  <tspan style={{ fill: bitFill(stage.carryIn) }} fontWeight={800}>
                    {stage.carryIn}
                  </tspan>
                </text>
                <GateBit x={134} y={mid - 2.5} bit={stage.carryIn} />
              </g>
            )}
            <GateBit x={134} y={mid + 24.5} bit={stage.carryIn} />
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 4. Arbiter
// ---------------------------------------------------------------------------

function Sig({
  x,
  y,
  name,
  bit,
  anchor = 'end',
}: {
  x: number;
  y: number;
  name: string;
  bit: Bit;
  anchor?: 'start' | 'middle' | 'end';
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} className="gate-sig">
      {name}=
      <tspan style={{ fill: bitFill(bit) }} fontWeight={800}>
        {bit}
      </tspan>
    </text>
  );
}

function ArbiterSvg({ nets }: { nets: ArbiterNets }) {
  const gx = 118;
  const outGap = 66;
  return (
    <svg
      viewBox="0 0 500 360"
      className="gate-svg"
      role="img"
      aria-label={`Arbiter gate schematic. Refresh pending ${nets.refreshPending}, enabled ${nets.refreshEnabled}, refresh request ${nets.refreshReq}, CPU request ${nets.cpuReq}, idle ${nets.idle}, grant refresh ${nets.grantRefresh}, grant CPU ${nets.grantCpu}, ready ${nets.ready}, busy ${nets.busy}.`}
    >
      <SvgDefs />

      {/* Row 1: refresh request = NOT(NAND(pending, enabled)) */}
      <Sig x={gx - 4} y={26} name="refresh_pending" bit={nets.refreshPending} />
      <Sig x={gx - 4} y={38} name="refresh_enabled" bit={nets.refreshEnabled} />
      <Wire d={`M ${gx} 23 H ${gx + 6}`} bit={nets.refreshPending} />
      <Wire d={`M ${gx} 35 H ${gx + 6}`} bit={nets.refreshEnabled} />
      <Gate kind="NAND" x={gx + 6} y={16} w={32} h={24} on={nets.refreshReqN} />
      <Wire d={`M ${gx + 38} 28 H ${gx + 62}`} bit={nets.refreshReqN} />
      <Sig x={gx + 36} y={46} name="ref_req_n" bit={nets.refreshReqN} anchor="start" />
      <Gate kind="NOT" x={gx + 66} y={20} w={21} h={16} on={nets.refreshReq} />
      <Wire d={`M ${gx + 87} 28 H ${gx + 118}`} bit={nets.refreshReq} arrow />
      <Sig x={gx + 93} y={46} name="ref_req" bit={nets.refreshReq} anchor="start" />

      {/* Row 2: cpu_ok = AND(cpu_req, ref_req_n); idle = NOT(state_busy) */}
      <Sig x={gx - 4} y={78} name="cpu_req" bit={nets.cpuReq} />
      <Sig x={gx - 4} y={90} name="ref_req_n" bit={nets.refreshReqN} />
      <Wire d={`M ${gx} 75 H ${gx + 6}`} bit={nets.cpuReq} />
      <Wire d={`M ${gx} 87 H ${gx + 6}`} bit={nets.refreshReqN} />
      <Gate kind="AND" x={gx + 6} y={68} w={32} h={24} on={nets.cpuAllowed} />
      <Wire d={`M ${gx + 38} 80 H ${gx + 62}`} bit={nets.cpuAllowed} />
      <Sig x={gx + 44} y={98} name="cpu_ok" bit={nets.cpuAllowed} anchor="start" />

      <Sig x={326} y={80} name="state_busy" bit={nets.stateBusy} />
      <Wire d={`M 330 77 H 342`} bit={nets.stateBusy} />
      <Gate kind="NOT" x={342} y={72} w={21} h={16} on={nets.idle} />
      <Wire d={`M 363 80 H 392`} bit={nets.idle} arrow />
      <Sig x={370} y={98} name="idle" bit={nets.idle} anchor="start" />

      {/* Row 3: grants */}
      <Sig x={gx - 4} y={146} name="idle" bit={nets.idle} />
      <Sig x={gx - 4} y={158} name="ref_req" bit={nets.refreshReq} />
      <Wire d={`M ${gx} 143 H ${gx + 6}`} bit={nets.idle} />
      <Wire d={`M ${gx} 155 H ${gx + 6}`} bit={nets.refreshReq} />
      <Gate kind="AND" x={gx + 6} y={136} w={32} h={24} on={nets.grantRefresh} />
      <Wire d={`M ${gx + 38} 148 H ${gx + outGap + 8}`} bit={nets.grantRefresh} arrow />
      <Sig x={gx + 44} y={166} name="grant_refresh" bit={nets.grantRefresh} anchor="start" />

      <Sig x={326} y={146} name="idle" bit={nets.idle} />
      <Sig x={326} y={158} name="cpu_ok" bit={nets.cpuAllowed} />
      <Wire d={`M 330 143 H 342`} bit={nets.idle} />
      <Wire d={`M 330 155 H 342`} bit={nets.cpuAllowed} />
      <Gate kind="AND" x={342} y={136} w={32} h={24} on={nets.grantCpu} />
      <Wire d={`M 374 148 H 440`} bit={nets.grantCpu} arrow />
      <Sig x={380} y={166} name="grant_cpu" bit={nets.grantCpu} anchor="start" />

      {/* Row 4: any_req = OR(ref_req, cpu_req); none_req = NOR(ref_req, cpu_req) */}
      <Sig x={gx - 4} y={216} name="ref_req" bit={nets.refreshReq} />
      <Sig x={gx - 4} y={228} name="cpu_req" bit={nets.cpuReq} />
      <Wire d={`M ${gx} 213 H ${gx + 6}`} bit={nets.refreshReq} />
      <Wire d={`M ${gx} 225 H ${gx + 6}`} bit={nets.cpuReq} />
      <Gate kind="OR" x={gx + 6} y={206} w={32} h={24} on={nets.anyReq} />
      <Wire d={`M ${gx + 38} 218 H ${gx + outGap + 16}`} bit={nets.anyReq} arrow />
      <Sig x={gx + 44} y={236} name="any_req" bit={nets.anyReq} anchor="start" />

      <Sig x={326} y={216} name="ref_req" bit={nets.refreshReq} />
      <Sig x={326} y={228} name="cpu_req" bit={nets.cpuReq} />
      <Wire d={`M 330 213 H 342`} bit={nets.refreshReq} />
      <Wire d={`M 330 225 H 342`} bit={nets.cpuReq} />
      <Gate kind="NOR" x={342} y={206} w={32} h={24} on={nets.noneReq} />
      <Wire d={`M 374 218 H 444`} bit={nets.noneReq} arrow />
      <Sig x={380} y={236} name="none_req" bit={nets.noneReq} anchor="start" />

      {/* Row 5: ready = AND(idle, none_req); busy = OR(state_busy, any_req) */}
      <Sig x={gx - 4} y={286} name="idle" bit={nets.idle} />
      <Sig x={gx - 4} y={298} name="none_req" bit={nets.noneReq} />
      <Wire d={`M ${gx} 283 H ${gx + 6}`} bit={nets.idle} />
      <Wire d={`M ${gx} 295 H ${gx + 6}`} bit={nets.noneReq} />
      <Gate kind="AND" x={gx + 6} y={276} w={32} h={24} on={nets.ready} />
      <Wire d={`M ${gx + 38} 288 H ${gx + outGap + 6}`} bit={nets.ready} arrow />
      <Sig x={gx + 44} y={306} name="READY" bit={nets.ready} anchor="start" />

      <Sig x={326} y={286} name="state_busy" bit={nets.stateBusy} />
      <Sig x={326} y={298} name="any_req" bit={nets.anyReq} />
      <Wire d={`M 330 283 H 342`} bit={nets.stateBusy} />
      <Wire d={`M 330 295 H 342`} bit={nets.anyReq} />
      <Gate kind="OR" x={342} y={276} w={32} h={24} on={nets.busy} />
      <Wire d={`M 374 288 H 440`} bit={nets.busy} arrow />
      <Sig x={380} y={306} name="BUSY" bit={nets.busy} anchor="start" />

      {/* Live controller status outputs (mirror state.signals) */}
      <line x1={10} y1={326} x2={490} y2={326} className="gate-divider" />
      <text x={10} y={346} className="gate-column">
        live status outputs
      </text>
      <Sig x={172} y={346} name="refreshing" bit={nets.refreshing} />
      <Sig x={232} y={346} name="active" bit={nets.active} />
      <Sig x={300} y={346} name="req" bit={nets.req} />
      <Sig x={356} y={346} name="ack" bit={nets.ack} />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 5. Command encoder
// ---------------------------------------------------------------------------

const ALL_STATES: FsmState[] = [
  'IDLE',
  'MODE_SET',
  'ACTIVE',
  'ROW_WAIT',
  'COL_CMD',
  'CAS_WAIT',
  'DATA',
  'PRECHARGE',
  'PRE_WAIT',
  'AUTO_REFRESH',
  'REF_WAIT',
];

function EncoderSvg({ nets }: { nets: CommandEncoderNets }) {
  const flag = (name: FsmState): Bit => nets.flags.find((item) => item.state === name)?.on ?? 0;
  const gx = 128;
  return (
    <svg
      viewBox="0 0 500 366"
      className="gate-svg"
      role="img"
      aria-label={`Command encoder gate schematic. Decoded pins CS_n ${nets.csN}, RAS_n ${nets.rasN}, CAS_n ${nets.casN}, WE_n ${nets.weN}.`}
    >
      <SvgDefs />

      {/* readCmd / writeCmd = AND(COL_CMD, op) */}
      <text x={10} y={13} className="gate-column">
        column command decode
      </text>
      <Sig x={gx - 4} y={32} name="COL_CMD" bit={flag('COL_CMD')} />
      <Sig x={gx - 4} y={44} name="op_read" bit={nets.opRead} />
      <Wire d={`M ${gx} 29 H ${gx + 6}`} bit={flag('COL_CMD')} />
      <Wire d={`M ${gx} 41 H ${gx + 6}`} bit={nets.opRead} />
      <Gate kind="AND" x={gx + 6} y={22} w={32} h={24} on={nets.readCmd} />
      <Wire d={`M ${gx + 38} 34 H ${gx + 58}`} bit={nets.readCmd} />
      <Sig x={gx + 42} y={52} name="read_cmd" bit={nets.readCmd} anchor="start" />

      <Sig x={328} y={32} name="COL_CMD" bit={flag('COL_CMD')} />
      <Sig x={328} y={44} name="op_write" bit={nets.opWrite} />
      <Wire d={`M 332 29 H 344`} bit={flag('COL_CMD')} />
      <Wire d={`M 332 41 H 344`} bit={nets.opWrite} />
      <Gate kind="AND" x={344} y={22} w={32} h={24} on={nets.writeCmd} />
      <Wire d={`M 376 34 H 398`} bit={nets.writeCmd} />
      <Sig x={380} y={52} name="write_cmd" bit={nets.writeCmd} anchor="start" />

      {/* RAS_n equation */}
      <line x1={10} y1={64} x2={490} y2={64} className="gate-divider" />
      <Sig x={gx - 4} y={88} name="ACTIVE" bit={flag('ACTIVE')} />
      <Sig x={gx - 4} y={100} name="PRECHARGE" bit={flag('PRECHARGE')} />
      <Sig x={gx - 4} y={112} name="AUTO_REFRESH" bit={flag('AUTO_REFRESH')} />
      <Sig x={gx - 4} y={124} name="MODE_SET" bit={flag('MODE_SET')} />
      <Wire d={`M ${gx} 85 H ${gx + 6}`} bit={flag('ACTIVE')} />
      <Wire d={`M ${gx} 97 H ${gx + 6}`} bit={flag('PRECHARGE')} />
      <Wire d={`M ${gx} 109 H ${gx + 6}`} bit={flag('AUTO_REFRESH')} />
      <Wire d={`M ${gx} 121 H ${gx + 6}`} bit={flag('MODE_SET')} />
      <Gate kind="OR" x={gx + 6} y={78} w={34} h={46} on={nets.rasLow} />
      <Wire d={`M ${gx + 40} 101 H ${gx + 72}`} bit={nets.rasLow} />
      <Sig x={gx + 48} y={121} name="ras_low" bit={nets.rasLow} anchor="start" />
      <Gate kind="NOT" x={gx + 72} y={93} w={22} h={16} on={nets.rasN} />
      <Wire d={`M ${gx + 94} 101 H ${gx + 136}`} bit={nets.rasN} arrow />
      <Sig x={gx + 100} y={121} name="RAS_n" bit={nets.rasN} anchor="start" />

      {/* CAS_n equation */}
      <line x1={10} y1={134} x2={490} y2={134} className="gate-divider" />
      <Sig x={gx - 4} y={157} name="read_cmd" bit={nets.readCmd} />
      <Sig x={gx - 4} y={169} name="write_cmd" bit={nets.writeCmd} />
      <Sig x={gx - 4} y={181} name="AUTO_REFRESH" bit={flag('AUTO_REFRESH')} />
      <Sig x={gx - 4} y={193} name="MODE_SET" bit={flag('MODE_SET')} />
      <Wire d={`M ${gx} 154 H ${gx + 6}`} bit={nets.readCmd} />
      <Wire d={`M ${gx} 166 H ${gx + 6}`} bit={nets.writeCmd} />
      <Wire d={`M ${gx} 178 H ${gx + 6}`} bit={flag('AUTO_REFRESH')} />
      <Wire d={`M ${gx} 190 H ${gx + 6}`} bit={flag('MODE_SET')} />
      <Gate kind="OR" x={gx + 6} y={147} w={34} h={46} on={nets.casLow} />
      <Wire d={`M ${gx + 40} 170 H ${gx + 72}`} bit={nets.casLow} />
      <Sig x={gx + 48} y={190} name="cas_low" bit={nets.casLow} anchor="start" />
      <Gate kind="NOT" x={gx + 72} y={162} w={22} h={16} on={nets.casN} />
      <Wire d={`M ${gx + 94} 170 H ${gx + 136}`} bit={nets.casN} arrow />
      <Sig x={gx + 100} y={190} name="CAS_n" bit={nets.casN} anchor="start" />

      {/* WE_n equation */}
      <line x1={10} y1={203} x2={490} y2={203} className="gate-divider" />
      <Sig x={gx - 4} y={219} name="write_cmd" bit={nets.writeCmd} />
      <Sig x={gx - 4} y={231} name="PRECHARGE" bit={flag('PRECHARGE')} />
      <Sig x={gx - 4} y={243} name="MODE_SET" bit={flag('MODE_SET')} />
      <Wire d={`M ${gx} 216 H ${gx + 6}`} bit={nets.writeCmd} />
      <Wire d={`M ${gx} 228 H ${gx + 6}`} bit={flag('PRECHARGE')} />
      <Wire d={`M ${gx} 240 H ${gx + 6}`} bit={flag('MODE_SET')} />
      <Gate kind="OR" x={gx + 6} y={211} w={34} h={38} on={nets.weLow} />
      <Wire d={`M ${gx + 40} 230 H ${gx + 72}`} bit={nets.weLow} />
      <Sig x={gx + 48} y={248} name="we_low" bit={nets.weLow} anchor="start" />
      <Gate kind="NOT" x={gx + 72} y={222} w={22} h={16} on={nets.weN} />
      <Wire d={`M ${gx + 94} 230 H ${gx + 136}`} bit={nets.weN} arrow />
      <Sig x={gx + 100} y={248} name="WE_n" bit={nets.weN} anchor="start" />

      {/* CS_n tied low */}
      <line x1={10} y1={260} x2={490} y2={260} className="gate-divider" />
      <Sig x={gx - 4} y={284} name="tie low" bit={0} />
      <Wire d={`M ${gx} 281 H ${gx + 62}`} bit={0} arrow />
      <Sig x={gx + 72} y={284} name="CS_n" bit={nets.csN} anchor="start" />
      <text x={gx + 142} y={284} className="gate-note">
        tied low for every command (incl. NOP = L H H H)
      </text>

      {/* Pin summary */}
      <line x1={10} y1={316} x2={490} y2={316} className="gate-divider" />
      <Sig x={18} y={340} name="CS_n" bit={nets.csN} anchor="start" />
      <Sig x={112} y={340} name="RAS_n" bit={nets.rasN} anchor="start" />
      <Sig x={212} y={340} name="CAS_n" bit={nets.casN} anchor="start" />
      <Sig x={312} y={340} name="WE_n" bit={nets.weN} anchor="start" />
      <text x={18} y={358} className="gate-note">
        pins sampled on the rising clock edge · L = 0 drives the command
      </text>
    </svg>
  );
}

export function GateLevel({ state }: { state: SimState }) {
  const nets = deriveGateNets(state);
  const derived = deriveConfig(state.config);
  const sig = state.signals;
  const levelText = (bit: Bit) => (bit ? 'H' : 'L');
  const pinsText = `${levelText(nets.encoder.csN)} ${levelText(nets.encoder.rasN)} ${levelText(
    nets.encoder.casN,
  )} ${levelText(nets.encoder.weN)}`;

  return (
    <div className="drawer-pane gate-pane space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="var(--accent)">live netlist</Pill>
        <span className="chip">
          cycle <span className="font-mono text-ink">#{state.cycle}</span>
        </span>
        <span className="chip">
          state <span className="font-mono text-ink">{state.fsm.state}</span>
        </span>
        <span className="chip">
          A bus <span className="font-mono text-ink">0x{formatHex(nets.mux.value, derived.addressHexDigits)}</span>
        </span>
      </div>
      <p className="text-[11.5px] leading-relaxed text-ink-muted">
        Every schematic below is derived directly from the running simulation (no separate gate
        state): blue wires and values are logic <strong className="text-ink">1</strong>, dim
        wires are logic <strong className="text-ink">0</strong>. Gates are drawn as real AND, OR,
        NAND, NOR, XOR, NOT and D flip-flop symbols; the inputs and outputs update on every clock
        edge.
      </p>

      <GateCard
        index="01"
        title="Address multiplexer"
        subtitle="A(11:0) selects the row address, column counter, refresh counter row or mode-register word through AND product terms and OR gates."
        meta={
          <>
            <Pill tone="var(--accent)">source {nets.mux.source ?? 'none'}</Pill>
            <Pill tone="var(--ok)">A = 0x{formatHex(nets.mux.value, derived.addressHexDigits)}</Pill>
          </>
        }
      >
        <MuxSvg nets={nets.mux} />
      </GateCard>

      <GateCard
        index="02"
        title="Row decoder"
        subtitle="Each row bit is inverted by a NOT gate to form its complement; one AND gate per word line decodes one-hot. The enabled word line opens the row in the memory cell array."
        meta={
          <>
            <Pill tone="var(--row)">row {nets.decoder.row}</Pill>
            <Pill tone={nets.decoder.valid ? 'var(--accent)' : 'var(--faint)'}>
              enable {nets.decoder.valid}
            </Pill>
            <Pill tone="var(--accent)">
              WL {nets.decoder.activeWordLine ?? '—'}
            </Pill>
          </>
        }
      >
        <DecoderSvg nets={nets.decoder} />
      </GateCard>

      <GateCard
        index="03"
        title="Refresh counter"
        subtitle="A ripple-carry incrementer built from NOT, XOR and AND gates feeding D flip-flops. The flip-flops capture D on the rising clock edge of the last REF_WAIT cycle (increment pulse)."
        meta={
          <>
            <Pill tone="var(--refresh)">Q = {nets.counter.qValue}</Pill>
            <Pill tone="var(--accent)">D = {nets.counter.dValue}</Pill>
            <Pill tone={nets.counter.incrementPulse ? 'var(--ok)' : 'var(--faint)'}>
              increment {nets.counter.incrementPulse}
            </Pill>
          </>
        }
      >
        <RefreshCounterSvg nets={nets.counter} />
      </GateCard>

      <GateCard
        index="04"
        title="Arbiter"
        subtitle="Refresh pending AND refresh enabled is inverted to form the refresh request. The request blocks the CPU path and wins IDLE; READY is asserted only when idle with no request."
        meta={
          <>
            <Pill tone={nets.arbiter.grantRefresh ? 'var(--refresh)' : 'var(--accent)'}>
              grant {nets.arbiter.grantRefresh ? 'refresh' : nets.arbiter.grantCpu ? 'CPU' : '—'}
            </Pill>
            <Pill tone="var(--ok)">READY {nets.arbiter.ready}</Pill>
            <Pill tone="var(--warn)">BUSY {nets.arbiter.busy}</Pill>
          </>
        }
      >
        <ArbiterSvg nets={nets.arbiter} />
      </GateCard>

      <GateCard
        index="05"
        title="Command encoder"
        subtitle="State flags and the operation bit are decoded into one-hot command terms, ORed into the active-low RAS/CAS/WE equations and inverted to drive the command pins."
        meta={
          <>
            <Pill tone="var(--accent)">{COMMAND_LABEL[sig.command]}</Pill>
            <Pill tone="var(--ok)">pins {pinsText}</Pill>
          </>
        }
      >
        <div className="gate-flag-strip" aria-label="State flags and operation inputs">
          <span className="gate-flag-label">state</span>
          {ALL_STATES.map((name) => {
            const on = nets.encoder.flags.find((item) => item.state === name)?.on ?? 0;
            return (
              <span
                key={name}
                className={`gate-flag ${on ? 'is-on' : ''}`}
                title={`${name} = ${on}`}
              >
                {name}
                <b>{on}</b>
              </span>
            );
          })}
          <span className="gate-flag-label">op</span>
          <span className={`gate-flag ${nets.encoder.opRead ? 'is-on' : ''}`}>
            read<b>{nets.encoder.opRead}</b>
          </span>
          <span className={`gate-flag ${nets.encoder.opWrite ? 'is-on' : ''}`}>
            write<b>{nets.encoder.opWrite}</b>
          </span>
          <span className={`gate-flag ${nets.encoder.opRefresh ? 'is-on' : ''}`}>
            refresh<b>{nets.encoder.opRefresh}</b>
          </span>
        </div>
        <EncoderSvg nets={nets.encoder} />
        <div className="gate-table-wrap">
          <table className="gate-table">
            <thead>
              <tr>
                <th>command</th>
                <th>CS_n</th>
                <th>RAS_n</th>
                <th>CAS_n</th>
                <th>WE_n</th>
              </tr>
            </thead>
            <tbody>
              {COMMAND_ORDER.map((name) => {
                const pin = COMMAND_TABLE[name];
                const active = sig.command === name;
                return (
                  <tr key={name} className={active ? 'is-active' : ''}>
                    <td>
                      {active ? '▸ ' : ''}
                      {COMMAND_LABEL[name]}
                    </td>
                    <td>{pin.csN ? 'H' : 'L'}</td>
                    <td>{pin.rasN ? 'H' : 'L'}</td>
                    <td>{pin.casN ? 'H' : 'L'}</td>
                    <td>{pin.weN ? 'H' : 'L'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GateCard>
    </div>
  );
}

