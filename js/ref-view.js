import { h } from './dom.js';
import { compressImage } from './image.js';
import { readLocalRefs, writeLocalRefs } from './stores/local-store.js';

// REF: um mural preto de imagens de referência, espalhadas de propósito fora do alinhamento.
// Cada imagem guarda posição, largura, proporção, giro e camada.

const SAVE_DELAY = 800;
const MISSING_TABLE = new Set(['PGRST205', '42P01']);
const MIN_SCALE = 0.1;
const MAX_SCALE = 4;
const MIN_WIDTH = 60;
const MAX_WIDTH = 2400;
const WIDTHS = [170, 340];
const MAX_TILT = 8;
const CANDIDATES = 40;
const TRASH_DELAY = 20_000;
const FIT_MARGIN = 80;

const svg = paths => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  upload: svg('<path d="M12 15V3M7 8l5-5 5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>'),
  scatter: svg('<rect x="3" y="4" width="7" height="6" rx="1" transform="rotate(-8 6.5 7)"/><rect x="14" y="3" width="7" height="8" rx="1" transform="rotate(7 17.5 7)"/><rect x="7" y="14" width="9" height="7" rx="1" transform="rotate(-4 11.5 17.5)"/>'),
  fit: svg('<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>'),
  front: svg('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>'),
  remove: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>')
};

const round = value => Math.round(value * 10) / 10;
const random = (min, max) => min + Math.random() * (max - min);
const tilt = () => round(random(-MAX_TILT, MAX_TILT));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Um número estável por imagem, para a fita adesiva não mudar a cada visita.
function seed(id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash);
}

const isItem = item => item && typeof item.id === 'string' && ['x', 'y', 'w', 'ratio', 'rot'].every(key => Number.isFinite(item[key])) && Boolean(item.path || item.src);

export class RefView {
  #el;
  #store;
  #events;
  #world;
  #empty;
  #input;
  #actions;
  #lightbox;
  #items = [];
  #nodes = new Map();
  #urls = new Map();
  #view = { x: 0, y: 0, scale: 1 };
  #selected = null;
  #gesture = null;
  #pointers = new Map();
  #trash = [];
  #loaded = null;
  #ready = false;
  #offline = false;
  #dirty = false;
  #saveTimer = 0;
  #uploading = 0;

  constructor(el, store, events) {
    this.#el = el;
    this.#store = store;
    this.#events = events;
    this.#world = h('div', { class: 'ref-world' });
    this.#empty = h('p', { class: 'ref-empty', hidden: true }, 'solte imagens aqui, cole um print ou toque em enviar');
    this.#input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => {
      this.#insertFiles(this.#input.files);
      this.#input.value = '';
    } });
    this.#lightbox = h('div', { class: 'ref-lightbox', hidden: true, onclick: () => this.#closeLightbox() }, h('img', { alt: '' }));
    el.append(this.#world, this.#empty, this.#buildActions(), this.#input, this.#lightbox);

    el.addEventListener('pointerdown', event => this.#onDown(event));
    el.addEventListener('pointermove', event => this.#onMove(event));
    el.addEventListener('pointerup', event => this.#onUp(event));
    el.addEventListener('pointercancel', event => this.#onUp(event));
    el.addEventListener('dblclick', event => this.#onDoubleClick(event));
    el.addEventListener('wheel', event => this.#onWheel(event), { passive: false });
    el.addEventListener('dragover', event => event.preventDefault());
    el.addEventListener('drop', event => {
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
    addEventListener('keydown', event => this.#onKey(event));
  }

  get active() {
    return !this.#el.hidden;
  }

  open() {
    this.#el.hidden = false;
    this.#loaded ??= this.#load();
  }

  close() {
    if (!this.active) return;
    this.#select(null);
    this.#closeLightbox();
    this.#el.hidden = true;
    this.#emptyTrash();
    this.flush();
  }

  async flush() {
    clearTimeout(this.#saveTimer);
    if (!this.#dirty) return;
    this.#dirty = false;
    const refs = { version: 1, items: this.#items };
    if (this.#offline) return this.#saveLocally(refs);
    try {
      await this.#store.saveRefs(refs);
    } catch (error) {
      if (this.#store.mode === 'local') return this.#events.onError('não foi possível salvar as referências neste aparelho');
      this.#goOffline(error);
      this.#saveLocally(refs);
    }
  }

  // --- carregar e salvar ---

  async #load() {
    let refs = null;
    try {
      refs = await this.#store.loadRefs();
    } catch (error) {
      this.#goOffline(error);
      refs = readLocalRefs();
    }
    this.#items = Array.isArray(refs?.items) ? refs.items.filter(isItem) : [];
    this.#ready = true;
    this.#renderAll();
    this.#fit();
  }

  #goOffline(error) {
    if (this.#offline) return;
    this.#offline = true;
    this.#events.onError(MISSING_TABLE.has(error?.code)
      ? 'as referências estão salvando só neste aparelho: rode supabase/006-ref.sql no Supabase'
      : 'sem conexão com a nuvem: as referências estão salvando só neste aparelho por enquanto');
  }

  #saveLocally(refs) {
    try {
      writeLocalRefs(refs);
    } catch {
      this.#events.onError('as referências ficaram grandes demais para salvar neste aparelho');
    }
  }

  #changed() {
    this.#dirty = true;
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  // --- desenho ---

  #buildActions() {
    const button = (id, label, onclick) => {
      const el = h('button', { class: 'tool', type: 'button', title: label, 'aria-label': label, onclick });
      el.innerHTML = ICONS[id];
      el.dataset.action = id;
      return el;
    };
    this.#actions = {
      upload: button('upload', 'enviar imagens', () => this.#input.click()),
      scatter: button('scatter', 'espalhar de novo', () => this.#scatter()),
      fit: button('fit', 'enquadrar tudo', () => this.#fit()),
      front: button('front', 'trazer para frente', () => this.#bringToFront(this.#selected)),
      remove: button('remove', 'tirar do mural', () => this.#removeSelected())
    };
    this.#syncActions();
    return h('div', { class: 'board-panel ref-actions' }, Object.values(this.#actions));
  }

  #syncActions() {
    const has = Boolean(this.#items.length);
    this.#actions.scatter.disabled = this.#items.length < 2;
    this.#actions.fit.disabled = !has;
    this.#actions.front.hidden = !this.#selected;
    this.#actions.remove.hidden = !this.#selected;
    this.#empty.hidden = !this.#ready || has || this.#uploading > 0;
  }

  #applyView() {
    const { x, y, scale } = this.#view;
    this.#world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.#el.style.setProperty('--ref-scale', scale);
  }

  #renderAll() {
    const ids = new Set(this.#items.map(item => item.id));
    for (const [id, node] of this.#nodes) {
      if (ids.has(id)) continue;
      node.remove();
      this.#nodes.delete(id);
    }
    for (const item of this.#items) this.#renderItem(item);
    this.#syncActions();
    this.#applyView();
  }

  #renderItem(item) {
    let node = this.#nodes.get(item.id);
    if (!node) {
      const img = h('img', { alt: item.name ?? '', draggable: false, decoding: 'async' });
      node = h('figure', { class: 'ref-item' }, img, h('span', { class: 'ref-handle', title: 'girar e mudar o tamanho' }));
      node.dataset.id = item.id;
      const n = seed(item.id);
      if (n % 5 < 2) {
        node.classList.add('taped');
        node.style.setProperty('--tape-rot', `${(n % 17) - 8}deg`);
        node.style.setProperty('--tape-x', `${35 + (n % 30)}%`);
      }
      this.#nodes.set(item.id, node);
      this.#world.append(node);
      this.#loadImage(item, img, node);
    }
    Object.assign(node.style, {
      left: `${item.x}px`,
      top: `${item.y}px`,
      width: `${item.w}px`,
      height: `${item.w * item.ratio}px`,
      zIndex: String(item.z ?? 0),
      transform: `rotate(${item.rot}deg)`
    });
    node.classList.toggle('on', item.id === this.#selected);
  }

  async #loadImage(item, img, node) {
    try {
      const url = this.#urls.get(item.id) ?? (await this.#store.imageUrl(item));
      img.onload = () => node.classList.add('ready');
      img.onerror = () => node.classList.add('broken');
      img.src = url;
    } catch {
      node.classList.add('broken');
    }
  }

  // --- imagens ---

  async #insertFiles(fileList, at) {
    const files = [...fileList].filter(file => file.type.startsWith('image/'));
    if (!files.length) return;
    await this.#loaded;
    this.#uploading += files.length;
    this.#syncActions();
    const center = at ?? this.#toWorld({ x: this.#el.clientWidth / 2, y: this.#el.clientHeight / 2 });
    let failed = 0;
    for (const file of files) {
      try {
        const blob = await compressImage(file);
        const bitmap = await createImageBitmap(blob);
        const ratio = bitmap.height / bitmap.width || 1;
        bitmap.close();
        const stored = await this.#store.uploadImage(blob);
        const id = crypto.randomUUID();
        this.#urls.set(id, URL.createObjectURL(blob));
        const w = Math.round(random(...WIDTHS));
        const spot = this.#freeSpot(center, w, w * ratio, Boolean(at) && files.length === 1);
        const item = { id, name: file.name, x: round(spot.x), y: round(spot.y), w, ratio, rot: tilt(), z: this.#topZ() + 1 };
        if (stored.path) item.path = stored.path;
        else item.src = stored.src;
        this.#items.push(item);
        this.#renderItem(item);
        this.#select(id);
        this.#changed();
      } catch {
        failed += 1;
      } finally {
        this.#uploading -= 1;
        this.#syncActions();
      }
    }
    if (failed) this.#events.onError(failed === 1 ? 'não foi possível enviar uma imagem' : `não foi possível enviar ${failed} imagens`);
  }

  // Procura um lugar perto do centro que cubra o mínimo possível das outras imagens,
  // sem alinhar com nada: só sorteia candidatos e fica com o menos amontoado.
  #freeSpot(center, w, height, exact) {
    if (exact) return { x: center.x - w / 2, y: center.y - height / 2 };
    const spread = 160 + Math.sqrt(this.#items.length + 1) * 170;
    let best = null;
    for (let i = 0; i < CANDIDATES; i += 1) {
      const angle = random(0, Math.PI * 2);
      const distance = Math.sqrt(Math.random()) * spread;
      const x = center.x + Math.cos(angle) * distance - w / 2;
      const y = center.y + Math.sin(angle) * distance * 0.8 - height / 2;
      const overlap = this.#overlap({ x, y, w, h: height }) + distance * 6;
      if (!best || overlap < best.overlap) best = { x, y, overlap };
    }
    return best;
  }

  #overlap(box, skip) {
    let total = 0;
    for (const item of this.#items) {
      if (item === skip) continue;
      const dx = Math.min(box.x + box.w, item.x + item.w) - Math.max(box.x, item.x);
      const dy = Math.min(box.y + box.h, item.y + item.w * item.ratio) - Math.max(box.y, item.y);
      if (dx > 0 && dy > 0) total += dx * dy;
    }
    return total;
  }

  // Joga tudo de novo no mural, numa nova bagunça arrumada.
  #scatter() {
    if (this.#items.length < 2) return;
    const box = this.#bounds();
    const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const all = this.#items;
    const order = [...all].sort(() => Math.random() - 0.5);
    // #freeSpot só enxerga as que já foram recolocadas, então cada uma acha um canto livre.
    this.#items = [];
    for (const item of order) {
      const spot = this.#freeSpot(center, item.w, item.w * item.ratio, false);
      Object.assign(item, { x: round(spot.x), y: round(spot.y), rot: tilt() });
      this.#items.push(item);
    }
    this.#items = all;
    this.#el.classList.add('settling');
    this.#renderAll();
    setTimeout(() => this.#el.classList.remove('settling'), 700);
    this.#changed();
    this.#fit();
  }

  #topZ() {
    return this.#items.reduce((top, item) => Math.max(top, item.z ?? 0), 0);
  }

  #bringToFront(id) {
    const item = this.#find(id);
    if (!item || item.z === this.#topZ()) return;
    item.z = this.#topZ() + 1;
    this.#renderItem(item);
    this.#changed();
  }

  #find(id) {
    return this.#items.find(item => item.id === id) ?? null;
  }

  #select(id) {
    if (id === this.#selected) return;
    const previous = this.#selected;
    this.#selected = id;
    for (const key of [previous, id]) {
      const item = this.#find(key);
      if (item) this.#renderItem(item);
    }
    this.#syncActions();
  }

  // Tirar do mural guarda a imagem por um tempo, para dar para desfazer com ctrl+Z.
  // Depois disso o arquivo some do armazenamento também.
  #removeSelected() {
    const item = this.#find(this.#selected);
    if (!item) return;
    this.#select(null);
    this.#items = this.#items.filter(other => other !== item);
    const entry = { item, timer: setTimeout(() => this.#purge(entry), TRASH_DELAY) };
    this.#trash.push(entry);
    this.#renderAll();
    this.#changed();
    this.#events.onNotice?.('imagem tirada do mural (ctrl+Z desfaz)');
  }

  #restore() {
    const entry = this.#trash.pop();
    if (!entry) return;
    clearTimeout(entry.timer);
    this.#items.push(entry.item);
    this.#renderAll();
    this.#select(entry.item.id);
    this.#changed();
  }

  #purge(entry) {
    clearTimeout(entry.timer);
    this.#trash = this.#trash.filter(other => other !== entry);
    const url = this.#urls.get(entry.item.id);
    if (url) URL.revokeObjectURL(url);
    this.#urls.delete(entry.item.id);
    if (entry.item.path) this.#store.removeImages([entry.item]).catch(() => {});
  }

  #emptyTrash() {
    for (const entry of [...this.#trash]) this.#purge(entry);
  }

  // --- vista ---

  #point(event) {
    const rect = this.#el.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  #toWorld({ x, y }) {
    const { scale } = this.#view;
    return { x: (x - this.#view.x) / scale, y: (y - this.#view.y) / scale };
  }

  #zoomAt(point, factor) {
    const scale = clamp(this.#view.scale * factor, MIN_SCALE, MAX_SCALE);
    const world = this.#toWorld(point);
    this.#view = { scale, x: point.x - world.x * scale, y: point.y - world.y * scale };
    this.#applyView();
  }

  #bounds() {
    const xs = this.#items.flatMap(item => [item.x, item.x + item.w]);
    const ys = this.#items.flatMap(item => [item.y, item.y + item.w * item.ratio]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  #fit() {
    const width = this.#el.clientWidth;
    const height = this.#el.clientHeight;
    if (!this.#items.length || !width) {
      this.#view = { x: width / 2, y: height / 2, scale: 1 };
      return this.#applyView();
    }
    const box = this.#bounds();
    const top = 70;
    const scale = clamp(Math.min((width - FIT_MARGIN * 2) / box.w, (height - top - FIT_MARGIN * 2) / box.h), MIN_SCALE, 1);
    this.#view = {
      scale,
      x: width / 2 - (box.x + box.w / 2) * scale,
      y: top / 2 + height / 2 - (box.y + box.h / 2) * scale
    };
    this.#applyView();
  }

  // --- gestos ---

  #onDown(event) {
    if (event.target.closest('.board-panel, .ref-lightbox')) return;
    if (event.button !== 0 && event.button !== 1) return;
    this.#el.setPointerCapture?.(event.pointerId);
    this.#pointers.set(event.pointerId, this.#point(event));
    if (this.#pointers.size === 2) {
      const [a, b] = [...this.#pointers.values()];
      this.#gesture = { type: 'pinch', distance: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      return;
    }
    if (this.#pointers.size > 2) return;
    const point = this.#point(event);
    const node = event.button === 0 ? event.target.closest('.ref-item') : null;
    const item = node ? this.#find(node.dataset.id) : null;
    if (!item) {
      this.#select(null);
      this.#gesture = { type: 'pan', start: point, view: { ...this.#view } };
      this.#el.classList.add('panning');
      return;
    }
    this.#select(item.id);
    if (item.z !== this.#topZ()) {
      item.z = this.#topZ() + 1;
      this.#renderItem(item);
      this.#changed();
    }
    const world = this.#toWorld(point);
    if (event.target.classList.contains('ref-handle')) {
      const center = { x: item.x + item.w / 2, y: item.y + (item.w * item.ratio) / 2 };
      this.#gesture = {
        type: 'transform', item, center,
        distance: Math.hypot(world.x - center.x, world.y - center.y),
        angle: Math.atan2(world.y - center.y, world.x - center.x),
        start: { w: item.w, rot: item.rot }
      };
    } else {
      this.#gesture = { type: 'move', item, start: world, origin: { x: item.x, y: item.y }, moved: false };
      node.classList.add('lifted');
    }
  }

  #onMove(event) {
    if (!this.#pointers.has(event.pointerId)) return;
    const point = this.#point(event);
    this.#pointers.set(event.pointerId, point);
    const gesture = this.#gesture;
    if (!gesture) return;
    if (gesture.type === 'pinch') {
      const [a, b] = [...this.#pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.#view.x += mid.x - gesture.mid.x;
      this.#view.y += mid.y - gesture.mid.y;
      this.#zoomAt(mid, distance / (gesture.distance || distance));
      Object.assign(gesture, { distance, mid });
      return;
    }
    if (gesture.type === 'pan') {
      this.#view.x = gesture.view.x + point.x - gesture.start.x;
      this.#view.y = gesture.view.y + point.y - gesture.start.y;
      return this.#applyView();
    }
    const world = this.#toWorld(point);
    const { item } = gesture;
    if (gesture.type === 'move') {
      item.x = round(gesture.origin.x + world.x - gesture.start.x);
      item.y = round(gesture.origin.y + world.y - gesture.start.y);
      gesture.moved = true;
    } else {
      const { center } = gesture;
      const distance = Math.hypot(world.x - center.x, world.y - center.y);
      const angle = Math.atan2(world.y - center.y, world.x - center.x);
      const w = clamp(gesture.start.w * (distance / (gesture.distance || distance)), MIN_WIDTH, MAX_WIDTH);
      item.w = Math.round(w);
      item.x = round(center.x - w / 2);
      item.y = round(center.y - (w * item.ratio) / 2);
      if (!event.shiftKey) item.rot = round(gesture.start.rot + ((angle - gesture.angle) * 180) / Math.PI);
    }
    this.#renderItem(item);
  }

  #onUp(event) {
    if (!this.#pointers.delete(event.pointerId)) return;
    const gesture = this.#gesture;
    if (this.#pointers.size) {
      if (gesture?.type === 'pinch') this.#gesture = null;
      return;
    }
    this.#gesture = null;
    this.#el.classList.remove('panning');
    if (!gesture?.item) return;
    this.#nodes.get(gesture.item.id)?.classList.remove('lifted');
    if (gesture.type === 'transform' || gesture.moved) this.#changed();
  }

  #onDoubleClick(event) {
    const node = event.target.closest('.ref-item');
    if (!node || event.target.classList.contains('ref-handle')) return;
    const img = node.querySelector('img');
    if (!img?.src) return;
    this.#lightbox.querySelector('img').src = img.src;
    this.#lightbox.hidden = false;
  }

  #closeLightbox() {
    this.#lightbox.hidden = true;
  }

  #onWheel(event) {
    if (event.target.closest('.board-panel')) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) return this.#zoomAt(this.#point(event), Math.exp(-event.deltaY * 0.01));
    this.#view.x -= event.deltaX;
    this.#view.y -= event.deltaY;
    this.#applyView();
  }

  #onKey(event) {
    if (!this.active || event.target.closest?.('input, textarea')) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault();
      return this.#restore();
    }
    if (mod || event.altKey) return;
    if (event.key === 'Escape') return this.#lightbox.hidden ? this.#select(null) : this.#closeLightbox();
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.#selected) {
      event.preventDefault();
      return this.#removeSelected();
    }
    if (event.key === 'u') return this.#input.click();
    if (event.key === 'f') return this.#fit();
  }
}
