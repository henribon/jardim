const STORAGE_KEY = 'jardim:ideas';
const BOARD_KEY = 'jardim:board';
const REFS_KEY = 'jardim:refs';

export function readLocalRefs() {
  try {
    return JSON.parse(localStorage.getItem(REFS_KEY));
  } catch {
    return null;
  }
}

export function writeLocalRefs(refs) {
  localStorage.setItem(REFS_KEY, JSON.stringify(refs));
}

export function clearLocalRefs() {
  localStorage.removeItem(REFS_KEY);
}

export function readLocalBoard() {
  try {
    return JSON.parse(localStorage.getItem(BOARD_KEY));
  } catch {
    return null;
  }
}

export function clearLocalBoard() {
  localStorage.removeItem(BOARD_KEY);
}

export function writeLocalBoard(board) {
  localStorage.setItem(BOARD_KEY, JSON.stringify(board));
}

export class LocalStore {
  get mode() {
    return 'local';
  }

  async list() {
    return this.#read();
  }

  async create(draft) {
    const idea = { id: crypto.randomUUID(), ...draft };
    this.#write([...this.#read(), idea]);
    return { ...idea };
  }

  async update(id, patch) {
    this.#write(this.#read().map(idea => (idea.id === id ? { ...idea, ...patch } : idea)));
  }

  async remove(ids) {
    const removed = new Set(ids);
    this.#write(this.#read().filter(idea => !removed.has(idea.id)));
  }

  async removeImages() {}

  async uploadImage(blob) {
    return { type: 'image', src: await toDataUrl(blob) };
  }

  async imageUrl(block) {
    return block.src;
  }

  async loadBoard() {
    return readLocalBoard();
  }

  async saveBoard(board) {
    writeLocalBoard(board);
  }

  async loadRefs() {
    return readLocalRefs();
  }

  async saveRefs(refs) {
    writeLocalRefs(refs);
  }

  #read() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
    } catch {
      return [];
    }
  }

  #write(ideas) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ideas));
  }
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
