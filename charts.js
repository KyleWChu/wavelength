// Small hand-rolled SVG/HTML charts with a shared hover tooltip.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let tipEl;
const tip = () => (tipEl ||= document.getElementById('tooltip'));

function placeTip(e) {
  const t = tip(), pad = 14;
  const r = t.getBoundingClientRect();
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - pad;
  t.style.left = x + 'px';
  t.style.top = y + 'px';
}

export function attachTip(el, html, onEnter, onLeave) {
  el.addEventListener('pointerenter', e => { const t = tip(); t.innerHTML = html; t.hidden = false; placeTip(e); onEnter?.(); });
  el.addEventListener('pointermove', placeTip);
  el.addEventListener('pointerleave', () => { tip().hidden = true; onLeave?.(); });
}

export const tt = (title, rows) =>
  `<div class="tt-v">${esc(title)}</div>` + rows.map(([k, v]) => `<div><span class="tt-k">${esc(k)}</span> <span class="tt-v">${esc(v)}</span></div>`).join('');

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
function scale(max, n = 4) {
  if (!(max > 0)) max = 1;
  const step = Math.max(1, niceStep(max / n));
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  return { top, ticks };
}
const fmtTick = v => (v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : String(v));

// Rounded top corners, flat on the baseline.
function barPath(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Vertical column chart. data: [{value, ...}] */
export function columnChart(el, data, { height = 220, color = 'var(--series-1)', tipHtml = d => String(d.value), xLabel = () => null, ariaLabel = '' } = {}) {
  const W = Math.max(260, el.clientWidth), H = height;
  const m = { t: 10, r: 6, b: 24, l: 34 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const { top, ticks } = scale(Math.max(0, ...data.map(d => d.value)));
  const n = data.length, step = iw / n;
  const gap = step > 6 ? 2 : step > 3 ? 1 : 0;
  const bw = Math.max(1, step - gap);
  const y = v => m.t + ih - (v / top) * ih;

  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">`;
  for (const t of ticks) {
    s += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/>`;
    s += `<text class="axis" x="${m.l - 6}" y="${y(t)}" dy="0.32em" text-anchor="end">${fmtTick(t)}</text>`;
  }
  data.forEach((d, i) => {
    const x = m.l + i * step + gap / 2;
    const h = (d.value / top) * ih;
    if (h > 0) s += `<path class="bar" data-i="${i}" d="${barPath(x, y(d.value), bw, h, 4)}" style="fill:${color}"/>`;
    const lab = xLabel(d, i);
    if (lab != null) s += `<text class="axis" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(lab)}</text>`;
  });
  s += `<line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>`;
  data.forEach((d, i) => { s += `<rect class="hit" data-i="${i}" x="${m.l + i * step}" y="${m.t}" width="${step}" height="${ih}" fill="transparent"/>`; });
  el.innerHTML = s + '</svg>';

  el.querySelectorAll('.hit').forEach(r => {
    const i = +r.dataset.i;
    const bar = el.querySelector(`.bar[data-i="${i}"]`);
    attachTip(r, tipHtml(data[i], i),
      () => { bar?.classList.add('on'); el.classList.add('hovering'); },
      () => { bar?.classList.remove('on'); el.classList.remove('hovering'); });
  });
}

/** Horizontal bars as HTML rows. data: [{label, value}] */
export function hBars(el, data, { color = 'var(--series-1)', fmt = v => v, tipHtml } = {}) {
  const max = Math.max(1, ...data.map(d => d.value));
  el.innerHTML = `<div class="hbars">${data.map((d, i) => `
    <div class="hb" data-i="${i}">
      <div class="hb-label" title="${esc(d.label)}">${esc(d.label)}</div>
      <div class="hb-track"><div class="hb-bar" style="width:${(d.value / max * 100).toFixed(1)}%;background:${color}"></div></div>
      <div class="hb-val">${esc(fmt(d.value, d))}</div>
    </div>`).join('')}</div>`;
  if (tipHtml) el.querySelectorAll('.hb').forEach(r => attachTip(r, tipHtml(data[+r.dataset.i])));
}

/** Heatmap. matrix[row][col] = count */
export function heatmap(el, matrix, { rowLabels, colLabel = c => c, tipHtml, ariaLabel = '' } = {}) {
  const ramp = ['var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)'];
  const rows = matrix.length, cols = matrix[0].length;
  const W = Math.max(280, el.clientWidth);
  const m = { t: 2, r: 2, b: 20, l: 34 };
  const cw = (W - m.l - m.r) / cols;
  const ch = Math.min(Math.max(cw, 14), 24);
  const H = m.t + rows * ch + m.b;
  const max = Math.max(1, ...matrix.flat());
  const fill = v => (v === 0 ? 'var(--cell-empty)' : ramp[Math.min(ramp.length - 1, Math.ceil((v / max) * ramp.length) - 1)]);

  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">`;
  matrix.forEach((row, r) => {
    s += `<text class="axis" x="${m.l - 6}" y="${m.t + r * ch + ch / 2}" dy="0.32em" text-anchor="end">${esc(rowLabels[r])}</text>`;
    row.forEach((v, c) => {
      s += `<rect class="cell" data-r="${r}" data-c="${c}" x="${m.l + c * cw + 1}" y="${m.t + r * ch + 1}" width="${Math.max(1, cw - 2)}" height="${ch - 2}" rx="3" style="fill:${fill(v)}"/>`;
    });
  });
  for (let c = 0; c < cols; c++) {
    const lab = colLabel(c);
    if (lab != null) s += `<text class="axis" x="${m.l + c * cw + cw / 2}" y="${H - 5}" text-anchor="middle">${esc(lab)}</text>`;
  }
  el.innerHTML = s + '</svg>' +
    `<div class="legend">Fewer ${['var(--cell-empty)', ...ramp].map(c => `<i style="background:${c}"></i>`).join('')} More</div>`;
  el.querySelectorAll('.cell').forEach(cell => {
    const r = +cell.dataset.r, c = +cell.dataset.c;
    attachTip(cell, tipHtml(matrix[r][c], r, c), () => cell.classList.add('on'), () => cell.classList.remove('on'));
  });
}
