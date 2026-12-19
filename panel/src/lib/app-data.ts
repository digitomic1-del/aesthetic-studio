import "server-only";
import { createClient } from "@/lib/supabase/server";

export async function getVisibleApps() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("apps").select("*").order("created_at", { ascending: false });
  return { apps: data || [], user, supabase };
}
