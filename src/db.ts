import * as SQLite from 'expo-sqlite';
import { File, Directory, Paths } from 'expo-file-system';

export interface Client { id: number; name: string; phone: string; notes: string }
export interface Supply { id: number; name: string; cost: number; uses_total: number; stock: number }
export interface RecipeItem { supply_id: number; name: string; uses: number; unit: number }
export interface ServiceFull { id: number; name: string; price: number; cost: number; recipe: RecipeItem[] }
export interface JobItem {
  id: number; client_id: number | null; client_name: string | null; date: string;
  photo: string | null; details: string; price: number; cost: number; voided: number; services: string;
}
export interface Settings { target: number; mode: 'priority' | 'percent'; pct: number }

let dbp: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbp) {
    dbp = (async () => {
      const db = await SQLite.openDatabaseAsync('studio.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT DEFAULT '', notes TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS supplies(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, cost REAL NOT NULL, uses_total REAL NOT NULL, stock REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS recipe(service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE, supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE, uses REAL NOT NULL, PRIMARY KEY(service_id, supply_id));
        CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, date TEXT NOT NULL, photo TEXT, details TEXT DEFAULT '', price REAL NOT NULL, cost REAL NOT NULL, voided INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS job_services(job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, service_id INTEGER, name TEXT NOT NULL, price REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS job_usage(job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, supply_id INTEGER NOT NULL REFERENCES supplies(id) ON DELETE CASCADE, uses REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
      `);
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

export async function listJobs(clientId?: number): Promise<JobItem[]> {
  const db = await getDb();
  if (clientId) return db.getAllAsync<JobItem>(`${JOB_SELECT} WHERE j.client_id = ? ORDER BY j.date DESC`, [clientId]);
  return db.getAllAsync<JobItem>(`${JOB_SELECT} ORDER BY j.date DESC`);
}
export async function getJobServices(jobId: number) {
  const db = await getDb();
  return db.getAllAsync<{ name: string; price: number }>('SELECT name, price FROM job_services WHERE job_id = ?', [jobId]);
}

export async function createJob(p: {
  clientId: number; serviceIds: number[]; date: Date; photo: string | null; details: string; price: number;
}): Promise<number> {
  const db = await getDb();
  const photoName = p.photo ? persistPhoto(p.photo) : null;
  let jobId = 0;
  await db.withTransactionAsync(async () => {
    const need: Record<number, number> = {};
    let cost = 0;
    const svcRows: { id: number; name: string; price: number }[] = [];
    for (const sid of p.serviceIds) {
      const svc = await db.getFirstAsync<{ id: number; name: string; price: number }>('SELECT * FROM services WHERE id=?', [sid]);
      if (svc) svcRows.push(svc);
      const rows = await db.getAllAsync<{ supply_id: number; uses: number; cost: number; total: number }>(
        'SELECT r.supply_id, r.uses, s.cost, s.uses_total AS total FROM recipe r JOIN supplies s ON s.id = r.supply_id WHERE r.service_id = ?',
        [sid]
      );
      for (const r of rows) {
        need[r.supply_id] = (need[r.supply_id] || 0) + r.uses;
        cost += (r.uses * r.cost) / r.total; // costo congelado al momento del trabajo
      }
    }
    const ins = await db.runAsync(
      'INSERT INTO jobs(client_id, date, photo, details, price, cost) VALUES (?,?,?,?,?,?)',
      [p.clientId, p.date.toISOString(), photoName, p.details, p.price, cost]
    );
    jobId = ins.lastInsertRowId;
    for (const s of svcRows) {
      await db.runAsync('INSERT INTO job_services(job_id, service_id, name, price) VALUES (?,?,?,?)', [jobId, s.id, s.name, s.price]);
    }
    for (const key of Object.keys(need)) {
      const supplyId = Number(key);
      const cur = await db.getFirstAsync<{ stock: number }>('SELECT stock FROM supplies WHERE id=?', [supplyId]);
      const used = Math.min(cur ? cur.stock : 0, need[supplyId]);
      await db.runAsync('UPDATE supplies SET stock = stock - ? WHERE id = ?', [used, supplyId]);
      await db.runAsync('INSERT INTO job_usage(job_id, supply_id, uses) VALUES (?,?,?)', [jobId, supplyId, used]);
    }
  });
  return jobId;
}

export async function voidJob(id: number) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const r = await db.runAsync('UPDATE jobs SET voided = 1 WHERE id = ? AND voided = 0', [id]);
    if (r.changes === 0) return;
    const rows = await db.getAllAsync<{ supply_id: number; uses: number }>('SELECT supply_id, uses FROM job_usage WHERE job_id = ?', [id]);
    for (const u of rows) {
      await db.runAsync('UPDATE supplies SET stock = stock + ? WHERE id = ?', [u.uses, u.supply_id]);
    }
  });
}

export async function balanceJobs(): Promise<{ date: string; price: number; cost: number }[]> {
  const db = await getDb();
  return db.getAllAsync('SELECT date, price, cost FROM jobs WHERE voided = 0');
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
