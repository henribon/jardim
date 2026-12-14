const TABLE = 'ideas';
const BUCKET = 'ideas';
const BOARDS = 'boards';
const REFS = 'refs';
const FIELDS = ['id', 'parentId', 'title', 'blocks', 'position', 'color', 'icon', 'offsetX', 'offsetY', 'links', 'doneAt'];
const SIGNED_URL_TTL = 3600;
const RENEW_MARGIN_MS = 60_000;

const toColumn = field => field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

const toIdea = row => Object.fromEntries(FIELDS.filter(field => toColumn(field) in row).map(field => [field, row[toColumn(field)]]));

const toRow = idea => Object.fromEntries(Object.entries(idea).map(([field, value]) => [toColumn(field), value]));

export class SupabaseStore {
  #client;
  #userId;
  #urls = new Map();

  constructor(client, userId) {
    this.#client = client;
    this.#userId = userId;
  }

  get mode() {
    return 'cloud';
  }

  async list() {
    const { data, error } = await this.#client.from(TABLE).select('*').order('position');
    if (error) throw error;
    return data.map(toIdea);
  }

  async create(draft) {
    const { data, error } = await this.#client.from(TABLE).insert(toRow(draft)).select('*').single();
    if (error) throw error;
    return toIdea(data);
  }

  async update(id, patch) {
    const { error } = await this.#client.from(TABLE).update({ ...toRow(patch), updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
  }

  async remove(ids) {
    const { error } = await this.#client.from(TABLE).delete().in('id', ids);
    if (error) throw error;
  }

  async removeImages(blocks) {
    const paths = blocks.map(block => block.path).filter(Boolean);
    if (!paths.length) return;
    const { error } = await this.#client.storage.from(BUCKET).remove(paths);
    if (error) throw error;
    paths.forEach(path => this.#urls.delete(path));
  }

  async uploadImage(blob) {
    const extension = blob.type.split('/')[1]?.replace('svg+xml', 'svg') || 'jpg';
    const path = `${this.#userId}/${crypto.randomUUID()}.${extension}`;
    const { error } = await this.#client.storage.from(BUCKET).upload(path, blob, { contentType: blob.type });
    if (error) throw error;
    return { type: 'image', path };
  }

  async imageUrl({ path }) {
    const cached = this.#urls.get(path);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
    const { data, error } = await this.#client.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL);
    if (error) throw error;
    this.#urls.set(path, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_TTL * 1000 - RENEW_MARGIN_MS });
    return data.signedUrl;
  }

  async loadBoard() {
    const { data, error } = await this.#client.from(BOARDS).select('data').eq('user_id', this.#userId).maybeSingle();
    if (error) throw error;
    return data?.data ?? null;
  }

  async saveBoard(board) {
    const { error } = await this.#client.from(BOARDS).upsert({ user_id: this.#userId, data: board, updated_at: new Date().toISOString() });
    if (error) throw error;
  }

  async loadRefs() {
    const { data, error } = await this.#client.from(REFS).select('data').eq('user_id', this.#userId).maybeSingle();
    if (error) throw error;
    return data?.data ?? null;
  }

  async saveRefs(refs) {
    const { error } = await this.#client.from(REFS).upsert({ user_id: this.#userId, data: refs, updated_at: new Date().toISOString() });
    if (error) throw error;
  }
}
