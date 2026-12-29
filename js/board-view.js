import { h } from './dom.js';
import { compressImage } from './image.js';
import { IconSearch, prepareSvg } from './icon-search.js';
import { clearLocalBoard, readLocalBoard, writeLocalBoard } from './stores/local-store.js';

// Quadro: um canto livre para desenhar e escrever. Tudo é guardado como
// elementos (traços, formas e textos) em coordenadas do quadro, então dá para
// mover, mudar a cor, desfazer e aproximar sem perder qualidade.

const SAVE_DELAY = 800;
const HISTORY_LIMIT = 100;
const MIN_SCALE = 0.1;
const MAX_SCALE = 8;
const ZOOM_STEP = 1.2;
const WHEEL_ZOOM = 0.01;
const HIT_SLOP = 6;
const MIN_POINT_GAP = 1.5;
const MIN_SHAPE = 3;
// três toques rápidos com um dedo tiram todo o zoom (da página e do quadro)
const TRIPLE_TAP_GAP = 450; // ms entre um toque e o próximo
const TRIPLE_TAP_SLOP = 40; // px de distância entre os toques
const TAP_MAX_MOVE = 12; // px que o dedo pode andar e ainda contar como toque
const TAP_MAX_TIME = 300; // ms que o dedo pode ficar na tela e ainda contar como toque
const GRID = 28;
const MIN_GRID = 9;
const MARKER_ALPHA = 0.35;
const LINE_HEIGHT = 1.2;
const MIN_INPUT_FONT = 16; // abaixo disso o iOS dá zoom ao focar o campo
const ARROW_ANGLE = Math.PI / 7;
const FIT_PADDING = 90;
const FIT_MAX_SCALE = 1.5;
const EXPORT_PADDING = 40;
const EXPORT_SCALE = 2;
const EXPORT_MAX_SIDE = 8000;

const COLORS = ['#f4f1ea', '#1a1a1a', '#f5df4d', '#ffbe98', '#ff6f61', '#bb2649', '#f7cac9', '#b565a7', '#92a8d1', '#0f4c81', '#45b8ac', '#88b04b'];

const BACKGROUNDS = {
  slate: { label: 'quadro negro', fill: '#151716', ink: '#f4f1ea' },
  green: { label: 'lousa verde', fill: '#1f3a2e', ink: '#f4f1ea' },
  paper: { label: 'papel', fill: '#f1ede4', ink: '#1a1a1a' }
};
const BACKGROUND_ORDER = Object.keys(BACKGROUNDS);

const FONTS = {
  hand: { label: 'à mão', css: '"Caveat", "Segoe Print", cursive' },
  sans: { label: 'limpa', css: '"Inter Tight", ui-sans-serif, system-ui, sans-serif' },
  mono: { label: 'máquina', css: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' }
};

const SIZES = {
  pen: { min: 1, max: 40, value: 4 },
  marker: { min: 6, max: 60, value: 22 },
  eraser: { min: 6, max: 140, value: 32 },
  shape: { min: 1, max: 24, value: 3 },
  text: { min: 12, max: 160, value: 40 },
  image: { min: 16, max: 1200, value: 160 }
};

const PATHS = new Set(['pen', 'marker', 'eraser']);
const SHAPES = new Set(['line', 'arrow', 'rect', 'ellipse']);
const FILLABLE = new Set(['rect', 'ellipse']);
const TYPES = new Set([...PATHS, ...SHAPES, 'text', 'image']);
// Estilos do texto, que se combinam à vontade.
const TEXT_FLAGS = ['bold', 'italic', 'underline', 'strike'];

const sizeKind = type => (SHAPES.has(type) ? 'shape' : type in SIZES ? type : null);

const svg = body => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

// Ícones do Lucide (licença em licenses/lucide.txt).
const TOOLS = [
  { id: 'select', label: 'selecionar e mover', key: 'v', icon: '<path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/>' },
  { id: 'hand', label: 'arrastar o quadro', key: 'h', icon: '<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>' },
  { id: 'pen', label: 'pincel', key: 'b', icon: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>' },
  { id: 'marker', label: 'marca-texto', key: 'm', icon: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>' },
  { id: 'eraser', label: 'borracha', key: 'e', icon: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>' },
  { id: 'line', label: 'linha', key: 'l', icon: '<path d="M5 19 19 5"/>' },
  { id: 'arrow', label: 'seta', key: 'a', icon: '<path d="M7 17 17 7"/><path d="M7 7h10v10"/>' },
  { id: 'rect', label: 'retângulo', key: 'r', icon: '<rect width="18" height="14" x="3" y="5" rx="2"/>' },
  { id: 'ellipse', label: 'círculo', key: 'o', icon: '<circle cx="12" cy="12" r="9"/>' },
  { id: 'text', label: 'texto', key: 't', icon: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>' },
  { id: 'icon', label: 'ícones, logos e imagens', key: 'i', icon: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>' }
];

const ICONS = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  zoomIn: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  zoomOut: '<path d="M5 12h14"/>',
  fit: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  background: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 15l6-6 4 4 3-3 5 5"/>',
  export: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  clear: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  fill: '<rect width="16" height="16" x="4" y="4" rx="2" fill="currentColor"/>',
  png: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>'
};

const round = value => Math.round(value * 10) / 10;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// O celular não deixa o site mudar o zoom da página diretamente, mas volta ao tamanho normal
// quando o viewport passa a proibir zoom. Proíbe por um instante e devolve como era.
const resetPageZoom = () => {
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta || (window.visualViewport?.scale ?? 1) <= 1) return;
  const original = meta.getAttribute('content');
  meta.setAttribute('content', `${original}, minimum-scale=1, maximum-scale=1`);
  setTimeout(() => meta.setAttribute('content', original), 300);
};

const fontOf = (el, scale = 1) => `${el.italic ? 'italic ' : ''}${el.bold ? 700 : 500} ${el.size * scale}px ${(FONTS[el.font] ?? FONTS.hand).css}`;
const linesOf = el => el.text.split('\n');

const measure = document.createElement('canvas').getContext('2d');

function rectOf({ x1, y1, x2, y2 }) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

function bounds(el) {
  if (el.type === 'image') return { x: el.x, y: el.y, w: el.size, h: el.size * el.ratio };
  if (el.type === 'text') {
    measure.font = fontOf(el);
    const width = Math.max(el.size * 0.3, ...linesOf(el).map(line => measure.measureText(line).width));
    return { x: el.x, y: el.y, w: width, h: linesOf(el).length * el.size * LINE_HEIGHT };
  }
  const pad = el.size / 2;
  if (PATHS.has(el.type)) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < el.points.length; i += 2) {
      minX = Math.min(minX, el.points[i]);
      maxX = Math.max(maxX, el.points[i]);
      minY = Math.min(minY, el.points[i + 1]);
      maxY = Math.max(maxY, el.points[i + 1]);
    }
    return { x: minX - pad, y: minY - pad, w: maxX - minX + el.size, h: maxY - minY + el.size };
  }
  const r = rectOf(el);
  return { x: r.x - pad, y: r.y - pad, w: r.w + el.size, h: r.h + el.size };
}

function unionBounds(elements) {
  const boxes = elements.filter(el => el.type !== 'eraser').map(bounds);
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map(b => b.x));
  const y = Math.min(...boxes.map(b => b.y));
  return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
}

function segmentDistance(p, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length ? clamp(((p.x - x1) * dx + (p.y - y1) * dy) / length, 0, 1) : 0;
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy));
}

function hits(el, p, slop) {
  const reach = el.size / 2 + slop;
  switch (el.type) {
    case 'pen':
    case 'marker': {
      const pts = el.points;
      if (pts.length === 2) return Math.hypot(p.x - pts[0], p.y - pts[1]) <= reach;
      for (let i = 0; i < pts.length - 2; i += 2) {
        if (segmentDistance(p, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= reach) return true;
      }
      return false;
    }
    case 'line':
    case 'arrow':
      return segmentDistance(p, el.x1, el.y1, el.x2, el.y2) <= reach;
    case 'rect': {
      const r = rectOf(el);
      if (el.fill && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return true;
      const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
      return corners.some(([x, y], i) => segmentDistance(p, x, y, ...corners[(i + 1) % 4]) <= reach);
    }
    case 'ellipse': {
      const r = rectOf(el);
      const rx = Math.max(r.w / 2, 1);
      const ry = Math.max(r.h / 2, 1);
      const d = Math.hypot((p.x - r.x - rx) / rx, (p.y - r.y - ry) / ry);
      return (el.fill && d <= 1) || Math.abs(d - 1) * Math.min(rx, ry) <= reach;
    }
    case 'image':
    case 'text': {
      const b = bounds(el);
      return p.x >= b.x - slop && p.x <= b.x + b.w + slop && p.y >= b.y - slop && p.y <= b.y + b.h + slop;
    }
    default:
      return false;
  }
}

function translate(el, dx, dy) {
  if (PATHS.has(el.type)) el.points = el.points.map((value, i) => round(value + (i % 2 ? dy : dx)));
  else if (el.type === 'text' || el.type === 'image') Object.assign(el, { x: round(el.x + dx), y: round(el.y + dy) });
  else Object.assign(el, { x1: round(el.x1 + dx), y1: round(el.y1 + dy), x2: round(el.x2 + dx), y2: round(el.y2 + dy) });
}

function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[0] + 0.01, pts[1]);
    return;
  }
  for (let i = 2; i < pts.length - 2; i += 2) {
    ctx.quadraticCurveTo(pts[i], pts[i + 1], (pts[i] + pts[i + 2]) / 2, (pts[i + 1] + pts[i + 3]) / 2);
  }
  ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
}

// Imagens do quadro: ícones (svg guardado no próprio elemento, recolorível)
// e imagens enviadas (no armazenamento da nuvem ou, no modo local, em data url).
const images = new Map();
let imageSource = () => null;
let onImageLoad = () => {};

function svgUrl(el) {
  const svg = el.color ? el.svg.replaceAll('currentColor', el.color) : el.svg;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function imageOf(el) {
  const key = el.svg ? svgUrl(el) : el.path ?? el.src;
  if (!key) return null;
  let entry = images.get(key);
  if (!entry) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    entry = { img, ready: false, failed: false };
    images.set(key, entry);
    img.onload = () => {
      entry.ready = true;
      onImageLoad();
    };
    img.onerror = () => {
      entry.failed = true;
      onImageLoad();
    };
    if (el.svg || el.src) img.src = key;
    else Promise.resolve(imageSource(el)).then(url => {
      if (url) img.src = url;
      else img.onerror();
    }, () => img.onerror());
  }
  return entry;
}

function drawImage(ctx, el) {
  const entry = imageOf(el);
  const w = el.size;
  const height = el.size * el.ratio;
  if (entry?.ready) return ctx.drawImage(entry.img, el.x, el.y, w, height);
  // Enquanto carrega (ou se falhou), um contorno no lugar.
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = '#888';
  ctx.strokeRect(el.x, el.y, w, height);
}

function drawElement(ctx, el) {
  ctx.save();
  if (el.type === 'image') {
    drawImage(ctx, el);
    return ctx.restore();
  }
  ctx.globalCompositeOperation = el.type === 'eraser' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = el.type === 'marker' ? MARKER_ALPHA : 1;
  ctx.strokeStyle = ctx.fillStyle = el.color ?? '#000';
  ctx.lineWidth = el.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (PATHS.has(el.type)) {
    tracePath(ctx, el.points);
    ctx.stroke();
  } else if (el.type === 'line' || el.type === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    if (el.type === 'arrow') {
      const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
      const head = Math.max(10, el.size * 3.5);
      ctx.moveTo(el.x2 - head * Math.cos(angle - ARROW_ANGLE), el.y2 - head * Math.sin(angle - ARROW_ANGLE));
      ctx.lineTo(el.x2, el.y2);
      ctx.lineTo(el.x2 - head * Math.cos(angle + ARROW_ANGLE), el.y2 - head * Math.sin(angle + ARROW_ANGLE));
    }
    ctx.stroke();
  } else if (el.type === 'rect' || el.type === 'ellipse') {
    const r = rectOf(el);
    ctx.beginPath();
    if (el.type === 'rect') ctx.rect(r.x, r.y, r.w, r.h);
    else ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w / 2, 0.1), Math.max(r.h / 2, 0.1), 0, 0, Math.PI * 2);
    if (el.fill) ctx.fill();
    ctx.stroke();
  } else if (el.type === 'text') {
    ctx.font = fontOf(el);
    ctx.textBaseline = 'middle';
    const thickness = Math.max(1, el.size / (el.bold ? 11 : 15));
    linesOf(el).forEach((line, i) => {
      const y = el.y + (i + 0.5) * el.size * LINE_HEIGHT;
      ctx.fillText(line, el.x, y);
      if (!line || !(el.underline || el.strike)) return;
      const width = ctx.measureText(line).width;
      if (el.underline) ctx.fillRect(el.x, y + el.size * 0.42, width, thickness);
      if (el.strike) ctx.fillRect(el.x, y + el.size * 0.04 - thickness / 2, width, thickness);
    });
  }
  ctx.restore();
}

function isElement(el) {
  if (!el || !TYPES.has(el.type) || typeof el.size !== 'number') return false;
  if (PATHS.has(el.type)) return Array.isArray(el.points) && el.points.length >= 2;
  if (el.type === 'text') return typeof el.text === 'string';
  if (el.type === 'image') return ['x', 'y', 'ratio'].every(key => typeof el[key] === 'number') && Boolean(el.svg || el.src || el.path);
  return ['x1', 'y1', 'x2', 'y2'].every(key => typeof el[key] === 'number');
}

const PATH_IN_SNAPSHOT = /"path":"((?:[^"\\]|\\.)*)"/g;

function imagePaths(elements) {
  return new Set(elements.filter(el => el.type === 'image' && el.path).map(el => el.path));
}

export class BoardView {
  #el;
  #store;
  #events;
  #canvas;
  #ctx;
  #base;
  #grid;
  #ui = {};
  #elements = [];
  #background = 'slate';
  #view = { x: 0, y: 0, scale: 1 };
  #size = { w: 0, h: 0, dpr: 1 };
  #tool = 'pen';
  #style = {
    color: COLORS[0],
    font: 'hand',
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    fill: false,
    sizes: Object.fromEntries(Object.entries(SIZES).map(([kind, { value }]) => [kind, value]))
  };
  #selected = null;
  #draft = null;
  #gesture = null;
  #pointers = new Map();
  #taps = null;
  #hover = null;
  #editor = null;
  #hadEditor = false;
  #sliding = false;
  #space = false;
  #past = [];
  #future = [];
  #orphans = new Set();
  #known = new Set();
  #removing = false;
  #loaded = null;
  #ready = false;
  #offline = false;
  #dirty = false;
  #saveTimer = 0;
  #frame = 0;
  #baseDirty = true;
  #icons;

  constructor(el, store, events) {
    this.#el = el;
    this.#store = store;
    this.#events = events;
    this.#canvas = h('canvas', { class: 'board-canvas' });
    this.#ctx = this.#canvas.getContext('2d');
    this.#base = document.createElement('canvas');
    this.#grid = h('div', { class: 'board-grid' });
    this.#icons = new IconSearch({
      onPick: icon => this.#insertIcon(icon),
      onFiles: files => this.#insertFiles(files),
      onError: message => this.#events.onError(message),
      onClose: () => this.#syncIconButton()
    });
    el.append(this.#grid, this.#canvas, this.#buildTools(), this.#buildActions(), this.#buildOptions(), this.#icons.el);
    imageSource = item => this.#store.imageUrl(item);
    onImageLoad = () => this.#render();

    const canvas = this.#canvas;
    // os toques são ouvidos no quadro todo (e não só no canvas) porque, na ferramenta de texto,
    // o primeiro toque abre a caixa de texto bem embaixo do dedo e os próximos caem nela
    el.addEventListener('pointerdown', event => this.#onTapDown(event), { capture: true });
    el.addEventListener('pointerup', event => this.#onTapUp(event), { capture: true });
    canvas.addEventListener('pointerdown', event => this.#onDown(event));
    canvas.addEventListener('pointermove', event => this.#onMove(event));
    canvas.addEventListener('pointerup', event => this.#onUp(event));
    canvas.addEventListener('pointercancel', event => this.#onUp(event, true));
    canvas.addEventListener('pointerleave', () => {
      if (this.#gesture) return;
      this.#hover = null;
      this.#render({ base: false });
    });
    canvas.addEventListener('dblclick', event => this.#onDoubleClick(event));
    canvas.addEventListener('wheel', event => this.#onWheel(event), { passive: false });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('dragover', event => event.preventDefault());
    canvas.addEventListener('drop', event => {
      event.preventDefault();
      this.#insertFiles(event.dataTransfer?.files ?? [], this.#toWorld(this.#point(event)));
    });
    addEventListener('paste', event => {
      if (!this.active || event.target.closest?.('input, textarea')) return;
      const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
      if (!files.length) return;
      event.preventDefault();
      this.#insertFiles(files);
    });
    new ResizeObserver(() => this.#resize()).observe(el);
    // A barra de cores fica no topo; no celular as barras dos lados descem
    // conforme a altura dela (que muda com a ferramenta).
    new ResizeObserver(() => {
      const options = this.#ui.options;
      el.style.setProperty('--opt-space', `${options.hidden ? 0 : options.offsetHeight + 2}px`);
    }).observe(this.#ui.options);
    addEventListener('keydown', event => this.#onKey(event));
    addEventListener('keyup', event => {
      if (event.key !== ' ' || !this.#space) return;
      this.#space = false;
      this.#updateCursor();
    });
    this.#applyBackground();
    this.setTool('pen');
  }

  get active() {
    return !this.#el.hidden;
  }

  open() {
    this.#el.hidden = false;
    this.#resize();
    // Se da última vez a nuvem falhou, tenta de novo (e leva para lá o que ficou no aparelho).
    if (this.#offline && this.#ready) this.#loaded = this.flush().then(() => this.#load());
    this.#loaded ??= this.#load();
    document.fonts?.load(`500 40px Caveat`).then(() => this.#render());
    document.fonts?.load(`700 40px Caveat`).then(() => this.#render());
  }

  close() {
    if (!this.active) return;
    this.#commitText();
    this.#select(null);
    this.#icons.close();
    this.#el.hidden = true;
    this.flush();
  }

  setTool(id) {
    if (id === 'icon') return this.#toggleIcons();
    this.#commitText();
    this.#tool = id;
    if (id !== 'select') this.#select(null);
    for (const button of this.#ui.tools) if (button.dataset.tool !== 'icon') button.classList.toggle('on', button.dataset.tool === id);
    this.#updateCursor();
    this.#syncOptions();
    this.#render({ base: false });
  }

  async flush() {
    clearTimeout(this.#saveTimer);
    if (!this.#dirty) return;
    this.#dirty = false;
    const board = { version: 1, background: this.#background, elements: this.#elements };
    if (this.#offline) return this.#saveLocally(board);
    this.#collectOrphans();
    if (this.#orphans.size) board.orphans = [...this.#orphans];
    try {
      await this.#store.saveBoard(board);
      this.#removeOrphans();
    } catch (error) {
      if (this.#store.mode === 'local') return this.#events.onError('não foi possível salvar o quadro neste aparelho');
      this.#goOffline(error);
      this.#saveLocally(board);
    }
  }

  // --- carregar e salvar ---

  async #load() {
    let board = null;
    try {
      board = await this.#store.loadBoard();
      this.#offline = false;
      // O que ficou salvo só neste aparelho (quando a nuvem falhou) vai para a nuvem, junto com o que já está lá.
      const local = this.#store.mode === 'cloud' ? readLocalBoard() : null;
      if (local && Array.isArray(local.elements)) {
        const seen = new Set((board?.elements ?? []).map(element => JSON.stringify(element)));
        const extra = local.elements.filter(element => !seen.has(JSON.stringify(element)));
        if (extra.length) {
          board = { ...local, ...board, elements: [...(board?.elements ?? []), ...extra] };
          await this.#store.saveBoard(board);
        }
        clearLocalBoard();
      }
    } catch (error) {
      this.#goOffline(error);
      board = readLocalBoard();
    }
    this.#elements = Array.isArray(board?.elements) ? board.elements.filter(isElement) : [];
    this.#known = imagePaths(this.#elements);
    if (!this.#offline && Array.isArray(board?.orphans)) {
      for (const path of board.orphans) if (typeof path === 'string') this.#orphans.add(path);
      this.#removeOrphans();
    }
    this.#background = board?.background in BACKGROUNDS ? board.background : 'slate';
    this.#style.color = BACKGROUNDS[this.#background].ink;
    this.#applyBackground();
    this.#ready = true;
    this.#fit();
    this.#syncOptions();
  }

  // --- imagens que saíram do quadro ---
  // Uma imagem apagada do quadro ainda pode voltar pelo desfazer, então o arquivo só sai
  // do armazenamento quando nem o quadro nem o histórico usam mais. Até lá fica em
  // "orphans", que vai junto com o quadro salvo: se a página fechar antes, a limpeza
  // termina na próxima vez que o quadro abrir (aí o histórico já não existe).

  #collectOrphans() {
    const live = imagePaths(this.#elements);
    for (const path of this.#known) if (!live.has(path)) this.#orphans.add(path);
    for (const path of live) this.#orphans.delete(path);
    this.#known = live;
  }

  async #removeOrphans() {
    if (this.#offline || this.#store.mode === 'local' || this.#removing) return;
    const live = imagePaths(this.#elements);
    const held = new Set([...this.#past, ...this.#future].flatMap(snapshot => [...snapshot.matchAll(PATH_IN_SNAPSHOT)].map(match => JSON.parse(`"${match[1]}"`))));
    const gone = [...this.#orphans].filter(path => !live.has(path) && !held.has(path));
    if (!gone.length) return;
    this.#removing = true;
    try {
      await this.#store.removeImages(gone.map(path => ({ path })));
      gone.forEach(path => this.#orphans.delete(path));
      this.#dirty = true;
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(() => this.flush(), SAVE_DELAY);
    } catch {
      // fica para a próxima vez
    } finally {
      this.#removing = false;
    }
  }

  #goOffline(error) {
    if (this.#offline) return;
    this.#offline = true;
    console.warn('Quadro: nuvem indisponível', error);
    this.#events.onError('sem conexão com o quadro na nuvem: salvando só neste aparelho por enquanto');
  }

  #saveLocally(board) {
    try {
      writeLocalBoard(board);
    } catch {
      this.#events.onError('o quadro ficou grande demais para salvar neste aparelho');
    }
  }

  #changed() {
    this.#dirty = true;
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.flush(), SAVE_DELAY);
    this.#syncActions();
    this.#render();
  }

  // --- histórico ---

  #checkpoint(snapshot = JSON.stringify(this.#elements)) {
    this.#past.push(snapshot);
    if (this.#past.length > HISTORY_LIMIT) this.#past.shift();
    this.#future = [];
    this.#syncActions();
  }

  #undo() {
    this.#commitText();
    if (!this.#past.length) return;
    this.#future.push(JSON.stringify(this.#elements));
    this.#elements = JSON.parse(this.#past.pop());
    this.#select(null);
    this.#changed();
  }

  #redo() {
    this.#commitText();
    if (!this.#future.length) return;
    this.#past.push(JSON.stringify(this.#elements));
    this.#elements = JSON.parse(this.#future.pop());
    this.#select(null);
    this.#changed();
  }

  // --- ponteiro ---

  #point(event) {
    const rect = this.#canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  #toWorld({ x, y }) {
    const view = this.#view;
    return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
  }

  // --- três toques: tira o zoom ---

  #onTapDown(event) {
    if (event.pointerType !== 'touch' || !this.#ready) return;
    if (event.target !== this.#canvas && !event.target.classList?.contains('board-editor')) {
      this.#taps = null; // toque nos botões e barras não conta
      return;
    }
    // posição na tela, que não muda quando o teclado abre e o navegador rola a página
    const p = { x: event.screenX, y: event.screenY };
    const now = event.timeStamp;
    const last = this.#taps;
    if (this.#pointers.size || !last?.clean || now - last.time > TRIPLE_TAP_GAP || Math.hypot(p.x - last.x, p.y - last.y) > TRIPLE_TAP_SLOP) {
      // primeiro toque: guarda o quadro como estava, para desfazer o que os dois primeiros toques fizerem
      this.#taps = { count: 1, x: p.x, y: p.y, time: now, down: now, clean: true, elements: JSON.stringify(this.#elements), past: this.#past.length, future: this.#future };
      return;
    }
    Object.assign(last, { count: last.count + 1, x: p.x, y: p.y, time: now, down: now, clean: true });
    if (last.count < 3) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    this.#taps = null;
    this.#resetZoom(last);
  }

  #onTapUp(event) {
    const taps = this.#taps;
    if (event.pointerType !== 'touch' || !taps) return;
    const p = { x: event.screenX, y: event.screenY };
    if (event.timeStamp - taps.down > TAP_MAX_TIME || Math.hypot(p.x - taps.x, p.y - taps.y) > TAP_MAX_MOVE) taps.clean = false;
    taps.time = event.timeStamp;
  }

  #resetZoom(taps) {
    this.#discardDraft();
    if (this.#editor) {
      this.#editor.textarea.blur();
      this.#commitText();
    }
    // os dois primeiros toques podem ter desenhado um ponto ou aberto um texto: volta como estava
    if (JSON.stringify(this.#elements) !== taps.elements) {
      this.#elements = JSON.parse(taps.elements);
      this.#past.length = Math.min(this.#past.length, taps.past);
      this.#future = taps.future;
      this.#changed();
    }
    this.#select(null);
    resetPageZoom();
    this.#fit();
  }

  #onDown(event) {
    if (!this.#ready) return;
    this.#canvas.setPointerCapture(event.pointerId);
    const p = this.#point(event);
    this.#pointers.set(event.pointerId, p);
    if (this.#pointers.size === 2) return this.#startPinch();
    if (this.#pointers.size > 2) return;
    this.#hadEditor = Boolean(this.#editor);
    this.#commitText();
    const world = this.#toWorld(p);
    this.#hover = world;
    if (event.button === 1 || this.#space || this.#tool === 'hand') return this.#startPan(p);
    if (event.button !== 0) return;

    const tool = this.#tool;
    if (tool === 'select') {
      const hit = this.#hitTest(world);
      this.#select(hit);
      if (hit) this.#gesture = { type: 'move', last: world, moved: false };
      else this.#startPan(p);
      return;
    }
    if (tool === 'text') {
      this.#gesture = { type: 'text' };
      return;
    }
    this.#select(null);
    const base = { type: tool, size: this.#style.sizes[sizeKind(tool)] };
    if (tool !== 'eraser') base.color = this.#style.color;
    const x = round(world.x);
    const y = round(world.y);
    this.#draft = PATHS.has(tool)
      ? { ...base, points: [x, y] }
      : { ...base, x1: x, y1: y, x2: x, y2: y, ...(FILLABLE.has(tool) ? { fill: this.#style.fill } : {}) };
    this.#gesture = { type: 'draw' };
    this.#render({ base: false });
  }

  #onMove(event) {
    const p = this.#point(event);
    if (this.#pointers.has(event.pointerId)) this.#pointers.set(event.pointerId, p);
    const gesture = this.#gesture;
    this.#hover = this.#toWorld(p);
    if (!gesture) {
      if (PATHS.has(this.#tool)) this.#render({ base: false });
      return;
    }
    const view = this.#view;
    switch (gesture.type) {
      case 'pinch':
        return this.#pinch();
      case 'pan':
        view.x = gesture.view.x + p.x - gesture.start.x;
        view.y = gesture.view.y + p.y - gesture.start.y;
        return this.#render();
      case 'move': {
        const world = this.#hover;
        if (!gesture.moved) {
          this.#checkpoint();
          gesture.moved = true;
        }
        translate(this.#selected, world.x - gesture.last.x, world.y - gesture.last.y);
        gesture.last = world;
        return this.#render();
      }
      case 'draw': {
        const draft = this.#draft;
        if (!draft) return;
        if (PATHS.has(draft.type)) {
          for (const sample of event.getCoalescedEvents?.() ?? [event]) this.#addPoint(draft, this.#toWorld(this.#point(sample)));
        } else {
          this.#stretch(draft, this.#hover, event.shiftKey);
        }
        return this.#render({ base: false });
      }
    }
  }

  #onUp(event, cancelled = false) {
    this.#pointers.delete(event.pointerId);
    const gesture = this.#gesture;
    if (!gesture) return;
    if (gesture.type === 'pinch') {
      if (!this.#pointers.size) this.#gesture = null;
      return;
    }
    this.#gesture = null;
    if (gesture.type === 'draw') return cancelled ? this.#discardDraft() : this.#commitDraft();
    if (gesture.type === 'move' && gesture.moved) return this.#changed();
    if (gesture.type === 'text' && !cancelled) {
      const world = this.#toWorld(this.#point(event));
      const hit = this.#hitTest(world, el => el.type === 'text');
      if (hit) this.#editText(hit);
      else if (!this.#hadEditor) this.#newText(world);
    }
  }

  #onDoubleClick(event) {
    if (this.#tool !== 'select') return;
    const hit = this.#hitTest(this.#toWorld(this.#point(event)), el => el.type === 'text');
    if (hit) this.#editText(hit);
  }

  #onWheel(event) {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      this.#zoomBy(Math.exp(-event.deltaY * WHEEL_ZOOM), this.#point(event));
      return;
    }
    this.#view.x -= event.deltaX;
    this.#view.y -= event.deltaY;
    this.#render();
  }

  #startPan(p) {
    this.#gesture = { type: 'pan', start: p, view: { ...this.#view } };
  }

  #startPinch() {
    this.#discardDraft();
    const [a, b] = [...this.#pointers.values()];
    this.#gesture = {
      type: 'pinch',
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      view: { ...this.#view }
    };
  }

  #pinch() {
    const [a, b] = [...this.#pointers.values()];
    if (!b) return;
    const gesture = this.#gesture;
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const scale = clamp(gesture.view.scale * Math.hypot(a.x - b.x, a.y - b.y) / gesture.distance, MIN_SCALE, MAX_SCALE);
    const worldX = (gesture.center.x - gesture.view.x) / gesture.view.scale;
    const worldY = (gesture.center.y - gesture.view.y) / gesture.view.scale;
    this.#view = { x: center.x - worldX * scale, y: center.y - worldY * scale, scale };
    this.#render();
  }

  #addPoint(draft, world) {
    const pts = draft.points;
    const gap = MIN_POINT_GAP / this.#view.scale;
    if (Math.hypot(world.x - pts[pts.length - 2], world.y - pts[pts.length - 1]) < gap) return;
    pts.push(round(world.x), round(world.y));
  }

  // Com shift: linhas em ângulos de 45° e formas com lados iguais.
  #stretch(draft, world, constrain) {
    let { x, y } = world;
    if (constrain) {
      const dx = x - draft.x1;
      const dy = y - draft.y1;
      if (draft.type === 'line' || draft.type === 'arrow') {
        const step = Math.PI / 4;
        const angle = Math.round(Math.atan2(dy, dx) / step) * step;
        const length = Math.hypot(dx, dy);
        x = draft.x1 + Math.cos(angle) * length;
        y = draft.y1 + Math.sin(angle) * length;
      } else {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        x = draft.x1 + Math.sign(dx || 1) * side;
        y = draft.y1 + Math.sign(dy || 1) * side;
      }
    }
    draft.x2 = round(x);
    draft.y2 = round(y);
  }

  #commitDraft() {
    const draft = this.#draft;
    this.#draft = null;
    if (!draft) return;
    if (SHAPES.has(draft.type) && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) * this.#view.scale < MIN_SHAPE) {
      return this.#render({ base: false });
    }
    this.#checkpoint();
    this.#elements.push(draft);
    this.#changed();
  }

  #discardDraft() {
    this.#draft = null;
    if (this.#gesture?.type === 'draw') this.#gesture = null;
    this.#render({ base: false });
  }

  #hitTest(world, filter = () => true) {
    const slop = HIT_SLOP / this.#view.scale;
    for (let i = this.#elements.length - 1; i >= 0; i--) {
      const el = this.#elements[i];
      if (el.type !== 'eraser' && filter(el) && hits(el, world, slop)) return el;
    }
    return null;
  }

  #select(el) {
    if (this.#selected === el) return;
    this.#selected = el;
    this.#syncOptions();
    this.#render({ base: false });
  }

  #deleteSelected() {
    if (!this.#selected) return;
    this.#checkpoint();
    this.#elements = this.#elements.filter(el => el !== this.#selected);
    this.#select(null);
    this.#changed();
  }

  // --- texto ---

  #newText(world) {
    const el = {
      type: 'text',
      text: '',
      color: this.#style.color,
      size: this.#style.sizes.text,
      font: this.#style.font,
      ...Object.fromEntries(TEXT_FLAGS.map(flag => [flag, this.#style[flag]])),
      x: round(world.x),
      y: round(world.y - (this.#style.sizes.text * LINE_HEIGHT) / 2)
    };
    this.#editText(el, true);
  }

  #editText(el, isNew = false) {
    this.#commitText();
    this.#select(null);
    const textarea = h('textarea', {
      class: 'board-editor',
      value: el.text,
      placeholder: 'escreva…',
      spellcheck: false,
      wrap: 'off',
      rows: 1,
      'aria-label': 'Texto do quadro'
    });
    textarea.addEventListener('input', () => {
      el.text = textarea.value;
      this.#layoutEditor();
    });
    textarea.addEventListener('blur', () => this.#commitText());
    textarea.addEventListener('keydown', event => {
      event.stopPropagation();
      const shortcut = { b: 'bold', i: 'italic', u: 'underline', x: event.shiftKey ? 'strike' : null }[event.key.toLowerCase()];
      if ((event.metaKey || event.ctrlKey) && shortcut) {
        event.preventDefault();
        return this.#toggleText(shortcut);
      }
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) textarea.blur();
    });
    this.#editor = { textarea, el, isNew, before: JSON.stringify(this.#elements) };
    this.#el.append(textarea);
    this.#layoutEditor();
    this.#syncOptions();
    this.#render();
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }

  #layoutEditor() {
    if (!this.#editor) return;
    const { textarea, el } = this.#editor;
    const { x, y, scale } = this.#view;
    // No celular o navegador dá zoom na página ao focar um campo com letra menor que 16px
    // (e no quadro não dá para tirar, porque o gesto de pinça é do próprio quadro).
    // Então o campo é sempre escrito com 16px ou mais e encolhido com transform até o tamanho real.
    const px = el.size * scale;
    const shrink = px < MIN_INPUT_FONT ? px / MIN_INPUT_FONT : 1;
    Object.assign(textarea.style, {
      left: `${el.x * scale + x}px`,
      top: `${el.y * scale + y}px`,
      font: fontOf(el, scale / shrink),
      transform: shrink === 1 ? '' : `scale(${shrink})`,
      transformOrigin: '0 0',
      outlineWidth: `${1 / shrink}px`,
      outlineOffset: `${6 / shrink}px`,
      lineHeight: String(LINE_HEIGHT),
      textDecoration: [el.underline && 'underline', el.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
      color: el.color,
      width: '0px',
      height: '0px'
    });
    textarea.style.width = `${textarea.scrollWidth + 2}px`;
    textarea.style.height = `${textarea.scrollHeight}px`;
  }

  #commitText() {
    const editor = this.#editor;
    if (!editor) return;
    this.#editor = null;
    editor.textarea.remove();
    const { el, isNew, before } = editor;
    const empty = !el.text.trim();
    if (empty && !isNew) this.#elements = this.#elements.filter(item => item !== el);
    if (!empty && isNew) this.#elements.push(el);
    if (JSON.stringify(this.#elements) !== before) {
      this.#checkpoint(before);
      this.#changed();
    }
    this.#selected = empty ? null : el;
    this.#syncOptions();
    this.#render();
  }

  // --- estilo ---

  // Muda o padrão das próximas marcas e, se houver, o texto em edição ou o
  // elemento selecionado.
  #restyle(change, { continuous = false } = {}) {
    change(this.#style);
    const target = this.#editor?.el ?? this.#selected;
    if (target) {
      if (this.#editor) {
        change(target);
        this.#layoutEditor();
      } else {
        if (!continuous || !this.#sliding) this.#checkpoint();
        if (continuous) this.#sliding = true;
        change(target);
        this.#changed();
      }
    }
    this.#syncOptions();
    this.#render({ base: Boolean(target) });
  }

  #setColor(color) {
    this.#restyle(item => {
      if (item.type === 'eraser' || (item.type === 'image' && !item.color)) return;
      item.color = color;
    });
  }

  #toggleText(flag) {
    const target = this.#editor?.el ?? this.#selected;
    const on = !(target?.type === 'text' ? target[flag] : this.#style[flag]);
    this.#restyle(item => {
      if (item.sizes || item.type === 'text') item[flag] = on;
    });
  }

  // --- ícones e imagens ---

  #toggleIcons() {
    this.#commitText();
    this.#icons.toggle();
    this.#syncIconButton();
  }

  #syncIconButton() {
    this.#ui.tools?.find(button => button.dataset.tool === 'icon')?.classList.toggle('on', this.#icons.open);
  }

  #center() {
    return this.#toWorld({ x: this.#size.w / 2, y: this.#size.h / 2 });
  }

  #place(el, at = this.#center()) {
    el.size = round(this.#style.sizes.image / this.#view.scale);
    el.x = round(at.x - el.size / 2);
    el.y = round(at.y - (el.size * el.ratio) / 2);
    // Vários seguidos no mesmo lugar ficam em cascata, sem um cobrir o outro.
    const step = round(24 / this.#view.scale);
    while (this.#elements.some(item => item.type === 'image' && item.x === el.x && item.y === el.y)) {
      el.x = round(el.x + step);
      el.y = round(el.y + step);
    }
    this.#checkpoint();
    this.#elements.push(el);
    if (this.#tool !== 'select') this.setTool('select');
    this.#selected = el;
    this.#syncOptions();
    this.#changed();
  }

  #insertIcon({ svg, ratio, name, mono }) {
    if (!this.#ready) return;
    const el = { type: 'image', name, svg, ratio };
    if (mono) el.color = this.#style.color;
    this.#place(el);
  }

  async #insertFiles(fileList, at) {
    if (!this.#ready) return;
    const files = [...fileList].filter(file => file.type.startsWith('image/'));
    for (const file of files) {
      try {
        if (file.type === 'image/svg+xml') {
          const icon = prepareSvg(await file.text());
          if (!icon) throw new Error('svg inválido');
          this.#place({ type: 'image', name: file.name, svg: icon.svg, ratio: icon.ratio }, at);
          continue;
        }
        const blob = await compressImage(file);
        const bitmap = await createImageBitmap(blob);
        const ratio = round((bitmap.height / bitmap.width) * 1000) / 1000;
        bitmap.close();
        const block = await this.#store.uploadImage(blob);
        const el = { type: 'image', name: file.name, ratio };
        if (block.path) {
          el.path = block.path;
          this.#known.add(block.path);
        } else el.src = block.src;
        this.#place(el, at);
      } catch {
        this.#events.onError('não foi possível colocar a imagem no quadro');
      }
    }
  }

  // Baixa o elemento selecionado (ícone ou imagem) sozinho, como png com fundo transparente.
  #downloadPng() {
    const el = this.#selected;
    if (el?.type !== 'image') return;
    const entry = imageOf(el);
    if (!entry?.ready) return this.#events.onNotice?.('a imagem ainda está carregando');
    const side = el.svg ? 1024 : Math.max(entry.img.naturalWidth, 1);
    const canvas = Object.assign(document.createElement('canvas'), { width: side, height: Math.max(1, Math.round(side * el.ratio)) });
    canvas.getContext('2d').drawImage(entry.img, 0, 0, canvas.width, canvas.height);
    const name = (el.name ?? 'imagem').replace(/\.[a-z0-9]+$/i, '').replace(/[^\w-]+/g, '-');
    canvas.toBlob(blob => {
      if (!blob) return this.#events.onError('não foi possível gerar o png');
      const url = URL.createObjectURL(blob);
      h('a', { href: url, download: `${name}.png` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  #setSize(value) {
    const target = this.#editor?.el ?? this.#selected;
    const kind = sizeKind(target?.type ?? this.#tool);
    if (!kind) return;
    this.#restyle(item => {
      if (item.sizes) item.sizes[kind] = value;
      else item.size = value;
    }, { continuous: true });
  }

  #nextBackground() {
    const previous = BACKGROUNDS[this.#background];
    this.#background = BACKGROUND_ORDER[(BACKGROUND_ORDER.indexOf(this.#background) + 1) % BACKGROUND_ORDER.length];
    const next = BACKGROUNDS[this.#background];
    if (this.#style.color === previous.ink) this.#style.color = next.ink;
    this.#applyBackground();
    this.#syncOptions();
    this.#events.onNotice?.(next.label);
    this.#changed();
  }

  #applyBackground() {
    for (const id of BACKGROUND_ORDER) this.#el.classList.toggle(`bg-${id}`, id === this.#background);
  }

  // --- vista ---

  #zoomBy(factor, center = { x: this.#size.w / 2, y: this.#size.h / 2 }) {
    const view = this.#view;
    const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
    const worldX = (center.x - view.x) / view.scale;
    const worldY = (center.y - view.y) / view.scale;
    this.#view = { x: center.x - worldX * scale, y: center.y - worldY * scale, scale };
    this.#render();
  }

  #fit() {
    const { w, h: height } = this.#size;
    const box = unionBounds(this.#elements);
    if (!box) {
      this.#view = { x: w / 2, y: height / 2, scale: 1 };
    } else {
      const scale = clamp(Math.min((w - FIT_PADDING * 2) / box.w, (height - FIT_PADDING * 2) / box.h, FIT_MAX_SCALE), MIN_SCALE, MAX_SCALE);
      this.#view = { x: w / 2 - (box.x + box.w / 2) * scale, y: height / 2 - (box.y + box.h / 2) * scale, scale };
    }
    this.#render();
  }

  #resize() {
    const rect = this.#el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = devicePixelRatio || 1;
    const first = !this.#size.w;
    this.#size = { w: rect.width, h: rect.height, dpr };
    for (const canvas of [this.#canvas, this.#base]) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }
    if (first) this.#view = { x: rect.width / 2, y: rect.height / 2, scale: 1 };
    this.#render();
  }

  // --- desenho ---

  #render({ base = true } = {}) {
    if (base) this.#baseDirty = true;
    if (this.#frame || !this.active) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#draw();
    });
  }

  #applyView(ctx) {
    const { dpr } = this.#size;
    const { x, y, scale } = this.#view;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y);
  }

  #draw() {
    const { x, y, scale } = this.#view;
    if (this.#baseDirty) {
      this.#baseDirty = false;
      const base = this.#base.getContext('2d');
      base.setTransform(1, 0, 0, 1, 0, 0);
      base.clearRect(0, 0, this.#base.width, this.#base.height);
      this.#applyView(base);
      const editing = this.#editor?.el;
      for (const el of this.#elements) if (el !== editing) drawElement(base, el);
      const step = GRID * scale;
      this.#grid.style.opacity = step < MIN_GRID ? '0' : '1';
      this.#grid.style.backgroundSize = `${step}px ${step}px`;
      this.#grid.style.backgroundPosition = `${x - step / 2}px ${y - step / 2}px`;
      this.#layoutEditor();
    }

    const ctx = this.#ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    ctx.drawImage(this.#base, 0, 0);
    this.#applyView(ctx);
    if (this.#draft) drawElement(ctx, this.#draft);

    const ink = BACKGROUNDS[this.#background].ink;
    if (this.#selected) {
      const box = bounds(this.#selected);
      const pad = 6 / scale;
      ctx.save();
      ctx.strokeStyle = ink;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1 / scale;
      ctx.setLineDash([5 / scale, 4 / scale]);
      ctx.strokeRect(box.x - pad, box.y - pad, box.w + pad * 2, box.h + pad * 2);
      ctx.restore();
    }
    if (this.#hover && PATHS.has(this.#tool) && !this.#space && this.#gesture?.type !== 'pinch') {
      ctx.save();
      ctx.strokeStyle = ink;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1 / scale;
      ctx.beginPath();
      ctx.arc(this.#hover.x, this.#hover.y, this.#style.sizes[this.#tool] / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  #updateCursor() {
    const cursors = { select: 'default', hand: 'grab', text: 'text', eraser: 'none', pen: 'none', marker: 'none' };
    this.#canvas.style.cursor = this.#space ? 'grab' : cursors[this.#tool] ?? 'crosshair';
  }

  // --- exportar e limpar ---

  #export() {
    this.#commitText();
    const box = unionBounds(this.#elements);
    if (!box) return this.#events.onNotice?.('o quadro está vazio');
    const x = box.x - EXPORT_PADDING;
    const y = box.y - EXPORT_PADDING;
    const w = box.w + EXPORT_PADDING * 2;
    const height = box.h + EXPORT_PADDING * 2;
    const scale = Math.min(EXPORT_SCALE, EXPORT_MAX_SIDE / Math.max(w, height));
    const make = () => Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(height * scale) });
    const layer = make();
    const layerCtx = layer.getContext('2d');
    layerCtx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    for (const el of this.#elements) drawElement(layerCtx, el);
    const out = make();
    const outCtx = out.getContext('2d');
    outCtx.fillStyle = BACKGROUNDS[this.#background].fill;
    outCtx.fillRect(0, 0, out.width, out.height);
    outCtx.drawImage(layer, 0, 0);
    out.toBlob(blob => {
      if (!blob) return this.#events.onError('não foi possível exportar o quadro');
      const url = URL.createObjectURL(blob);
      h('a', { href: url, download: `quadro-${new Date().toISOString().slice(0, 10)}.png` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  #clear() {
    this.#commitText();
    if (!this.#elements.length) return;
    if (!confirm('apagar tudo do quadro? dá para desfazer logo depois.')) return;
    this.#checkpoint();
    this.#elements = [];
    this.#select(null);
    this.#changed();
    this.#events.onNotice?.('quadro limpo. use desfazer para voltar');
  }

  // --- teclado ---

  #onKey(event) {
    if (!this.active || event.target.closest?.('input, textarea, select')) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod && key === 'z') {
      event.preventDefault();
      return event.shiftKey ? this.#redo() : this.#undo();
    }
    if (mod && key === 'y') {
      event.preventDefault();
      return this.#redo();
    }
    if (mod || event.altKey) return;
    if (event.key === ' ') {
      event.preventDefault();
      if (!this.#space) {
        this.#space = true;
        this.#updateCursor();
      }
      return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.#selected) {
      event.preventDefault();
      return this.#deleteSelected();
    }
    if (event.key === 'Escape') return this.#icons.open ? this.#icons.close() : this.#select(null);
    const tool = TOOLS.find(item => item.key === key);
    if (!tool) return;
    event.preventDefault();
    this.setTool(tool.id);
  }

  // --- barras ---

  #panel(className, ...children) {
    // Clicar nos botões não tira o foco do texto em edição.
    return h('div', {
      class: `board-panel ${className}`,
      onmousedown: event => {
        if (!event.target.closest('input')) event.preventDefault();
      }
    }, ...children);
  }

  #button(label, icon, onclick, extra = {}) {
    return h('button', { class: 'tool', type: 'button', title: label, 'aria-label': label, innerHTML: svg(icon), onclick, ...extra });
  }

  #buildTools() {
    this.#ui.tools = TOOLS.map(tool => this.#button(`${tool.label} (${tool.key.toUpperCase()})`, tool.icon, () => this.setTool(tool.id), { 'data-tool': tool.id }));
    return this.#panel('board-tools', ...this.#ui.tools);
  }

  #buildActions() {
    const ui = this.#ui;
    ui.undo = this.#button('desfazer (ctrl+Z)', ICONS.undo, () => this.#undo());
    ui.redo = this.#button('refazer (ctrl+shift+Z)', ICONS.redo, () => this.#redo());
    this.#syncActions();
    return this.#panel('board-actions',
      ui.undo,
      ui.redo,
      h('i', { class: 'panel-sep' }),
      this.#button('aproximar', ICONS.zoomIn, () => this.#zoomBy(ZOOM_STEP)),
      this.#button('afastar', ICONS.zoomOut, () => this.#zoomBy(1 / ZOOM_STEP)),
      this.#button('enquadrar tudo', ICONS.fit, () => this.#fit()),
      h('i', { class: 'panel-sep' }),
      this.#button('trocar o fundo', ICONS.background, () => this.#nextBackground()),
      this.#button('baixar como imagem', ICONS.export, () => this.#export()),
      this.#button('limpar o quadro', ICONS.clear, () => this.#clear(), { class: 'tool danger' })
    );
  }

  #buildOptions() {
    const ui = this.#ui;
    ui.swatches = COLORS.map(color => h('button', {
      class: 'swatch',
      type: 'button',
      title: color,
      'aria-label': `Cor ${color}`,
      style: `--c:${color}`,
      onclick: () => this.#setColor(color)
    }));
    ui.picker = h('input', { type: 'color', 'aria-label': 'Outra cor', oninput: event => this.#setColor(event.target.value) });
    ui.custom = h('label', { class: 'swatch custom', title: 'outra cor' }, ui.picker);
    ui.colors = h('div', { class: 'opt-group' }, ...ui.swatches, ui.custom);

    ui.range = h('input', {
      type: 'range',
      class: 'size-range',
      'aria-label': 'Tamanho',
      oninput: event => this.#setSize(Number(event.target.value)),
      onchange: () => {
        this.#sliding = false;
      }
    });
    ui.sizeValue = h('span', { class: 'size-value' });
    ui.size = h('div', { class: 'opt-group' }, h('span', { class: 'opt-label', textContent: 'tamanho' }), ui.range, ui.sizeValue);

    ui.fonts = Object.entries(FONTS).map(([id, font]) => h('button', {
      class: 'chip',
      type: 'button',
      textContent: font.label,
      style: `font-family:${font.css.replaceAll('"', "'")}`,
      'data-font': id,
      onclick: () => this.#restyle(item => {
        if (item.sizes || item.type === 'text') item.font = id;
      })
    }));
    const flags = {
      bold: { text: 'N', label: 'negrito (ctrl+B)' },
      italic: { text: 'I', label: 'itálico (ctrl+I)' },
      underline: { text: 'S', label: 'sublinhado (ctrl+U)' },
      strike: { text: 'ab', label: 'riscado (ctrl+shift+X)' }
    };
    ui.flags = TEXT_FLAGS.map(flag => h('button', {
      class: `chip flag ${flag}`,
      type: 'button',
      textContent: flags[flag].text,
      title: flags[flag].label,
      'aria-label': flags[flag].label,
      'data-flag': flag,
      onclick: () => this.#toggleText(flag)
    }));
    ui.text = h('div', { class: 'opt-group' }, ...ui.fonts, h('i', { class: 'opt-sep' }), ...ui.flags);

    ui.fill = h('button', {
      class: 'chip fill',
      type: 'button',
      innerHTML: `${svg(ICONS.fill)}<span>preencher</span>`,
      onclick: () => {
        const target = this.#selected;
        const fill = !(target && FILLABLE.has(target.type) ? target.fill : this.#style.fill);
        this.#restyle(item => {
          if (item.sizes || FILLABLE.has(item.type)) item.fill = fill;
        });
      }
    });
    ui.fillGroup = h('div', { class: 'opt-group' }, ui.fill);

    ui.png = h('button', {
      class: 'chip fill',
      type: 'button',
      innerHTML: `${svg(ICONS.png)}<span>baixar png</span>`,
      onclick: () => this.#downloadPng()
    });
    ui.imageGroup = h('div', { class: 'opt-group' }, ui.png);

    ui.options = this.#panel('board-options', ui.colors, ui.size, ui.text, ui.fillGroup, ui.imageGroup);
    return ui.options;
  }

  #syncActions() {
    if (!this.#ui.undo) return;
    this.#ui.undo.disabled = !this.#past.length;
    this.#ui.redo.disabled = !this.#future.length;
  }

  #syncOptions() {
    const ui = this.#ui;
    if (!ui.options) return;
    const target = this.#editor?.el ?? this.#selected;
    const type = target?.type ?? this.#tool;
    const kind = sizeKind(type);
    const color = target?.color ?? this.#style.color;

    ui.colors.hidden = target ? type === 'eraser' || (type === 'image' && !target.color) : ['select', 'hand', 'eraser'].includes(type);
    for (const swatch of ui.swatches) swatch.classList.toggle('on', swatch.title.toLowerCase() === color.toLowerCase());
    ui.custom.classList.toggle('on', !COLORS.some(item => item.toLowerCase() === color.toLowerCase()));
    ui.custom.style.setProperty('--c', color);
    ui.picker.value = color;

    ui.size.hidden = !kind;
    if (kind) {
      const value = target?.size ?? this.#style.sizes[kind];
      Object.assign(ui.range, { min: SIZES[kind].min, max: SIZES[kind].max, step: 1 });
      ui.range.value = value;
      ui.sizeValue.textContent = Math.round(value);
    }

    ui.text.hidden = type !== 'text';
    const font = target?.type === 'text' ? target.font : this.#style.font;
    for (const button of ui.fonts) button.classList.toggle('on', button.dataset.font === font);
    for (const button of ui.flags) {
      const flag = button.dataset.flag;
      button.classList.toggle('on', Boolean(target?.type === 'text' ? target[flag] : this.#style[flag]));
    }

    ui.fillGroup.hidden = !FILLABLE.has(type);
    ui.fill.classList.toggle('on', Boolean(target && FILLABLE.has(type) ? target.fill : this.#style.fill));

    ui.imageGroup.hidden = type !== 'image';

    ui.options.hidden = [ui.colors, ui.size, ui.text, ui.fillGroup, ui.imageGroup].every(group => group.hidden);
  }
}
