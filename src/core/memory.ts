import type { Cell } from './types';

export interface CellRead {
  value: number;
  corrupted: boolean;
}

export function readCell(memory: Cell[][], row: number, col: number): CellRead {
  const cell = memory[row]?.[col];
  if (!cell) throw new RangeError(`Cell (${row}, ${col}) is outside the DRAM array.`);
  return { value: cell.value, corrupted: cell.corrupted };
}

/** Writes a single cell and repairs it. Only call on a cloned memory array. */
export function writeCell(memory: Cell[][], row: number, col: number, value: number): void {
  const cell = memory[row]?.[col];
  if (!cell) throw new RangeError(`Cell (${row}, ${col}) is outside the DRAM array.`);
  cell.value = value;
  cell.corrupted = false;
}

/** Marks every cell in a row as corrupted; returns how many cells changed. */
export function corruptRow(memory: Cell[][], row: number): number {
  const cells = memory[row];
  if (!cells) throw new RangeError(`Row ${row} is outside the DRAM array.`);
  let changed = 0;
  for (const cell of cells) {
    if (!cell.corrupted) {
      cell.corrupted = true;
      changed += 1;
    }
  }
  return changed;
}

export function hasCorruption(memory: Cell[][]): boolean {
  return memory.some((row) => row.some((cell) => cell.corrupted));
}
