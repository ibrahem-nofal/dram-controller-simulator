export type PresetId = 'single-write' | 'single-read' | 'request-during-refresh' | 'data-loss';

export interface PresetInfo {
  id: PresetId;
  title: string;
  tagline: string;
  description: string;
  accent: 'write' | 'read' | 'refresh' | 'danger';
}

export const PRESETS: PresetInfo[] = [
  {
    id: 'single-write',
    title: 'Burst write',
    tagline: 'WRITE 0xA5 → 0x3A (BL4, cols 10–13)',
    description:
      'ACTIVE row 3 in cycle 1, WRITE column 10 in cycle 3, then four write beats on cycles 3–6. The column counter fills columns 10–13 and ACK pulses on beat 4 at cycle 6.',
    accent: 'write',
  },
  {
    id: 'single-read',
    title: 'Burst read',
    tagline: 'READ 0x3A returns 0xA5 on beats 1–4',
    description:
      'ACTIVE row 3 in cycle 1, READ column 10 in cycle 3. With CAS latency 2 the data beats arrive on cycles 5, 6, 7 and 8; ACK pulses on the last beat at cycle 8. PRECHARGE starts in cycle 7 while data still streams.',
    accent: 'read',
  },
  {
    id: 'request-during-refresh',
    title: 'Refresh + waiting CPU',
    tagline: 'AUTO REFRESH wins; read ends at cycle 18',
    description:
      'AUTO REFRESH fires in cycle 1 (tRFC = 9 cycles). A CPU read to 0x52 arrives in cycle 2 and waits: IDLE in cycle 10, ACTIVE row 5 in cycle 11, READ in cycle 13, data beats on cycles 15–18 and ACK on cycle 18.',
    accent: 'refresh',
  },
  {
    id: 'data-loss',
    title: 'Data loss without refresh',
    tagline: 'Refresh OFF → rows expire after 800 cycles',
    description:
      'Refresh is disabled and the simulation stops at the first retention failure. Every untouched row is marked corrupted at age 801; a later refresh never repairs it.',
    accent: 'danger',
  },
];
