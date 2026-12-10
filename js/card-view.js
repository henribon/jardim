import { h, autosize, formatDay } from './dom.js';
import { renderBlock, isUrl } from './blocks.js';
import { compressImage } from './image.js';
import { PALETTE, colorHex } from './palette.js';
import { ICONS, iconSvg } from './icons.js';

const UNTITLED = 'sem título';

export class CardView {
  #el;
  #garden;
  #events;
  #id = null;
  #title;
  #blocks;
  #crumbs;
  #children;
  #files;
  #look;
  #connections;
  #linker;
  #reset;
  #zoomIn;
  #place;
  #mover;
  #done;
  #doneNote;
  #history;

  constructor(el, garden, events) {
    this.#el = el;
    this.#garden = garden;
    this.#events = events;
    garden.subscribe(() => this.#refreshStructure());
    el.addEventListener('paste', event => this.#onPaste(event));
    el.addEventListener('dragover', event => {
      event.preventDefault();
      el.classList.add('drop');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', event => this.#onDrop(event));
  }

  open(id, { focusTitle = false } = {}) {
    if (id === this.#id) return;
    this.#leave();
    this.#id = id;
    this.#render();
    this.#el.classList.add('open');
    if (focusTitle) this.#title.focus();
  }

  close() {
    if (!this.#id) return;
    this.#leave();
    this.#hide();
  }

  #leave() {
    const id = this.#id;
    this.#id = null;
    if (id && this.#garden.isBlank(id)) this.#garden.remove(id);
  }

  #hide() {
    this.#el.classList.remove('open');
    this.#events.onClose();
  }

  #idea() {
    return this.#garden.get(this.#id);
  }

  #render() {
    const idea = this.#idea();
    this.#title = h('textarea', {
      class: 'title',
      rows: 1,
      placeholder: 'nova ideia',
      value: idea.title,
      oninput: event => {
        autosize(event.target);
        this.#garden.edit(this.#id, { title: event.target.value });
      },
      onkeydown: event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.#addBlock({ type: 'text', value: '' });
      }
    });
    this.#blocks = h('div', { class: 'blocks' });
    this.#crumbs = h('nav', { class: 'crumbs' });
    this.#children = h('div', { class: 'children' });
    this.#look = h('div', { class: 'look' });
    this.#connections = h('div', { class: 'children' });
    this.#linker = h('div', { class: 'linker' });
    this.#place = h('div', { class: 'children' });
    this.#mover = h('div', { class: 'linker' });
    this.#done = h('button', { class: 'done-btn', onclick: () => this.#toggleDone() });
    this.#doneNote = h('p', { class: 'done-note' });
    this.#history = h('div', { class: 'section history' });
    this.#reset = h('button', { class: 'quiet', textContent: 'posição original', onclick: () => this.#garden.edit(this.#id, { offsetX: 0, offsetY: 0 }) });
    this.#zoomIn = h('button', { class: 'quiet', textContent: 'ver só esta ↗', title: 'abrir esta ideia numa página só dela (ou dois cliques no mapa)', onclick: () => this.#events.onFocus(this.#id) });
    this.#files = h('input', {
      type: 'file',
      accept: 'image/*',
      multiple: true,
      hidden: true,
      onchange: event => {
        this.#uploadFiles(event.target.files);
        event.target.value = '';
      }
    });

    this.#el.replaceChildren(
      h('div', { class: 'card-head' },
        this.#crumbs,
        h('button', { class: 'icon-btn', textContent: '×', 'aria-label': 'Fechar', onclick: () => this.close() })),
      h('div', { class: 'card-body' },
        this.#doneNote,
        this.#look,
        this.#title,
        this.#blocks,
        h('div', { class: 'adders' },
          h('button', { textContent: '+ texto', onclick: () => this.#addBlock({ type: 'text', value: '' }) }),
          h('button', { textContent: '+ link', onclick: () => this.#addBlock({ type: 'link', url: '' }) }),
          h('button', { textContent: '+ imagem', onclick: () => this.#files.click() }),
          this.#files),
        h('div', { class: 'section' },
          h('h3', { textContent: 'sub-ideias' }),
          this.#children),
        this.#history,
        h('div', { class: 'section' },
          h('h3', { textContent: 'conexões' }),
          this.#connections,
          this.#linker),
        h('div', { class: 'section' },
          h('h3', { textContent: 'fica dentro de' }),
          this.#place,
          this.#mover)),
      h('div', { class: 'card-foot' },
        this.#done,
        this.#zoomIn,
        this.#reset,
        h('button', { class: 'danger', textContent: 'excluir ideia', onclick: () => this.#delete() })));

    requestAnimationFrame(() => autosize(this.#title));
    this.#renderLook();
    this.#renderBlocks();
    this.#refreshStructure();
  }

  #renderLook(picking = false) {
    const idea = this.#idea();
    const hex = colorHex(idea.color);
    const iconButton = h('button', {
      class: `icon-slot${idea.icon ? '' : ' unset'}`,
      'aria-label': 'Escolher ícone',
      onclick: () => this.#renderLook(!picking)
    });
    iconButton.innerHTML = idea.icon ? iconSvg(idea.icon, 26) : iconSvg('smile', 18);
    if (hex) iconButton.style.color = hex;
    const swatches = [null, ...PALETTE].map(color => h('button', {
      class: `swatch${(color?.id ?? null) === idea.color ? ' on' : ''}${color ? '' : ' none'}`,
      title: color ? `${color.name} · ${color.year}` : 'sem cor',
      'aria-label': color ? color.name : 'Sem cor',
      style: color ? `--swatch:${color.hex}` : '',
      onclick: () => {
        this.#garden.edit(this.#id, { color: color?.id ?? null });
        this.#renderLook(picking);
      }
    }));
    const row = h('div', { class: 'look-row' }, iconButton, h('div', { class: 'swatches' }, swatches));
    this.#look.replaceChildren(...(picking ? [row, this.#iconPicker(idea)] : [row]));
  }

  #iconPicker(idea) {
    const grid = h('div', { class: 'icon-grid' });
    const choose = icon => {
      this.#garden.edit(this.#id, { icon });
      this.#renderLook(false);
    };
    const fill = query => {
      const term = query.trim().toLowerCase();
      const matches = ICONS.filter(icon => !term || icon.label.includes(term) || icon.id.includes(term));
      grid.replaceChildren(...matches.map(icon => {
        const button = h('button', { title: icon.label, 'aria-label': icon.label, class: icon.id === idea.icon ? 'on' : '', onclick: () => choose(icon.id) });
        button.innerHTML = iconSvg(icon.id, 18);
        return button;
      }));
    };
    const search = h('input', { type: 'search', placeholder: 'buscar ícone…', oninput: event => fill(event.target.value) });
    fill('');
    requestAnimationFrame(() => search.focus());
    return h('div', { class: 'picker' },
      h('div', { class: 'picker-head' }, search, idea.icon ? h('button', { class: 'quiet', textContent: 'remover', onclick: () => choose(null) }) : null),
      grid);
  }

  #renderBlocks(focusLast = false) {
    const context = index => ({
      change: patch => this.#patchBlock(index, patch),
      remove: () => this.#removeBlock(index),
      imageUrl: block => this.#garden.imageUrl(block)
    });
    this.#blocks.replaceChildren(...this.#idea().blocks.map((block, index) => renderBlock(block, context(index))).filter(Boolean));
    if (focusLast) this.#blocks.lastElementChild?.querySelector('textarea,input')?.focus();
  }

  #setBlocks(blocks) {
    this.#garden.edit(this.#id, { blocks });
  }

  #patchBlock(index, patch) {
    this.#setBlocks(this.#idea().blocks.map((block, i) => (i === index ? { ...block, ...patch } : block)));
  }

  #addBlock(block) {
    this.#setBlocks([...this.#idea().blocks, block]);
    this.#renderBlocks(true);
  }

  #removeBlock(index) {
    const blocks = [...this.#idea().blocks];
    const [removed] = blocks.splice(index, 1);
    this.#setBlocks(blocks);
    this.#garden.discardImages([removed]);
    this.#renderBlocks();
  }

  async #uploadFiles(fileList) {
    const id = this.#id;
    const images = [...fileList].filter(file => file.type.startsWith('image/'));
    for (const file of images) {
      try {
        const block = await this.#garden.uploadImage(await compressImage(file));
        const idea = this.#garden.get(id);
        if (!idea) return;
        this.#garden.edit(id, { blocks: [...idea.blocks, block] });
        if (this.#id === id) this.#renderBlocks();
      } catch {
        this.#events.onError('não foi possível enviar a imagem');
      }
    }
  }

  #onPaste(event) {
    if (!this.#id) return;
    const files = [...event.clipboardData.files];
    if (files.length) {
      event.preventDefault();
      this.#uploadFiles(files);
      return;
    }
    const text = event.clipboardData.getData('text');
    if (!isUrl(text) || event.target.closest?.('input[type=url]')) return;
    event.preventDefault();
    this.#addBlock({ type: 'link', url: text.trim() });
  }

  #onDrop(event) {
    event.preventDefault();
    this.#el.classList.remove('drop');
    if (this.#id) this.#uploadFiles(event.dataTransfer.files);
  }

  #refreshStructure() {
    if (!this.#id) return;
    const idea = this.#idea();
    if (!idea) {
      this.#id = null;
      this.#hide();
      return;
    }
    this.#reset.hidden = !idea.offsetX && !idea.offsetY;
    this.#zoomIn.hidden = this.#events.focused?.() === this.#id;
    const crumbs = this.#garden.ancestors(this.#id).flatMap(ancestor => [
      h('button', { textContent: ancestor.title.trim() || UNTITLED, onclick: () => this.#events.onNavigate(ancestor.id) }),
      h('i', { textContent: '/' })
    ]);
    this.#crumbs.replaceChildren(...crumbs);
    this.#renderDone(idea);
    const children = this.#garden.openChildrenOf(this.#id).map(child =>
      h('button', { textContent: child.title.trim() || UNTITLED, onclick: () => this.#events.onNavigate(child.id) }));
    this.#children.replaceChildren(...children,
      h('button', { class: 'new', textContent: '+ sub-ideia', onclick: () => this.#events.onAddChild(this.#id) }));
    this.#renderConnections();
    this.#renderPlace();
  }

  #renderDone(idea) {
    this.#done.textContent = idea.doneAt ? 'reabrir' : '✓ completo';
    this.#done.title = idea.doneAt ? 'volta a aparecer no mapa e na lista' : 'some do mapa e da lista, mas fica no histórico';
    this.#done.classList.toggle('is-done', Boolean(idea.doneAt));
    this.#doneNote.hidden = !idea.doneAt;
    this.#doneNote.textContent = idea.doneAt ? `✓ completa em ${formatDay(idea.doneAt)}` : '';
    const done = this.#garden.completedWithin(this.#id);
    this.#history.hidden = !done.length;
    this.#history.replaceChildren(
      h('h3', { textContent: `completas · ${done.length}` }),
      h('div', { class: 'history-list' }, done.map(item => h('button', { onclick: () => this.#events.onNavigate(item.id) },
        h('span', { textContent: `✓ ${item.title.trim() || UNTITLED}` }),
        h('small', { textContent: [formatDay(item.doneAt), this.#relativePath(item)].filter(Boolean).join(' · ') })))));
  }

  // Caminho da ideia completa a partir deste card (vazio se for filha direta).
  #relativePath(item) {
    const chain = this.#garden.ancestors(item.id);
    const start = chain.findIndex(ancestor => ancestor.id === this.#id);
    return chain.slice(start + 1).map(ancestor => ancestor.title.trim() || UNTITLED).join(' / ');
  }

  #toggleDone() {
    const done = !this.#idea().doneAt;
    this.#garden.setDone(this.#id, done);
    this.#events.onNotice?.(done ? 'completa: saiu do mapa e foi para o histórico' : 'reaberta: voltou para o mapa');
  }

  #renderPlace() {
    const parent = this.#garden.get(this.#idea().parentId);
    const current = parent
      ? h('button', { textContent: parent.title.trim() || UNTITLED, title: this.#pathOf(parent), onclick: () => this.#events.onNavigate(parent.id) })
      : h('span', { class: 'place-root', textContent: 'jardim (direto no centro)' });
    this.#place.replaceChildren(current,
      h('button', { class: 'new', textContent: 'mover para…', onclick: () => this.#toggleMover() }));
  }

  #toggleMover() {
    if (this.#mover.childElementCount) {
      this.#mover.replaceChildren();
      return;
    }
    const id = this.#id;
    const list = h('div', { class: 'link-list' });
    const candidates = this.#garden.descendantIds(null).slice(1)
      .map(otherId => this.#garden.get(otherId))
      .filter(other => other && this.#garden.canMove(id, other.id));
    const move = parentId => {
      this.#mover.replaceChildren();
      if (this.#garden.move(id, parentId)) this.#events.onMoved?.(id, parentId);
    };
    const fill = query => {
      const term = query.trim().toLowerCase();
      const matches = candidates.filter(other => !term || (other.title || UNTITLED).toLowerCase().includes(term));
      const root = this.#garden.canMove(id, null) && (!term || 'jardim'.includes(term))
        ? [h('button', { onclick: () => move(null) }, h('span', { textContent: 'jardim' }), h('small', { textContent: 'vira uma ideia principal' }))]
        : [];
      list.replaceChildren(...root, ...matches.map(other => h('button', { onclick: () => move(other.id) },
        h('span', { textContent: other.title.trim() || UNTITLED }), h('small', { textContent: this.#pathOf(other, false) }))));
      if (!list.childElementCount) list.append(h('p', { class: 'muted-note', textContent: 'nenhuma ideia encontrada' }));
    };
    const search = h('input', { type: 'search', placeholder: 'mover para dentro de…', oninput: event => fill(event.target.value) });
    fill('');
    this.#mover.replaceChildren(h('div', { class: 'picker' }, h('div', { class: 'picker-head' }, search), list));
    requestAnimationFrame(() => search.focus());
  }

  #renderConnections() {
    const chips = this.#garden.connectionsOf(this.#id).map(other => h('span', { class: 'link-chip' },
      h('button', { textContent: other.title.trim() || UNTITLED, title: this.#pathOf(other), onclick: () => this.#events.onNavigate(other.id) }),
      h('button', { class: 'unlink', textContent: '×', 'aria-label': 'Desconectar', onclick: () => this.#garden.disconnect(this.#id, other.id) })));
    this.#connections.replaceChildren(...chips,
      h('button', { class: 'new', textContent: '+ conectar', onclick: () => this.#toggleLinker() }));
  }

  #toggleLinker() {
    if (this.#linker.childElementCount) {
      this.#linker.replaceChildren();
      return;
    }
    const list = h('div', { class: 'link-list' });
    const linked = new Set(this.#garden.connectionsOf(this.#id).map(other => other.id));
    const candidates = this.#garden.descendantIds(null).slice(1)
      .map(id => this.#garden.get(id))
      .filter(other => other && other.id !== this.#id && !linked.has(other.id));
    const fill = query => {
      const term = query.trim().toLowerCase();
      const matches = candidates.filter(other => !term || (other.title || UNTITLED).toLowerCase().includes(term));
      list.replaceChildren(...matches.map(other => h('button', {
        onclick: () => {
          this.#garden.connect(this.#id, other.id);
          this.#linker.replaceChildren();
        }
      }, h('span', { textContent: other.title.trim() || UNTITLED }), h('small', { textContent: this.#pathOf(other, false) }))));
      if (!matches.length) list.append(h('p', { class: 'muted-note', textContent: 'nenhuma ideia encontrada' }));
    };
    const search = h('input', { type: 'search', placeholder: 'buscar ideia para conectar…', oninput: event => fill(event.target.value) });
    fill('');
    this.#linker.replaceChildren(h('div', { class: 'picker' }, h('div', { class: 'picker-head' }, search), list));
    requestAnimationFrame(() => search.focus());
  }

  #pathOf(idea, includeSelf = true) {
    const names = this.#garden.ancestors(idea.id).map(ancestor => ancestor.title.trim() || UNTITLED);
    if (includeSelf) names.push(idea.title.trim() || UNTITLED);
    return names.join(' / ');
  }

  async #delete() {
    const idea = this.#idea();
    const nested = this.#garden.descendantIds(idea.id).length - 1;
    const name = idea.title.trim() || UNTITLED;
    const message = nested ? `Excluir "${name}" e ${nested} sub-ideia(s)?` : `Excluir "${name}"?`;
    if (!confirm(message)) return;
    this.#id = null;
    this.#hide();
    await this.#garden.remove(idea.id);
  }
}
