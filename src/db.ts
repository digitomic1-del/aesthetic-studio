import * as SQLite from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  documentRootUri,
  photosDirectory,
  safeDeletePhotoFile,
  safePersistPhoto,
  safePhotoUri,
  toSafeFile,
  toSafeFileUri,
} from './fileUri';

export interface Client { id: number; name: string; phone: string; notes: string }
export interface Supply { id: number; name: string; cost: number; uses_total: number; stock: number; min_stock: number }
export type PaymentMethod = 'efectivo' | 'transferencia' | 'mercadopago' | 'otro';
export interface CashMovement { id: number; kind: 'income' | 'expense'; amount: number; method: PaymentMethod; note: string; date: string; }
export interface RecipeItem { supply_id: number; name: string; uses: number; unit: number }
export interface ServiceFull { id: number; name: string; price: number; active: number; cost: number; recipe: RecipeItem[] }
export interface StaffMember { id: string; name: string; role_label: string; commission_percent: number; is_active: number; cloud_id: string | null; synced: number; created_at: string; }
export interface ClientPackage { id: string; client_id: number; client_name: string; package_name: string; service_name: string; total_sessions: number; used_sessions: number; price_paid: number; status: 'active' | 'completed' | 'cancelled'; cloud_id: string | null; synced: number; created_at: string; updated_at: string; }
export interface JobItem {
  id: number; client_id: number | null; client_name: string | null; date: string;
  photo: string | null; details: string; price: number; cost: number; voided: number; services: string;
  status: string; voided_at: string | null; catalog_item_id: string | null; catalog_skipped: number; request_id: string | null; payment_method: PaymentMethod;
  staff_id: string | null; staff_name: string; commission_percent: number; commission_amount: number;
}
export interface Settings { target: number; mode: 'priority' | 'percent'; pct: number }


/* ---------- Migraciones ----------
 * La versión del esquema se guarda en la base (PRAGMA user_version).
 * Para cambiar la estructura en el futuro: NO editar las migraciones existentes;
 * agregar una nueva al final de la lista (por ejemplo un ALTER TABLE ... ADD COLUMN).
 * Así las bases ya existentes en los celulares se actualizan sin perder datos.
 */
const MIGRATIONS: string[] = [
  // 1: esquema inicial (idempotente: no toca datos de instalaciones que ya lo tenían)
  `
CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT DEFAULT '', notes TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS supplies(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, cost REAL NOT NULL, uses_total REAL NOT NULL, stock REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS recipe(service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE, supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE, uses REAL NOT NULL, PRIMARY KEY(service_id, supply_id));
        CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, date TEXT NOT NULL, photo TEXT, details TEXT DEFAULT '', price REAL NOT NULL, cost REAL NOT NULL, voided INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS job_services(job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, service_id INTEGER, name TEXT NOT NULL, price REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS job_usage(job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE, uses REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
  `,
  // 2: turnos pendientes (status) y deshacer anulación (voided_at).
  // Además marca como "legacy_free" las instalaciones que ya existían antes de esta versión.
  `
  ALTER TABLE jobs ADD COLUMN status TEXT NOT NULL DEFAULT 'done';
  ALTER TABLE jobs ADD COLUMN voided_at TEXT;
  INSERT OR IGNORE INTO settings(key, value) SELECT 'legacy_free', '1' WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'seeded');
  `,
  // 3: vínculo entre un trabajo realizado y su publicación en el catálogo online.
  `
  ALTER TABLE jobs ADD COLUMN catalog_item_id TEXT;
  ALTER TABLE jobs ADD COLUMN catalog_skipped INTEGER NOT NULL DEFAULT 0;
  `,
  // 4: vínculo con solicitud online para detectar reprogramaciones.
  `
  ALTER TABLE jobs ADD COLUMN request_id TEXT;
  `,
  `
  ALTER TABLE services ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
  `,
  // 6: pack 1 - medios de pago y stock mínimo local
  `
  ALTER TABLE jobs ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'efectivo';
  ALTER TABLE supplies ADD COLUMN min_stock REAL NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS cash_movements(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('income','expense')), amount REAL NOT NULL, method TEXT NOT NULL DEFAULT 'efectivo', note TEXT NOT NULL DEFAULT '', date TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_cash_movements_date ON cash_movements(date);
  `,
  // 7: pack 2 - ficha técnica / evolución por clienta
  `
  CREATE TABLE IF NOT EXISTS client_tech_profiles(client_id INTEGER PRIMARY KEY, allergies_warnings TEXT NOT NULL DEFAULT '', technical_notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS client_tech_sessions(id TEXT PRIMARY KEY, client_id INTEGER NOT NULL, client_name TEXT NOT NULL DEFAULT '', service_name TEXT NOT NULL DEFAULT '', session_date TEXT NOT NULL, technical_notes TEXT NOT NULL DEFAULT '', allergies_warnings TEXT NOT NULL DEFAULT '', before_photo TEXT, after_photo TEXT, cloud_id TEXT, synced INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '');
  CREATE INDEX IF NOT EXISTS idx_client_tech_sessions_client ON client_tech_sessions(client_id, session_date DESC);
  `,
  // 8: pack 3 - equipo/comisiones y paquetes prepago
  `
  CREATE TABLE IF NOT EXISTS studio_staff(id TEXT PRIMARY KEY, name TEXT NOT NULL, role_label TEXT NOT NULL DEFAULT '', commission_percent REAL NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, cloud_id TEXT, synced INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '');
  ALTER TABLE jobs ADD COLUMN staff_id TEXT;
  ALTER TABLE jobs ADD COLUMN staff_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE jobs ADD COLUMN commission_percent REAL NOT NULL DEFAULT 0;
  ALTER TABLE jobs ADD COLUMN commission_amount REAL NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS client_packages(id TEXT PRIMARY KEY, client_id INTEGER NOT NULL, client_name TEXT NOT NULL DEFAULT '', package_name TEXT NOT NULL, service_name TEXT NOT NULL DEFAULT '', total_sessions INTEGER NOT NULL, used_sessions INTEGER NOT NULL DEFAULT 0, price_paid REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', cloud_id TEXT, synced INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
  CREATE INDEX IF NOT EXISTS idx_client_packages_client ON client_packages(client_id, status, created_at DESC);
  `,
];

async function migrate(db: SQLite.SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let v = row ? row.user_version : 0;
  while (v < MIGRATIONS.length) {
    const sqlText = MIGRATIONS[v];
    await db.withTransactionAsync(async () => {
      await db.execAsync(sqlText);
    });
    v += 1;
    await db.execAsync(`PRAGMA user_version = ${v}`);
  }
}

const LEGACY_DB_NAME = 'studio.db';
const LEGACY_CLAIM_KEY = 'aesthetic-legacy-db-claimed';
let currentOwner: string | null = null;
let ownerDbName = LEGACY_DB_NAME;
let dbp: Promise<SQLite.SQLiteDatabase> | null = null;
let switchChain: Promise<void> = Promise.resolve();

function ownerSegment(uid: string): string {
  const segment = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (!segment) throw new Error('invalid_user_id');
  return segment;
}

function databaseName(uid: string): string {
  return `studio_${ownerSegment(uid)}.db`;
}

async function claimLegacyDatabase(uid: string) {
  try {
    const claimed = await AsyncStorage.getItem(LEGACY_CLAIM_KEY);
    if (claimed && claimed !== uid) return;
    if (!claimed) await AsyncStorage.setItem(LEGACY_CLAIM_KEY, uid);
    const root = toSafeFileUri(String(SQLite.defaultDatabaseDirectory ?? '')) || documentRootUri();
    if (!root) return;
    const legacy = toSafeFile(`${root}/${LEGACY_DB_NAME}`);
    if (!legacy || !legacy.exists) return;
    const target = toSafeFile(`${root}/${databaseName(uid)}`);
    if (!target || target.exists) return;
    legacy.copy(target);
    for (const suffix of ['-wal', '-shm']) {
      const source = toSafeFile(`${root}/${LEGACY_DB_NAME}${suffix}`);
      const dest = toSafeFile(`${root}/${databaseName(uid)}${suffix}`);
      if (source && dest && source.exists) source.copy(dest);
    }
  } catch {}
}

async function openAndMigrate(name: string): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  await migrate(db);
  return db;
}

export async function setDbOwner(uid: string | null): Promise<void> {
  const nextOwner = uid ? ownerSegment(uid) : null;
  const run = switchChain.then(async () => {
    const previous = dbp;
    dbp = null;
    currentOwner = null;
    if (previous) {
      try { await (await previous).closeAsync(); } catch {}
    }
    if (!nextOwner) {
      ownerDbName = LEGACY_DB_NAME;
      return;
    }
    await claimLegacyDatabase(nextOwner);
    ownerDbName = databaseName(nextOwner);
    dbp = Promise.resolve(await openAndMigrate(ownerDbName));
    currentOwner = nextOwner;
  });
  switchChain = run.catch(() => undefined);
  await run;
}

export function currentDbOwner(): string | null {
  return currentOwner;
}

async function resolveOwnerFallback(): Promise<string | null> {
  try {
    const mod = await import('./cloud');
    const { data } = await mod.supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

export async function ensureDbOwner(uid?: string | null): Promise<string> {
  const wanted = uid || currentOwner || await resolveOwnerFallback();
  if (!wanted) throw new Error('no_authenticated_user');
  if (currentOwner !== wanted || !dbp) {
    await setDbOwner(wanted);
  }
  return wanted;
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  return switchChain.then(async () => {
    if (!currentOwner) {
      const recovered = await resolveOwnerFallback();
      if (recovered) {
        await setDbOwner(recovered);
      }
    }
    if (!currentOwner) throw new Error('no_authenticated_user');
    if (!dbp) dbp = openAndMigrate(ownerDbName);
    return dbp;
  });
}

/* ---------- Ajustes ---------- */
async function kvGet(key: string): Promise<string | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  return r ? r.value : null;
}
async function kvSet(key: string, value: string) {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)', [key, value]);
}
export async function getSettings(): Promise<Settings> {
  const t = await kvGet('quota_target');
  const m = await kvGet('quota_mode');
  const p = await kvGet('quota_pct');
  const targetN = Number(t);
  const pctN = Number(p);
  return {
    target: Number.isFinite(targetN) && targetN >= 0 ? targetN : 150000,
    mode: m === 'percent' ? 'percent' : 'priority',
    pct: Number.isFinite(pctN) ? Math.min(100, Math.max(0, pctN)) : 30,
  };
}
export async function isLegacyInstall(): Promise<boolean> {
  return (await kvGet('legacy_free')) === '1';
}
export async function saveSettings(s: Settings) {
  await kvSet('quota_target', String(s.target));
  await kvSet('quota_mode', s.mode);
  await kvSet('quota_pct', String(s.pct));
}
export async function getReminderHours(): Promise<number> {
  const h = await kvGet('reminder_hours');
  const n = h ? Number(h) : 24;
  return isFinite(n) && n >= 1 && n <= 168 ? n : 24;
}
export async function saveReminderHours(hours: number) {
  await kvSet('reminder_hours', String(Math.min(168, Math.max(1, Math.round(hours)))));
}

/* ---------- Fotos (almacenamiento interno) ---------- */
export function photoUri(name: string): string {
  return safePhotoUri(name);
}
function persistPhoto(tmpUri: string): string | null {
  const clean = String(tmpUri || '').trim();
  if (!clean || /^https?:\/\//i.test(clean)) return null;
  if (!clean.includes('/') && !clean.includes('\\')) return clean;
  const base = clean.split('?')[0];
  const ext = (base.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const name = `job_${currentOwner ?? 'legacy'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  return safePersistPhoto(clean, name);
}
function deletePhotoFile(name: string) {
  safeDeletePhotoFile(name);
}
function deleteOwnerPhotos() {
  try {
    const dir = photosDirectory();
    if (!dir || !dir.exists) return;
    const prefix = `job_${currentOwner ?? 'legacy'}_`;
    for (const item of dir.list()) {
      if (item.name.startsWith(prefix)) item.delete();
    }
  } catch {}
}

/* ---------- Clientas ---------- */
function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}
function asFinite(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function asText(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v === null || v === undefined ? fallback : String(v);
}

export async function listClients(q = ''): Promise<Client[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Client>('SELECT * FROM clients WHERE name LIKE ? ORDER BY name COLLATE NOCASE', [`%${asText(q).trim()}%`]);
  return asArray<Client>(rows).map((c) => ({
    ...c,
    id: asFinite((c as any).id, 0),
    name: asText((c as any).name),
    phone: asText((c as any).phone),
    notes: asText((c as any).notes),
  }));
}
export async function saveClient(c: { id?: number; name: string; phone: string; notes: string }): Promise<number> {
  const db = await getDb();
  if (c.id) {
    await db.runAsync('UPDATE clients SET name=?, phone=?, notes=? WHERE id=?', [c.name, c.phone, c.notes, c.id]);
    return c.id;
  }
  const r = await db.runAsync('INSERT INTO clients(name, phone, notes) VALUES (?,?,?)', [c.name, c.phone, c.notes]);
  return r.lastInsertRowId;
}

export async function deleteClient(id: number) {
  const db = await getDb();
  await db.runAsync('DELETE FROM clients WHERE id=?', [id]);
}

/* ---------- Insumos ---------- */
export async function listSupplies(): Promise<Supply[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Supply>('SELECT id, name, cost, uses_total, stock, COALESCE(min_stock,0) as min_stock FROM supplies ORDER BY name COLLATE NOCASE');
  return asArray<Supply>(rows).map((s) => ({
    ...s,
    id: asFinite((s as any).id, 0),
    name: asText((s as any).name),
    cost: asFinite((s as any).cost, 0),
    uses_total: Math.max(0.0001, asFinite((s as any).uses_total, 1)),
    stock: asFinite((s as any).stock, 0),
    min_stock: Math.max(0, asFinite((s as any).min_stock, 0)),
  }));
}
export async function saveSupply(s: { id?: number; name: string; cost: number; uses_total: number; stock: number; min_stock?: number }) {
  const db = await getDb();
  const minStock = Number(s.min_stock || 0);
  if (s.id) {
    await db.runAsync('UPDATE supplies SET name=?, cost=?, uses_total=?, stock=?, min_stock=? WHERE id=?', [s.name, s.cost, s.uses_total, s.stock, minStock, s.id]);
  } else {
    await db.runAsync('INSERT INTO supplies(name, cost, uses_total, stock, min_stock) VALUES (?,?,?,?,?)', [s.name, s.cost, s.uses_total, s.stock, minStock]);
  }
}
export async function deleteSupply(id: number) {
  const db = await getDb();
  await db.runAsync('DELETE FROM supplies WHERE id=?', [id]);
}
export async function restockSupply(id: number) {
  const db = await getDb();
  await db.runAsync('UPDATE supplies SET stock = stock + uses_total WHERE id=?', [id]);
}

/* ---------- Servicios ---------- */
export async function listServices(): Promise<ServiceFull[]> {
  const db = await getDb();
  const ss = asArray<{ id: number; name: string; price: number; active: number }>(
    await db.getAllAsync<{ id: number; name: string; price: number; active: number }>('SELECT * FROM services WHERE active = 1 ORDER BY name COLLATE NOCASE')
  );
  const rs = asArray<{ service_id: number; supply_id: number; uses: number; name: string; unit: number }>(
    await db.getAllAsync<{ service_id: number; supply_id: number; uses: number; name: string; unit: number }>(
      'SELECT r.service_id, r.supply_id, r.uses, s.name, s.cost * 1.0 / s.uses_total AS unit FROM recipe r JOIN supplies s ON s.id = r.supply_id'
    )
  );
  return ss.map((s) => {
    const recipe = rs
      .filter((r) => asFinite((r as any).service_id, -1) === asFinite((s as any).id, -2))
      .map((r) => ({
        supply_id: asFinite((r as any).supply_id, 0),
        name: asText((r as any).name),
        uses: Math.max(0, asFinite((r as any).uses, 0)),
        unit: Math.max(0, asFinite((r as any).unit, 0)),
      }));
    const cost = recipe.reduce((a, r) => a + asFinite(r.uses, 0) * asFinite(r.unit, 0), 0);
    return { ...s, id: asFinite((s as any).id, 0), name: asText((s as any).name), price: asFinite((s as any).price, 0), active: asFinite((s as any).active, 0), recipe, cost };
  });
}
export async function saveService(s: { id?: number; name: string; price: number }, recipe: { supply_id: number; uses: number }[]) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    let id = s.id;
    if (id) {
      await db.runAsync('UPDATE services SET name=?, price=? WHERE id=?', [s.name, s.price, id]);
      await db.runAsync('DELETE FROM recipe WHERE service_id=?', [id]);
    } else {
      const r = await db.runAsync('INSERT INTO services(name, price) VALUES (?,?)', [s.name, s.price]);
      id = r.lastInsertRowId;
    }
    for (const it of recipe) {
      if (it.uses > 0) await db.runAsync('INSERT INTO recipe(service_id, supply_id, uses) VALUES (?,?,?)', [id as number, it.supply_id, it.uses]);
    }
  });
}
export async function deleteService(id: number) {
  const db = await getDb();
  await db.runAsync('DELETE FROM services WHERE id=?', [id]);
}

/* ---------- Trabajos ---------- */
const JOB_SELECT = `SELECT j.*, c.name AS client_name,
  (SELECT group_concat(name, ', ') FROM job_services WHERE job_id = j.id) AS services
  FROM jobs j LEFT JOIN clients c ON c.id = j.client_id`;

const HOUR = 3600000;

/** Elimina definitivamente los trabajos anulados hace más de 1 hora. */
export async function purgeExpiredVoids() {
  const db = await getDb();
  const cutoff = new Date(Date.now() - HOUR).toISOString();
  const rows = await db.getAllAsync<{ id: number; photo: string | null }>(
    'SELECT id, photo FROM jobs WHERE voided = 1 AND (voided_at IS NULL OR voided_at < ?)',
    [cutoff]
  );
  for (const r of rows) {
    if (r.photo) deletePhotoFile(r.photo);
    await db.runAsync('DELETE FROM jobs WHERE id = ?', [r.id]);
  }
}

function normalizeJobRow(row: any): JobItem {
  return {
    id: asFinite(row?.id, 0),
    client_id: row?.client_id == null ? null : asFinite(row.client_id, 0),
    client_name: row?.client_name == null ? null : asText(row.client_name),
    date: asText(row?.date),
    photo: row?.photo == null ? null : asText(row.photo),
    details: asText(row?.details),
    price: asFinite(row?.price, 0),
    cost: asFinite(row?.cost, 0),
    voided: asFinite(row?.voided, 0),
    services: asText(row?.services),
    status: asText(row?.status, 'done'),
    voided_at: row?.voided_at == null ? null : asText(row.voided_at),
    catalog_item_id: row?.catalog_item_id == null ? null : asText(row.catalog_item_id),
    catalog_skipped: asFinite(row?.catalog_skipped, 0),
    request_id: row?.request_id == null ? null : asText(row.request_id),
    payment_method: (asText(row?.payment_method, 'efectivo') as PaymentMethod),
    staff_id: row?.staff_id == null ? null : asText(row.staff_id),
    staff_name: asText(row?.staff_name),
    commission_percent: asFinite(row?.commission_percent, 0),
    commission_amount: asFinite(row?.commission_amount, 0),
  };
}

export async function listJobs(clientId?: number): Promise<JobItem[]> {
  const db = await getDb();
  try { await purgeExpiredVoids(); } catch (err) { console.warn('[db] purgeExpiredVoids falló:', err instanceof Error ? err.message : String(err)); }
  const rows = clientId
    ? await db.getAllAsync<JobItem>(`${JOB_SELECT} WHERE j.client_id = ? ORDER BY j.date DESC`, [clientId])
    : await db.getAllAsync<JobItem>(`${JOB_SELECT} ORDER BY j.date DESC`);
  return asArray<JobItem>(rows).map(normalizeJobRow);
}
export async function getJobServices(jobId: number) {
  const db = await getDb();
  const rows = await db.getAllAsync<{ name: string; price: number }>('SELECT name, price FROM job_services WHERE job_id = ?', [jobId]);
  return asArray<{ name: string; price: number }>(rows).map((r) => ({ name: asText((r as any).name), price: asFinite((r as any).price, 0) }));
}
export async function getJobServiceIds(jobId: number): Promise<number[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ service_id: number | null }>('SELECT service_id FROM job_services WHERE job_id = ?', [jobId]);
  return asArray<{ service_id: number | null }>(rows).map((r) => r.service_id).filter((id): id is number => Number.isFinite(Number(id))).map((id) => Number(id));
}

/** Trabajos realizados, con foto y todavía sin publicar en el catálogo online. */
export async function listJobsForCatalog(): Promise<JobItem[]> {
  const db = await getDb();
  try { await purgeExpiredVoids(); } catch (err) { console.warn('[db] purgeExpiredVoids falló:', err instanceof Error ? err.message : String(err)); }
  const rows = await db.getAllAsync<JobItem>(
    `${JOB_SELECT} WHERE j.voided = 0 AND j.status = 'done' AND j.photo IS NOT NULL AND j.catalog_item_id IS NULL AND j.catalog_skipped = 0 ORDER BY j.date DESC`
  );
  return asArray<JobItem>(rows).map(normalizeJobRow);
}

/** Vincula un trabajo con el item del catálogo (uuid de Supabase) para no duplicarlo. */
export async function setJobCatalogItem(jobId: number, itemId: string) {
  const db = await getDb();
  await db.runAsync('UPDATE jobs SET catalog_item_id = ?, catalog_skipped = 0 WHERE id = ?', [itemId, jobId]);
}

/** Oculta un trabajo de la lista de pendientes sin publicarlo. */
export async function skipJobCatalog(jobId: number) {
  const db = await getDb();
  await db.runAsync('UPDATE jobs SET catalog_skipped = 1 WHERE id = ?', [jobId]);
}

/** Si se elimina el item del catálogo, el trabajo vuelve a quedar pendiente. */
export async function clearJobCatalogByItem(itemId: string) {
  const db = await getDb();
  await db.runAsync('UPDATE jobs SET catalog_item_id = NULL, catalog_skipped = 0 WHERE catalog_item_id = ?', [itemId]);
}

async function applyUsage(db: SQLite.SQLiteDatabase, jobId: number, serviceIds: number[]): Promise<number> {
  const need: Record<number, number> = {};
  let cost = 0;
  for (const sid of serviceIds) {
    const rows = await db.getAllAsync<{ supply_id: number; uses: number; cost: number; total: number }>(
      'SELECT r.supply_id, r.uses, s.cost, s.uses_total AS total FROM recipe r JOIN supplies s ON s.id = r.supply_id WHERE r.service_id = ?',
      [sid]
    );
    for (const r of rows) {
      need[r.supply_id] = (need[r.supply_id] || 0) + r.uses;
      cost += (r.uses * r.cost) / r.total; // costo congelado al momento del trabajo
    }
  }
  for (const key of Object.keys(need)) {
    const supplyId = Number(key);
    const cur = await db.getFirstAsync<{ stock: number }>('SELECT stock FROM supplies WHERE id=?', [supplyId]);
    const used = Math.min(cur ? cur.stock : 0, need[supplyId]);
    await db.runAsync('UPDATE supplies SET stock = stock - ? WHERE id = ?', [used, supplyId]);
    await db.runAsync('INSERT INTO job_usage(job_id, supply_id, uses) VALUES (?,?,?)', [jobId, supplyId, used]);
  }
  return cost;
}

export async function updateJob(p: {
  id: number; clientId: number; serviceIds: number[]; date: Date; photo: string | null; details: string; price: number; scheduled?: boolean; requestId?: string | null; ignoreConflict?: boolean; paymentMethod?: PaymentMethod;
  staffId?: string | null; staffName?: string; commissionPercent?: number;
}): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const cur = await db.getFirstAsync<{ status: string; voided: number; photo: string | null; request_id: string | null; payment_method: string | null }>('SELECT status, voided, photo, request_id, payment_method FROM jobs WHERE id = ?', [p.id]);
    if (!cur || cur.voided) return;
    let photoName = cur.photo;
    if (p.photo === null) {
      if (cur.photo) deletePhotoFile(cur.photo);
      photoName = null;
    } else if (p.photo !== cur.photo) {
      const looksNew = p.photo.includes('/') || p.photo.includes('\\');
      if (looksNew) {
        if (cur.photo) deletePhotoFile(cur.photo);
        photoName = persistPhoto(p.photo);
      } else {
        photoName = p.photo;
      }
    }
    const scheduled = !!p.scheduled;
    if (scheduled && !p.ignoreConflict) {
      const conflict = await findScheduleConflict(p.date, p.id);
      if (conflict) throw new Error('Ya hay otro turno agendado en ese horario.');
    }
    // Revertir uso de insumos si el trabajo ya estaba realizado.
    if (cur.status === 'done') {
      const rows = await db.getAllAsync<{ supply_id: number; uses: number }>('SELECT supply_id, uses FROM job_usage WHERE job_id = ?', [p.id]);
      for (const u of rows) {
        await db.runAsync('UPDATE supplies SET stock = stock + ? WHERE id = ?', [u.uses, u.supply_id]);
      }
      await db.runAsync('DELETE FROM job_usage WHERE job_id = ?', [p.id]);
    }
    await db.runAsync('DELETE FROM job_services WHERE job_id = ?', [p.id]);
    for (const sid of p.serviceIds) {
      const svc = await db.getFirstAsync<{ id: number; name: string; price: number }>('SELECT * FROM services WHERE id=?', [sid]);
      if (svc) await db.runAsync('INSERT INTO job_services(job_id, service_id, name, price) VALUES (?,?,?,?)', [p.id, svc.id, svc.name, svc.price]);
    }
    let cost = 0;
    const nextStatus = scheduled ? 'scheduled' : 'done';
    if (!scheduled) {
      cost = await applyUsage(db, p.id, p.serviceIds);
    }
    const requestId = p.requestId === undefined ? cur.request_id : p.requestId;
    const paymentMethod = p.paymentMethod || (cur as any).payment_method || 'efectivo';
    const commissionPercent = Math.max(0, Math.min(100, Number(p.commissionPercent || 0)));
    const commissionAmount = nextStatus === 'done' ? Math.round((Number(p.price || 0) * commissionPercent) / 100 * 100) / 100 : 0;
    await db.runAsync(
      'UPDATE jobs SET client_id=?, date=?, photo=?, details=?, price=?, cost=?, status=?, request_id=?, payment_method=?, staff_id=?, staff_name=?, commission_percent=?, commission_amount=? WHERE id=?',
      [p.clientId, p.date.toISOString(), photoName, p.details, p.price, cost, nextStatus, requestId, paymentMethod, p.staffId ?? null, p.staffName || '', commissionPercent, commissionAmount, p.id]
    );
  });
}

const SCHEDULE_WINDOW_MS = 30 * 60 * 1000;

/** Busca otro turno agendado que se solape con `date` (ventana de 30 min). Devuelve null si está libre. */
export async function findScheduleConflict(date: Date, excludeId?: number) {
  const db = await getDb();
  const t = date.getTime();
  if (!Number.isFinite(t)) return null;
  const rows = await db.getAllAsync<{ id: number; date: string; client_id: number }>(
    "SELECT id, date, client_id FROM jobs WHERE voided = 0 AND status = 'scheduled' AND id != ?",
    [excludeId ?? -1]
  );
  return rows.find((r) => Math.abs(new Date(r.date).getTime() - t) < SCHEDULE_WINDOW_MS) ?? null;
}

export async function createJob(p: {
  clientId: number; serviceIds: number[]; date: Date; photo: string | null; details: string; price: number; scheduled?: boolean; requestId?: string | null; ignoreConflict?: boolean; paymentMethod?: PaymentMethod;
  staffId?: string | null; staffName?: string; commissionPercent?: number;
}): Promise<number> {
  const db = await getDb();
  const photoName = p.photo ? persistPhoto(p.photo) : null;
  const scheduled = !!p.scheduled;
  if (scheduled && !p.ignoreConflict) {
    const conflict = await findScheduleConflict(p.date);
    if (conflict) throw new Error('Ya hay un turno agendado en ese horario.');
  }
  let jobId = 0;
  await db.withTransactionAsync(async () => {
    const commissionPercent = Math.max(0, Math.min(100, Number(p.commissionPercent || 0)));
    const commissionAmount = scheduled ? 0 : Math.round((Number(p.price || 0) * commissionPercent) / 100 * 100) / 100;
    const ins = await db.runAsync(
      'INSERT INTO jobs(client_id, date, photo, details, price, cost, status, request_id, payment_method, staff_id, staff_name, commission_percent, commission_amount) VALUES (?,?,?,?,?,0,?,?,?,?,?,?,?)',
      [p.clientId, p.date.toISOString(), photoName, p.details, p.price, scheduled ? 'scheduled' : 'done', p.requestId ?? null, p.paymentMethod || 'efectivo', p.staffId ?? null, p.staffName || '', commissionPercent, commissionAmount]
    );
    jobId = ins.lastInsertRowId;
    for (const sid of p.serviceIds) {
      const svc = await db.getFirstAsync<{ id: number; name: string; price: number }>('SELECT * FROM services WHERE id=?', [sid]);
      if (svc) await db.runAsync('INSERT INTO job_services(job_id, service_id, name, price) VALUES (?,?,?,?)', [jobId, svc.id, svc.name, svc.price]);
    }
    // un turno pendiente todavía no consume insumos: se descuentan al marcarlo como realizado
    if (!scheduled) {
      const cost = await applyUsage(db, jobId, p.serviceIds);
      await db.runAsync('UPDATE jobs SET cost = ? WHERE id = ?', [cost, jobId]);
    }
  });
  return jobId;
}

/** Pasa un turno pendiente a realizado: descuenta stock y congela el costo. */
export async function completeJob(id: number, paymentMethod?: PaymentMethod) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const j = await db.getFirstAsync<{ status: string; voided: number; price: number; commission_percent: number }>('SELECT status, voided, price, COALESCE(commission_percent,0) as commission_percent FROM jobs WHERE id = ?', [id]);
    if (!j || j.voided || j.status !== 'scheduled') return;
    const rows = await db.getAllAsync<{ service_id: number }>('SELECT service_id FROM job_services WHERE job_id = ? AND service_id IS NOT NULL', [id]);
    const cost = await applyUsage(db, id, rows.map((r) => r.service_id));
    const commissionAmount = Math.round((Number(j.price || 0) * Number(j.commission_percent || 0)) / 100 * 100) / 100;
    await db.runAsync("UPDATE jobs SET status = 'done', cost = ?, payment_method = COALESCE(?, payment_method, 'efectivo'), commission_amount=? WHERE id = ?", [cost, paymentMethod || null, commissionAmount, id]);
  });
}

export async function voidJob(id: number) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const r = await db.runAsync('UPDATE jobs SET voided = 1, voided_at = ? WHERE id = ? AND voided = 0', [new Date().toISOString(), id]);
    if (r.changes === 0) return;
    const rows = await db.getAllAsync<{ supply_id: number; uses: number }>('SELECT supply_id, uses FROM job_usage WHERE job_id = ?', [id]);
    for (const u of rows) {
      await db.runAsync('UPDATE supplies SET stock = stock + ? WHERE id = ?', [u.uses, u.supply_id]);
    }
  });
}

/** Deshace una anulación si pasó menos de 1 hora. Devuelve false si ya no es posible. */
export async function restoreJob(id: number): Promise<boolean> {
  const db = await getDb();
  const j = await db.getFirstAsync<{ voided: number; voided_at: string | null }>('SELECT voided, voided_at FROM jobs WHERE id = ?', [id]);
  if (!j || !j.voided || !j.voided_at) return false;
  if (Date.now() - new Date(j.voided_at).getTime() > HOUR) return false;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE jobs SET voided = 0, voided_at = NULL WHERE id = ?', [id]);
    const rows = await db.getAllAsync<{ supply_id: number; uses: number }>('SELECT supply_id, uses FROM job_usage WHERE job_id = ?', [id]);
    for (const u of rows) {
      await db.runAsync('UPDATE supplies SET stock = MAX(stock - ?, 0) WHERE id = ?', [u.uses, u.supply_id]);
    }
  });
  return true;
}

/* ---------- Backup / restauración (portapapeles) ---------- */
export async function exportData(): Promise<string> {
  const db = await getDb();
  const [clients, supplies, services, recipe, jobs, jobServices, jobUsage, settings, cashMovements] = await Promise.all([
    db.getAllAsync('SELECT * FROM clients ORDER BY id'),
    db.getAllAsync('SELECT * FROM supplies ORDER BY id'),
    db.getAllAsync('SELECT * FROM services ORDER BY id'),
    db.getAllAsync('SELECT * FROM recipe'),
    db.getAllAsync('SELECT * FROM jobs ORDER BY id'),
    db.getAllAsync('SELECT * FROM job_services'),
    db.getAllAsync('SELECT * FROM job_usage'),
    db.getAllAsync('SELECT * FROM settings'),
    db.getAllAsync('SELECT * FROM cash_movements ORDER BY id').catch(() => []),
  ]);
  return JSON.stringify({
    app: 'aesthetic-studio', version: 3, exportedAt: new Date().toISOString(),
    clients, supplies, services, recipe, jobs, job_services: jobServices, job_usage: jobUsage, settings, cash_movements: cashMovements,
  }, null, 2);
}

/** Reemplaza todos los datos locales por los de un backup exportado con `exportData`. */
export async function importData(text: string): Promise<{ clients: number; jobs: number }> {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('El texto no es un backup válido.');
  }
  if (!data || data.app !== 'aesthetic-studio' || !Array.isArray(data.clients) || !Array.isArray(data.jobs)) {
    throw new Error('El backup no corresponde a esta app.');
  }
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const t of ['job_usage', 'job_services', 'jobs', 'recipe', 'services', 'supplies', 'clients', 'cash_movements']) {
      await db.runAsync(`DELETE FROM ${t}`);
    }
    for (const r of data.clients) await db.runAsync('INSERT INTO clients(id,name,phone,notes) VALUES (?,?,?,?)', [r.id, r.name, r.phone ?? '', r.notes ?? '']);
    for (const r of data.supplies ?? []) await db.runAsync('INSERT INTO supplies(id,name,cost,uses_total,stock,min_stock) VALUES (?,?,?,?,?,?)', [r.id, r.name, r.cost, r.uses_total, r.stock, Number(r.min_stock || 0)]);
    for (const r of data.services ?? []) await db.runAsync('INSERT INTO services(id,name,price) VALUES (?,?,?)', [r.id, r.name, r.price]);
    for (const r of data.recipe ?? []) await db.runAsync('INSERT INTO recipe(service_id,supply_id,uses) VALUES (?,?,?)', [r.service_id, r.supply_id, r.uses]);
    for (const r of data.jobs) await db.runAsync('INSERT INTO jobs(id,client_id,date,photo,details,price,cost,voided,status,voided_at,catalog_item_id,catalog_skipped,request_id,payment_method) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [r.id, r.client_id ?? null, r.date, r.photo ?? null, r.details ?? '', r.price, r.cost, r.voided ?? 0, r.status ?? 'done', r.voided_at ?? null, r.catalog_item_id ?? null, r.catalog_skipped ?? 0, r.request_id ?? null, r.payment_method ?? 'efectivo']);
    for (const r of data.job_services ?? []) await db.runAsync('INSERT INTO job_services(job_id,service_id,name,price) VALUES (?,?,?,?)', [r.job_id, r.service_id ?? null, r.name, r.price]);
    for (const r of data.job_usage ?? []) await db.runAsync('INSERT INTO job_usage(job_id,supply_id,uses) VALUES (?,?,?)', [r.job_id, r.supply_id, r.uses]);
    for (const r of data.cash_movements ?? []) await db.runAsync('INSERT INTO cash_movements(id,kind,amount,method,note,date) VALUES (?,?,?,?,?,?)', [r.id, r.kind, r.amount, r.method ?? 'efectivo', r.note ?? '', r.date]);
    for (const r of data.settings ?? []) {
      if (r && typeof r.key === 'string') await db.runAsync('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)', [r.key, r.value ?? '']);
    }
    await db.runAsync("INSERT OR REPLACE INTO settings(key,value) VALUES ('seeded','1')");
  });
  return { clients: data.clients.length, jobs: data.jobs.length };
}

export async function balanceJobs(): Promise<{ date: string; price: number; cost: number; payment_method: PaymentMethod; staff_id: string | null; staff_name: string; commission_amount: number }[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<any>("SELECT date, price, cost, COALESCE(payment_method,'efectivo') as payment_method, staff_id, COALESCE(staff_name,'') as staff_name, COALESCE(commission_amount,0) as commission_amount FROM jobs WHERE voided = 0 AND status = 'done'");
  return asArray<any>(rows).map((r) => ({
    date: asText(r?.date),
    price: asFinite(r?.price, 0),
    cost: asFinite(r?.cost, 0),
    payment_method: asText(r?.payment_method, 'efectivo') as PaymentMethod,
    staff_id: r?.staff_id == null ? null : asText(r.staff_id),
    staff_name: asText(r?.staff_name),
    commission_amount: asFinite(r?.commission_amount, 0),
  }));
}

export async function listCashMovements(): Promise<CashMovement[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<CashMovement>("SELECT id, kind, amount, method as method, note, date FROM cash_movements ORDER BY date DESC, id DESC");
  return asArray<any>(rows).map((r) => ({
    id: asFinite(r?.id, 0),
    kind: r?.kind === 'expense' ? 'expense' : 'income',
    amount: asFinite(r?.amount, 0),
    method: asText(r?.method, 'efectivo') as PaymentMethod,
    note: asText(r?.note),
    date: asText(r?.date),
  }));
}

export async function saveCashMovement(m: { id?: number; kind: 'income' | 'expense'; amount: number; method: PaymentMethod; note: string; date: Date }) {
  const db = await getDb();
  if (m.id) {
    await db.runAsync('UPDATE cash_movements SET kind=?, amount=?, method=?, note=?, date=? WHERE id=?', [m.kind, m.amount, m.method, m.note, m.date.toISOString(), m.id]);
  } else {
    await db.runAsync('INSERT INTO cash_movements(kind, amount, method, note, date) VALUES (?,?,?,?,?)', [m.kind, m.amount, m.method, m.note, m.date.toISOString()]);
  }
}

export async function deleteCashMovement(id: number) {
  const db = await getDb();
  await db.runAsync('DELETE FROM cash_movements WHERE id=?', [id]);
}

/* ---------- Datos de ejemplo / reinicio ---------- */
export async function ensureSeed() {
  if (await kvGet('seeded')) return;
  const esm = await db_insertSupply('Esmalte semipermanente', 8500, 40, 32);
  const base = await db_insertSupply('Base y top coat', 12000, 60, 55);
  const deco = await db_insertSupply('Piedras decorativas', 4500, 30, 5);
  await saveService({ name: 'Esmaltado semipermanente', price: 15000 }, [{ supply_id: esm, uses: 1 }, { supply_id: base, uses: 1 }]);
  await saveService({ name: 'Nail art personalizado', price: 22000 }, [{ supply_id: esm, uses: 1 }, { supply_id: base, uses: 1 }, { supply_id: deco, uses: 2 }]);
  const c1 = await saveClient({ name: 'Camila Rodríguez', phone: '3815550101', notes: 'Prefiere tonos nude. Largo corto, forma cuadrada.' });
  await saveClient({ name: 'Lucía Fernández', phone: '3815550102', notes: '' });
  const svcs = await listServices();
  const art = svcs.find((s) => s.name.startsWith('Nail art'));
  if (art) {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    await createJob({ clientId: c1, serviceIds: [art.id], date: d, photo: null, details: 'Base rosa pálido con detalles dorados.', price: art.price });
  }
  await kvSet('seeded', '1');
}
async function db_insertSupply(name: string, cost: number, uses: number, stock: number): Promise<number> {
  const db = await getDb();
  const r = await db.runAsync('INSERT INTO supplies(name, cost, uses_total, stock) VALUES (?,?,?,?)', [name, cost, uses, stock]);
  return r.lastInsertRowId;
}

export async function resetAll() {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const t of ['job_usage', 'job_services', 'jobs', 'recipe', 'services', 'supplies', 'clients', 'cash_movements']) {
      await db.runAsync(`DELETE FROM ${t}`);
    }
  });
  deleteOwnerPhotos();
  await kvSet('seeded', '1');
}


export interface ClientTechProfile { client_id: number; allergies_warnings: string; technical_notes: string; updated_at: string }
export interface ClientTechSession {
  id: string; client_id: number; client_name: string; service_name: string; session_date: string;
  technical_notes: string; allergies_warnings: string; before_photo: string | null; after_photo: string | null;
  cloud_id: string | null; synced: number; created_at: string;
}

export async function getClientTechProfile(clientId: number): Promise<ClientTechProfile | null> {
  const db = await getDb();
  return (await db.getFirstAsync<ClientTechProfile>('SELECT client_id, allergies_warnings, technical_notes, updated_at FROM client_tech_profiles WHERE client_id = ?', [clientId])) ?? null;
}

export async function saveClientTechProfile(p: { clientId: number; allergies_warnings: string; technical_notes: string }) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO client_tech_profiles(client_id, allergies_warnings, technical_notes, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(client_id) DO UPDATE SET allergies_warnings=excluded.allergies_warnings, technical_notes=excluded.technical_notes, updated_at=excluded.updated_at`,
    [p.clientId, p.allergies_warnings, p.technical_notes, new Date().toISOString()],
  );
}

export async function listClientTechSessions(clientId: number): Promise<ClientTechSession[]> {
  const db = await getDb();
  return db.getAllAsync<ClientTechSession>("SELECT * FROM client_tech_sessions WHERE client_id = ? AND service_name <> 'Ficha técnica' ORDER BY session_date DESC, created_at DESC", [clientId]);
}

export async function saveClientTechSession(p: {
  id?: string; clientId: number; clientName: string; serviceName: string; sessionDate: Date;
  technicalNotes: string; allergiesWarnings: string; beforePhoto: string | null; afterPhoto: string | null;
  cloudId?: string | null; synced?: number;
}): Promise<string> {
  const db = await getDb();
  const id = p.id || `cts_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const before = p.beforePhoto ? (p.beforePhoto.startsWith('http') ? p.beforePhoto : (p.beforePhoto.includes('/') ? persistPhoto(p.beforePhoto) : p.beforePhoto)) : null;
  const after = p.afterPhoto ? (p.afterPhoto.startsWith('http') ? p.afterPhoto : (p.afterPhoto.includes('/') ? persistPhoto(p.afterPhoto) : p.afterPhoto)) : null;
  await db.runAsync(
    `INSERT INTO client_tech_sessions(id,client_id,client_name,service_name,session_date,technical_notes,allergies_warnings,before_photo,after_photo,cloud_id,synced,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET service_name=excluded.service_name, session_date=excluded.session_date, technical_notes=excluded.technical_notes, allergies_warnings=excluded.allergies_warnings, before_photo=COALESCE(excluded.before_photo, client_tech_sessions.before_photo), after_photo=COALESCE(excluded.after_photo, client_tech_sessions.after_photo), cloud_id=COALESCE(excluded.cloud_id, client_tech_sessions.cloud_id), synced=excluded.synced`,
    [id, p.clientId, p.clientName, p.serviceName, p.sessionDate.toISOString(), p.technicalNotes, p.allergiesWarnings, before, after, p.cloudId ?? null, p.synced ?? 0, new Date().toISOString()],
  );
  return id;
}

export async function markClientTechSessionSynced(id: string, cloudId: string) {
  const db = await getDb();
  await db.runAsync('UPDATE client_tech_sessions SET synced=1, cloud_id=? WHERE id=?', [cloudId, id]);
}


/* ---------- Equipo / staff ---------- */
export function uuidv4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
export async function markStaffSynced(id: string, cloudId: string) {
  const db = await getDb();
  await db.runAsync('UPDATE studio_staff SET synced=1, cloud_id=? WHERE id=?', [cloudId, id]);
}
export async function markClientPackageSynced(id: string, cloudId: string) {
  const db = await getDb();
  await db.runAsync('UPDATE client_packages SET synced=1, cloud_id=? WHERE id=?', [cloudId, id]);
}
export async function listStaff(onlyActive = false): Promise<StaffMember[]> {
  const db = await getDb();
  const q = onlyActive
    ? "SELECT * FROM studio_staff WHERE is_active=1 ORDER BY name COLLATE NOCASE"
    : "SELECT * FROM studio_staff ORDER BY is_active DESC, name COLLATE NOCASE";
  const rows = await db.getAllAsync<StaffMember>(q);
  return asArray<any>(rows).map((r) => ({
    id: asText(r?.id),
    name: asText(r?.name),
    role_label: asText(r?.role_label),
    commission_percent: asFinite(r?.commission_percent, 0),
    is_active: asFinite(r?.is_active, 0),
    cloud_id: r?.cloud_id == null ? null : asText(r.cloud_id),
    synced: asFinite(r?.synced, 0),
    created_at: asText(r?.created_at),
  }));
}
export async function saveStaff(p: { id?: string; name: string; role_label: string; commission_percent: number; is_active: boolean; cloudId?: string | null; synced?: number }): Promise<string> {
  const db = await getDb();
  const id = p.id || uuidv4();
  await db.runAsync(
    `INSERT INTO studio_staff(id,name,role_label,commission_percent,is_active,cloud_id,synced,created_at) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, role_label=excluded.role_label, commission_percent=excluded.commission_percent, is_active=excluded.is_active, cloud_id=COALESCE(excluded.cloud_id, studio_staff.cloud_id), synced=MAX(studio_staff.synced, excluded.synced)`,
    [id, p.name.trim(), p.role_label.trim(), Math.max(0, Math.min(100, Number(p.commission_percent || 0))), p.is_active ? 1 : 0, p.cloudId ?? null, p.synced ?? 0, new Date().toISOString()]
  );
  return id;
}
export async function deleteStaff(id: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM studio_staff WHERE id=?', [id]);
}

/* ---------- Paquetes prepago ---------- */
export async function listClientPackages(clientId: number): Promise<ClientPackage[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ClientPackage>('SELECT * FROM client_packages WHERE client_id=? ORDER BY created_at DESC', [clientId]);
  return asArray<any>(rows).map((r) => ({
    id: asText(r?.id),
    client_id: asFinite(r?.client_id, 0),
    client_name: asText(r?.client_name),
    package_name: asText(r?.package_name),
    service_name: asText(r?.service_name),
    total_sessions: Math.max(0, asFinite(r?.total_sessions, 0)),
    used_sessions: Math.max(0, asFinite(r?.used_sessions, 0)),
    price_paid: asFinite(r?.price_paid, 0),
    status: (asText(r?.status, 'active') as 'active' | 'completed' | 'cancelled'),
    cloud_id: r?.cloud_id == null ? null : asText(r.cloud_id),
    synced: asFinite(r?.synced, 0),
    created_at: asText(r?.created_at),
    updated_at: asText(r?.updated_at),
  }));
}
export async function saveClientPackage(p: { id?: string; clientId: number; clientName: string; packageName: string; serviceName: string; totalSessions: number; pricePaid: number; usedSessions?: number; status?: string; cloudId?: string | null; synced?: number }): Promise<string> {
  const db = await getDb();
  const id = p.id || uuidv4();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO client_packages(id,client_id,client_name,package_name,service_name,total_sessions,used_sessions,price_paid,status,cloud_id,synced,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET package_name=excluded.package_name, service_name=excluded.service_name, total_sessions=excluded.total_sessions, used_sessions=excluded.used_sessions, price_paid=excluded.price_paid, status=excluded.status, cloud_id=COALESCE(excluded.cloud_id, client_packages.cloud_id), synced=MAX(client_packages.synced, excluded.synced), updated_at=excluded.updated_at`,
    [id, p.clientId, p.clientName, p.packageName.trim(), p.serviceName.trim(), Math.max(1, Math.floor(Number(p.totalSessions || 1))), Math.max(0, Math.floor(Number(p.usedSessions || 0))), Number(p.pricePaid || 0), p.status || 'active', p.cloudId ?? null, p.synced ?? 0, now, now]
  );
  return id;
}
export async function decrementClientPackage(id: string) {
  const db = await getDb();
  const row = await db.getFirstAsync<ClientPackage>('SELECT * FROM client_packages WHERE id=?', [id]);
  if (!row) return;
  const used = Math.min(Number(row.total_sessions || 0), Number(row.used_sessions || 0) + 1);
  const status = used >= Number(row.total_sessions || 0) ? 'completed' : 'active';
  await db.runAsync("UPDATE client_packages SET used_sessions=?, status=?, synced=0, updated_at=? WHERE id=?", [used, status, new Date().toISOString(), id]);
}
