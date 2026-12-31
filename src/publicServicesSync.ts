import { cloudConfigured, supabase } from './cloud';
import { getDb } from './db';
import { createRealtimeChannel } from './realtime';

type RemoteService = {
  owner: string;
  local_id: number | string;
  name: string;
  price: number | string;
  description?: string | null;
  duration_minutes?: number | null;
  active?: boolean | null;
};

function localId(value: unknown) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function applyRemote(row: RemoteService | null, removed = false, expectedOwner?: string) {
  if (!row) return;
  if (expectedOwner && row.owner && row.owner !== expectedOwner) return;
  const id = localId(row.local_id);
  if (!id) return;
  const name = String(row.name ?? '').trim().slice(0, 80);
  if (!removed && name.length < 2) return;
  const active = removed || row.active === false ? 0 : 1;
  const price = Number(row.price);
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO services(id, name, price, active) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, price = excluded.price, active = excluded.active',
    [id, name, Number.isFinite(price) && price >= 0 ? price : 0, active]
  );
}

export async function syncPublicServicesFromCloud(ownerId: string) {
  if (!cloudConfigured || !ownerId) return;
  const { data, error } = await supabase
    .from('public_services')
    .select('owner,local_id,name,price,description,duration_minutes,active')
    .eq('owner', ownerId)
    .limit(500);
  if (error || !data) return;
  for (const row of data as RemoteService[]) await applyRemote(row, false, ownerId);
}

export function startPublicServicesSync(ownerId: string | undefined, onChange: () => void) {
  if (!cloudConfigured || !ownerId) return () => {};
  let alive = true;
  const changed = () => { if (alive) onChange(); };

  void syncPublicServicesFromCloud(ownerId).then(changed).catch(() => {});

  const off = createRealtimeChannel(`public-services-global-${ownerId}`, (ch) =>
    ch.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'public_services', filter: `owner=eq.${ownerId}` },
      (payload: any) => {
        try {
          if (payload.eventType === 'DELETE') {
            void applyRemote(payload.old as RemoteService, true, ownerId).then(changed).catch((err) => console.warn('[publicServicesSync] delete realtime fallÃ³:', err instanceof Error ? err.message : String(err)));
          } else {
            void applyRemote((payload.new || payload.old) as RemoteService, false, ownerId).then(changed).catch((err) => console.warn('[publicServicesSync] upsert realtime fallÃ³:', err instanceof Error ? err.message : String(err)));
          }
        } catch (err) {
          console.warn('[publicServicesSync] handler realtime fallÃ³:', err instanceof Error ? err.message : String(err));
        }
      }
    )
  );

  return () => {
    alive = false;
    try { off?.(); } catch (err) { console.warn('[publicServicesSync] cleanup realtime fallÃ³:', err instanceof Error ? err.message : String(err)); }
  };
}

