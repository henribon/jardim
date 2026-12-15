import { h } from './dom.js';
import { compressImage } from './image.js';
import { clearLocalRefs, readLocalRefs, writeLocalRefs } from './stores/local-store.js';

// REF: um mural preto de imagens de referência num grid ordenado, mas com cada foto
// levemente torta e fora do lugar, como fotos coladas à mão. A ordem é a da lista.

const SAVE_DELAY = 800;
const TRASH_DELAY = 20_000;
const DRAG_THRESHOLD = 6;
const HOLD_DELAY = 350;
const SIZE_KEY = 'jardim:ref-size';
const SIZES = [140, 190, 250, 330];
const DEFAULT_SIZE = 1;
const MAX_TILT = 2.6;
const MAX_SHIFT = 7;

const svg = paths => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  upload: svg('<path d="M12 15V3M7 8l5-5 5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>'),
  bigger: svg('<rect x="3" y="3" width="18" height="18" rx="2"/>'),
  smaller: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  remove: svg('<path d="M18 6 6 18M6 6l12 12"/>')
};

// Números estáveis por imagem: o "torto" de cada foto não muda a cada visita.
function seed(id) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return () => {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    return ((hash ^= hash >>> 16) >>> 0) / 4294967296;
  };
}

const isItem = item => item && typeof item.id === 'string' && Number.isFinite(item.ratio) && Boolean(item.path || item.src);

export class RefView {
  #el;
  #store;
  #events;
  #grid;
  #empty;
  #input;
  #actions;
  #lightbox;
  #items = [];
  #nodes = new Map();
  #urls = new Map();
  #selected = null;
  #viewing = null;
  #drag = null;
  #trash = [];
  #size = DEFAULT_SIZE;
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
    this.#grid = h('div', { class: 'ref-grid' });
    this.#empty = h('p', { class: 'ref-empty', hidden: true }, 'solte imagens aqui, cole um print ou toque em enviar');
    this.#input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => {
      this.#insertFiles(this.#input.files);
      this.#input.value = '';
    } });
    this.#lightbox = h('div', { class: 'ref-lightbox', hidden: true, onclick: () => this.#closeLightbox() }, h('img', { alt: '' }));
    el.append(this.#grid, this.#empty, this.#buildActions(), this.#input, this.#lightbox);

    const stored = Number(localStorage.getItem(SIZE_KEY) ?? DEFAULT_SIZE);
    this.#setSize(Number.isInteger(stored) && SIZES[stored] ? stored : DEFAULT_SIZE);

    this.#grid.addEventListener('pointerdown', event => this.#onDown(event));
    addEventListener('pointermove', event => this.#onMove(event));
    addEventListener('pointerup', event => this.#onUp(event));
    addEventListener('pointercancel', event => this.#onUp(event, true));
    el.addEventListener('pointerdown', event => {
      if (event.target === el || event.target === this.#grid) this.#select(null);
    });
    // No toque, arrastar o dedo rola o grid; segurar um instante pega a foto.
    el.addEventListener('touchmove', event => {
      if (this.#drag?.armed) event.preventDefault();
    }, { passive: false });
    el.addEventListener('contextmenu', event => {
      if (event.target.closest('.ref-item')) event.preventDefault();
    });
    el.addEventListener('dragover', event => event.preventDefault());
    el.addEventListener('drop', event => {
      event.preventDefault();
      this.#insertFiles(event.dataTransfer?.files ?? []);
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
    // Se da última vez a nuvem falhou, tenta de novo (e leva para lá o que ficou no aparelho).
    if (this.#offline && this.#ready) this.#loaded = this.flush().then(() => this.#load());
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
    const refs = this.#serialize();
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

  #serialize() {
    return { version: 2, items: this.#items.map(({ id, name, ratio, path, src }) => ({ id, name, ratio, ...(path ? { path } : { src }) })) };
  }

  async #load() {
    let refs = null;
    try {
      refs = await this.#store.loadRefs();
      this.#offline = false;
    } catch (error) {
      this.#goOffline(error);
      refs = readLocalRefs();
    }
    this.#items = Array.isArray(refs?.items) ? refs.items.filter(isItem) : [];
    if (!this.#offline && this.#store.mode === 'cloud') await this.#adoptLocal();
    this.#ready = true;
    this.#render();
  }

  // Imagens que ficaram salvas só neste aparelho (quando a nuvem falhou) vão para a nuvem,
  // para aparecerem em qualquer aparelho. Depois a cópia do aparelho é apagada.
  async #adoptLocal() {
    const local = readLocalRefs();
    if (!Array.isArray(local?.items)) return;
    const known = new Set(this.#items.map(item => item.id));
    const missing = local.items.filter(item => isItem(item) && !known.has(item.id));
    let failed = 0;
    for (const item of missing) {
      try {
        if (!item.path) {
          const stored = await this.#store.uploadImage(await (await fetch(item.src)).blob());
          item.path = stored.path;
          delete item.src;
        }
        this.#items.push(item);
      } catch {
        failed += 1;
      }
    }
    if (failed) return this.#events.onError('algumas referências deste aparelho não foram para a nuvem; tente de novo depois');
    if (missing.length) {
      try {
        this.#dirty = true;
        await this.#store.saveRefs(this.#serialize());
        this.#dirty = false;
      } catch (error) {
        return this.#goOffline(error);
      }
    }
    clearLocalRefs();
  }

  #goOffline(error) {
    if (this.#offline) return;
    this.#offline = true;
    console.warn('REF: nuvem indisponível', error);
    this.#events.onError('sem conexão com a nuvem: as referências estão salvando só neste aparelho por enquanto');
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
      bigger: button('bigger', 'fotos maiores', () => this.#setSize(this.#size + 1)),
      smaller: button('smaller', 'fotos menores', () => this.#setSize(this.#size - 1))
    };
    return h('div', { class: 'board-panel ref-actions' }, Object.values(this.#actions));
  }

  #setSize(index) {
    this.#size = Math.max(0, Math.min(SIZES.length - 1, index));
    localStorage.setItem(SIZE_KEY, String(this.#size));
    this.#el.style.setProperty('--ref-cell', `${SIZES[this.#size]}px`);
    this.#actions.bigger.disabled = this.#size === SIZES.length - 1;
    this.#actions.smaller.disabled = this.#size === 0;
  }

  // Redesenha na ordem da lista, animando quem mudou de lugar.
  #render() {
    const before = new Map([...this.#nodes].map(([id, node]) => [id, node.getBoundingClientRect()]));
    const ids = new Set(this.#items.map(item => item.id));
    for (const [id, node] of this.#nodes) {
      if (ids.has(id)) continue;
      node.remove();
      this.#nodes.delete(id);
    }
    const nodes = this.#items.map(item => this.#nodes.get(item.id) ?? this.#create(item));
    nodes.forEach((node, i) => {
      if (this.#grid.children[i] !== node) this.#grid.insertBefore(node, this.#grid.children[i] ?? null);
      node.classList.toggle('on', node.dataset.id === this.#selected);
    });
    for (const node of nodes) {
      const old = before.get(node.dataset.id);
      if (!old || node.dataset.id === this.#drag?.id) continue;
      const now = node.getBoundingClientRect();
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (!dx && !dy) continue;
      node.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
    this.#empty.hidden = !this.#ready || this.#items.length > 0 || this.#uploading > 0;
  }

  #create(item) {
    const rand = seed(item.id);
    const img = h('img', { alt: item.name ?? '', draggable: false, decoding: 'async' });
    const remove = h('button', { class: 'ref-remove', type: 'button', title: 'tirar do mural', 'aria-label': 'Tirar do mural', onclick: event => {
      event.stopPropagation();
      this.#remove(item.id);
    } });
    remove.innerHTML = ICONS.remove;
    const photo = h('figure', { class: `ref-photo ${item.ratio > 1 ? 'tall' : 'wide'}` }, img, remove);
    photo.style.setProperty('--ratio', String(item.ratio));
    const cell = h('div', { class: 'ref-item' }, photo);
    cell.dataset.id = item.id;
    cell.style.setProperty('--tilt', `${((rand() * 2 - 1) * MAX_TILT).toFixed(2)}deg`);
    cell.style.setProperty('--dx', `${((rand() * 2 - 1) * MAX_SHIFT).toFixed(1)}px`);
    cell.style.setProperty('--dy', `${((rand() * 2 - 1) * MAX_SHIFT).toFixed(1)}px`);
    if (rand() < 0.3) {
      photo.classList.add('taped');
      photo.style.setProperty('--tape-rot', `${((rand() * 2 - 1) * 9).toFixed(1)}deg`);
      photo.style.setProperty('--tape-x', `${(30 + rand() * 40).toFixed(0)}%`);
    }
    this.#nodes.set(item.id, cell);
    this.#loadImage(item, img, photo);
    return cell;
  }

  async #loadImage(item, img, photo) {
    try {
      const url = this.#urls.get(item.id) ?? (await this.#store.imageUrl(item));
      img.onload = () => photo.classList.add('ready');
      img.onerror = () => photo.classList.add('broken');
      img.src = url;
    } catch {
      photo.classList.add('broken');
    }
  }

  // --- imagens ---

  // Imagens novas entram no começo do grid, na ordem em que foram escolhidas.
  async #insertFiles(fileList) {
    const files = [...fileList].filter(file => file.type.startsWith('image/'));
    if (!files.length) return;
    await this.#loaded;
    this.#uploading += files.length;
    this.#render();
    let failed = 0;
    let at = 0;
    for (const file of files) {
      try {
        const blob = await compressImage(file);
        const bitmap = await createImageBitmap(blob);
        const ratio = Math.round((bitmap.height / bitmap.width || 1) * 1000) / 1000;
        bitmap.close();
        const stored = await this.#store.uploadImage(blob);
        const id = crypto.randomUUID();
        this.#urls.set(id, URL.createObjectURL(blob));
        const item = { id, name: file.name, ratio };
        if (stored.path) item.path = stored.path;
        else item.src = stored.src;
        this.#items.splice(at, 0, item);
        at += 1;
        this.#changed();
      } catch {
        failed += 1;
      } finally {
        this.#uploading -= 1;
        this.#render();
      }
    }
    this.#el.scrollTo({ top: 0, behavior: 'smooth' });
    if (failed) this.#events.onError(failed === 1 ? 'não foi possível enviar uma imagem' : `não foi possível enviar ${failed} imagens`);
  }

  #select(id) {
    if (id === this.#selected) return;
    this.#selected = id;
    for (const [key, node] of this.#nodes) node.classList.toggle('on', key === id);
  }

  // Tirar do mural guarda a imagem por um tempo, para dar para desfazer com ctrl+Z.
  // Depois disso o arquivo some do armazenamento também.
  #remove(id) {
    const index = this.#items.findIndex(item => item.id === id);
    if (index < 0) return;
    const [item] = this.#items.splice(index, 1);
    if (this.#selected === id) this.#selected = null;
    const entry = { item, index, timer: 0 };
    entry.timer = setTimeout(() => this.#purge(entry), TRASH_DELAY);
    this.#trash.push(entry);
    this.#render();
    this.#changed();
    this.#events.onNotice?.('imagem tirada do mural (ctrl+Z desfaz)');
  }

  #restore() {
    const entry = this.#trash.pop();
    if (!entry) return;
    clearTimeout(entry.timer);
    this.#items.splice(Math.min(entry.index, this.#items.length), 0, entry.item);
    this.#render();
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

  // --- arrastar para reordenar e tocar para ver grande ---

  #onDown(event) {
    if (event.button !== 0 || event.target.closest('.ref-remove')) return;
    const node = event.target.closest('.ref-item');
    if (!node) return;
    const drag = { id: node.dataset.id, node, pointer: event.pointerId, start: { x: event.clientX, y: event.clientY + this.#el.scrollTop }, origin: { x: node.offsetLeft, y: node.offsetTop }, moved: false, armed: event.pointerType !== 'touch' };
    if (!drag.armed) {
      drag.timer = setTimeout(() => {
        drag.armed = true;
        drag.held = true;
        node.classList.add('dragging');
        navigator.vibrate?.(8);
      }, HOLD_DELAY);
    }
    this.#drag = drag;
    this.#select(node.dataset.id);
  }

  // A foto arrastada segue o dedo; ao passar por cima de outra, troca de lugar na lista.
  #onMove(event) {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.start.x, event.clientY + this.#el.scrollTop - drag.start.y) < DRAG_THRESHOLD) return;
      if (!drag.armed) {
        clearTimeout(drag.timer);
        this.#drag = null;
        return;
      }
      drag.moved = true;
      drag.node.classList.add('dragging');
      this.#el.classList.add('reordering');
    }
    event.preventDefault();
    this.#scrollNearEdge(event.clientY);
    const rect = this.#el.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top + this.#el.scrollTop };
    const target = this.#cellAt(point);
    if (target) {
      const from = this.#items.findIndex(item => item.id === drag.id);
      const to = this.#items.findIndex(item => item.id === target);
      const [item] = this.#items.splice(from, 1);
      this.#items.splice(to, 0, item);
      this.#render();
      drag.reordered = true;
    }
    // Desloca a foto do lugar dela no grid até ficar sob o dedo, mesmo depois de trocar de lugar.
    const { node } = drag;
    node.style.setProperty('--drag-x', `${event.clientX - drag.start.x + drag.origin.x - node.offsetLeft}px`);
    node.style.setProperty('--drag-y', `${event.clientY + this.#el.scrollTop - drag.start.y + drag.origin.y - node.offsetTop}px`);
  }

  #onUp(event, cancelled) {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    clearTimeout(drag.timer);
    this.#drag = null;
    this.#el.classList.remove('reordering');
    drag.node.classList.remove('dragging');
    drag.node.style.removeProperty('--drag-x');
    drag.node.style.removeProperty('--drag-y');
    if (drag.reordered) this.#changed();
    else if (!drag.moved && !drag.held && !cancelled) this.#openLightbox(drag.id);
  }

  // Usa o lugar de cada célula no grid, que não muda com a animação nem com o torto.
  #cellAt({ x, y }) {
    for (const [id, node] of this.#nodes) {
      if (id === this.#drag?.id) continue;
      const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = node;
      if (x >= left && x <= left + width && y >= top && y <= top + height) return id;
    }
    return null;
  }

  #scrollNearEdge(y) {
    const edge = 70;
    const rect = this.#el.getBoundingClientRect();
    if (y < rect.top + edge) this.#el.scrollBy(0, -12);
    else if (y > rect.bottom - edge) this.#el.scrollBy(0, 12);
  }

  #openLightbox(id) {
    const src = this.#nodes.get(id)?.querySelector('img')?.src;
    if (!src) return;
    this.#viewing = id;
    this.#lightbox.querySelector('img').src = src;
    this.#lightbox.hidden = false;
  }

  #step(delta) {
    const index = this.#items.findIndex(item => item.id === this.#viewing);
    const next = this.#items[(index + delta + this.#items.length) % this.#items.length];
    if (!next) return;
    this.#select(next.id);
    this.#openLightbox(next.id);
  }

  #closeLightbox() {
    this.#lightbox.hidden = true;
    this.#viewing = null;
  }

  #onKey(event) {
    if (!this.active || event.target.closest?.('input, textarea')) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault();
      return this.#restore();
    }
    if (mod || event.altKey) return;
    if (!this.#lightbox.hidden) {
      if (event.key === 'Escape') return this.#closeLightbox();
      if (event.key === 'ArrowRight') return this.#step(1);
      if (event.key === 'ArrowLeft') return this.#step(-1);
      return;
    }
    if (event.key === 'Escape') return this.#select(null);
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.#selected) {
      event.preventDefault();
      return this.#remove(this.#selected);
    }
    if (event.key === 'u') return this.#input.click();
    if (event.key === '+' || event.key === '=') return this.#setSize(this.#size + 1);
    if (event.key === '-') return this.#setSize(this.#size - 1);
  }
}
