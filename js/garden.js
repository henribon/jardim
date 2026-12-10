const SAVE_DELAY = 500;

const DEFAULTS = { title: '', blocks: [], color: null, icon: null, offsetX: 0, offsetY: 0, links: [], doneAt: null };

const withDefaults = idea => {
  const merged = { ...DEFAULTS, ...idea, parentId: idea.parentId ?? null };
  for (const [field, fallback] of Object.entries(DEFAULTS)) merged[field] ??= fallback;
  return merged;
};

export class Garden {
  #store;
  #onError;
  #ideas = new Map();
  #children = new Map();
  #listeners = new Set();
  #timers = new Map();
  #dirty = new Map();

  constructor(store, onError) {
    this.#store = store;
    this.#onError = onError;
  }

  get size() {
    return this.#ideas.size;
  }

  async load() {
    const ideas = await this.#guard(() => this.#store.list(), 'não foi possível carregar o jardim');
    this.#ideas = new Map((ideas ?? []).map(idea => [idea.id, withDefaults(idea)]));
    this.#changed();
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get(id) {
    return this.#ideas.get(id);
  }

  roots() {
    return this.childrenOf(null);
  }

  childrenOf(parentId) {
    return this.#children.get(parentId) ?? [];
  }

  ancestors(id) {
    const chain = [];
    let current = this.get(id);
    while (current?.parentId) {
      current = this.get(current.parentId);
      if (current) chain.unshift(current);
    }
    return chain;
  }

  // Sub-ideias que ainda aparecem no mapa e na lista (as completas ficam de fora).
  openChildrenOf(parentId) {
    return this.childrenOf(parentId).filter(child => !child.doneAt);
  }

  openDescendantCount(id) {
    return this.openChildrenOf(id).reduce((sum, child) => sum + 1 + this.openDescendantCount(child.id), 0);
  }

  // Histórico: tudo que foi completado dentro desta ideia (em qualquer nível),
  // do mais recente para o mais antigo. Com null, o jardim inteiro.
  completedWithin(id) {
    return this.descendantIds(id).slice(1)
      .map(descendantId => this.get(descendantId))
      .filter(idea => idea?.doneAt)
      .sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  }

  setDone(id, done) {
    this.edit(id, { doneAt: done ? new Date().toISOString() : null });
  }

  descendantIds(id) {
    const ids = [id];
    for (let i = 0; i < ids.length; i++) this.childrenOf(ids[i]).forEach(child => ids.push(child.id));
    return ids;
  }

  isBlank(id) {
    const idea = this.get(id);
    return Boolean(idea) && !idea.title.trim() && !idea.blocks.length && !idea.icon && !this.childrenOf(id).length;
  }

  connectionsOf(id) {
    const idea = this.get(id);
    if (!idea) return [];
    const ids = new Set(idea.links.filter(linked => this.#ideas.has(linked)));
    for (const other of this.#ideas.values()) if (other.links.includes(id)) ids.add(other.id);
    ids.delete(id);
    return [...ids].map(linked => this.get(linked));
  }

  connections() {
    const pairs = new Map();
    for (const idea of this.#ideas.values()) {
      for (const linked of idea.links) {
        if (!this.#ideas.has(linked) || linked === idea.id) continue;
        const key = [idea.id, linked].sort().join('|');
        pairs.set(key, [idea.id, linked]);
      }
    }
    return [...pairs.values()];
  }

  connect(id, otherId) {
    const idea = this.get(id);
    if (!idea || id === otherId || this.connectionsOf(id).some(other => other.id === otherId)) return;
    this.edit(id, { links: [...idea.links, otherId] });
  }

  disconnect(id, otherId) {
    [[id, otherId], [otherId, id]].forEach(([from, to]) => {
      const idea = this.get(from);
      if (idea?.links.includes(to)) this.edit(from, { links: idea.links.filter(linked => linked !== to) });
    });
  }

  async add(parentId = null) {
    const color = this.get(parentId)?.color ?? null;
    const draft = { parentId, title: '', blocks: [], position: Date.now(), ...(color && { color }) };
    const idea = await this.#guard(() => this.#store.create(draft), 'não foi possível criar a ideia');
    if (!idea) return null;
    this.#ideas.set(idea.id, withDefaults(idea));
    this.#changed();
    return this.get(idea.id);
  }

  edit(id, patch) {
    const idea = this.get(id);
    if (!idea) return;
    Object.assign(idea, patch);
    const fields = this.#dirty.get(id) ?? new Set();
    Object.keys(patch).forEach(field => fields.add(field));
    this.#dirty.set(id, fields);
    this.#emit();
    this.#scheduleSave(id);
  }

  editMany(changes) {
    const previous = [];
    for (const { id, patch } of changes) {
      const idea = this.get(id);
      if (!idea) continue;
      previous.push({ id, patch: Object.fromEntries(Object.keys(patch).map(field => [field, idea[field]])) });
      Object.assign(idea, patch);
      const fields = this.#dirty.get(id) ?? new Set();
      Object.keys(patch).forEach(field => fields.add(field));
      this.#dirty.set(id, fields);
      this.#scheduleSave(id);
    }
    this.#changed();
    return previous;
  }

  canMove(id, parentId) {
    const idea = this.get(id);
    if (!idea || idea.parentId === parentId) return false;
    if (parentId === null) return true;
    return Boolean(this.get(parentId)) && !this.descendantIds(id).includes(parentId);
  }

  // Muda a ideia (com suas sub-ideias) de pai. Se a cor dela era herdada do pai
  // antigo, ela e os descendentes com essa mesma cor passam a herdar do novo.
  move(id, parentId) {
    if (!this.canMove(id, parentId)) return false;
    const idea = this.get(id);
    const oldColor = this.get(idea.parentId)?.color ?? null;
    const newColor = this.get(parentId)?.color ?? null;
    const recolor = oldColor && newColor && idea.color === oldColor && oldColor !== newColor;
    const changes = [{ id, patch: { parentId, position: Date.now(), offsetX: 0, offsetY: 0, ...(recolor && { color: newColor }) } }];
    if (recolor) {
      this.descendantIds(id).slice(1)
        .filter(childId => this.get(childId).color === oldColor)
        .forEach(childId => changes.push({ id: childId, patch: { color: newColor } }));
    }
    this.editMany(changes);
    return true;
  }

  async remove(id) {
    const ids = this.descendantIds(id);
    const blocks = ids.flatMap(ideaId => this.get(ideaId)?.blocks ?? []);
    ids.forEach(ideaId => {
      this.#cancelSave(ideaId);
      this.#dirty.delete(ideaId);
      this.#ideas.delete(ideaId);
    });
    this.#changed();
    this.#forgetLinks(new Set(ids));
    await this.#guard(() => this.#store.remove(ids), 'não foi possível excluir');
    this.discardImages(blocks);
  }

  discardImages(blocks) {
    const images = blocks.filter(block => block?.type === 'image');
    if (images.length) this.#guard(() => this.#store.removeImages(images));
  }

  uploadImage(blob) {
    return this.#store.uploadImage(blob);
  }

  imageUrl(block) {
    return this.#store.imageUrl(block);
  }

  flush() {
    return Promise.all([...this.#timers.keys()].map(id => {
      this.#cancelSave(id);
      return this.#save(id);
    }));
  }

  #forgetLinks(removed) {
    for (const idea of this.#ideas.values()) {
      if (idea.links.some(linked => removed.has(linked))) this.edit(idea.id, { links: idea.links.filter(linked => !removed.has(linked)) });
    }
  }

  #scheduleSave(id) {
    this.#cancelSave(id);
    this.#timers.set(id, setTimeout(() => this.#save(id), SAVE_DELAY));
  }

  #cancelSave(id) {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
  }

  #save(id) {
    this.#timers.delete(id);
    const idea = this.get(id);
    const fields = this.#dirty.get(id);
    this.#dirty.delete(id);
    if (!idea || !fields?.size) return Promise.resolve();
    const patch = Object.fromEntries([...fields].map(field => [field, idea[field]]));
    return this.#guard(() => this.#store.update(id, patch), 'não foi possível salvar');
  }

  #changed() {
    this.#reindex();
    this.#emit();
  }

  #reindex() {
    this.#children = new Map();
    for (const idea of this.#ideas.values()) {
      const siblings = this.#children.get(idea.parentId) ?? [];
      siblings.push(idea);
      this.#children.set(idea.parentId, siblings);
    }
    this.#children.forEach(siblings => siblings.sort((a, b) => a.position - b.position));
  }

  #emit() {
    this.#listeners.forEach(listener => listener());
  }

  async #guard(action, message) {
    try {
      return await action();
    } catch {
      if (message) this.#onError(message);
      return null;
    }
  }
}
