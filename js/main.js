import { config } from './config.js';
import { Garden } from './garden.js';
import { MapView } from './map-view.js';
import { CardView } from './card-view.js';
import { ListView } from './list-view.js';
import { BoardView } from './board-view.js';
import { LocalStore } from './stores/local-store.js';
import { h } from './dom.js';

const $ = id => document.getElementById(id);
const ZOOM_STEP = 1.2;
const TOAST_DURATION = 2600;
const UNDO_WINDOW = 6000;
const UNTITLED = 'sem título';
const FOCUS_ROUTE = /^#\/ideia\/([\w-]+)$/;
const VIEW_KEY = 'jardim:view';
const BOARD_ROUTE = '#/quadro';
const COMPACT_WIDTH = 640;

const toast = (() => {
  let timer = 0;
  return message => {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), TOAST_DURATION);
  };
})();

async function connect() {
  if (!config.supabaseUrl) return { store: new LocalStore(), signOut: null };
  const [{ Auth }, { SupabaseStore }] = await Promise.all([import('./auth.js'), import('./stores/supabase-store.js')]);
  const auth = new Auth(config);
  const user = (await auth.currentUser()) ?? (await askForLogin(auth));
  return { store: new SupabaseStore(auth.client, user.id), signOut: () => auth.signOut() };
}

function askForLogin(auth) {
  const screen = $('login');
  const form = $('loginForm');
  const error = $('loginError');
  const submit = form.querySelector('button');
  screen.hidden = false;
  form.elements.email.focus();
  return new Promise(resolve => {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      try {
        const user = await auth.signIn(form.elements.email.value, form.elements.code.value);
        screen.hidden = true;
        resolve(user);
      } catch {
        error.textContent = 'email ou código inválido';
        form.elements.code.select();
      } finally {
        submit.disabled = false;
      }
    });
  });
}

async function start() {
  const { store, signOut } = await connect();
  const garden = new Garden(store, toast);
  $('app').hidden = false;

  const openIdea = id => {
    card.open(id);
    map.select(id);
    list.select(id);
  };

  const focusFromUrl = () => location.hash.match(FOCUS_ROUTE)?.[1] ?? null;

  const goTo = id => {
    if (id === map.focus && !board.active) return;
    history.pushState(null, '', id ? `#/ideia/${id}` : location.pathname + location.search);
    route();
  };

  const route = () => {
    const onBoard = location.hash === BOARD_ROUTE;
    if (onBoard !== board.active) showBoard(onBoard);
    if (onBoard) return;
    let id = focusFromUrl();
    if (id && !garden.get(id)) {
      history.replaceState(null, '', location.pathname + location.search);
      id = null;
    }
    if (id === map.focus) return;
    clearUndo();
    card.close();
    map.setFocus(id);
    list.setFocus(id);
    updateChrome();
  };

  const updateChrome = () => {
    $('addRoot').hidden = board.active;
    $('viewToggle').hidden = board.active;
    $('boardToggle').classList.toggle('on', board.active);
    $('boardToggle').setAttribute('aria-label', board.active ? 'Voltar ao jardim' : 'Abrir o quadro');
    $('boardToggle').title = board.active ? 'voltar ao jardim' : 'quadro';
    if (board.active) {
      $('trail').replaceChildren(h('i', { textContent: '/' }), h('b', { textContent: 'quadro' }));
      $('home').disabled = false;
      $('back').hidden = false;
      $('empty').hidden = true;
      document.title = 'quadro · jardim';
      return;
    }
    const focus = map.focus ? garden.get(map.focus) : null;
    const name = idea => idea.title.trim() || UNTITLED;
    const path = focus ? [...garden.ancestors(focus.id), focus] : [];
    $('trail').replaceChildren(...path.flatMap((idea, i) => [
      h('i', { textContent: '/' }),
      i === path.length - 1
        ? h('b', { textContent: name(idea) })
        : h('button', { textContent: name(idea), onclick: () => goTo(idea.id) })
    ]));
    $('home').disabled = !focus;
    $('back').hidden = !focus;
    $('addRoot').textContent = focus ? '+ sub-ideia' : '+ ideia';
    $('organize').setAttribute('aria-label', focus ? 'Organizar esta ideia' : 'Organizar o jardim');
    $('empty').textContent = focus ? 'ainda sem sub-ideias. use + sub-ideia para criar' : 'clique no centro ou em + ideia para plantar a primeira';
    $('empty').hidden = list.active || garden.openChildrenOf(focus?.id ?? null).length > 0;
    document.title = focus ? `${name(focus)} · jardim` : 'jardim';
  };

  let undo = null;
  const clearUndo = () => {
    clearTimeout(undo?.timer);
    undo = null;
    $('organize').classList.remove('undo');
  };
  const organize = () => {
    if (undo) {
      garden.editMany(undo.previous);
      clearUndo();
      map.refit();
      return;
    }
    const previous = map.organize();
    if (!previous.length) return toast('já está organizado');
    toast(map.focus ? 'ideia organizada' : 'jardim organizado');
    undo = { previous, timer: setTimeout(clearUndo, UNDO_WINDOW) };
    $('organize').classList.add('undo');
  };

  const announceMove = (id, parentId) => {
    clearUndo();
    const parent = garden.get(parentId);
    toast(parent ? `movida para dentro de "${parent.title.trim() || UNTITLED}"` : 'virou uma ideia principal');
    if (map.focus && !garden.descendantIds(map.focus).includes(id)) card.close();
  };

  const addIdea = async parentId => {
    const idea = await garden.add(parentId);
    if (!idea) return;
    card.open(idea.id, { focusTitle: true });
    map.select(idea.id);
    list.select(idea.id);
    map.reveal(idea.id);
  };

  const map = new MapView($('map'), garden, {
    onSelect: openIdea,
    onAdd: addIdea,
    onBackground: () => card.close(),
    onMoved: announceMove,
    onFocus: goTo,
    coveredFrom: () => ($('card').classList.contains('open') ? $('card').offsetLeft : null)
  });

  const list = new ListView($('list'), garden, {
    onSelect: openIdea,
    onAdd: addIdea,
    onFocus: goTo,
    onReveal: id => {
      goTo(garden.get(id)?.parentId ?? null);
      openIdea(id);
    }
  });

  let viewMode = 'map';
  const setView = mode => {
    viewMode = mode;
    const asList = mode === 'list';
    localStorage.setItem(VIEW_KEY, mode);
    $('map').hidden = board.active || asList;
    $('list').hidden = board.active || !asList;
    document.querySelector('.zoom').hidden = board.active || asList;
    $('viewToggle').classList.toggle('on-list', asList);
    $('viewToggle').setAttribute('aria-label', asList ? 'Ver no mapa' : 'Ver em lista');
    $('viewToggle').title = asList ? 'ver no mapa' : 'ver em lista';
    if (board.active) {
      // nada a redesenhar: o quadro cobre a tela
    } else if (asList) list.render();
    else map.refit();
    updateChrome();
  };

  const board = new BoardView($('board'), store, { onError: toast, onNotice: toast });
  let gardenUrl = location.pathname + location.search;

  const showBoard = on => {
    clearUndo();
    card.close();
    document.body.classList.toggle('on-board', on);
    if (on) board.open();
    else board.close();
    setView(viewMode);
  };

  const toggleBoard = () => {
    if (board.active) {
      history.pushState(null, '', gardenUrl);
    } else {
      gardenUrl = location.pathname + location.search + location.hash;
      history.pushState(null, '', BOARD_ROUTE);
    }
    route();
  };

  const card = new CardView($('card'), garden, {
    onNavigate: openIdea,
    onAddChild: addIdea,
    onFocus: goTo,
    focused: () => map.focus,
    onMoved: announceMove,
    onClose: () => {
      map.select(null);
      list.select(null);
    },
    onError: toast,
    onNotice: toast
  });

  garden.subscribe(updateChrome);

  $('addRoot').addEventListener('click', () => addIdea(map.focus));
  $('viewToggle').addEventListener('click', () => setView(list.active ? 'map' : 'list'));
  $('boardToggle').addEventListener('click', toggleBoard);
  $('home').addEventListener('click', () => goTo(null));
  $('back').addEventListener('click', () => (board.active ? toggleBoard() : goTo(null)));
  $('organize').addEventListener('click', organize);
  addEventListener('popstate', route);
  addEventListener('hashchange', route);
  $('zoomIn').addEventListener('click', () => map.zoom(ZOOM_STEP));
  $('zoomOut').addEventListener('click', () => map.zoom(1 / ZOOM_STEP));
  $('zoomFit').addEventListener('click', () => map.fit());
  const syncCompact = () => {
    $('compactToggle').classList.toggle('on', map.compact);
    $('compactToggle').setAttribute('aria-pressed', String(map.compact));
    $('compactToggle').title = map.compact ? 'ver mapa completo' : 'visão encurtada';
  };
  $('compactToggle').addEventListener('click', () => {
    map.setCompact(!map.compact);
    syncCompact();
    toast(map.compact ? 'visão encurtada' : 'mapa completo');
  });
  syncCompact();
  $('modeBadge').hidden = store.mode !== 'local';

  if (signOut) {
    $('logout').hidden = false;
    $('logout').addEventListener('click', async () => {
      await Promise.all([garden.flush(), board.flush()]);
      await signOut();
      location.reload();
    });
  }

  addEventListener('keydown', event => {
    if (event.key === 'Escape') card.close();
  });
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      garden.flush();
      board.flush();
    }
  });

  setView(localStorage.getItem(VIEW_KEY) ?? (innerWidth < COMPACT_WIDTH ? 'list' : 'map'));
  await garden.load();
  route();
  map.render();
}

start();
