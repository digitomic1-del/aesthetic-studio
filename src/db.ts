import * as SQLite from 'expo-sqlite';
import { File, Directory, Paths } from 'expo-file-system';

export interface Client { id: number; name: string; phone: string; notes: string }
export interface Supply { id: number; name: string; cost: number; uses_total: number; stock: number }
export interface RecipeItem { supply_id: number; name: string; uses: number; unit: number }
export interface ServiceFull { id: number; name: string; price: number; cost: number; recipe: RecipeItem[] }
export interface JobItem {
  id: number; client_id: number | null; client_name: string | null; date: string;
  photo: string | null; details: string; price: number; cost: number; voided: number; services: string;
  status: string; voided_at: string | null;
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

let dbp: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbp) {
    dbp = (async () => {
      const db = await SQLite.openDatabaseAsync('studio.db');
      await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      await migrate(db);
      return db;
    })();
  }
  return dbp;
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
  return {
    target: t ? Number(t) : 150000,
    mode: m === 'percent' ? 'percent' : 'priority',
    pct: p ? Number(p) : 30,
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

/* ---------- Fotos (almacenamiento interno) ---------- */
export function photoUri(name: string): string {
  return new File(Paths.document, 'photos', name).uri;
}
function persistPhoto(tmpUri: string): string {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create();
  const ext = (tmpUri.split('?')[0].split('.').pop() || 'jpg').toLowerCase();
  const name = `job_${Date.now()}.${ext}`;
  new File(tmpUri).copy(new File(dir, name));
  return name;
}
function deletePhotoFile(name: string) {
  try {
    const f = new File(Paths.document, 'photos', name);
    if (f.exists) f.delete();
  } catch {}
}
function deletePhotosDir() {
  try {
    const dir = new Directory(Paths.document, 'photos');
    if (dir.exists) dir.delete();
  } catch {}
}

/* ---------- Clientas ---------- */
export async function listClients(q = ''): Promise<Client[]> {
  const db = await getDb();
  return db.getAllAsync<Client>('SELECT * FROM clients WHERE name LIKE ? ORDER BY name COLLATE NOCASE', [`%${q.trim()}%`]);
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

/* ---------- Insumos ---------- */
export async function listSupplies(): Promise<Supply[]> {
  const db = await getDb();
  return db.getAllAsync<Supply>('SELECT * FROM supplies ORDER BY name COLLATE NOCASE');
}
export async function saveSupply(s: { id?: number; name: string; cost: number; uses_total: number; stock: number }) {
  const db = await getDb();
  if (s.id) {
    await db.runAsync('UPDATE supplies SET name=?, cost=?, uses_total=?, stock=? WHERE id=?', [s.name, s.cost, s.uses_total, s.stock, s.id]);
  } else {
    await db.runAsync('INSERT INTO supplies(name, cost, uses_total, stock) VALUES (?,?,?,?)', [s.name, s.cost, s.uses_total, s.stock]);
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
  const ss = await db.getAllAsync<{ id: number; name: string; price: number }>('SELECT * FROM services ORDER BY name COLLATE NOCASE');
  const rs = await db.getAllAsync<{ service_id: number; supply_id: number; uses: number; name: string; unit: number }>(
    'SELECT r.service_id, r.supply_id, r.uses, s.name, s.cost * 1.0 / s.uses_total AS unit FROM recipe r JOIN supplies s ON s.id = r.supply_id'
  );
  return ss.map((s) => {
    const recipe = rs
      .filter((r) => r.service_id === s.id)
      .map((r) => ({ supply_id: r.supply_id, name: r.name, uses: r.uses, unit: r.unit }));
    return { ...s, recipe, cost: recipe.reduce((a, r) => a + r.uses * r.unit, 0) };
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

export async function listJobs(clientId?: number): Promise<JobItem[]> {
  const db = await getDb();
  await purgeExpiredVoids();
  if (clientId) return db.getAllAsync<JobItem>(`${JOB_SELECT} WHERE j.client_id = ? ORDER BY j.date DESC`, [clientId]);
  return db.getAllAsync<JobItem>(`${JOB_SELECT} ORDER BY j.date DESC`);
}
export async function getJobServices(jobId: number) {
  const db = await getDb();
  return db.getAllAsync<{ name: string; price: number }>('SELECT name, price FROM job_services WHERE job_id = ?', [jobId]);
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

export async function createJob(p: {
  clientId: number; serviceIds: number[]; date: Date; photo: string | null; details: string; price: number; scheduled?: boolean;
}): Promise<number> {
  const db = await getDb();
  const photoName = p.photo ? persistPhoto(p.photo) : null;
  const scheduled = !!p.scheduled;
  let jobId = 0;
  await db.withTransactionAsync(async () => {
    const ins = await db.runAsync(
      'INSERT INTO jobs(client_id, date, photo, details, price, cost, status) VALUES (?,?,?,?,?,0,?)',
      [p.clientId, p.date.toISOString(), photoName, p.details, p.price, scheduled ? 'scheduled' : 'done']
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
export async function completeJob(id: number) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const j = await db.getFirstAsync<{ status: string; voided: number }>('SELECT status, voided FROM jobs WHERE id = ?', [id]);
    if (!j || j.voided || j.status !== 'scheduled') return;
    const rows = await db.getAllAsync<{ service_id: number }>('SELECT service_id FROM job_services WHERE job_id = ? AND service_id IS NOT NULL', [id]);
    const cost = await applyUsage(db, id, rows.map((r) => r.service_id));
    await db.runAsync("UPDATE jobs SET status = 'done', cost = ? WHERE id = ?", [cost, id]);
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

export async function balanceJobs(): Promise<{ date: string; price: number; cost: number }[]> {
  const db = await getDb();
  return db.getAllAsync('SELECT date, price, cost FROM jobs WHERE voided = 0 AND status = \'done\'');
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
    for (const t of ['job_usage', 'job_services', 'jobs', 'recipe', 'services', 'supplies', 'clients']) {
      await db.runAsync(`DELETE FROM ${t}`);
    }
  });
  deletePhotosDir();
  await kvSet('seeded', '1');
}
