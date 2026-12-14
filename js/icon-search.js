import { h } from './dom.js';

// Busca de ícones e logos para o quadro, pela API pública do Iconify
// (https://iconify.design): mais de 200 mil ícones abertos, incluindo logos de
// marcas (coleções "logos" e "simple-icons") e emojis. Não precisa de chave.

const API = 'https://api.iconify.design';
const SEARCH_LIMIT = 96;
const SEARCH_DELAY = 300;
const PREVIEW_COLOR = '#f4f1ea';
const SVG_SIDE = 512;

const FILTERS = {
  all: { label: 'tudo', prefixes: null },
  logos: { label: 'logos', prefixes: 'logos,simple-icons,devicon,skill-icons' },
  icons: { label: 'ícones', prefixes: 'lucide,mdi,ph,tabler,material-symbols,ri,bi,heroicons,fa6-solid,fa6-brands' },
  emoji: { label: 'emoji', prefixes: 'fluent-emoji-flat,noto,twemoji,openmoji' }
};

const SUGGESTIONS = ['instagram', 'whatsapp', 'spotify', 'github', 'coração', 'estrela', 'casa', 'planta'];

// Algumas palavras comuns em português, porque a busca do Iconify é em inglês.
const WORDS = {
  coração: 'heart', estrela: 'star', casa: 'home', planta: 'plant', flor: 'flower', árvore: 'tree', arvore: 'tree',
  folha: 'leaf', sol: 'sun', lua: 'moon', nuvem: 'cloud', chuva: 'rain', fogo: 'fire', água: 'water', agua: 'water',
  livro: 'book', música: 'music', musica: 'music', câmera: 'camera', camera: 'camera', foto: 'photo', telefone: 'phone',
  celular: 'smartphone', computador: 'computer', email: 'mail', mensagem: 'message', pessoa: 'person', usuário: 'user',
  usuario: 'user', grupo: 'group', calendário: 'calendar', calendario: 'calendar', relógio: 'clock', relogio: 'clock',
  dinheiro: 'money', carrinho: 'cart', loja: 'shop', presente: 'gift', ideia: 'lightbulb', lâmpada: 'lightbulb',
  lampada: 'lightbulb', seta: 'arrow', certo: 'check', erro: 'error', alerta: 'alert', busca: 'search', pesquisa: 'search',
  configurações: 'settings', configuracoes: 'settings', cadeado: 'lock', chave: 'key', mapa: 'map', localização: 'location',
  localizacao: 'location', carro: 'car', avião: 'airplane', aviao: 'airplane', bicicleta: 'bike', comida: 'food',
  café: 'coffee', cafe: 'coffee', gato: 'cat', cachorro: 'dog', pássaro: 'bird', passaro: 'bird', peixe: 'fish',
  sorriso: 'smile', rosto: 'face', mão: 'hand', mao: 'hand', olho: 'eye', lixo: 'trash', lápis: 'pencil', lapis: 'pencil',
  pasta: 'folder', arquivo: 'file', documento: 'document', imagem: 'image', vídeo: 'video', video: 'video',
  bandeira: 'flag', troféu: 'trophy', trofeu: 'trophy', foguete: 'rocket', raio: 'bolt', escudo: 'shield'
};

const translate = query => query.trim().toLowerCase().split(/\s+/).map(word => WORDS[word] ?? word).join(' ');

const iconUrl = (id, params = '') => {
  const [prefix, name] = id.split(':');
  return `${API}/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg${params}`;
};

// Limpa um svg (sem scripts, eventos ou links externos) e fixa um tamanho
// grande, para que fique nítido quando desenhado no quadro.
export function prepareSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return null;
  for (const node of root.querySelectorAll('script, foreignObject')) node.remove();
  for (const node of [root, ...root.querySelectorAll('*')]) {
    for (const attr of [...node.attributes]) {
      const name = attr.name.toLowerCase();
      const external = (name === 'href' || name === 'xlink:href') && !attr.value.startsWith('#') && !attr.value.startsWith('data:');
      if (name.startsWith('on') || external) node.removeAttribute(attr.name);
    }
  }
  const box = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  let w = box.length === 4 ? box[2] : parseFloat(root.getAttribute('width'));
  let height = box.length === 4 ? box[3] : parseFloat(root.getAttribute('height'));
  if (!(w > 0) || !(height > 0)) [w, height] = [1, 1];
  if (box.length !== 4) root.setAttribute('viewBox', `0 0 ${w} ${height}`);
  const ratio = Math.round((height / w) * 1000) / 1000;
  root.setAttribute('width', String(SVG_SIDE));
  root.setAttribute('height', String(Math.round(SVG_SIDE * ratio)));
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const svg = new XMLSerializer().serializeToString(root);
  return { svg, ratio, mono: svg.includes('currentColor') };
}

export class IconSearch {
  #events;
  #input;
  #results;
  #status;
  #files;
  #chips;
  #filter = 'all';
  #timer = 0;
  #request = null;
  #query = '';

  constructor(events) {
    this.#events = events;
    this.#input = h('input', {
      type: 'search',
      class: 'icons-input',
      placeholder: 'buscar ícone ou logo…',
      'aria-label': 'Buscar ícone ou logo',
      oninput: () => this.#schedule(),
      onkeydown: event => {
        event.stopPropagation();
        if (event.key === 'Escape') this.close();
        if (event.key === 'Enter') this.#search();
      }
    });
    this.#chips = Object.entries(FILTERS).map(([id, filter]) => h('button', {
      class: `chip${id === this.#filter ? ' on' : ''}`,
      type: 'button',
      textContent: filter.label,
      'data-filter': id,
      onclick: () => this.#setFilter(id)
    }));
    this.#files = h('input', {
      type: 'file',
      accept: 'image/*',
      multiple: true,
      hidden: true,
      onchange: event => {
        this.#events.onFiles(event.target.files);
        event.target.value = '';
      }
    });
    this.#status = h('p', { class: 'icons-status' });
    this.#results = h('div', { class: 'icons-grid' });
    this.el = h('div', { class: 'board-panel board-icons', hidden: true, role: 'dialog', 'aria-label': 'Ícones e imagens' },
      h('div', { class: 'icons-head' },
        this.#input,
        h('button', { class: 'tool', type: 'button', title: 'fechar', 'aria-label': 'Fechar', textContent: '×', onclick: () => this.close() })
      ),
      h('div', { class: 'icons-filters' }, ...this.#chips),
      this.#status,
      this.#results,
      h('div', { class: 'icons-foot' },
        h('button', { class: 'chip', type: 'button', textContent: '+ enviar imagem (png, jpg, svg…)', onclick: () => this.#files.click() }),
        this.#files,
        h('a', { class: 'icons-credit', href: 'https://icon-sets.iconify.design', target: '_blank', rel: 'noopener', textContent: 'ícones: Iconify' })
      )
    );
    this.#showSuggestions();
  }

  get open() {
    return !this.el.hidden;
  }

  toggle() {
    if (this.open) this.close();
    else this.show();
  }

  show() {
    this.el.hidden = false;
    this.#input.focus();
    this.#input.select();
  }

  close() {
    if (!this.open) return;
    this.el.hidden = true;
    this.#input.blur();
    this.#events.onClose?.();
  }

  #setFilter(id) {
    this.#filter = id;
    for (const chip of this.#chips) chip.classList.toggle('on', chip.dataset.filter === id);
    this.#query = '';
    this.#search();
  }

  #schedule() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#search(), SEARCH_DELAY);
  }

  #showSuggestions() {
    this.#status.textContent = 'experimente:';
    this.#results.replaceChildren(...SUGGESTIONS.map(word => h('button', {
      class: 'chip',
      type: 'button',
      textContent: word,
      onclick: () => {
        this.#input.value = word;
        this.#search();
      }
    })));
    this.#results.classList.add('words');
  }

  async #search() {
    clearTimeout(this.#timer);
    const typed = this.#input.value.trim();
    if (!typed) return this.#showSuggestions();
    const query = translate(typed);
    const key = `${this.#filter}:${query}`;
    if (key === this.#query) return;
    this.#query = key;
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.#status.textContent = 'buscando…';
    const params = new URLSearchParams({ query, limit: String(SEARCH_LIMIT) });
    const prefixes = FILTERS[this.#filter].prefixes;
    if (prefixes) params.set('prefixes', prefixes);
    try {
      const response = await fetch(`${API}/search?${params}`, { signal: request.signal });
      if (!response.ok) throw new Error(String(response.status));
      const { icons = [] } = await response.json();
      if (request !== this.#request) return;
      this.#render(icons, typed);
    } catch (error) {
      if (error.name === 'AbortError') return;
      this.#query = '';
      this.#status.textContent = 'não foi possível buscar agora. confira a internet e tente de novo.';
      this.#results.replaceChildren();
    }
  }

  #render(icons, typed) {
    this.#results.classList.remove('words');
    this.#status.textContent = icons.length
      ? `${icons.length}${icons.length >= SEARCH_LIMIT ? '+' : ''} para “${typed}”. toque para colocar no quadro`
      : `nada para “${typed}”. tente outra palavra (em inglês costuma achar mais)`;
    const preview = `?color=${encodeURIComponent(PREVIEW_COLOR)}`;
    this.#results.replaceChildren(...icons.map(id => h('button', {
      class: 'icon-option',
      type: 'button',
      title: id,
      'aria-label': id,
      onclick: event => this.#pick(id, event.currentTarget)
    }, h('img', { src: iconUrl(id, preview), alt: '', loading: 'lazy', width: 28, height: 28 }))));
  }

  async #pick(id, button) {
    button.classList.add('busy');
    try {
      const response = await fetch(iconUrl(id));
      if (!response.ok) throw new Error(String(response.status));
      const icon = prepareSvg(await response.text());
      if (!icon) throw new Error('svg inválido');
      this.#events.onPick({ ...icon, name: id.replace(':', '-') });
    } catch {
      this.#events.onError('não foi possível trazer esse ícone');
    } finally {
      button.classList.remove('busy');
    }
  }
}
