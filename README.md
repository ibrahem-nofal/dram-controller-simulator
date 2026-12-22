# SDRAM Controller Simulator

An interactive, browser-based simulator of a synchronous DRAM (**SDRAM**) controller, built as a computer-architecture course project following [`docs/lecture_4.md`](docs/lecture_4.md). It shows, one rising clock edge at a time, how the controller turns CPU read/write requests into the SDRAM commands `ACTIVE`, `READ`, `WRITE`, `PRECHARGE`, `AUTO REFRESH` and `MODE REGISTER SET` (encoded on `CS_n` / `RAS_n` / `CAS_n` / `WE_n`) over the multiplexed address bus `A(11:0)` and data bus `D(7:0)` — including burst length 4/8 via the mode register, the column address counter, periodic refresh, and data loss when refresh stops.

The simulation engine is a **pure, deterministic TypeScript core** (`src/core`) with no React dependency. The React UI (`src/ui`) only renders the current state, drives one `step(state, inputs)` call per rising clock edge, and forwards user actions.

> Arabic explanation for the discussion / presentation: [`docs/EXPLANATION_AR.md`](docs/EXPLANATION_AR.md)

## Version history

| Version | What changed |
| --- | --- |
| `v2.1` | Base SDRAM controller simulator: SDRAM commands, BL4/BL8 burst, mode register, refresh and retention, single-screen dashboard. |
| `v2.2` | Added the Gate Level tab: address multiplexer, row decoder, refresh counter, arbiter and command encoder drawn as live logic gates, with the highlighted command truth table. |
| `v2.3` | Replaced the drawer Gate Level tab with one full-screen, connected gate-level circuit of the whole SDRAM controller (`Gate level` button in the top bar): ELK-placed stage columns, a deterministic label-aware orthogonal router (hop arcs, junction dots), group-coloured live wires, expandable wide buses (`A(11:0)` mux and row decoder), wheel zoom / drag pan / Fit / minimap, and travelling pulse + FF-flash animation. |

---

## Quick start

Requirements: Node.js 20+ and npm (developed with Node 26 / npm 11).

```bash
npm install
npm run dev        # start the Vite dev server (http://localhost:5173)
npm test           # run the Vitest suite (79 tests in 9 files)
npm run build      # type-check (tsc -b) and produce dist/
npm run preview    # serve the production build locally
npm run test:watch # watch mode while editing the core
```

Stack: React 18, TypeScript 5.7 (`strict`), Vite 6, Tailwind CSS 3.4 (class-based dark/light theme), Vitest 3, and [`elkjs`](https://github.com/kieler/elkjs) 0.10 (lazy-loaded layout engine used for Gate Level block placement). No UI component library; every diagram is hand-written SVG.

---

## What the simulator shows

- **Top bar (single-screen dashboard)** — brand, a one-line explanation of the current cycle, cycle badge, shortcuts to the inspector drawer tabs (`Log`, `Examples`, `Settings`, `Refresh math`; the address chip opens `Address`), the **Gate level** button that opens the full-screen connected circuit, and the theme toggle; row 2 has the CPU address (hex/binary, optional `0x`/`0b` prefix), write data, `Read` / `Write`, `Run` / `Pause`, `Step`, `Reset`, a logarithmic speed slider (1 – 1200 cycles/s), the four guided scenario buttons (`P1`–`P4`), the `REF ON/OFF` switch and the status lamps.
- **Status lamps** — `READY`, `BUSY`, `ACTIVE`, `REFRESHING`, `REF_PEND` (hover for the full meaning and condition). The live command pins, `A(11:0)` source, `D(7:0)` owner and mode register appear in the block diagram's live-interface panel and in the timing diagram.
- **Animated SDRAM block diagram** — the controller sits outside the SDRAM: `CPU`, `Arbiter`, `Control logic` (FSM), `Command encoder`, `Refresh timer` and a `Live interface` readout drive `CLK`, `CS_n`, `WE_n`, `RAS_n`, `CAS_n`, `A(11:0)` and `D(7:0)`. Inside the SDRAM: `Address register`, `Control logic`, `Row address mux`, `Column address counter`, `Refresh counter`, `Column decoder`, `I/O logic`, `Data input register`, `Data output register`, `Row address latches`, `Row decoder` and the `16×16` `Memory cell array`. Active blocks and data paths glow.
- **FSM diagram** — the eleven states `IDLE`, `MODE_SET`, `ACTIVE`, `ROW_WAIT`, `COL_CMD`, `CAS_WAIT`, `DATA`, `PRECHARGE`, `PRE_WAIT`, `AUTO_REFRESH`, `REF_WAIT` with the current state, transition, operation and `elapsed/duration`.
- **Live timing diagram** — the last 38 clock cycles of `CLK`, `REQ`, decoded `CMD`, `CS_n`, `RAS_n`, `CAS_n`, `WE_n`, `A(11:0)`, `COL CTR`, `D(7:0)`, `ACK`, `BUSY`, `REFRESHING`, `REF_PEND` and the FSM state strip; hover any cycle for its exact values.
- **Address breakdown** — binary view with row bits and column bits colour-coded, row/column values, and the current source on `A(11:0)` (row, column counter, refresh row or mode word).
- **Memory grid** — `16×16` array labelled `A(11:0)` / `D(7:0)` with the burst column window highlighted (consecutive columns the burst will touch), target row/column, selected cell, refreshing row, per-row age and corrupted-cell shading; click a cell to copy its address into the address field.
- **Inspector drawer with five tabs**:
  1. **Event log** — every arbitration decision, command, beat, ACK and retention failure, with All / Access / Refresh / Warnings filters.
  2. **Lecture Examples** — three editable calculators (byte rate, bandwidth, refresh schedule) that reproduce the lecture numbers by default, plus an interleaved / DDR / RDRAM comparison.
  3. **Address** — detailed row/column breakdown.
  4. **Refresh & math** — `Automatic refresh` switch, refresh statistics, the real-world 64 ms / 4096 rows / 2083-cycle calculation, live sweep/retention numbers and the guided-scenario cards.
  5. **Settings** — validated editing of geometry, burst/access timing, refresh, retention and clock period, with a derived summary and `Apply & reset`.
- **Full-screen Gate Level circuit** (top-bar `Gate level` button) — one connected, left-to-right schematic of the whole controller with live netlist-driven wires: `CPU inputs` and `Refresh timer` → `Arbiter` → `Control FSM` → `Command encoder` → `SDRAM pins`; `Control FSM` → `Mux select` → `Address mux` → `Address pins`; `Refresh counter` + CPU `row`/`col`/`mode` → `Address mux` (also → `Row decoder` → `Memory array`); `Control FSM` → `Status logic` → `Status pins`. Real gate symbols sit inside titled blocks; wires are orthogonal with hop arcs on every crossing and junction dots on fan-outs, labelled once per wire, with bright blue `1` / grey `0` cores and thin group-coloured jackets (request, command, address, refresh, status). The wide `Address mux` and `Row decoder` show a readable bit slice (`×12 bits`, `×16 word lines`) and expand all bits / word lines in place on click. Top strip: cycle, FSM state, Run, Pause, Step, Reset, speed slider, Animate toggle and zoom controls (`+`, `-`, `Fit`, wheel zoom, drag pan, minimap); bottom strip: the current-cycle explanation and which block drives which. Changed wires carry a travelling pulse to a destination glow, flip-flops flash on the clock edge, Step plays one pulse (frozen while paused), and `prefers-reduced-motion` falls back to colour-only updates. Click a block to zoom to it; `Esc` or Close restores the full circuit.
- **Dark / light theme** — dark by default, remembered in `localStorage`.

### Keyboard shortcuts

Active when focus is **not** in an input, select or button, and no panel/drawer is open:

| Key | Action |
| --- | --- |
| `Space` | Run / Pause |
| `→` or `S` | Step one clock cycle |
| `R` | Reset the simulation |
| `+` / `-` / `0` or `F` | Gate Level only: zoom in, zoom out, Fit (full circuit) |
| `Esc` | Close the expanded panel or the inspector drawer; in Gate Level, step back from zoomed / expanded to the full circuit, then close the overlay |

### CPU request protocol in the UI

1. Enter the address (and data for a write) and press **Read** or **Write**. The request is latched; `Read` / `Write` stay disabled while a request is outstanding.
2. Press **Run** or **Step** to let the controller sample `REQ` and serve the request. `REQ` is held high until `ACK`.
3. On the rising edge of `ACK` (on the last data beat of the burst) the result is shown and `REQ` is released. The UI inserts **one `REQ`-low cycle** before it presents a newly queued request, because the controller only recognises a new request after `REQ` has returned low.

`Reset` clears the memory and timing state but keeps the current configuration and the refresh on/off setting. `Apply & reset` commits a new configuration, stops the clock and re-initializes everything with the new parameters (mode register powers up at BL4 / CL2).

---

## The simulated controller

The controller and the SDRAM are **synchronous**: one simulation step is one rising clock edge (one `tCLK` = 7.5 ns by default). Commands are **one-cycle commands** sampled on that rising edge — `RAS_n`, `CAS_n` and `WE_n` are no longer levels held low for a whole access; each cycle encodes exactly one command from the lecture table.

### Command truth table

Levels are listed in the order `CS_n RAS_n CAS_n WE_n` (`L` = 0, drives the command; `H` = 1).

| Command | `CS_n` | `RAS_n` | `CAS_n` | `WE_n` | When the simulator issues it |
| --- | --- | --- | --- | --- | --- |
| `NOP` | L | H | H | H | `IDLE`, `ROW_WAIT`, `CAS_WAIT`, `DATA`, `PRE_WAIT`, `REF_WAIT` |
| `ACTIVE` | L | L | H | H | `ACTIVE` state: row on `A(11:0)`, row latched |
| `READ` | L | H | L | H | `COL_CMD` for a read: starting column on `A(11:0)` |
| `WRITE` | L | H | L | L | `COL_CMD` for a write: starting column on `A(11:0)` |
| `PRECHARGE` | L | L | H | L | `PRECHARGE` state: close the open row |
| `AUTO REFRESH` | L | L | L | H | `AUTO_REFRESH` state: refresh row on `A(11:0)` |
| `MODE REGISTER SET` | L | L | L | L | `MODE_SET` state: mode word on `A(11:0)` |

`CS_n` is tied low for every command including `NOP` (`L H H H`), exactly as in the course table. `encodeCommand` / `decodeCommand` in `src/core/commands.ts` round-trip every row, and the gate-level command encoder reproduces the same pins with gates.

### Pin / signal summary

| Side | Signal | Dir (controller) | Meaning |
| --- | --- | --- | --- |
| CPU | `REQ` | in | Level request. Sampled every rising edge; a rising assertion is latched once, and the line must return low before another request is recognised. |
| CPU | `R/W` | in | `1` = read, `0` = write (convention used in the docs and UI; the core models `rw: 'read' \| 'write'`). |
| CPU | `ADDR` | in | `rowBits + colBits` bits, default 8 (`A[7:4]` row, `A[3:0]` column). Bits above the configured width are masked off. |
| CPU | `DATA_IN` | in | Write data, `dataBits` wide (default 8), sampled when the request is latched. |
| CPU | `DATA_OUT` | out | Read data: the first beat of the burst, published in `lastResult` when the burst completes (`ACK` pulses on the last beat). |
| CPU | `ACK` | out | One-cycle pulse on the **last data beat** of the burst. |
| CPU | `READY` | status | `!BUSY`. |
| CPU | `BUSY` | status | Active access, active refresh, pending refresh, latched CPU request, or any non-`IDLE` FSM state. |
| CPU | `ACTIVE` | status | FSM is serving a read or write (`MODE_SET`, `ACTIVE`, `ROW_WAIT`, `COL_CMD`, `CAS_WAIT`, `DATA`, `PRECHARGE`, `PRE_WAIT`). |
| CPU | `REFRESHING` | status | FSM is running a refresh (`AUTO_REFRESH`, `REF_WAIT`). |
| CPU | `REFRESH_PENDING` | status | Refresh timer has expired but the refresh has not started yet. |
| SDRAM | `CLK` | out | Clock; commands and addresses are sampled on its rising edge (one step = one rising edge). |
| SDRAM | `CS_n` | out, active-low | Chip select. Tied low for every command in this project. |
| SDRAM | `RAS_n` | out, active-low | Low in the `ACTIVE`, `PRECHARGE`, `AUTO REFRESH` and `MODE REGISTER SET` command cycles; high otherwise. |
| SDRAM | `CAS_n` | out, active-low | Low in the `READ`, `WRITE`, `AUTO REFRESH` and `MODE REGISTER SET` command cycles; high otherwise. |
| SDRAM | `WE_n` | out, active-low | Low in the `WRITE`, `PRECHARGE` and `MODE REGISTER SET` command cycles; high otherwise. |
| SDRAM | `A(11:0)` | out | Multiplexed address bus, labelled `A(11:0)` as in the lecture. Logical bits are zero-extended: row on `ACTIVE`, column (and the next columns from the column address counter) on `READ`/`WRITE`, the refresh row on `AUTO REFRESH`, or the mode-register word on `MODE REGISTER SET`. Released (`—`) on `NOP`/`PRECHARGE` command cycles. |
| SDRAM | `D(7:0)` | inout, tri-state | Write: controller drives the byte on every beat of the burst (starting with the `WRITE` cycle). Read: SDRAM drives consecutive cell bytes during the data beats. High-Z at all other times, and during refresh. |

### Address mapping, burst columns and the mode register

```
addressBits = rowBits + colBits
row = (A >> colBits) & (rowCount - 1)     // high bits: A[addressBits-1 : colBits]
col =  A        & (colCount - 1)          // low bits:  A[colBits-1 : 0]
```

Defaults: 16 rows × 16 columns × 8 bits, `A[7:4]` = row, `A[3:0]` = column. Example: `0x3A = 0011 1010` → row 3, column 10. `composeAddress(row, col)` is the inverse. The geometry is configurable (`rowBits`, `colBits` each 2–5), and the display array shows 16 × 16 cells for clarity while the buses keep the lecture labels `A(11:0)` and `D(7:0)`.

- A burst starts at `col` and visits `burstLength` consecutive columns, wrapping inside the row (`(col + beat - 1) % colCount`). The **column address counter** supplies the next column on each beat; the block diagram, timing diagram and gate-level address mux show its live value.
- **Write burst:** the same byte is written to every beat (columns `col … col + BL - 1`), starting on the `WRITE` cycle itself (write latency 0).
- **Read burst:** data appears after CAS latency; each beat returns the value of its own column, so the first beat is the cell at `col`, the second at `col + 1`, etc. `lastResult.data` is the first beat.
- **Mode register word:** `A[2:0]` = burst-length code (`010` = 4, `011` = 8), `A[6:4]` = CAS latency. BL4 / CL2 = `0x22`, BL8 / CL2 = `0x23`. The mode register powers up at **BL4 / CL2**; if the active configuration asks for a different burst length or CAS latency, the first CPU access is preceded by a `MODE REGISTER SET` cycle (`MODE_SET` state) and later accesses do not repeat it.

### Access timing model

`deriveConfig()` in `src/core/config.ts` computes every duration from the configuration:

```
tRC              = max(tRAS + tRP, tRCD + CL + BL)
prechargeOffset  = tRC - tRP                 // PRECHARGE cycle, 0-based from the ACTIVE cycle
rowWait          = tRCD - 1                  // NOP cycles between ACTIVE and READ/WRITE (ROW_WAIT)
casWait          = CL - 1                    // NOP cycles between READ and the first data beat (CAS_WAIT)
read burst start = tRCD + CL
write burst start= tRCD                      // write latency 0: first beat on the WRITE cycle
read ACK         = tRCD + CL + BL - 1
write ACK        = tRCD + BL - 1
dataRead         = prechargeOffset - (tRCD + CL)   // DATA-state cycles for a read
dataWrite        = prechargeOffset - (tRCD + 1)    // DATA-state cycles for a write
preWait          = tRP - 1                   // PRE_WAIT cycles after PRECHARGE
idleOffset       = tRC                       // ACTIVE + tRC = first IDLE cycle
refresh command  = 1 cycle                   // AUTO_REFRESH
refresh wait     = tRFC - 1                  // REF_WAIT cycles
```

Defaults: `tCLK = 7.5 ns`, `tRCD = 2`, `CL = 2`, `tRAS = 6`, `tRP = 2`, `tRFC = 9`, `BL = 4` (or 8). The row cycle is therefore **`tRC = 8` cycles for BL4** (`max(6+2, 2+2+4)`) and **`tRC = 12` cycles for BL8** (`max(6+2, 2+2+8)`). State durations are clamped to at least one cycle. `tRAS ≥ tRCD + 1` is enforced so `PRECHARGE` always follows the column command.

### Access FSM

```
IDLE → [MODE_SET(1)] → ACTIVE(1) → ROW_WAIT(tRCD-1) → COL_CMD(1)
     → [CAS_WAIT(CL-1) for reads] → DATA(dataRead | dataWrite)
     → PRECHARGE(1) → PRE_WAIT(tRP-1) → IDLE
```

| State | Cycles (default BL4 / CL2) | Command on the rising edge | `A(11:0)` | `D(7:0)` | What happens |
| --- | --- | --- | --- | --- | --- |
| `IDLE` | — | `NOP` | — | High-Z | Arbitration: pending refresh first, otherwise a latched CPU request. If the mode register differs from the configuration the grant enters `MODE_SET`, else `ACTIVE`. |
| `MODE_SET` | 1 | `MODE REGISTER SET` (L L L L) | mode word (`0x22` / `0x23`) | High-Z | Loads burst length and CAS latency into the mode register; only on the first access after reset/config change when the values differ. |
| `ACTIVE` | 1 | `ACTIVE` (L L H H) | row | High-Z | Row address is sampled into the row address latches; the row decoder opens one word line. |
| `ROW_WAIT` | `tRCD - 1` = 1 | `NOP` | — | High-Z | Waits `tRCD` cycles from `ACTIVE` to the column command; the row address is on `A` only during `ACTIVE`. |
| `COL_CMD` | 1 | `READ` (L H L H) or `WRITE` (L H L L) | starting column | write: first beat; read: High-Z | Column command sampled; the column address counter starts from the column on `A`. A write drives beat 1 in this same cycle. |
| `CAS_WAIT` | `CL - 1` = 1 (reads only) | `NOP` | column | High-Z | Counts CAS latency from `READ` to the first data beat. |
| `DATA` | `dataRead` = 2 / `dataWrite` = 3 | `NOP` | next column of the burst | beat bytes | Data beats stream: SDRAM drives read bytes, controller drives the written byte. Each beat advances the column counter. |
| `PRECHARGE` | 1 | `PRECHARGE` (L L H L) | — | beat if the burst is still streaming | Closes the row; for a read burst this happens while data beats are still being delivered by the pipeline. |
| `PRE_WAIT` | `tRP - 1` = 1 | `NOP` | next column if a beat is still streaming | beat if still streaming | Waits out `tRP`; the last read beat and `ACK` can land here. |
| `IDLE` | — | `NOP` | — | High-Z | `ACK` is already low; the next operation is granted on the following rising edge. |

Notes:

- `ACK` is a **one-cycle pulse on the last data beat** (`beat === burstLength`), not tied to a separate `DONE` state. That is why a read burst can still be receiving beats during `PRECHARGE` / `PRE_WAIT`: the beat pipeline is generated from the transaction's `burstStartCycle`, `burstLength` and `casLatency`, independent of the FSM state.
- For a read, `DATA` lasts 2 cycles (beats 2 and 3 with defaults) and beats 3 and 4 fall in `PRECHARGE` and `PRE_WAIT`.
- `tRCD` is respected exactly: `ACTIVE` at cycle *n*, `ROW_WAIT` at *n+1*, `READ`/`WRITE` at *n+2*.

### Default BL4 waveform — read `0x3A` (row 3, columns 10–13 hold `A5, 11, 22, 33`)

`REQ` is asserted for the first step; the grant and `ACTIVE` happen on the same rising edge, cycle 1.

| Cycle | State | Command | Pins `CS_n RAS_n CAS_n WE_n` | `A(11:0)` | `D(7:0)` | `ACK` |
| --- | --- | --- | --- | --- | --- | --- |
| 0 (reset) | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |
| 1 | `ACTIVE` | `ACTIVE` | L L H H | row 3 | High-Z | 0 |
| 2 | `ROW_WAIT` | `NOP` | L H H H | — | High-Z | 0 |
| 3 | `COL_CMD` | `READ` | L H L H | col 10 | High-Z | 0 |
| 4 | `CAS_WAIT` | `NOP` | L H H H | col 10 | High-Z | 0 |
| 5 | `DATA` | `NOP` | L H H H | col 10 | `0xA5` (beat 1, SDRAM) | 0 |
| 6 | `DATA` | `NOP` | L H H H | col 11 | `0x11` (beat 2, SDRAM) | 0 |
| 7 | `PRECHARGE` | `PRECHARGE` | L L H L | — | `0x22` (beat 3, SDRAM) | 0 |
| 8 | `PRE_WAIT` | `NOP` | L H H H | col 13 | `0x33` (beat 4, SDRAM) | **1** |
| 9 | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |

Data appears on the rising edges of cycles **5, 6, 7 and 8** (`READ` at cycle 3 + CAS latency 2), `ACK` pulses on cycle 8, and `PRECHARGE` at cycle 7 overlaps the tail of the read burst. The row cycle from `ACTIVE` to the IDLE cycle is `tRC = 8` cycles (cycles 1–9).

### Default BL4 waveform — write `0xA5` to `0x3A` (row 3, columns 10–13)

| Cycle | State | Command | Pins `CS_n RAS_n CAS_n WE_n` | `A(11:0)` | `D(7:0)` | `ACK` |
| --- | --- | --- | --- | --- | --- | --- |
| 0 (reset) | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |
| 1 | `ACTIVE` | `ACTIVE` | L L H H | row 3 | High-Z | 0 |
| 2 | `ROW_WAIT` | `NOP` | L H H H | — | High-Z | 0 |
| 3 | `COL_CMD` | `WRITE` | L H L L | col 10 | `0xA5` (beat 1, controller) | 0 |
| 4 | `DATA` | `NOP` | L H H H | col 11 | `0xA5` (beat 2, controller) | 0 |
| 5 | `DATA` | `NOP` | L H H H | col 12 | `0xA5` (beat 3, controller) | 0 |
| 6 | `DATA` | `NOP` | L H H H | col 13 | `0xA5` (beat 4, controller) | **1** |
| 7 | `PRECHARGE` | `PRECHARGE` | L L H L | — | High-Z | 0 |
| 8 | `PRE_WAIT` | `NOP` | L H H H | — | High-Z | 0 |
| 9 | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |

Write beats land on cycles **3, 4, 5 and 6** (write latency 0), filling columns 10–13 with `0xA5`. Each beat commits on its cycle, `ACK` pulses on the last beat at cycle 6, `PRECHARGE` is at cycle 7 and the FSM returns to `IDLE` at cycle 9.

### Burst 8 with `MODE REGISTER SET`

With `burstLength = 8` (the power-on mode register is BL4 / CL2) the first access starts with `MODE_SET`:

| Cycle | State | Command | `A(11:0)` | Read `D(7:0)` | Write `D(7:0)` | `ACK` |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `MODE_SET` | `MODE REGISTER SET` (L L L L) | `0x23` (BL8, CL2) | High-Z | High-Z | 0 |
| 2 | `ACTIVE` | `ACTIVE` | row | High-Z | High-Z | 0 |
| 3 | `ROW_WAIT` | `NOP` | — | High-Z | High-Z | 0 |
| 4 | `COL_CMD` | `READ` / `WRITE` | starting column | High-Z | beat 1 | 0 |
| 5 | `CAS_WAIT` / `DATA` | `NOP` | column | High-Z / — | beat 2 | 0 |
| 6–11 | `DATA` | `NOP` | next columns | beats 1–6 | beats 3–8 | 0 |
| 12 | `PRECHARGE` | `PRECHARGE` | — | beat 7 | High-Z | 0 |
| 13 | `PRE_WAIT` | `NOP` | last column | beat 8 | High-Z | **1** (read) / 0 |
| 14 | `IDLE` | `NOP` | — | High-Z | High-Z | 0 |

For a BL8 read: beats on cycles 6–13, `ACK` and PRECHARGE handled as shown (PRECHARGE at cycle 12 with `ACK` on cycle 13, which is the `PRE_WAIT` cycle). For a BL8 write: beats on cycles **4–11**, `ACK` on cycle 11, `PRECHARGE` at 12 and `IDLE` at 14. Once loaded, the mode register is not rewritten on later accesses until a new configuration is applied (which restores the power-on BL4 / CL2 value).

### Refresh FSM, timer and row counter

```
IDLE → AUTO_REFRESH(1) → REF_WAIT(tRFC - 1) → IDLE
```

| State | Cycles (default `tRFC = 9`) | Command | `A(11:0)` | `D(7:0)` | What happens |
| --- | --- | --- | --- | --- | --- |
| `AUTO_REFRESH` | 1 | `AUTO REFRESH` (L L L H) | refresh row from the refresh counter (through the row address mux) | High-Z | The SDRAM samples the refresh command and the row address at the rising edge. The refresh timer reloads to `refreshIntervalCycles`. |
| `REF_WAIT` | `tRFC - 1` = 8 | `NOP` | — | High-Z | Refresh recovery. On the **last** `REF_WAIT` cycle the refresh counter increment pulse is high; the D flip-flops capture `Q + 1` on the next rising edge. |
| `IDLE` | — | `NOP` | — | High-Z | Row counter has advanced modulo the row count, `refreshesCompleted` increments, the refreshed row is recorded and the FSM is ready to arbitrate again. |

AUTO REFRESH uses the refresh counter through the row address mux, exactly as in the lecture block diagram. It is **not** a RAS-only refresh: `AUTO REFRESH` is the single command `L L L H`; `CAS_n` only goes low for that one command cycle and returns high during `REF_WAIT`.

With defaults (refresh enabled, no CPU traffic):

| Cycle | Event |
| --- | --- |
| 40 | `countdown` reaches 0 → pending → arbiter grants refresh → `AUTO_REFRESH` (row 0 on `A(11:0)`, `L L L H`) |
| 41–48 | `REF_WAIT` (8 cycles); the refresh counter increment pulse is high on cycle 48 |
| 49 | `IDLE`; refresh counter is now 1, `refreshesCompleted = 1` |
| 80 | next `AUTO_REFRESH` (row 1) |

- **Timer:** `countdown` starts at `refreshIntervalCycles` (40 by default) on reset. On every cycle with refresh enabled and no request already pending, it decrements by one. When it reaches 0 the refresh becomes *pending* (`REFRESH_DUE` log). When the refresh is granted the timer reloads to `refreshIntervalCycles`. The timer keeps running while the controller is busy, so a timer expiry during an access leaves the refresh *pending* until the controller is back in `IDLE`.
- **Row counter:** starts at 0, supplies the refresh row, and increments `(rowCounter + 1) % rowCount` when the last `REF_WAIT` cycle ends. A full sweep of all rows takes `rowCount × interval` cycles = `16 × 40 = 640` cycles with defaults. With `tRFC = 9` the 16 refreshes themselves occupy `16 × 9 = 144` cycles of that sweep.
- **Arbitration rules:**
  1. A refresh **never** interrupts an access or another refresh, and an access never interrupts a refresh. An access whose burst is in flight always finishes its beats even if `PRECHARGE` has already closed the row.
  2. In `IDLE`, a **pending refresh beats a waiting CPU request**; the CPU request stays queued in `cpu.pending`.
  3. A CPU request arriving while the controller is busy is latched in the one-entry pending slot and served after the controller returns to `IDLE` (and after any pending refresh).
  4. Only one CPU request is latched at a time. The `IDLE` cycle after an operation is the separation between operations; the next command is issued on the following rising edge.
- **`REQ` re-arming:** `REQ` is sampled every step. A request is latched on a rising assertion; `REQ` must be observed low at least once before another rising assertion is accepted. The UI holds `REQ` high until `ACK`, then inserts one `REQ`-low cycle.

Result: with one outstanding CPU request — the only situation the UI creates — a CPU access and a refresh never overlap; they strictly alternate through `IDLE`.

### Retention and data loss

Model: every row has an **age** (`rowAges[row]`, starting at 0) — the number of cycles since it was last refreshed or accessed.

- A row's age is reset to 0 on any cycle in which it is *touched*: an access is granted to it, its refresh starts, it is the row of the access currently in progress (including access `PRECHARGE`/`PRE_WAIT`), or it is the row currently being refreshed (including `REF_WAIT`). On all other cycles its age increments by 1.
- When an untouched row's age reaches **`retentionLimitCycles + 1`** (default **801**) the whole row is marked **corrupted** (`RETENTION_EXPIRED` is logged, once per row). Corrupted is sticky: refreshes and reads never repair a cell. Writing a burst repairs **only the cells the burst writes** and resets the row's age to 0.
- Reading a corrupted cell still returns the stored value, but with `corrupted = true` (the result is flagged if *any* beat of the burst read a corrupted cell), a `CORRUPT_READ` log warning per corrupted beat, and a warning in the result strip. Reading does **not** clear the corrupted flag.
- With refresh enabled and the default settings, a row is refreshed every `16 × 40 = 640` cycles; it is protected during its 9-cycle refresh, so its age never exceeds 631 — comfortably below 801. With refresh disabled, all rows that are not accessed start from age 0 and expire together at cycle 801 (the first cycle at which age > 800). (If a row is accessed in the meantime, only that row is reset and expires later.)

**Turning refresh off** (`REF ON/OFF` switch, the `Automatic refresh` switch, or the *Data loss without refresh* preset) pauses the countdown and cancels any pending request; an in-flight refresh is allowed to finish. Turning refresh back on resumes the countdown from where it paused; if the countdown was already 0 (including when a pending request was cancelled), the refresh becomes pending on the next cycle.

### Real-world refresh calculation

With real SDRAM values from the lecture — **64 ms** retention, **4096 rows** and `tCLK = 7.5 ns`:

```
64 ms / 4096 rows = 15.625 µs per row refresh
15.625 µs / 7.5 ns = 2083.33 cycles
→ rounded down = 2083 cycles between AUTO REFRESH commands
2083 × 7.5 ns = 15.6225 µs → 4096-row sweep ≈ 63.99 ms
```

Rounding down guarantees the full sweep completes inside the 64 ms retention window. The simulator's default `refreshIntervalCycles = 40`, `tRFC = 9` and `retentionLimitCycles = 800` are **demo values** chosen so a full 16-row sweep (640 cycles) fits inside 800 cycles and a single burst (8 cycles for BL4) is easy to watch. The *Refresh & math* tab shows both calculations, and the *Lecture Examples* tab has an editable refresh-schedule calculator (128 ms / 4096 rows / 60 ns → 31.25 µs between refreshes, 245.76 µs total, 0.192 % overhead).

### Configuration and validation

Editable in the **Settings** tab (`src/core/config.ts`); invalid input is blocked with inline messages and never reaches the core (`validateConfig`).

| Field | Default | Allowed values | Notes |
| --- | --- | --- | --- |
| `rowBits` | 4 | integer 2 – 5 | `2^rowBits` rows (4 – 32). |
| `colBits` | 4 | integer 2 – 5 | `2^colBits` columns (4 – 32). |
| `dataBits` | 8 | integer 4 – 16 (core) | Data-bus width; the UI keeps it at 8 bits (`D(7:0)`). |
| `tRcd` | 2 | integer 1 – 10 | `ACTIVE` to `READ`/`WRITE` command delay. |
| `casLatency` | 2 | integer 1 – 4 | `READ` to first data beat; stored in the mode register. |
| `burstLength` | 4 | 4 or 8 | Loaded through `MODE REGISTER SET`; `tRC` grows from 8 to 12 cycles at defaults. |
| `tRas` | 6 | integer 2 – 20, and `tRas ≥ tRcd + 1` | Minimum `ACTIVE` to `PRECHARGE`. |
| `tRp` | 2 | integer 1 – 4 | Precharge (`PRECHARGE` + `PRE_WAIT` = 1 + (tRP − 1) cycles). |
| `tRFC` | 9 | integer 2 – 40 | `AUTO REFRESH` + recovery (`AUTO_REFRESH` 1 cycle + `REF_WAIT` tRFC − 1 cycles). |
| `refreshIntervalCycles` | 40 | integer 1 – 1 000 000 | Cycles between refresh requests (gap between refresh starts). |
| `retentionLimitCycles` | 800 | integer 1 – 10 000 000 | An untouched row corrupts at `limit + 1` cycles. |
| `clockPeriodNs` | 7.5 | finite number 0.001 – 10 000 | `tCLK` (133.33 MHz at 7.5 ns); display and math only. |

Applying a configuration stops the clock and recreates the initial state (memory re-initialized to zeros, timers restarted, mode register back to power-on BL4 / CL2, log cleared). Presets restore `DEFAULT_CONFIG` and refresh enabled.

---

## Guided presets

All four presets reset to the default configuration, restore hex address input and run automatically; you can press `Pause` or use `Step` at any moment.

| # | Preset | Setup | Stop condition | What to observe |
| --- | --- | --- | --- | --- |
| 1 | **Burst write** | Write `0xA5` to `0x3A` (row 3, cols 10–13), BL4, 4 cycles/s. | Rising `ACK`. | `ACTIVE` row 3 in cycle 1, `WRITE` column 10 in cycle 3, four beats on cycles 3–6 filling cols 10–13, `ACK` on beat 4 at cycle 6; `PRECHARGE` cycle 7, `IDLE` cycle 9. The memory grid highlights the burst column window 10–13. |
| 2 | **Burst read** | Seed cell (3, 10) = `0xA5`; read `0x3A`, BL4, 4 cycles/s. | Rising `ACK`. | `ACTIVE` cycle 1, `READ` cycle 3, data beats on cycles 5–8 (SDRAM drives `D(7:0)`), `ACK` on cycle 8. `PRECHARGE` at cycle 7 overlaps the last two beats. `DATA_OUT = 0xA5` from the first beat. |
| 3 | **Refresh + waiting CPU** | Refresh countdown starts at 1, row 5/col 2 seeded `0x3C`; a CPU read of `0x52` is presented once `AUTO_REFRESH` is observed, 6 cycles/s. | Rising `ACK`. | `AUTO_REFRESH` fires in cycle 1 (`tRFC = 9`), row 0 on `A(11:0)`. The CPU read arrives in cycle 2 and waits in `cpu.pending`; `IDLE` at cycle 10, `ACTIVE` row 5 at cycle 11, `READ` col 2 at cycle 13, data beats on cycles 15–18, `ACK` at cycle 18 with first beat `0x3C`. Refresh is never interrupted and wins the first `IDLE`. |
| 4 | **Data loss without refresh** | Refresh disabled; array filled with a demo pattern; `0x3A` previews the filled value; 900 cycles/s. | First corrupted cell. | Every row goes untouched from age 0 to 801; at cycle 801 all 256 cells are marked corrupted and the clock stops. Showing that the cells still display their stale values but are flagged as lost data. |

---

## Lecture Examples tab

Three editable calculators (each with **Reset defaults**) plus a comparison section, all using decimal MB (10⁶ bytes) and µs:

| Calculator | Inputs (defaults) | Results (lecture defaults) |
| --- | --- | --- |
| **Byte rate** | `tCLK` 7.5 ns, basic DRAM access 60 ns, BL4 row cycle 8, BL8 row cycle 12, row size 2048 bytes, row overhead 4 cycles | Basic DRAM 1 B / 60 ns = **16.67 MB/s**; SDRAM burst 4 = 4 B / (8 × 7.5 ns) = **66.67 MB/s**; burst 8 = 8 B / (12 × 7.5 ns) = **88.89 MB/s**; full 2048-byte row = 2048 B / ((2048 + 4) × 7.5 ns) = **133.07 MB/s** |
| **Memory bandwidth** | `tCLK` 7.5 ns, data bus 32 bits | SDRAM (one transfer per clock) 133.33 MHz × 4 B = **533 MB/s**; DDR SDRAM (both edges) 2 × 133.33 × 4 = **1066 MB/s** (whole MB/s truncated) |
| **Refresh schedule** | Retention window 128 ms, row count 4096, time per refresh 60 ns | Between refreshes 128 ms / 4096 = **31.25 µs**; total refresh time 4096 × 60 ns = **245.76 µs**; overhead 0.192 %; cycles from the live `tCLK`; lecture baseline 64 ms / 4096 = 15.625 µs → 2083 cycles; live simulation rows / interval / `tRFC` |

**Comparison cards:** *Interleaved memory* (overlap bank accesses to hide latency), *DDR SDRAM* (same command/address structure, data on both clock edges — 533 → 1066 MB/s), and *RDRAM* (narrow, high-clock packetised channel with high latency and cost).

---

## Gate Level circuit (full-screen)

The top-bar **Gate level** button opens one full-screen, connected schematic of the whole controller — the drawer keeps five tabs (`Event log`, `Lecture Examples`, `Address`, `Refresh & math`, `Settings`). `src/core/gates.ts` is a **pure combinational/sequential derivation over `SimState`** — no separate gate state exists. `deriveGateNets(state)` returns five netlists, and `src/core/circuit.ts` derives the single-circuit model (14 blocks, their edge-stacked ports, 31 labelled wires and live bit values) from those nets:

1. **Address multiplexer** — for each address bit, four AND product terms (`rowBit·rowSel`, `colBit·colSel`, `refBit·refSel`, `modeBit·modeSel`) feed a 4-input OR; the selected value appears on `A(11:0)` and the outputs are assembled into the live `A` bus value. Covers row, column counter, refresh counter row and mode-register word (bits 0–6, zero-extended to 12).
2. **Row decoder** — each row bit is inverted by a NOT gate; one AND gate per word line (`rowCount` lines) decodes the row one-hot and is enabled only while a row is open (access `ACTIVE`…`PRE_WAIT` or refresh `AUTO_REFRESH`/`REF_WAIT`).
3. **Refresh counter** — an `n`-bit ripple incrementer: bit 0 uses a NOT gate, higher bits use XOR (`D = Q ⊕ carry`), and the carry chain uses AND gates (`carryOut = Q · carryIn`). D flip-flops capture `D = Q + 1` on the rising edge of the last `REF_WAIT` cycle, when the increment pulse is high; the counter wraps modulo `2^rowBits`.
4. **Arbiter** — `NAND(pending, enabled)` inverted by a NOT gate forms `ref_req`; `cpu_ok = AND(cpu_req, NOT(ref_req))`; `grant_refresh = AND(idle, ref_req)`; `grant_cpu = AND(idle, cpu_ok)`; `READY = AND(idle, NOR(ref_req, cpu_req))`; `BUSY = OR(state_busy, OR(ref_req, cpu_req))`, plus live status outputs (`refreshing`, `active`, `req`, `ack`).
5. **Command encoder** — one state flag per FSM state (exactly one is 1) and operation bits (`read`, `write`, `refresh`) feed the decoded terms `read_cmd = AND(COL_CMD, read)`, `write_cmd = AND(COL_CMD, write)`, `ACTIVE`, `PRECHARGE`, `AUTO_REFRESH`, `MODE_SET`; OR gates form `ras_low`, `cas_low`, `we_low`, each inverted by a NOT gate to drive `RAS_n`, `CAS_n`, `WE_n`; `CS_n` is tied low.

The schematic draws those nets as real gate symbols inside titled rounded-rectangle blocks, with exactly one label per wire and live 0/1 values (bright blue = logic 1, grey = logic 0; a thin jacket/label tint identifies the request, command, address, refresh and status groups). `src/ui/circuitLayout.ts` uses **ELK** (`elkjs`, lazy-loaded) for block placement and then a deterministic, label-aware orthogonal channel router: destination labels are right-aligned at the next block, vertical trunks are packed left of the labels they cross, skip wires get dedicated horizontal lanes, crossings receive hop arcs and fan-outs receive junction dots. Ports attach exactly on block edges (with explicit left/right feedback exceptions for `stateBusy`), and the router is covered by tests for zero label/block/wire collisions, complete hops and orthogonality. The wide `Address mux` and `Row decoder` blocks show one readable slice (`A0 = 0`, `×12 bits`; `WL0–15`, `×16 word lines`) and expand every bit / word line in place when clicked.

`deriveGateNets` is tested for logical correctness against the engine on every cycle, so the schematics cannot drift away from the simulation.

---

## Architecture

```mermaid
flowchart LR
  subgraph UI["React UI — src/ui (renders state, forwards inputs)"]
    direction LR
    TB[TopBar] --> HOOK[useSimulator hook]
    TW[TimingSettings] --> HOOK
    RM[RefreshMath] --> HOOK
    HOOK -->|"step(state, inputs)"| CORE
    HOOK -->|SimState| VIEWS["StatusLamps · BlockDiagram · FsmDiagram · TimingDiagram · MemoryGrid · AddressBreakdown · EventLog · RefreshMath · GateLevel · LectureExamples"]
  end

  subgraph CORE["Pure core — src/core (no React, no DOM)"]
    direction TB
    ENG["engine.ts<br/>createInitialState · step"]
    CFG["config.ts<br/>DEFAULT_CONFIG · validateConfig · deriveConfig · encodeModeRegister"]
    CMD["commands.ts<br/>COMMAND_TABLE · encodeCommand · decodeCommand"]
    ADR["address.ts<br/>splitAddress · composeAddress · formatHex/Binary"]
    MEM["memory.ts<br/>readCell · writeCell · corruptRow"]
    SEL["selectors.ts<br/>getSelectedCell · getActiveBlocks · getMaStageLabel"]
    PRE["presets.ts<br/>PRESETS metadata"]
    GATE["gates.ts<br/>deriveGateNets · mux · decoder · counter · arbiter · encoder"]
    CIRC["circuit.ts<br/>blocks · ports · wires · live bit values"]
    ENG --> CFG
    ENG --> CMD
    ENG --> ADR
    ENG --> MEM
    GATE --> CIRC
  end

  CORE -->|new SimState| HOOK
```

Key rules that keep the project easy to reason about and to grade:

- **Pure core.** `src/core` imports nothing from React or the DOM. `step(state, inputs)` never mutates its arguments (the test suite calls it on a deeply frozen state), returns a brand-new `SimState`, and is deterministic: the same state and inputs always give the same next state.
- **One rising edge per call.** `step` performs, in order: refresh timer update and pending flag → CPU request latch → command/FSM transition (including refresh row counter update) → burst beat pipeline (`writeCell` / `readCell`, `ACK`, `lastResult`) → retention aging/corruption → signal generation (`buildSignals`, including `encodeCommand`) → trace/log append. The returned `state.signals` describe the pins *during* the new cycle, sampled on that rising edge.
- **Burst beats are data-driven.** A transaction stores `activeCycle`, `burstStartCycle`, `prechargeCycle`, `burstLength` and `casLatency`; beats and `ACK` are computed from `cycle` versus that window, which is what lets `PRECHARGE` overlap the read tail cleanly.
- **State is the single source of truth.** The UI keeps no simulation logic. `useSimulator` owns the `SimState`, the animation loop (batches steps per frame according to a cycles-per-second accumulator), and the small CPU-protocol state machine (`REQ` held / one `REQ`-low re-arm cycle / one outstanding request).
- **Bounded history.** The trace keeps the latest 96 samples (`TRACE_LIMIT`), which feeds the 38-cycle timing diagram; the log keeps the latest 240 entries (`LOG_LIMIT`).
- **Derived values live in selectors or pure netlist functions.** `getSelectedCell`, `getActiveBlocks`, `getActivePath`, `getMaStageLabel`, `deriveAddressMux`, `deriveRowDecoder`, `deriveRefreshCounter`, `deriveArbiter`, `deriveCommandEncoder`, `deriveGateNets` and `buildCircuitModel` compute what the diagrams highlight, so the views stay declarative.
- **Layout is deterministic and label-aware.** `src/ui/circuitLayout.ts` asks ELK only for block y-placement, then routes every wire through fixed stage channels. Destination labels are placed at the next block edge, vertical trunks are packed to their left, skip wires use horizontal travel lanes, crossings get hop arcs and fan-outs get junction dots; the same structural key always yields the same geometry, and the layout is memoized so live cycles never re-run ELK.
- **Config is validated at the boundary.** `applyConfig` and `createInitialState` reject invalid configurations; the settings form shows the same messages inline and never partially applies a configuration.

### Project structure

```
├─ index.html
├─ package.json / tsconfig*.json / vite.config.ts / tailwind.config.js / postcss.config.js
├─ docs/
│  ├─ lecture_4.md              SDRAM course-lecture specification
│  └─ EXPLANATION_AR.md         Arabic explanation, hardware↔code map, demo script, Q&A
├─ src/
│  ├─ main.tsx                  React entry
│  ├─ App.tsx                   Page layout, theme, shortcuts, panel expansion, drawer tabs
│  ├─ index.css                 Theme tokens (light/dark) and component classes
│  ├─ core/                     Pure simulation engine
│  │  ├─ types.ts               SimState, Signals, DramConfig, ModeRegisterValue, LogEntry, TraceSample, …
│  │  ├─ commands.ts            CommandName, CommandPins, COMMAND_TABLE, encodeCommand/decodeCommand
│  │  ├─ config.ts              Defaults, limits, validation, derived timings, mode-register encoding
│  │  ├─ address.ts             Address split/compose, hex/binary formatting
│  │  ├─ memory.ts              Cell read/write/repair/corrupt helpers
│  │  ├─ engine.ts              createInitialState, step, buildSignals, burst pipeline
│  │  ├─ selectors.ts           getSelectedCell, getActiveBlocks, getActivePath, getMaStageLabel
│  │  ├─ presets.ts             Preset metadata
│  │  ├─ gates.ts               Gate-level netlists (mux, decoder, refresh counter, arbiter, encoder)
│  │  ├─ circuit.ts             Derived single-circuit model: blocks, edge ports, labelled wires, live values
│  │  ├─ index.ts               Barrel export
│  │  ├─ testUtils.ts           Shared test helpers (runAccessStates, stepIdle, deepFreeze)
│  │  ├─ address.test.ts        (10 tests)
│  │  ├─ commands.test.ts       (4 tests)
│  │  ├─ timing.test.ts         (8 tests)
│  │  ├─ refresh.test.ts        (10 tests)
│  │  ├─ retention.test.ts      (7 tests)
│  │  ├─ engine.test.ts         (6 tests)
│  │  ├─ gates.test.ts          (18 tests)
│  │  └─ circuit.test.ts        (11 tests)
│  └─ ui/
│     ├─ useSimulator.ts        State, run loop, CPU request protocol, presets
│     ├─ format.ts              Input parsing/formatting, FSM labels, speed mapping
│     ├─ colors.ts              Semantic signal colors (shared by SVG views)
│     ├─ describe.ts            One-line cycle explanation for the top bar
│     ├─ circuitLayout.ts       ELK block placement + label-aware orthogonal router + hop/wire paths
│     ├─ circuitLayout.test.ts  (5 tests: graph, columns, collisions, hops, wide blocks, text metrics)
│     └─ components/
│        ├─ Panel.tsx, icons.tsx, TopBar.tsx, StatusLamps.tsx, Drawer.tsx
│        ├─ BlockDiagram.tsx, FsmDiagram.tsx, TimingDiagram.tsx, MemoryGrid.tsx
│        ├─ AddressBreakdown.tsx, EventLog.tsx, RefreshMath.tsx, TimingSettings.tsx
│        ├─ GateLevel.tsx       Full-screen connected circuit renderer (zoom/pan/minimap, pulses)
│        └─ LectureExamples.tsx Byte-rate / bandwidth / refresh calculators + comparison
└─ dist/                        Production build (after npm run build)
```

### `SimState` at a glance

| Field | Contents |
| --- | --- |
| `config` | The active `DramConfig`. |
| `cycle` | Number of completed clock cycles (0 after reset). |
| `fsm` | `{ state, operation, elapsed, duration }`: current FSM state, which machine owns it (`read` / `write` / `refresh` / `null`), and the 1-based cycle within it. |
| `signals` | All pin and status values for the current cycle: `req, command, commandPins, addressBus, columnCounter, csN, rasN, casN, weN, dataBus, ack, ready, busy, active, refreshing, refreshPending, refreshEnabled`. |
| `modeRegister` | `{ burstLength, casLatency }` currently loaded in the SDRAM (power-on BL4 / CL2). |
| `transaction` | The active read/write burst: `rw, addr, data, row, col, activeCycle, burstStartCycle, prechargeCycle, burstLength, casLatency, readData, dataCorrupted, beatsDone` — or `null`. |
| `cpu` | `{ pending, reqArmed }`: the one-entry CPU request latch and the `REQ` re-arm flag. |
| `refresh` | `{ countdown, pending, rowCounter, currentRow, lastRefreshedRow, refreshesCompleted }`. |
| `memory` | `memory[row][col] = { value, corrupted }`. |
| `rowAges` | Cycles since each row was last refreshed/accessed. |
| `lastResult` | The most recent completed burst (`rw, addr, row, col, data, corrupted, cycle`); `data` is the first read beat or written byte. |
| `trace` | Up to 96 `{ cycle, fsm, signals }` samples for the waveform viewer. |
| `log` | Up to 240 `{ id, cycle, kind, message }` entries. |
| `nextLogId` | Monotonic log id counter. |

Per-step inputs are `SimInputs = { req, rw, addr, data, refreshEnabled }`; `refreshEnabled` is an input so the same state can be stepped with refresh on or off, while `state.signals.refreshEnabled` records what was applied last cycle.

---

## Tests

```bash
npm test
```

**79 tests in 9 files** — the pure core plus the ELK circuit-layout helper (no browser or React involved):

| File | Tests | Coverage |
| --- | --- | --- |
| `src/core/address.test.ts` | 10 | Row/column split for the default 8-bit address and alternative geometries, masking, hex/binary formatting, alternate-geometry access, multiplexing row / column / burst column addresses on `A(11:0)`, default-config validation, derived default SDRAM timings, invalid values, `tRAS ≥ tRCD + 1`. |
| `src/core/commands.test.ts` | 4 | Truth table matches the lecture exactly (including `NOP = L H H H`), level strings, encode/decode round-trip for every command, `null` for undefined pin combinations. |
| `src/core/timing.test.ts` | 8 | Default BL4 write waveform (ACTIVE c1, WRITE c3, beats c3–c6, ACK c6, IDLE c9); default BL4 read waveform (beats c5–c8, ACK c8, PRECHARGE c7 overlaps data); derived defaults `tRCD=2, CL=2, tRAS=6, tRP=2, tRC=8, tRFC=9` and mode words `0x22`/`0x23`; BL8 first access emits `MODE REGISTER SET` (`0x23`) before ACTIVE, read beats c6–c13 / ACK c13 / PRECHARGE c12; no MRS on later accesses; configurable `tRCD`/`CL`/`tRP`/`tRFC`; invalid timings and burst lengths rejected; read data placement independent of write timing. |
| `src/core/refresh.test.ts` | 10 | AUTO REFRESH every 40 idle cycles (40, 80, …); `AUTO_REFRESH c40, REF_WAIT c41–c48, IDLE c49`; row counter progression and wrap-around; 900 cycles with refresh enabled keep all cells intact; pending refresh beats a waiting CPU request in IDLE; refresh never interrupts a burst; P3 trace (AUTO REFRESH c1, CPU read waits, ACK c18); cancelling a pending refresh mid-access; `tRFC` recovery; P1 write ACK c6 and P2 read data c5–c8 / ACK c8. |
| `src/core/retention.test.ts` | 7 | Intact at age 800 and corrupted at 801 with refresh disabled; disabled-refresh warning and paused countdown; corrupted read reported and not repaired; corrupted flags survive refresh; a write burst repairs only the cells it touches; active row kept fresh while untouched rows expire; custom retention limit corrupts at exactly limit + 1. |
| `src/core/engine.test.ts` | 6 | `step` does not mutate a deeply frozen state; identical input sequences produce identical states; trace and log limits; READY/BUSY/ACTIVE/REFRESHING invariants hold over long runs; `getSelectedCell` for pending and active requests; active blocks and FSM path selectors. |
| `src/core/gates.test.ts` | 18 | Gate primitives (NOT/AND/OR/XOR/NAND/NOR truth tables, every derived net is 0 or 1); address mux product terms and live selection (row at ACTIVE, column during READ, mode word at MRS, refresh row at AUTO REFRESH); row decoder complements and one-hot word lines enabled only while a row is open; refresh counter `D = Q + 1` ripple chain, increment pulse only on the last `REF_WAIT` cycle and wrap-around; arbiter one-hot grants, refresh priority and READY/BUSY; command encoder matches the engine on every simulated cycle and asserts each one-hot command term; `deriveGateNets` bundle. |
| `src/core/circuit.test.ts` | 11 | Single-circuit model: 14 blocks on fixed stages, 31 labelled wires with real source/target ports, terminal pads only on left inputs / right outputs, feedback ports on the opposite edge (`fsm.stateBusy` left, `arbiter.stateBusy` right), one row per edge, fan-out junctions, live bit values matching the gate nets, status/FSM encodings, wide-block expansion and alternate geometries. |
| `src/ui/circuitLayout.test.ts` | 5 | ELK graph ports fixed on the correct edge; fixed left-to-right columns; every wire starts/ends exactly on its port and is orthogonal; no wire through a block; exactly one label per wire, on its own wire, never overlapping a block, another label or another wire; hop arcs at every crossing; junction dots on fan-out stubs; cached layout per structural key; expanded mux/decoder stay clean; 1366×768 Fit keeps 16 px text ≥ 12.3 px; text-width/label-pill sizing. |

---

## Design decisions and simplifications

- **Cycle-level synchronous model.** One step is one rising clock edge; commands and addresses are sampled at that edge and the resulting pins are held for the whole cycle. This matches the lecture timing diagram (commands are single-cycle rows, not levels).
- **Latency and timing identities.** Row cycle `tRC = max(tRAS + tRP, tRCD + CL + BL)` so both the row-active/precharge requirement and the full burst window are respected. `PRECHARGE` is issued at `ACTIVE + tRC − tRP`; read bursts may still be streaming data beats when it happens because the data pipeline is generated from the burst window, not from the FSM state.
- **Write latency 0.** A write burst drives data from the `WRITE` command cycle onward (beats on `tRCD`, `tRCD+1`, … offsets from `ACTIVE`); reads deliver data after `tRCD + CL`. `ACK` is always the last beat.
- **Lazy mode-register load.** The mode register powers up at BL4 / CL2. The first access after reset or a config change emits `MODE REGISTER SET` before `ACTIVE` when `burstLength` or `casLatency` differs; otherwise no MRS is emitted. `tRC` is derived from the configured burst length / CAS latency, and the transaction carries its own `burstLength` / `casLatency` from the loaded mode register.
- **`CS_n` tied low.** The course table lists `NOP` as `L H H H`, so every command including NOP keeps `CS_n` low; the command encoder models this with a constant-0 wire instead of a bogus NOT gate.
- **Refresh is non-preemptive and beats the CPU in IDLE.** Every access and refresh is atomic, and the worst-case wait for a CPU request is one refresh (`tRFC = 9` cycles by default), which is the intended lesson of the arbitration logic.
- **Refresh counter through the row mux.** `AUTO REFRESH` places the refresh counter's row on `A(11:0)` through the same row address mux used by `ACTIVE`; the counter increments only at the end of `REF_WAIT` (on its last cycle the increment pulse is high and D flip-flops capture `Q + 1`).
- **Retention is a per-row age counter.** Real cell-level charge decay is abstracted into "an untouched row expires after `retentionLimitCycles + 1` cycles"; this makes data loss deterministic and reproducible at exactly cycle 801. The row being accessed or refreshed is protected so its own operation never causes it to expire.
- **Corruption never repairs itself.** Refresh only restores charge in a healthy cell; once a cell is flagged corrupted, only a write burst to that specific cell clears the flag. Reads still return the stale stored value (flagged) so the loss is observable.
- **Data bus ownership.** The bus is modelled as `{ owner: 'controller' | 'dram' | null, value, beat }`, which makes write bursts, read bursts and High-Z directly visible in the UI without electrical-level modelling.
- **Re-arm cycle.** The controller requires `REQ` to go low before a new request is latched; the UI enforces one outstanding request and inserts a single low cycle after each `ACK`.
- **Gate level is derived, not simulated separately.** `gates.ts` recomputes every wire from `SimState` with pure boolean functions and a few structural helper nets (select lines, carry chain, state flags). `circuit.ts` then derives one connected block/port/wire model from those nets, and the drawing is a pure function of that model, so the schematic always agrees with the engine.
- **One connected circuit instead of five cards.** The Gate Level view is a single left-to-right schematic (CPU/timer → arbiter → FSM → command/status/address paths → pins/memory) rather than five independent schematics. Group colour is used only for the thin jacket and label tint; the wire core stays bright blue for 1 and grey for 0. Wide buses are drawn as one line with a slash and width, and the mux/decoder expand their bit slices in place so the default view stays readable.
- **ELK for placement, custom router for labels.** `elkjs` is lazy-loaded only when the Gate Level view opens. ELK supplies block y-placement; the label-aware channel router then owns x/trunk/lane geometry so every wire is orthogonal, every label is collision-free by construction, and every crossing has a hop arc. Layout is cached per structural key and never recomputed for live cycles.
- **`clockPeriodNs` is cosmetic.** It converts cycles to nanoseconds in labels, the real-world refresh card and the Lecture Examples calculators; timing behaviour is expressed purely in clock cycles, so changing the clock frequency does not change the FSM.
- **Fixed data width in the UI.** The core supports 4–16-bit words, but the UI fixes `dataBits` at 8 to match `D(7:0)`; the display array stays 16 × 16 while the configured logical geometry can vary from 4 × 4 to 32 × 32 cells.
- **Demo refresh constants.** 40-cycle refresh interval, `tRFC = 9` and 800-cycle retention are deliberately tiny compared to real hardware so refreshes, full sweeps and data loss can be demonstrated in seconds. The real 64 ms / 4096 rows / 2083-cycle calculation is shown alongside for contrast, and the Lecture Examples tab adds the 128 ms / 4096 rows / 60 ns exercise.
- **Buses labelled for the lecture.** The UI labels the address and data buses `A(11:0)` and `D(7:0)` as the lecture requires, zero-extending the simulated logical values on `A` and showing 8-bit bytes on `D`.
