import { h, formatDay } from './dom.js';
import { toneLevel } from './map-layout.js';
import { colorHex, readableTextOn, toneHex } from './palette.js';
import { iconSvg } from './icons.js';

const UNTITLED = 'sem título';
const SEARCH_LIMIT = 60;
const PREVIEW_LENGTH = 90;

const name = idea => idea.title.trim() || UNTITLED;
const fold = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Modo lista: o jardim como pastas. Cada ideia com sub-ideias é uma pasta
// (tocar entra nela); uma ideia sem sub-ideias abre direto o card.
export class ListView {
  #el;
  #garden;
  #events;
  #search;
  #rows;
  #focus = null;
  #selected = null;
  #query = '';
  #showDone = false;
  #frame = 0;

  constructor(el, garden, events) {
    this.#el = el;
    this.#garden = garden;
    this.#events = events;
    this.#search = h('input', {
      type: 'search',
      class: 'list-search',
      placeholder: 'buscar no jardim…',
      'aria-label': 'Buscar no jardim',
      oninput: event => {
        this.#query = event.target.value;
        this.render();
      }
    });
    this.#rows = h('div', { class: 'list-rows' });
    el.append(h('div', { class: 'list-inner' }, this.#search, this.#rows));
    garden.subscribe(() => this.render());
  }

  get active() {
    return !this.#el.hidden;
  }

  setFocus(id) {
    this.#focus = id;
    this.#el.scrollTop = 0;
    this.render();
  }

  select(id) {
    this.#selected = id;
    this.#rows.querySelectorAll('.row').forEach(row => row.classList.toggle('selected', row.dataset.id === id));
  }

  render() {
    if (!this.active) return;
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#draw());
  }

  #draw() {
    const query = fold(this.#query.trim());
    this.#rows.replaceChildren(...(query ? this.#results(query) : this.#folder()));
  }

  #folder() {
    const focus = this.#focus ? this.#garden.get(this.#focus) : null;
    const children = this.#garden.openChildrenOf(this.#focus);
    const rows = [];
    if (focus) rows.push(this.#about(focus));
    rows.push(...children.map(idea => this.#row(idea)));
    if (!children.length) {
      rows.push(h('p', { class: 'list-empty', textContent: focus ? 'ainda sem sub-ideias' : 'nenhuma ideia ainda' }));
    }
    rows.push(h('button', { class: 'row new', textContent: focus ? '+ sub-ideia' : '+ ideia', onclick: () => this.#events.onAdd(this.#focus) }));
    rows.push(...this.#history());
    return rows;
  }

  // Histórico da pasta: o que foi completado aqui dentro, em qualquer nível.
  #history() {
    const done = this.#garden.completedWithin(this.#focus);
    if (!done.length) return [];
    const toggle = h('button', {
      class: `history-toggle${this.#showDone ? ' open' : ''}`,
      textContent: `✓ completas · ${done.length}`,
      onclick: () => {
        this.#showDone = !this.#showDone;
        this.render();
      }
    });
    return [toggle, ...(this.#showDone ? done.map(idea => this.#row(idea, { withPath: true })) : [])];
  }

  // A própria pasta aberta, no topo: tocar abre o card dela.
  #about(idea) {
    const preview = this.#preview(idea);
    return h('button', { class: `about${idea.id === this.#selected ? ' selected' : ''}`, onclick: () => this.#events.onSelect(idea.id) },
      h('span', { class: 'about-title', textContent: name(idea) }),
      h('span', { class: 'about-note', textContent: preview || 'abrir o card desta ideia' }),
      h('span', { class: 'about-open', textContent: 'abrir card' }));
  }

  #results(query) {
    const matches = [];
    for (const idea of this.#all()) {
      const text = fold([idea.title, ...idea.blocks.map(block => block.value ?? block.url ?? '')].join(' '));
      if (text.includes(query)) matches.push(idea);
      if (matches.length >= SEARCH_LIMIT) break;
    }
    if (!matches.length) return [h('p', { class: 'list-empty', textContent: 'nada encontrado' })];
    return matches.map(idea => this.#row(idea, { withPath: true }));
  }

  * #all() {
    const stack = [...this.#garden.roots()].reverse();
    while (stack.length) {
      const idea = stack.pop();
      yield idea;
      stack.push(...[...this.#garden.childrenOf(idea.id)].reverse());
    }
  }

  #row(idea, { withPath = false } = {}) {
    const count = this.#garden.openChildrenOf(idea.id).length;
    const folder = this.#garden.childrenOf(idea.id).length > 0 && !withPath && !idea.doneAt;
    const hex = colorHex(idea.color);
    const fill = hex ? toneHex(hex, toneLevel(this.#garden, idea.id)) : null;
    const mark = h('span', { class: `mark${fill ? ' filled' : ''}` });
    if (fill) {
      mark.style.setProperty('--fill', fill);
      mark.style.setProperty('--ink', readableTextOn(fill));
    }
    mark.innerHTML = idea.icon ? iconSvg(idea.icon, 16) : '';
    const path = withPath ? this.#garden.ancestors(idea.id).map(name).join(' / ') : '';
    const place = withPath ? path || 'ideia principal' : this.#preview(idea);
    const note = idea.doneAt ? [`completa em ${formatDay(idea.doneAt)}`, place].filter(Boolean).join(' · ') : place;
    const body = h('span', { class: 'row-body' },
      h('span', { class: `row-title${idea.title.trim() ? '' : ' untitled'}`, textContent: name(idea) }),
      note ? h('span', { class: 'row-note', textContent: note }) : null);
    const open = () => {
      if (idea.doneAt) return this.#events.onSelect(idea.id);
      if (withPath) {
        this.#query = this.#search.value = '';
        return this.#events.onReveal(idea.id);
      }
      if (folder) return this.#events.onFocus(idea.id);
      this.#events.onSelect(idea.id);
    };
    const row = h('div', { class: `row${idea.id === this.#selected ? ' selected' : ''}${idea.doneAt ? ' done' : ''}` },
      h('button', { class: 'row-main', onclick: open, 'aria-label': folder ? `Abrir pasta ${name(idea)}` : `Abrir ${name(idea)}` },
        mark, body,
        folder && count ? h('span', { class: 'count', textContent: String(count) }) : null,
        folder ? h('span', { class: 'chevron', textContent: '›' }) : null),
      folder ? h('button', { class: 'row-card', textContent: '⋯', title: 'abrir o card', 'aria-label': `Abrir o card de ${name(idea)}`, onclick: () => this.#events.onSelect(idea.id) }) : null);
    row.dataset.id = idea.id;
    return row;
  }

  #preview(idea) {
    const text = idea.blocks.find(block => block.type === 'text' && block.value?.trim())?.value.trim().replace(/\s+/g, ' ');
    if (text) return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text;
    const links = idea.blocks.filter(block => block.type === 'link').length;
    const images = idea.blocks.filter(block => block.type === 'image').length;
    return [links && `${links} link${links > 1 ? 's' : ''}`, images && `${images} imagem${images > 1 ? 'ns' : ''}`].filter(Boolean).join(' · ');
  }
}
