import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * Automated overlap / clipping / readability audit for the v2.5 dashboard.
 *
 * Run `npm run build` first, then `npm run verify:dashboard`.
 * Checks 1366x768 and 1920x1080 in idle, active-write and slid-window states.
 */
const PORT = Number(process.env.VERIFY_PORT || 4179);
const URL = `http://127.0.0.1:${PORT}/`;
const CHROME =
  process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BLOCK_EXPECTED = [
  'CLK',
  'CS_n',
  'RAS_n',
  'CAS_n',
  'WE_n',
  'A(11:0)',
  'D(7:0)',
];
const CTRL_IDS = new Set([
  'cpu',
  'arbiter',
  'control-logic',
  'command-encoder',
  'refresh-timer',
]);
const CHIP_IDS = new Set([
  'address-register',
  'row-address-mux',
  'chip-control-logic',
  'row-address-latches',
  'refresh-counter',
  'row-decoder',
  'column-address-counter',
  'memory-array',
  'column-decoder',
  'io-logic',
  'data-input-register',
  'data-output-register',
]);

if (!existsSync('dist/index.html')) {
  console.error('dist/index.html not found. Run `npm run build` before `npm run verify:dashboard`.');
  process.exit(1);
}

const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { stdio: 'ignore' },
);

let browser;
const failures = [];
const summaries = [];

async function waitForServer() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(URL);
      if (response.ok) return;
    } catch {
      /* server not ready yet */
    }
    await delay(150);
  }
  throw new Error(`Preview server did not start on ${URL}`);
}

async function audit(page, viewport, phase) {
  const result = await page.evaluate(
    ({ CTRL_IDS_LIST, CHIP_IDS_LIST, EXPECTED_PINS }) => {
      const ctrlIds = new Set(CTRL_IDS_LIST);
      const chipIds = new Set(CHIP_IDS_LIST);
      const issues = [];
      const add = (message) => issues.push(message);
      const round = (value) => Math.round(value * 10) / 10;
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          r: r.x + r.width,
          b: r.y + r.height,
        };
      };
      const inside = (inner, outer, tol = 0.8) =>
        inner.x >= outer.x - tol &&
        inner.y >= outer.y - tol &&
        inner.r <= outer.r + tol &&
        inner.b <= outer.b + tol;
      const overlap = (a, b) => {
        const w = Math.min(a.r, b.r) - Math.max(a.x, b.x);
        const h = Math.min(a.b, b.b) - Math.max(a.y, b.y);
        return w > 0 && h > 0 ? w * h : 0;
      };
      const describe = (r) =>
        `x=${round(r.x)}..${round(r.r)} y=${round(r.y)}..${round(r.b)}`;
      const visible = (el) => {
        const style = getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && box(el).w > 0 && box(el).h > 0;
      };
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      // ---------------------------------------------------------------- panels
      const gridEl = document.querySelector('.dash-grid');
      if (!gridEl) {
        add('missing .dash-grid');
        return { issues, info: {} };
      }
      const gridBox = box(gridEl);
      const panelSel = {
        block: '.dash-cell-block .dash-panel',
        fsm: '.dash-cell-fsm .dash-panel',
        memory: '.dash-cell-memory .dash-panel',
        timing: '.dash-cell-timing .dash-panel',
      };
      const panels = {};
      for (const [key, sel] of Object.entries(panelSel)) {
        const el = document.querySelector(sel);
        if (!el) {
          add(`missing panel: ${key}`);
          continue;
        }
        const r = box(el);
        panels[key] = { el, r };
        if (!inside(r, gridBox, 1.5)) add(`panel ${key} leaves dash-grid: ${describe(r)} vs grid ${describe(gridBox)}`);
        if (r.x < -0.5 || r.y < -0.5 || r.r > vw + 0.5 || r.b > vh + 0.5) {
          add(`panel ${key} leaves viewport ${vw}x${vh}: ${describe(r)}`);
        }
        const head = el.querySelector('.dash-panel-head');
        const body = el.querySelector('.dash-panel-body');
        if (!head || !body) {
          add(`panel ${key} missing header/body`);
          continue;
        }
        const headR = box(head);
        const bodyR = box(body);
        if (!inside(headR, r, 1)) add(`panel ${key} header outside panel: ${describe(headR)}`);
        if (!inside(bodyR, r, 1)) add(`panel ${key} body outside panel: ${describe(bodyR)}`);
        const title = el.querySelector('.dash-panel-title');
        if (!title) add(`panel ${key} missing title`);
        else {
          if (title.scrollWidth > title.clientWidth + 1) {
            add(`panel ${key} title is clipped (${title.scrollWidth} > ${title.clientWidth})`);
          }
          if (!inside(box(title), headR, 1)) add(`panel ${key} title leaves header`);
        }
        const meta = el.querySelector('.dash-panel-meta');
        if (meta) {
          const metaR = box(meta);
          if (!inside(metaR, headR, 1)) add(`panel ${key} header meta outside header: ${describe(metaR)}`);
          for (const child of meta.children) {
            if (visible(child) && !inside(box(child), headR, 1.2)) {
              add(`panel ${key} header control/meta clipped: ${child.className}`);
            }
          }
        }
        for (const child of body.children) {
          if (!visible(child)) continue;
          const cr = box(child);
          if (!inside(cr, bodyR, 1.5)) {
            add(`panel ${key} body child ${child.className || child.tagName} leaves body: ${describe(cr)} vs ${describe(bodyR)}`);
          }
        }
        for (const foot of el.querySelectorAll('.panel-foot')) {
          const fr = box(foot);
          if (!inside(fr, bodyR, 1.5)) add(`panel ${key} footer outside body: ${describe(fr)}`);
          if (foot.scrollWidth > foot.clientWidth + 1 || foot.scrollHeight > foot.clientHeight + 1) {
            add(`panel ${key} footer is clipped (${foot.scrollWidth}/${foot.clientWidth} x ${foot.scrollHeight}/${foot.clientHeight})`);
          }
          for (const item of foot.querySelectorAll('.foot-item')) {
            if (visible(item) && !inside(box(item), fr, 1.2)) {
              add(`panel ${key} footer item clipped: "${item.textContent.trim()}"`);
            }
          }
        }
      }
      const panelKeys = Object.keys(panels);
      for (let i = 0; i < panelKeys.length; i += 1) {
        for (let j = i + 1; j < panelKeys.length; j += 1) {
          const a = panels[panelKeys[i]];
          const b = panels[panelKeys[j]];
          if (overlap(a.r, b.r) > 1.5) {
            add(`panels overlap: ${panelKeys[i]} and ${panelKeys[j]} (area ${round(overlap(a.r, b.r))})`);
          }
        }
      }

      // --------------------------------------------------------- block diagram
      const bdSvg = document.querySelector('.bd-svg');
      const bd = { scale: 0, minText: 999 };
      if (!bdSvg) add('missing block diagram SVG');
      else {
        const bdR = box(bdSvg);
        const bdWrap = bdSvg.closest('.diagram-wrap');
        if (bdWrap && !inside(bdR, box(bdWrap), 1.5)) issue_add(bdR, bdWrap);
        function issue_add(svgR, wrapEl) {
          add(`block diagram SVG leaves its panel wrap: ${describe(svgR)} vs ${describe(box(wrapEl))}`);
        }
        const bdCtm = bdSvg.getScreenCTM();
        const bdScale = Math.hypot(bdCtm.a, bdCtm.b);
        bd.scale = round(bdScale);
        const bdTexts = [...bdSvg.querySelectorAll('text')];
        if (bdTexts.length < 20) add(`block diagram has too few text labels (${bdTexts.length})`);
        for (const t of bdTexts) {
          const label = t.textContent.trim();
          const fs = parseFloat(getComputedStyle(t).fontSize) * bdScale;
          bd.minText = Math.min(bd.minText, round(fs));
          if (fs < 12 - 0.05) {
            add(`block diagram text "${label}" renders at ${round(fs)}px (< 12px)`);
          }
          const tr = box(t);
          if (!inside(tr, bdR, 1)) {
            add(`block diagram text "${label}" leaves SVG: ${describe(tr)}`);
          }
        }

        const regions = {};
        for (const rectEl of bdSvg.querySelectorAll('[data-bd-region]')) {
          const id = rectEl.getAttribute('data-bd-region');
          const r = box(rectEl);
          regions[id] = r;
          if (!inside(r, bdR, 0.8)) add(`block diagram region ${id} leaves SVG: ${describe(r)}`);
        }
        for (const id of ['controller', 'interface', 'chip']) {
          if (!regions[id]) add(`block diagram missing region: ${id}`);
        }
        const regionIds = Object.keys(regions);
        for (let i = 0; i < regionIds.length; i += 1) {
          for (let j = i + 1; j < regionIds.length; j += 1) {
            if (overlap(regions[regionIds[i]], regions[regionIds[j]]) > 1.5) {
              add(`block diagram regions overlap: ${regionIds[i]} and ${regionIds[j]}`);
            }
          }
        }
        if (regions.controller && regions.interface && regions.controller.r >= regions.interface.x) {
          add('block diagram controller and interface regions are not separated');
        }
        if (regions.interface && regions.chip && regions.interface.r >= regions.chip.x) {
          add('block diagram interface and chip regions are not separated');
        }
        for (const t of bdSvg.querySelectorAll('[data-bd-region-label]')) {
          const id = t.getAttribute('data-bd-region-label');
          const region = regions[id];
          if (!region) {
            add(`block diagram region label "${t.textContent.trim()}" has no ${id} region`);
            continue;
          }
          if (!inside(box(t), region, 1)) {
            add(`block diagram region title "${t.textContent.trim()}" is clipped by ${id}: ${describe(box(t))} vs ${describe(region)}`);
          }
        }

        const pins = [...bdSvg.querySelectorAll('[data-bd-pin]')];
        if (pins.length !== EXPECTED_PINS.length) {
          add(`block diagram pin count is ${pins.length}, expected ${EXPECTED_PINS.length}`);
        }
        const pinLabels = pins.map((p) => p.querySelector('text')?.textContent.trim());
        for (const expected of EXPECTED_PINS) {
          if (!pinLabels.includes(expected)) add(`block diagram missing signal pin label ${expected}`);
        }
        const pinBoxes = [];
        for (const pin of pins) {
          const pbox = pin.querySelector('.bd-pin-box');
          const ptext = pin.querySelector('text');
          if (!pbox || !ptext) {
            add(`block diagram pin ${pin.getAttribute('data-bd-pin')} incomplete`);
            continue;
          }
          const br = box(pbox);
          pinBoxes.push(br);
          if (regions.interface && !inside(br, regions.interface, 1)) {
            add(`block diagram pin ${pin.getAttribute('data-bd-pin')} leaves interface: ${describe(br)}`);
          }
          if (!inside(box(ptext), br, 0.8)) {
            add(`block diagram pin text "${ptext.textContent.trim()}" clipped by its box: ${describe(box(ptext))} vs ${describe(br)}`);
          }
        }
        for (let i = 0; i < pinBoxes.length; i += 1) {
          for (let j = i + 1; j < pinBoxes.length; j += 1) {
            if (overlap(pinBoxes[i], pinBoxes[j]) > 0.5) add('block diagram pin boxes overlap');
          }
        }

        const blockBoxes = [];
        const blockGroups = [...bdSvg.querySelectorAll('.bd-block')];
        if (blockGroups.length !== ctrlIds.size + chipIds.size) {
          add(`block diagram block count is ${blockGroups.length}, expected ${ctrlIds.size + chipIds.size}`);
        }
        for (const g of blockGroups) {
          const id = g.getAttribute('data-bd-box');
          const boxEl = g.querySelector('.block-box');
          if (!boxEl) {
            add(`block diagram block ${id} has no box`);
            continue;
          }
          const br = box(boxEl);
          blockBoxes.push({ id, r: br, el: boxEl });
          if (!inside(br, bdR, 0.8)) add(`block diagram block ${id} leaves SVG: ${describe(br)}`);
          const targetRegion = ctrlIds.has(id) ? 'controller' : chipIds.has(id) ? 'chip' : null;
          if (!targetRegion) add(`block diagram unknown block id: ${id}`);
          else if (regions[targetRegion] && !inside(br, regions[targetRegion], 1)) {
            add(`block diagram block ${id} leaves ${targetRegion} region: ${describe(br)} vs ${describe(regions[targetRegion])}`);
          }
          if (targetRegion === 'interface') add(`block diagram block ${id} wrongly inside interface`);
          for (const t of g.querySelectorAll('text')) {
            if (!inside(box(t), br, 0.8)) {
              add(`block diagram block ${id} text "${t.textContent.trim()}" overflows its box: ${describe(box(t))} vs ${describe(br)}`);
            }
          }
        }
        for (let i = 0; i < blockBoxes.length; i += 1) {
          for (let j = i + 1; j < blockBoxes.length; j += 1) {
            if (overlap(blockBoxes[i].r, blockBoxes[j].r) > 0.5) {
              add(`block diagram blocks overlap: ${blockBoxes[i].id} and ${blockBoxes[j].id}`);
            }
          }
        }
        for (const { id, r } of blockBoxes) {
          for (const pin of pinBoxes) {
            if (overlap(r, pin) > 0.5) add(`block diagram block ${id} overlaps a pin box`);
          }
        }

        // Wires must stay in the gaps and touch box borders, never cross an interior.
        const svgBoxes = [
          ...blockBoxes.map((b) => ({
            label: b.id,
            x: parseFloat(b.el.getAttribute('x')),
            y: parseFloat(b.el.getAttribute('y')),
            w: parseFloat(b.el.getAttribute('width')),
            h: parseFloat(b.el.getAttribute('height')),
          })),
          ...pinBoxes.map((_, index) => {
            const el = pins[index]?.querySelector('.bd-pin-box');
            return {
              label: `pin-${pins[index]?.getAttribute('data-bd-pin')}`,
              x: parseFloat(el.getAttribute('x')),
              y: parseFloat(el.getAttribute('y')),
              w: parseFloat(el.getAttribute('width')),
              h: parseFloat(el.getAttribute('height')),
            };
          }),
        ];
        const wires = [...bdSvg.querySelectorAll('.bd-wire')];
        if (wires.length === 0) add('block diagram has no signal wires');
        if (bdSvg.querySelectorAll('.bd-wire.is-live').length === 0) add('block diagram has no live signal wire');
        const eps = 0.8;
        for (const wire of wires) {
          const d = wire.getAttribute('d') || '';
          const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)/g) || [];
          let idx = 0;
          let cmd = '';
          let cx = 0;
          let cy = 0;
          const segments = [];
          while (idx < tokens.length) {
            const token = tokens[idx];
            if (/^[A-Za-z]$/.test(token)) {
              cmd = token;
              idx += 1;
              if (cmd === 'M') {
                cx = parseFloat(tokens[idx]);
                cy = parseFloat(tokens[idx + 1]);
                idx += 2;
              }
              continue;
            }
            if (cmd === 'H') {
              const nx = parseFloat(tokens[idx]);
              segments.push([cx, cy, nx, cy]);
              cx = nx;
              idx += 1;
            } else if (cmd === 'V') {
              const ny = parseFloat(tokens[idx]);
              segments.push([cx, cy, cx, ny]);
              cy = ny;
              idx += 1;
            } else {
              idx += 1;
            }
          }
          for (const [x1, y1, x2, y2] of segments) {
            for (const b of svgBoxes) {
              const ix0 = b.x + eps;
              const ix1 = b.x + b.w - eps;
              const iy0 = b.y + eps;
              const iy1 = b.y + b.h - eps;
              if (Math.abs(y2 - y1) < 1e-6) {
                const y = y1;
                if (y > iy0 && y < iy1) {
                  const lo = Math.min(x1, x2);
                  const hi = Math.max(x1, x2);
                  if (Math.min(hi, ix1) - Math.max(lo, ix0) > eps) {
                    add(`block diagram wire crosses interior of ${b.label}: (${x1},${y1})→(${x2},${y2})`);
                  }
                }
              } else if (Math.abs(x2 - x1) < 1e-6) {
                const x = x1;
                if (x > ix0 && x < ix1) {
                  const lo = Math.min(y1, y2);
                  const hi = Math.max(y1, y2);
                  if (Math.min(hi, iy1) - Math.max(lo, iy0) > eps) {
                    add(`block diagram wire crosses interior of ${b.label}: (${x1},${y1})→(${x2},${y2})`);
                  }
                }
              }
            }
          }
        }
      }

      // ------------------------------------------------------------------- FSM
      const fsmSvg = document.querySelector('.fsm-svg');
      const fsm = { minText: 999, nodes: 0, rules: 0 };
      if (!fsmSvg) add('missing FSM SVG');
      else {
        const fsmR = box(fsmSvg);
        const fsmWrap = fsmSvg.closest('.diagram-wrap');
        if (fsmWrap && !inside(fsmR, box(fsmWrap), 1.5)) {
          add(`FSM SVG leaves its panel wrap: ${describe(fsmR)}`);
        }
        const fsmCtm = fsmSvg.getScreenCTM();
        const fsmScale = Math.hypot(fsmCtm.a, fsmCtm.b);
        for (const t of fsmSvg.querySelectorAll('text')) {
          const fs = parseFloat(getComputedStyle(t).fontSize) * fsmScale;
          fsm.minText = Math.min(fsm.minText, round(fs));
          if (!inside(box(t), fsmR, 1)) {
            add(`FSM text "${t.textContent.trim()}" leaves SVG: ${describe(box(t))}`);
          }
        }
        const nodeBoxes = [];
        for (const g of fsmSvg.querySelectorAll('[data-fsm-node]')) {
          const boxEl = g.querySelector('.fsm-node');
          if (!boxEl) continue;
          const br = box(boxEl);
          nodeBoxes.push(br);
          fsm.nodes += 1;
          if (!inside(br, fsmR, 0.8)) add(`FSM node ${g.getAttribute('data-fsm-node')} leaves SVG`);
          for (const t of g.querySelectorAll('text')) {
            if (!inside(box(t), br, 0.8)) {
              add(`FSM node ${g.getAttribute('data-fsm-node')} text "${t.textContent.trim()}" is clipped: ${describe(box(t))} vs ${describe(br)}`);
            }
          }
        }
        for (let i = 0; i < nodeBoxes.length; i += 1) {
          for (let j = i + 1; j < nodeBoxes.length; j += 1) {
            if (overlap(nodeBoxes[i], nodeBoxes[j]) > 0.5) add('FSM node boxes overlap');
          }
        }
        const rulesEl = fsmSvg.querySelector('[data-fsm-rules-box]');
        if (!rulesEl) add('FSM missing SDRAM rules box');
        else {
          const rulesR = box(rulesEl);
          if (!inside(rulesR, fsmR, 0.8)) add(`FSM rules box leaves SVG: ${describe(rulesR)}`);
          for (const nb of nodeBoxes) {
            if (overlap(rulesR, nb) > 0.5) add('FSM rules box overlaps a state node');
          }
          const rulesTexts = [...fsmSvg.querySelectorAll('.fsm-rule, .fsm-title')];
          fsm.rules = fsmSvg.querySelectorAll('.fsm-rule').length;
          if (fsm.rules < 3) add(`FSM rules box has too few rule lines (${fsm.rules})`);
          let joined = '';
          for (const t of rulesTexts) {
            const label = t.textContent.trim();
            joined += ` ${label}`;
            if (!inside(box(t), rulesR, 0.8)) {
              add(`FSM rules text "${label}" is clipped by the rules box: ${describe(box(t))} vs ${describe(rulesR)}`);
            }
          }
          for (const word of ['refresh', 'burst', 'MRS']) {
            if (!joined.toLowerCase().includes(word.toLowerCase())) {
              add(`FSM rules text is missing expected keyword "${word}"`);
            }
          }
        }
      }

      // ---------------------------------------------------------------- timing
      const timingSvg = document.querySelector('.timing-svg');
      const timing = { columns: 0, currentIndex: -1, currentCycle: null, minLabelOverlap: 0 };
      if (!timingSvg) add('missing timing SVG');
      else {
        const tR = box(timingSvg);
        const tWrap = timingSvg.closest('.diagram-wrap');
        if (tWrap && !inside(tR, box(tWrap), 1.5)) {
          add(`timing SVG leaves its panel wrap: ${describe(tR)}`);
        }
        for (const t of timingSvg.querySelectorAll('.wave-label, .wave-ruler-label, .wave-fsm-label, .wave-bus-text')) {
          if (!inside(box(t), tR, 1)) {
            add(`timing text "${t.textContent.trim()}" leaves SVG: ${describe(box(t))} vs ${describe(tR)}`);
          }
        }
        const columns = [...timingSvg.querySelectorAll('[data-timing-col]')];
        timing.columns = columns.length;
        const windowEl = tWrap?.closest('.dash-cell-timing')?.querySelector('.chip-xs');
        if (columns.length !== 24) {
          add(`timing diagram shows ${columns.length} cycle columns, expected 24`);
        }
        const colRects = [];
        for (let i = 0; i < columns.length; i += 1) {
          const col = columns[i];
          const rectEl = col.querySelector('rect');
          const label = col.querySelector('.wave-ruler-label');
          if (!rectEl || !label) {
            add(`timing column ${i} incomplete`);
            continue;
          }
          const cr = box(rectEl);
          colRects.push(cr);
          if (!inside(cr, tR, 1)) add(`timing column ${col.getAttribute('data-timing-col')} leaves SVG`);
          if (cr.w <= 0 || cr.h <= 0) add(`timing column ${i} has zero size`);
          const cycle = col.getAttribute('data-timing-col');
          if (label.textContent.trim() !== cycle) {
            add(`timing ruler label "${label.textContent.trim()}" does not match column cycle ${cycle}`);
          }
          const lr = box(label);
          if (lr.x < cr.x - 0.8 || lr.r > cr.r + 0.8) {
            add(`timing ruler label ${cycle} leaves its column: ${describe(lr)} vs ${describe(cr)}`);
          }
          if (i > 0) {
            const prev = colRects[i - 1];
            if (Math.abs(cr.x - prev.r) > 1.2) {
              add(`timing columns are not contiguous between index ${i - 1} and ${i}`);
            }
            if (Math.abs(cr.w - prev.w) > 0.6) {
              add(`timing columns have inconsistent widths at index ${i}`);
            }
          }
        }
        const currentCols = columns.filter((c) => c.getAttribute('data-current') === 'true');
        if (currentCols.length !== 1) {
          add(`timing diagram has ${currentCols.length} highlighted current columns, expected 1`);
        } else {
          const cur = currentCols[0];
          timing.currentIndex = columns.indexOf(cur);
          timing.currentCycle = cur.getAttribute('data-timing-col');
          const cb = colRects[timing.currentIndex];
          const hl = timingSvg.querySelector('.wave-current-col');
          const bar = timingSvg.querySelector('[data-timing-current-bar]');
          if (!hl || !bar) add('timing diagram missing current-column highlight or top bar');
          else {
            const hr = box(hl);
            const br = box(bar);
            if (hr.x < cb.x - 1 || hr.r > cb.r + 1) {
              add(`timing current-column highlight does not match column ${timing.currentCycle}`);
            }
            if (overlap(hr, cb) < cb.w * cb.h * 0.7) {
              add('timing current-column highlight covers too little of its column');
            }
            if (br.x < cb.x - 1 || br.r > cb.r + 1) {
              add(`timing current-cycle top bar does not match column ${timing.currentCycle}`);
            }
          }
        }
        const labels = [...timingSvg.querySelectorAll('.wave-label')].map((t) => ({
          text: t.textContent.trim(),
          ...box(t),
        }));
        for (let i = 0; i < labels.length; i += 1) {
          for (let j = i + 1; j < labels.length; j += 1) {
            const a = labels[i];
            const b = labels[j];
            const ox = Math.min(a.r, b.r) - Math.max(a.x, b.x);
            const oy = Math.min(a.b, b.b) - Math.max(a.y, b.y);
            const meaningful = Math.max(1.25, 0.2 * Math.min(a.h, b.h));
            if (ox > 0.5 && oy > meaningful) {
              timing.minLabelOverlap = Math.max(timing.minLabelOverlap, round(oy));
              add(`timing labels overlap: "${a.text}" and "${b.text}" by ${round(oy)}px`);
            }
          }
        }
        if (windowEl) {
          const chipText = windowEl.textContent.replace(/\s+/g, ' ').trim();
          const cycleLabel = columns[0]?.getAttribute('data-timing-col');
          const lastCycle = columns[columns.length - 1]?.getAttribute('data-timing-col');
          if (cycleLabel && lastCycle && !chipText.includes(`${cycleLabel}–${lastCycle}`)) {
            add(`timing cycle chip "${chipText}" does not match visible window ${cycleLabel}–${lastCycle}`);
          }
        }

        // Row budget: timing row is shorter and the top row gains room.
        const timingPanelR = panels.timing?.r;
        const blockPanelR = panels.block?.r;
        if (timingPanelR && blockPanelR) {
          if (vw <= 1400) {
            if (timingPanelR.h > 240) add(`timing row is too tall at ${vw}px: ${round(timingPanelR.h)}px (> 240)`);
            if (blockPanelR.h < 400) add(`top row is too short at ${vw}px: ${round(blockPanelR.h)}px (< 400)`);
          } else {
            if (timingPanelR.h > 300) add(`timing row is too tall at ${vw}px: ${round(timingPanelR.h)}px (> 300)`);
            if (blockPanelR.h < 650) add(`top row is too short at ${vw}px: ${round(blockPanelR.h)}px (< 650)`);
          }
          if (tR.h < 140) add(`timing diagram is too short to read: ${round(tR.h)}px`);
        }
      }

      // ---------------------------------------------------------------- memory
      const memScroll = document.querySelector('.dash-cell-memory .mem-scroll');
      const memLegend = document.querySelector('.dash-cell-memory .mem-legend');
      const memBody = document.querySelector('.dash-cell-memory .dash-panel-body');
      if (memScroll && memBody) {
        const mr = box(memScroll);
        const mb = box(memBody);
        if (!inside(mr, mb, 1.5)) add(`memory grid leaves panel body: ${describe(mr)} vs ${describe(mb)}`);
        if (memScroll.scrollWidth > memScroll.clientWidth + 1 || memScroll.scrollHeight > memScroll.clientHeight + 1) {
          add(`memory grid is clipped/scrolls (${memScroll.scrollWidth}/${memScroll.clientWidth} x ${memScroll.scrollHeight}/${memScroll.clientHeight})`);
        }
      }
      if (memLegend && memBody) {
        const lr = box(memLegend);
        const mb = box(memBody);
        if (!inside(lr, mb, 1.5)) add(`memory legend leaves panel body: ${describe(lr)} vs ${describe(mb)}`);
        for (const child of memLegend.querySelectorAll('.mem-legend-item, .mem-legend-hint')) {
          if (visible(child) && !inside(box(child), lr, 1.2)) {
            add(`memory legend item clipped: "${child.textContent.trim()}"`);
          }
        }
      }

      return {
        issues,
        info: {
          panels: Object.fromEntries(
            Object.entries(panels).map(([k, v]) => [k, { w: round(v.r.w), h: round(v.r.h) }]),
          ),
          blockScale: bd.scale,
          blockMinText: bd.minText,
          fsmMinText: fsm.minText,
          fsmNodes: fsm.nodes,
          fsmRules: fsm.rules,
          timingCols: timing.columns,
          timingCurrentIndex: timing.currentIndex,
          timingCurrentCycle: timing.currentCycle,
        },
      };
    },
    {
      CTRL_IDS_LIST: [...CTRL_IDS],
      CHIP_IDS_LIST: [...CHIP_IDS],
      EXPECTED_PINS: BLOCK_EXPECTED,
    },
  );
  for (const issue of result.issues) {
    failures.push(`[${viewport.width}x${viewport.height} ${phase}] ${issue}`);
  }
  summaries.push({ viewport: `${viewport.width}x${viewport.height}`, phase, ...result.info });
  return result;
}

try {
  await waitForServer();
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const viewports = [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
  ];

  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.topbar');
    await page.waitForTimeout(350);

    const idle = await audit(page, viewport, 'idle');
    // At cycle 0 the fixed window shows 24 columns, current column is the first.
    const idleWindow = await page.evaluate(() => {
      const cols = [...document.querySelectorAll('[data-timing-col]')].map((c) => c.getAttribute('data-timing-col'));
      const current = document.querySelector('[data-timing-col][data-current="true"]');
      const future = document.querySelectorAll('[data-timing-col][data-future="true"]').length;
      return {
        first: cols[0],
        last: cols[cols.length - 1],
        current: current?.getAttribute('data-timing-col'),
        future,
      };
    });
    if (idleWindow.first !== '0') failures.push(`[${viewport.width}x${viewport.height} idle] timing window starts at ${idleWindow.first}`);
    if (idleWindow.current !== '0') failures.push(`[${viewport.width}x${viewport.height} idle] current timing column is ${idleWindow.current}, expected 0`);
    if (idleWindow.future < 23) failures.push(`[${viewport.width}x${viewport.height} idle] expected empty future columns, got ${idleWindow.future} future / ${idleWindow.last} last`);
    void idle;

    // Queue a write and advance 4 cycles (active burst path), then to cycle 30.
    await page.click('.btn-write');
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('s');
    await page.waitForTimeout(120);
    await audit(page, viewport, 'write+4');

    for (let i = 0; i < 26; i += 1) await page.keyboard.press('s');
    await page.waitForTimeout(120);
    await audit(page, viewport, 'write+30');
    const slidWindow = await page.evaluate(() => {
      const cols = [...document.querySelectorAll('[data-timing-col]')];
      const currentIdx = cols.findIndex((c) => c.getAttribute('data-current') === 'true');
      return {
        first: cols[0]?.getAttribute('data-timing-col'),
        last: cols[cols.length - 1]?.getAttribute('data-timing-col'),
        currentIdx,
        current: cols[currentIdx]?.getAttribute('data-timing-col'),
        count: cols.length,
      };
    });
    if (slidWindow.count !== 24) {
      failures.push(`[${viewport.width}x${viewport.height} write+30] timing shows ${slidWindow.count} columns`);
    }
    if (slidWindow.first !== '7' || slidWindow.last !== '30') {
      failures.push(`[${viewport.width}x${viewport.height} write+30] timing window slid to ${slidWindow.first}..${slidWindow.last}, expected 7..30`);
    }
    if (slidWindow.currentIdx !== 23 || slidWindow.current !== '30') {
      failures.push(`[${viewport.width}x${viewport.height} write+30] current timing column is ${slidWindow.current} at index ${slidWindow.currentIdx}, expected cycle 30 at index 23`);
    }
    await page.close();
  }
} catch (error) {
  failures.push(`script error: ${error instanceof Error ? error.stack || error.message : String(error)}`);
} finally {
  if (browser) await browser.close();
  server.kill();
}

for (const summary of summaries) {
  console.log(
    `${summary.viewport} ${summary.phase}: timing=${summary.panels?.timing?.w}x${summary.panels?.timing?.h} ` +
      `top=${summary.panels?.block?.w}x${summary.panels?.block?.h} ` +
      `blockScale=${summary.blockScale} blockMinText=${summary.blockMinText}px ` +
      `timingCols=${summary.timingCols} current=#${summary.timingCurrentIndex}(${summary.timingCurrentCycle})`,
  );
}
if (failures.length > 0) {
  console.error(`\nFAILED: ${failures.length} dashboard issue(s)`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(`\nPASS: dashboard overlap/clipping audit passed for 1366x768 and 1920x1080 (idle, write+4, write+30).`);
