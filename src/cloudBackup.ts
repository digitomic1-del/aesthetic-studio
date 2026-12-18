import { supabase, cloudConfigured } from './cloud';
import { exportData, importData, getDb } from './db';

type BackupRow = { owner: string; payload: unknown; updated_at: string; app_version: number };

async function localFingerprint() {
  const db = await getDb();
  const [c, j, s, sv] = await Promise.all([
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM clients'),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM jobs'),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM supplies'),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM services'),
  ]);
  return (c?.n || 0) + (j?.n || 0) * 10 + (s?.n || 0) + (sv?.n || 0);
}

export async function syncCloudBackup(ownerId: string): Promise<{ pulled?: boolean; pushed?: boolean; reason?: string }> {
  if (!cloudConfigured || !ownerId) return { reason: 'no_cloud' };
  const { data: remote, error } = await supabase
    .from('user_backups')
    .select('owner,payload,updated_at,app_version')
    .eq('owner', ownerId)
    .maybeSingle();
  if (error && error.code !== 'PGRST116') {
    // table may not exist yet or no access
    return { reason: error.message || 'read_error' };
  }
  const localFp = await localFingerprint();
  const remotePayload = (remote as BackupRow | null)?.payload;
  const hasRemote = !!remotePayload && typeof remotePayload === 'object';

  if (hasRemote && localFp === 0) {
    const text = JSON.stringify(remotePayload);
    await importData(text);
    return { pulled: true };
  }

  // Push local snapshot (source of truth on this device) when it has data, or when no remote exists.
  if (localFp > 0 || !hasRemote) {
    const text = await exportData();
    const payload = JSON.parse(text);
    const { error: upErr } = await supabase.from('user_backups').upsert({
      owner: ownerId,
      payload,
      updated_at: new Date().toISOString(),
      app_version: 2,
    }, { onConflict: 'owner' });
    if (upErr) return { reason: upErr.message || 'write_error' };
    return { pushed: true };
  }

  return { reason: 'noop' };
}

export async function pullCloudBackup(ownerId: string): Promise<boolean> {
  if (!cloudConfigured || !ownerId) return false;
  const { data, error } = await supabase.from('user_backups').select('payload').eq('owner', ownerId).maybeSingle();
  if (error || !data?.payload) return false;
  await importData(JSON.stringify(data.payload));
  return true;
}
