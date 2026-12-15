const TABLE = 'ideas';
const BUCKET = 'ideas';
const BOARDS = 'boards';
const REFS = 'refs';
const FIELDS = ['id', 'parentId', 'title', 'blocks', 'position', 'color', 'icon', 'offsetX', 'offsetY', 'links', 'doneAt'];
const SIGNED_URL_TTL = 3600;
const RENEW_MARGIN_MS = 60_000;
const MISSING_TABLE = new Set(['PGRST205', '42P01']);
// Sem a tabela no banco, o documento (quadro ou REF) vira um arquivo json no Storage,
// que já existe desde o schema.sql. Assim continua na nuvem e igual em todo aparelho.
const DOC_FOLDERS = { [BOARDS]: 'quadro', [REFS]: 'ref' };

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
    return this.#loadDoc(BOARDS);
  }

  async saveBoard(board) {
    await this.#saveDoc(BOARDS, board);
  }

  async loadRefs() {
    return this.#loadDoc(REFS);
  }

  async saveRefs(refs) {
    await this.#saveDoc(REFS, refs);
  }

  // Tabelas que não existem no banco: o documento vai para o Storage.
  #inFiles = new Set();

  async #loadDoc(table) {
    if (!this.#inFiles.has(table)) {
      const { data, error } = await this.#client.from(table).select('data').eq('user_id', this.#userId).maybeSingle();
      if (!error) return data?.data ?? null;
      if (!MISSING_TABLE.has(error.code)) throw error;
      this.#inFiles.add(table);
    }
    const [latest] = await this.#docFiles(table);
    if (!latest) return null;
    const { data, error } = await this.#client.storage.from(BUCKET).download(latest);
    if (error) throw error;
    return JSON.parse(await data.text());
  }

  async #saveDoc(table, doc) {
    if (!this.#inFiles.has(table)) {
      const { error } = await this.#client.from(table).upsert({ user_id: this.#userId, data: doc, updated_at: new Date().toISOString() });
      if (!error) return;
      if (!MISSING_TABLE.has(error.code)) throw error;
      this.#inFiles.add(table);
    }
    // Cada versão é um arquivo novo (o Storage daqui não deixa sobrescrever); depois as antigas saem.
    const name = `${String(Date.now()).padStart(15, '0')}-${crypto.randomUUID().slice(0, 8)}.json`;
    const path = `${this.#userId}/${DOC_FOLDERS[table]}/${name}`;
    const blob = new Blob([JSON.stringify(doc)], { type: 'application/json' });
    const { error } = await this.#client.storage.from(BUCKET).upload(path, blob, { contentType: 'application/json' });
    if (error) throw error;
    const old = (await this.#docFiles(table)).filter(file => file < path);
    if (old.length) await this.#client.storage.from(BUCKET).remove(old);
  }

  // Arquivos do documento, do mais novo para o mais antigo.
  async #docFiles(table) {
    const folder = `${this.#userId}/${DOC_FOLDERS[table]}`;
    const { data, error } = await this.#client.storage.from(BUCKET).list(folder, { limit: 100, sortBy: { column: 'name', order: 'desc' } });
    if (error) throw error;
    return data.filter(file => file.name.endsWith('.json')).map(file => `${folder}/${file.name}`).sort().reverse();
  }
}
