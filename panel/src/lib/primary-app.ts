import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

export async function getPrimaryApp(admin: AdminClient = createAdminClient()): Promise<Record<string, any> | null> {
  const { data, error } = await admin
    .from("apps")
    .select("*")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Record<string, any> | null) || null;
}

export async function getAppIdsForOwner(admin: AdminClient, primary: Record<string, any>): Promise<string[]> {
  const ids = new Set<string>();
  if (primary?.id) ids.add(String(primary.id));
  const ownerId = primary?.owner_id ? String(primary.owner_id) : null;
  if (ownerId) {
    const { data, error } = await admin.from("apps").select("id").eq("owner_id", ownerId);
    if (error) throw new Error(error.message);
    for (const row of data || []) ids.add(String((row as any).id));
  }
  return Array.from(ids);
}
