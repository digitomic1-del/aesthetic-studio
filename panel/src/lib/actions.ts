"use server";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";

async function requireUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

async function requireDeveloper() {
  const { supabase, user } = await requireUser();
  const state = await getAccessState();
  const preview = await getPreviewMode();
  const isDev = state.profile?.role === "developer" && preview !== "user";
  if (!isDev) throw new Error("No autorizado");
  return { supabase, user, profile: state.profile! };
}

export async function signOut() {
  const { supabase } = await requireUser();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function createAppAction(formData: FormData) {
  const { supabase, user } = await requireDeveloper();
  const name = String(formData.get("name") || "").trim();
  const platform = String(formData.get("platform") || "android");
  const description = String(formData.get("description") || "").trim();
  if (!name) throw new Error("Nombre requerido");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "app";
  const { data, error } = await supabase.from("apps").insert({ owner_id: user.id, name, slug, platform, description }).select("id").single();
  if (error) throw new Error(error.message);
  await supabase.from("remote_configs").insert({ app_id: data.id, config: { welcome_message: "Hola", feature_flags: {} } });
  revalidatePath("/dashboard");
}

export async function updateDeviceAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const id = String(formData.get("id"));
  const label = String(formData.get("label") || "");
  const role = String(formData.get("role") || "user");
  const { error } = await supabase.from("devices").update({ label, role: role === "developer" ? "developer" : "user" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath(`/dashboard/devices/${id}`);
  revalidatePath("/dashboard");
}

export async function toggleBlockAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const id = String(formData.get("id"));
  const blocked = String(formData.get("blocked")) === "true";
  const block_message = String(formData.get("block_message") || "Esta aplicación está temporalmente bloqueada. Contactá al soporte.");
  const { error } = await supabase.from("devices").update({ is_blocked: blocked, block_message }).eq("id", id);
  if (error) throw new Error(error.message);
  const { data: dev } = await supabase.from("devices").select("app_id").eq("id", id).single();
  if (dev) await supabase.from("device_commands").insert({ app_id: dev.app_id, device_row_id: id, command_type: blocked ? "block" : "unblock", title: blocked ? "Dispositivo bloqueado" : "Dispositivo desbloqueado", body: block_message });
  revalidatePath(`/dashboard/devices/${id}`);
  revalidatePath("/dashboard");
}

export async function sendMessageAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const app_id = String(formData.get("app_id"));
  const device_row_id = String(formData.get("device_row_id") || "") || null;
  const title = String(formData.get("title") || "Mensaje");
  const body = String(formData.get("body") || "");
  if (!body.trim()) throw new Error("Mensaje vacío");
  const { error } = await supabase.from("device_commands").insert({ app_id, device_row_id, command_type: "message", title, body, status: "pending" });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
}

export async function saveRemoteConfigAction(formData: FormData) {
  const { supabase, user } = await requireDeveloper();
  const app_id = String(formData.get("app_id"));
  const raw = String(formData.get("config") || "{}");
  let config: unknown;
  try { config = JSON.parse(raw); } catch { throw new Error("JSON inválido"); }
  const maintenance_mode = String(formData.get("maintenance_mode")) === "on";
  const { error } = await supabase.from("remote_configs").upsert({ app_id, config, maintenance_mode, updated_by: user.id, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/releases");
}

export async function publishReleaseAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const app_id = String(formData.get("app_id"));
  const version = String(formData.get("version") || "").trim();
  const apk_url = String(formData.get("apk_url") || "").trim();
  const release_notes = String(formData.get("release_notes") || "").trim();
  const force_update = String(formData.get("force_update")) === "on";
  const min_supported_version = String(formData.get("min_supported_version") || "").trim();
  const build_number_raw = String(formData.get("build_number") || "").trim();
  if (!version) throw new Error("Versión requerida");
  const { error } = await supabase.from("app_releases").insert({
    app_id, version, apk_url, release_notes, force_update, min_supported_version,
    build_number: build_number_raw ? Number(build_number_raw) : null,
    is_active: true, published_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/releases");
}

export async function toggleReleaseActiveAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const id = String(formData.get("id"));
  const active = String(formData.get("active")) === "true";
  const { error } = await supabase.from("app_releases").update({ is_active: active }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/releases");
}

export async function resolveCrashAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const id = String(formData.get("id"));
  const resolved = String(formData.get("resolved")) === "true";
  const { error } = await supabase.from("crash_logs").update({ resolved }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
}

export async function sendPcCommandAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const app_id = String(formData.get("app_id") || "");
  const command_text = String(formData.get("command_text") || "").trim();
  const action_type = String(formData.get("action_type") || "voice_task");
  if (!app_id || !command_text) throw new Error("Comando requerido");
  const { error } = await supabase.from("pc_commands").insert({ app_id, command_text, action_type, status: "pending" });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/pc");
}

export async function rerunPcCommandAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const id = String(formData.get("id") || "");
  const { error } = await supabase.from("pc_commands").update({ status: "pending", result_log: null, executed_at: null, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/pc");
}

export async function cancelPcCommandAction(formData: FormData) {
  const { supabase } = await requireDeveloper();
  const id = String(formData.get("id") || "");
  const { error } = await supabase.from("pc_commands").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending");
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/pc");
}
