import type { DramConfig } from './types';

export interface AddressParts {
  /** Address after limiting it to the configured address width. */
  masked: number;
  row: number;
  col: number;
  addressBits: number;
  rowBits: number;
  colBits: number;
}

export function formatHex(value: number, digits: number): string {
  return (value >>> 0).toString(16).toUpperCase().padStart(digits, '0');
}

export function formatBinary(value: number, digits: number): string {
  const raw = (value >>> 0).toString(2).padStart(digits, '0');
  return raw.length > digits ? raw.slice(raw.length - digits) : raw;
}

/**
 * Splits A[addressBits-1:0] into row = A[addressBits-1:colBits]
 * and column = A[colBits-1:0].
 */
export function splitAddress(
  address: number,
  config: Pick<DramConfig, 'rowBits' | 'colBits'>,
): AddressParts {
  const addressBits = config.rowBits + config.colBits;
  const colMask = (1 << config.colBits) - 1;
  const rowMask = (1 << config.rowBits) - 1;
  const addressMask = (1 << addressBits) - 1;
  const masked = (Number.isFinite(address) ? Math.trunc(address) : 0) & addressMask;
  const col = masked & colMask;
  const row = (masked >>> config.colBits) & rowMask;
  return { masked, row, col, addressBits, rowBits: config.rowBits, colBits: config.colBits };
}

export function composeAddress(
  row: number,
  col: number,
  config: Pick<DramConfig, 'rowBits' | 'colBits'>,
): number {
  const colMask = (1 << config.colBits) - 1;
  const rowMask = (1 << config.rowBits) - 1;
  return ((row & rowMask) << config.colBits) | (col & colMask);
}
