Update the existing DRAM controller project so it follows my course lecture in docs/lecture_4.md. Read that file first. Keep the tech stack, the single-screen dashboard and the separation between src/core and the UI. Show me a plan before changing code.

## Goal (the lecture's Course Project)
1. Split the address into row and column addresses and time their application.
2. Generate RAS and CAS and time their application.
3. Perform refresh at the required intervals.
4. Provide status signals (active, busy refreshing).

## Switch the model from asynchronous DRAM to SDRAM
Block diagram, with these exact blocks and connections:
- A(11:0) -> Address register -> Control logic, Row address mux, Column address counter
- Refresh counter -> Row address mux -> Row address latches -> Row decoder -> Memory cell array
- Column address counter -> Column decoder -> I/O logic
- Memory cell array <-> I/O logic
- D(7:0) -> Data input register -> I/O logic -> Data output register -> D(7:0)
- Control inputs: CLK, CS_n, WE_n, RAS_n, CAS_n

The controller sits outside the SDRAM: it receives CPU requests and drives these pins. Show both.

## Commands (sampled on the rising clock edge; levels are CS_n RAS_n CAS_n WE_n)
- NOP: L H H H
- ACTIVE: L L H H
- READ: L H L H
- WRITE: L H L L
- PRECHARGE: L L H L
- AUTO REFRESH: L L L H
- MODE REGISTER SET: L L L L

RAS_n and CAS_n are now part of one-cycle commands, not levels held low.

## Timing
- tCLK = 7.5 ns, tRCD = 2 cycles, CAS latency = 2, tRC = 8 cycles for burst 4.
- Read, burst 4: ACTIVE + row in cycle 1, READ + column in cycle 3, data on the rising edges of cycles 5, 6, 7, 8.
- Burst length 4 or 8, loaded through the mode register. The column address counter generates the next columns.
- Define tRP and write timing consistently with the above and document them.

## Refresh
AUTO REFRESH uses the refresh counter through the row address mux. It never interrupts a burst, and has priority over a new request. Keep the demo interval and the data loss scenario. For real values assume 4096 rows / 64 ms = 15.625 us = 2083 cycles at 7.5 ns.

## Simulator size
Show a 16x16 array for clarity, and label the real bus widths A(11:0) and D(7:0).

## Extra tab: "Lecture Examples"
Calculators with these defaults:
- Byte rate: basic DRAM 16.67 MB/s, SDRAM burst 4 = 66.67, burst 8 = 88.89, full 2048-byte row = 133.07
- Bandwidth: SDRAM 533 MB/s, DDR 1066 MB/s
- Refresh: 128 ms, 4096 rows, 60 ns gives 31.25 us between refreshes and 245.76 us total
- A short comparison of interleaved memory, DDR and RDRAM

## Finish
Update the tests to check the command encoding and the cycle numbers above. Update docs/EXPLANATION_AR.md. Run the tests and the build and fix all errors.