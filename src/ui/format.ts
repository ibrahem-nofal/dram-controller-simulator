import { formatBinary, formatHex, hexDigitsForBits, maskForBits } from '../core';
import type { FsmState } from '../core';

export type AddressMode = 'hex' | 'bin';

export interface ParseResult {
  value: number | null;
  error: string | null;
}

export function formatAddressForMode(value: number, addressBits: number, mode: AddressMode): string {
  return mode === 'hex'
    ? formatHex(value, hexDigitsForBits(addressBits))
    : formatBinary(value, addressBits);
}

export function parseAddressInput(text: string, mode: AddressMode, addressBits: number): ParseResult {
  const mask = maskForBits(addressBits);
  const digits = hexDigitsForBits(addressBits);
  const trimmed = text.trim();
  if (!trimmed) return { value: null, error: 'Enter an address.' };

  if (mode === 'hex') {
    const raw = trimmed.replace(/^0x/i, '');
    if (!raw) return { value: null, error: 'Enter a hex address.' };
    if (!/^[0-9a-f]+$/i.test(raw)) {
      return { value: null, error: 'Hex address may only use 0–9 and A–F.' };
    }
    const value = Number.parseInt(raw, 16);
    if (!Number.isSafeInteger(value) || value > mask) {
      return {
        value: null,
        error: `Address must fit in ${addressBits} bits (max 0x${formatHex(mask, digits)}).`,
      };
    }
    return { value, error: null };
  }

  const raw = trimmed.replace(/^0b/i, '');
  if (!raw) return { value: null, error: 'Enter a binary address.' };
  if (!/^[01]+$/.test(raw)) {
    return { value: null, error: 'Binary address may only use 0 and 1.' };
  }
  const value = Number.parseInt(raw, 2);
  if (!Number.isSafeInteger(value) || value > mask) {
    return {
      value: null,
      error: `Address must fit in ${addressBits} bits (max ${formatBinary(mask, addressBits)}).`,
    };
  }
  return { value, error: null };
}

export function parseDataInput(text: string, dataBits: number): ParseResult {
  const mask = maskForBits(dataBits);
  const digits = hexDigitsForBits(dataBits);
  const trimmed = text.trim();
  if (!trimmed) return { value: null, error: 'Enter write data.' };
  const raw = trimmed.replace(/^0x/i, '');
  if (!raw) return { value: null, error: 'Enter a hex data value.' };
  if (!/^[0-9a-f]+$/i.test(raw)) {
    return { value: null, error: 'Data may only use hex digits 0–9 and A–F.' };
  }
  const value = Number.parseInt(raw, 16);
  if (!Number.isSafeInteger(value) || value > mask) {
    return {
      value: null,
      error: `Data must fit in ${dataBits} bits (00–${formatHex(mask, digits)}).`,
    };
  }
  return { value, error: null };
}

export function formatDataValue(value: number, dataBits: number): string {
  return formatHex(value, hexDigitsForBits(dataBits));
}

export const FSM_SHORT: Record<FsmState, string> = {
  IDLE: 'IDLE',
  MODE_SET: 'MRS',
  ACTIVE: 'ACT',
  ROW_WAIT: 'tRCD',
  COL_CMD: 'RD/WR',
  CAS_WAIT: 'CL',
  DATA: 'DATA',
  PRECHARGE: 'PRE',
  PRE_WAIT: 'tRP',
  AUTO_REFRESH: 'REF',
  REF_WAIT: 'tRFC',
};

export const FSM_FULL: Record<FsmState, string> = {
  IDLE: 'IDLE',
  MODE_SET: 'MODE_SET',
  ACTIVE: 'ACTIVE',
  ROW_WAIT: 'ROW_WAIT',
  COL_CMD: 'COL_CMD',
  CAS_WAIT: 'CAS_WAIT',
  DATA: 'DATA',
  PRECHARGE: 'PRECHARGE',
  PRE_WAIT: 'PRE_WAIT',
  AUTO_REFRESH: 'AUTO_REFRESH',
  REF_WAIT: 'REF_WAIT',
};

export function speedToSlider(cps: number): number {
  const clamped = Math.max(1, Math.min(1200, cps));
  return Math.round((Math.log(clamped) / Math.log(1200)) * 100);
}

export function sliderToSpeed(value: number): number {
  return Math.max(1, Math.min(1200, Math.round(Math.pow(1200, value / 100))));
}

export function formatDurationNs(ns: number): string {
  if (ns >= 1_000_000_000) return `${(ns / 1_000_000_000).toFixed(2)} s`;
  if (ns >= 1_000_000) return `${(ns / 1_000_000).toFixed(2)} ms`;
  if (ns >= 1_000) return `${(ns / 1_000).toFixed(2)} µs`;
  return `${Number.isInteger(ns) ? ns : Number(ns.toFixed(3))} ns`;
}

export function formatSpeed(cps: number): string {
  if (cps >= 100) return `${Math.round(cps)} cycles/s`;
  if (cps >= 10) return `${cps.toFixed(0)} cycles/s`;
  return `${cps.toFixed(1)} cycles/s`;
}
