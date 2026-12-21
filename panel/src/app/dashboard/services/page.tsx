import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatARS, fmtDateShort, getMyProfile } from "@/lib/auth-profile";
import { deletePublicServiceAction, savePublicServiceAction } from "@/lib/public-services-admin";

export const dynamic = "force-dynamic";

type ServiceRow = {
  id?: string;
  owner: string;
  local_id: number;
  name: string;
  description: string | null;
  price: number | null;
  duration_minutes: number | null;
  active: boolean | null;
  updated_at?: string | null;
};

type PageProps = {
  searchParams: Promise<{ owner?: string; local_id?: string }>;
};

function text(value: FormDataEntryValue | null) {
  return String(value ?? "").trim();
}

function amount(value: FormDataEntryValue | null) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export default async function ServicesPage({ searchParams }: PageProps) {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");
  if (profile?.role !== "developer") redirect("/dashboard");

  const params = await searchParams;
  const admin = createAdminClient();
  const { data } = await admin
    .from("public_services")
    .select("id,owner,local_id,name,description,price,duration_minutes,active,updated_at")
    .order("updated_at", { ascending: false })
    .limit(500);
  const rows = (data as ServiceRow[] | null) || [];
  const owners = Array.from(new Set(rows.map((row) => row.owner)));

  const requestedOwner = String(params.owner ?? "").trim();
  const requestedLocalId = Number(params.local_id ?? 0);
  let editing: ServiceRow | null = null;
  if (requestedOwner && Number.isInteger(requestedLocalId)) {
    editing = rows.find((row) => row.owner === requestedOwner && row.local_id === requestedLocalId) || null;
    if (!editing) {
      const { data: found } = await admin
        .from("public_services")
        .select("id,owner,local_id,name,description,price,duration_minutes,active,updated_at")
        .eq("owner", requestedOwner)
        .eq("local_id", requestedLocalId)
        .maybeSingle();
      editing = (found as ServiceRow | null) ?? null;
    }
  }

  async function save(formData: FormData) {
    "use server";
    await savePublicServiceAction({
      owner: text(formData.get("owner")),
      local_id: text(formData.get("local_id")),
      original_owner: text(formData.get("original_owner")) || undefined,
      original_local_id: text(formData.get("original_local_id")) || undefined,
      name: text(formData.get("name")),
      description: text(formData.get("description")) || null,
      price: amount(formData.get("price")),
      duration_minutes: Math.max(0, Math.floor(amount(formData.get("duration_minutes")))),
      active: formData.get("active") === "on",
    });
  }

  async function remove(formData: FormData) {
    "use server";
    await deletePublicServiceAction(text(formData.get("owner")), text(formData.get("local_id")));
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Servicios publicados</h1>
          <p className="text-sm text-muted">Edición global con propagación Realtime a la app y la web.</p>
        </div>
        <div className="flex gap-2">
          <Link className="btn-ghost" href="/dashboard">Volver</Link>
          {editing ? <Link className="btn-primary" href="/dashboard/services">Nuevo servicio</Link> : null}
        </div>
      </div>

      <section className="card p-5">
        <h2 className="font-medium mb-4">{editing ? "Editar servicio" : "Nuevo servicio"}</h2>
        <form action={save} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-end">
          {editing ? (
            <>
              <input type="hidden" name="original_owner" value={editing.owner} />
              <input type="hidden" name="original_local_id" value={String(editing.local_id)} />
            </>
          ) : null}
          <label className="block">
            <div className="label">Owner (user_id)</div>
            <input name="owner" list="service-owners" required defaultValue={editing?.owner ?? ""} className="input" placeholder="uuid del propietario" />
            <datalist id="service-owners">{owners.map((owner) => <option key={owner} value={owner} />)}</datalist>
          </label>
          <label className="block">
            <div className="label">Local ID</div>
            <input name="local_id" type="number" min="1" step="1" required defaultValue={editing?.local_id ?? ""} className="input" />
          </label>
          <label className="block">
            <div className="label">Nombre</div>
            <input name="name" minLength={2} maxLength={80} required defaultValue={editing?.name ?? ""} className="input" />
          </label>
          <label className="block md:col-span-2">
            <div className="label">Descripción</div>
            <input name="description" maxLength={500} defaultValue={editing?.description ?? ""} className="input" />
          </label>
          <label className="block">
            <div className="label">Precio (ARS)</div>
            <input name="price" type="number" step="0.01" min="0" defaultValue={editing?.price ?? 0} className="input" />
          </label>
          <label className="block">
            <div className="label">Duración (minutos)</div>
            <input name="duration_minutes" type="number" min="0" step="1" defaultValue={editing?.duration_minutes ?? 60} className="input" />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted pb-2">
            <input type="checkbox" name="active" defaultChecked={editing ? editing.active !== false : true} />
            Activo
          </label>
          <div className="md:col-span-2 xl:col-span-3">
            <button className="btn-primary">{editing ? "Guardar cambios" : "Crear servicio"}</button>
          </div>
        </form>
      </section>

      <section className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Listado ({rows.length})</div>
        <table className="w-full text-sm min-w-[1000px]">
          <thead className="text-xs text-muted border-b">
            <tr>
              <th className="text-left py-2 pr-3">Nombre</th>
              <th className="text-left py-2 pr-3">Owner</th>
              <th className="text-left py-2 pr-3">Local ID</th>
              <th className="text-left py-2 pr-3">Precio</th>
              <th className="text-left py-2 pr-3">Duración</th>
              <th className="text-left py-2 pr-3">Estado</th>
              <th className="text-left py-2 pr-3">Actualizado</th>
              <th className="text-left py-2">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.owner}:${row.local_id}`} className="border-b border-white/5 align-top">
                <td className="py-2 pr-3">
                  <div className="font-medium">{row.name}</div>
                  {row.description ? <div className="text-[11px] text-muted">{row.description}</div> : null}
                </td>
                <td className="py-2 pr-3 text-xs text-muted">{row.owner}</td>
                <td className="py-2 pr-3 text-muted">{row.local_id}</td>
                <td className="py-2 pr-3">{formatARS(Number(row.price ?? 0))}</td>
                <td className="py-2 pr-3 text-muted">{row.duration_minutes ?? 0}m</td>
                <td className="py-2 pr-3">
                  <span className={row.active === false ? "text-red-300" : "text-emerald-300"}>
                    {row.active === false ? "Inactivo" : "Activo"}
                  </span>
                </td>
                <td className="py-2 pr-3 text-muted">{fmtDateShort(row.updated_at)}</td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-2">
                    <Link className="btn-ghost text-xs" href={`/dashboard/services?owner=${encodeURIComponent(row.owner)}&local_id=${row.local_id}`}>Editar</Link>
                    <form action={remove}>
                      <input type="hidden" name="owner" value={row.owner} />
                      <input type="hidden" name="local_id" value={String(row.local_id)} />
                      <button className="btn-ghost text-xs text-red-300">Eliminar</button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={8} className="py-6 text-muted">Sin servicios publicados.</td></tr> : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
