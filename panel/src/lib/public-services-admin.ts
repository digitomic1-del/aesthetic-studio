"use server";

import { requireDeveloper } from "@/lib/auth-profile";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

export type PublicServiceInput = {
  owner: string;
  local_id: string | number;
  original_owner?: string;
  original_local_id?: string | number;
  name: string;
  description: string | null;
  price: number;
  duration_minutes: number;
  active: boolean;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function clean(value: string, max: number) {
  return String(value ?? "").trim().slice(0, max);
}

function requireUuid(value: string, field: string) {
  const id = clean(value, 120);
  if (!UUID_RE.test(id)) throw new Error(`${field} inválido`);
  return id;
}

function requireLocalId(value: string | number) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Local ID inválido");
  return id;
}

function numberValue(value: number, field: string, min = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min) throw new Error(`${field} inválido`);
  return n;
}

export async function savePublicServiceAction(input: PublicServiceInput) {
  const state = await requireDeveloper();
  if (!state.profile) throw new Error("No autenticado");

  const owner = requireUuid(input.owner, "Owner");
  const localId = requireLocalId(input.local_id);
  const name = clean(input.name, 80);
  if (name.length < 2) throw new Error("El nombre debe tener entre 2 y 80 caracteres");

  const row = {
    owner,
    local_id: localId,
    name,
    description: input.description ? clean(input.description, 500) : "",
    price: numberValue(input.price, "Precio"),
    duration_minutes: Math.max(0, Math.floor(numberValue(input.duration_minutes, "Duración"))),
    active: !!input.active,
    updated_at: new Date().toISOString(),
  };

  const admin = createAdminClient();
  const originalOwner = input.original_owner ? requireUuid(input.original_owner, "Owner original") : owner;
  const originalLocalId = input.original_local_id !== undefined ? requireLocalId(input.original_local_id) : localId;

  if (originalOwner !== owner || originalLocalId !== localId) {
    const { error } = await admin
      .from("public_services")
      .update(row)
      .eq("owner", originalOwner)
      .eq("local_id", originalLocalId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await admin
      .from("public_services")
      .upsert(row, { onConflict: "owner,local_id" });
    if (error) throw new Error(error.message);
  }

  revalidatePath("/dashboard/services");
  revalidatePath("/dashboard");
}

export async function deletePublicServiceAction(owner: string, localId: string | number) {
  await requireDeveloper();
  const admin = createAdminClient();
  const { error } = await admin
    .from("public_services")
    .delete()
    .eq("owner", requireUuid(owner, "Owner"))
    .eq("local_id", requireLocalId(localId));
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/services");
  revalidatePath("/dashboard");
}
