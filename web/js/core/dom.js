// Tiny DOM helpers. No innerHTML anywhere: everything is built with createElement.

const PROPS = new Set(['value', 'checked', 'selected', 'indeterminate', 'defaultValue']);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class' || k === 'className') {
      el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : String(v);
    } else if (k === 'dataset') {
      for (const [dk, dv] of Object.entries(v)) if (dv != null) el.dataset[dk] = String(dv);
    } else if (k === 'style') {
      if (typeof v === 'string') el.style.cssText = v;
      else for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
      }
    } else if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (PROPS.has(k)) {
      el[k] = v;
    } else if (v === true) {
      el.setAttribute(k, '');
    } else {
      el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

export function clear(el) {
  while (el && el.firstChild) el.removeChild(el.firstChild);
  return el;
}

const SVGNS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, String(v));
  for (const c of children.flat()) if (c) el.appendChild(c);
  return el;
}

// Stroke icons (24x24). Paths are simple, hand-drawn.
const ICONS = {
  flight: 'M2 16l20-6-20-6 4 6-4 6zM6 10h8',
  train: 'M6 3h12v12a3 3 0 01-3 3H9a3 3 0 01-3-3zM6 10h12M9 21l-2 0M15 21h2M9 14h.01M15 14h.01',
  bus: 'M5 4h14v13H5zM5 11h14M7 17v3M17 17v3M8 14h.01M16 14h.01',
  car: 'M3 13l2-6h14l2 6v5H3zM3 13h18M7 18v2M17 18v2M7 15.5h.01M17 15.5h.01',
  boat: 'M3 17l2 4h14l2-4zM12 3v14M12 4l6 9H12',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  sun: 'M12 7a5 5 0 100 10 5 5 0 000-10zM12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  moon: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  share: 'M12 3v12M7 8l5-5 5 5M5 13v7h14v-7',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  back: 'M15 5l-7 7 7 7',
  bed: 'M3 18V6M3 14h18v4M21 14v-3a3 3 0 00-3-3h-7v6M7 11h.01',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  close: 'M6 6l12 12M18 6L6 18',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
};

export function icon(name, size = 20) {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' },
  svg('path', { d: ICONS[name] || ICONS.plus }));
}

// Brand mark from brand/favicon.svg (16x16 pixel plane + route dots).
const MARK = [[13,0],[13,1],[14,1],[11,2],[12,2],[13,2],[14,2],[15,2],[13,3],[14,3],[11,4,1],[13,4],[4,5],[5,5],[6,5],[7,5],[8,5],[10,5,1],[3,6],[9,6],[2,7],[5,7,1],[6,7,1],[9,7,1],[10,7],[1,8],[3,8,1],[4,8,1],[8,8,1],[11,8,1],[1,9],[2,9,1],[7,9,1],[10,9,1],[11,9],[1,10],[6,10,1],[9,10,1],[11,10],[1,11],[5,11,1],[8,11,1],[11,11],[1,12],[4,12,1],[7,12,1],[11,12],[2,13],[3,13,1],[6,13,1],[10,13],[3,14],[5,14,1],[9,14],[4,15],[5,15],[6,15],[7,15],[8,15]];
export function brandMark(size = 28) {
  return svg('svg', { viewBox: '0 0 16 16', width: size, height: size, 'shape-rendering': 'crispEdges', 'aria-hidden': 'true', class: 'mk', fill: 'currentColor' },
    MARK.map(([x, y, a]) => svg('rect', { x, y, width: 1, height: 1, fill: a ? 'var(--acc)' : null })));
}
