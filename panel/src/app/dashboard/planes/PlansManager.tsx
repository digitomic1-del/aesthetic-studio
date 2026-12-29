"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, RotateCcw, Save, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import {
  archiveAppPlanAction,
  deleteAppPlanAction,
  restoreAppPlanAction,
  saveAppPlanAction,
} from "@/lib/v14-actions";
const formatARS = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

type SwitchKey =
  | "staff_roles_enabled"
  | "technical_sheets_enabled"
  | "digital_consents_enabled"
  | "gift_cards_enabled"
  | "session_packages_enabled"
  | "stock_alerts_enabled"
  | "online_booking_enabled"
  | "ai_assistant_enabled"
  | "referrals_enabled"
  | "advanced_reports"
  | "ad_free";

type SwitchMeta = { key: SwitchKey; title: string; desc: string; group: string };

const MODULE_SWITCHES: SwitchMeta[] = [
  {
    key: "staff_roles_enabled",
    title: "Modo Recepción y Roles",
    desc: "Habilita switch Dueño/Recepción con PIN del dueño (también activo si Máx. personal > 1). Apagado = entra directo como Dueño sin PIN.",
    group: "Roles y Modo Recepción",
  },
  {
    key: "technical_sheets_enabled",
    title: "Fichas técnicas",
    desc: "Ficha técnica y evolución de uñas por clienta. Disponible también en Recepción si está ON.",
    group: "Operación de Estudio (también en Recepción)",
  },
  {
    key: "digital_consents_enabled",
    title: "Consentimientos informados",
    desc: "Consentimientos digitales firmados por la clienta. Disponible en Recepción si está ON.",
    group: "Operación de Estudio (también en Recepción)",
  },
  {
    key: "gift_cards_enabled",
    title: "Gift Cards",
    desc: "Emisión y canje de tarjetas de regalo del estudio. Disponible en Recepción si está ON.",
    group: "Operación de Estudio (también en Recepción)",
  },
  {
    key: "session_packages_enabled",
    title: "Paquetes de sesiones",
    desc: "Paquetes prepagos de sesiones por clienta. Disponible en Recepción si está ON.",
    group: "Operación de Estudio (también en Recepción)",
  },
  {
    key: "stock_alerts_enabled",
    title: "Alertas de stock",
    desc: "Alertas de stock bajo / mínimo. Los costos de insumos siempre se ocultan en Recepción.",
    group: "Operación de Estudio (también en Recepción)",
  },
  {
    key: "online_booking_enabled",
    title: "Agenda online",
    desc: "Portal público de reservas online (también validado server-side en RPC/DB).",
    group: "Ventas, IA y Reportes (solo Dueño en admin)",
  },
  {
    key: "ai_assistant_enabled",
    title: "Asistente IA",
    desc: "Asistente de IA para notas técnicas y reactivación (protegido en /api/app/ai-assistant).",
    group: "Ventas, IA y Reportes (solo Dueño en admin)",
  },
  {
    key: "referrals_enabled",
    title: "Referidos",
    desc: "Habilita programa de referidos para clientas de este plan.",
    group: "Ventas, IA y Reportes (solo Dueño en admin)",
  },
  {
    key: "advanced_reports",
    title: "Reportes avanzados / Rentabilidad",
    desc: "Analítica avanzada, márgenes y rentabilidad detallada en Balance (oculto en Recepción).",
    group: "Ventas, IA y Reportes (solo Dueño en admin)",
  },
  {
    key: "ad_free",
    title: "Sin publicidad (Ad-Free)",
    desc: "Quita banners de sponsors y proveedores patrocinados en la app.",
    group: "Ventas, IA y Reportes (solo Dueño en admin)",
  },
];

type Preset = {
  label: string;
  values: Partial<Record<SwitchKey | "max_staff" | "max_devices", boolean | number>>;
};

const PRESETS: Record<string, Preset> = {
  inicial: {
    label: "Default Inicial",
    values: {
      staff_roles_enabled: false,
      online_booking_enabled: false,
      advanced_reports: false,
      ad_free: false,
      ai_assistant_enabled: false,
      technical_sheets_enabled: true,
      stock_alerts_enabled: false,
      digital_consents_enabled: false,
      gift_cards_enabled: false,
      session_packages_enabled: false,
      referrals_enabled: true,
      max_staff: 1,
    },
  },
  estudio: {
    label: "Default Estudio",
    values: {
      staff_roles_enabled: true,
      online_booking_enabled: true,
      technical_sheets_enabled: true,
      digital_consents_enabled: true,
      gift_cards_enabled: true,
      session_packages_enabled: true,
      stock_alerts_enabled: true,
      referrals_enabled: true,
      ai_assistant_enabled: false,
      advanced_reports: false,
      ad_free: false,
    },
  },
  clinica: {
    label: "Default Clínica",
    values: {
      staff_roles_enabled: true,
      online_booking_enabled: true,
      technical_sheets_enabled: true,
      digital_consents_enabled: true,
      gift_cards_enabled: true,
      session_packages_enabled: true,
      stock_alerts_enabled: true,
      ai_assistant_enabled: true,
      referrals_enabled: true,
      advanced_reports: true,
      ad_free: true,
    },
  },
};

type PlanFormState = {
  id: string;
  code: string;
  name: string;
  price: string;
  max_devices: string;
  max_staff: string;
  sort_order: string;
  duration_days: string;
  billing_period: string;
  badge: string;
  features: string;
  is_active: boolean;
  is_featured: boolean;
} & Record<SwitchKey, boolean>;

function toFormState(plan: any): PlanFormState {
  const num = (v: any, d: number) => (v === null || v === undefined || v === "" ? String(d) : String(v));
  return {
    id: String(plan?.id || ""),
    code: String(plan?.code || ""),
    name: String(plan?.name || ""),
    price: num(plan?.price, 0),
    max_devices: num(plan?.max_devices, 1),
    max_staff: num(plan?.max_staff, 1),
    sort_order: num(plan?.sort_order, 0),
    duration_days: num(plan?.duration_days, 30),
    billing_period: String(plan?.billing_period || "monthly"),
    badge: String(plan?.badge || ""),
    features: Array.isArray(plan?.features) ? plan.features.join("\n") : "",
    is_active: plan?.is_active !== false,
    is_featured: Boolean(plan?.is_featured),
    staff_roles_enabled: Boolean(plan?.staff_roles_enabled),
    technical_sheets_enabled: Boolean(plan?.technical_sheets_enabled ?? true),
    digital_consents_enabled: Boolean(plan?.digital_consents_enabled),
    gift_cards_enabled: Boolean(plan?.gift_cards_enabled),
    session_packages_enabled: Boolean(plan?.session_packages_enabled),
    stock_alerts_enabled: Boolean(plan?.stock_alerts_enabled),
    online_booking_enabled: Boolean(plan?.online_booking_enabled),
    ai_assistant_enabled: Boolean(plan?.ai_assistant_enabled),
    referrals_enabled: Boolean(plan?.referrals_enabled ?? true),
    advanced_reports: Boolean(plan?.advanced_reports),
    ad_free: Boolean(plan?.ad_free),
  };
}

const NEW_PLAN_DEFAULTS: PlanFormState = toFormState({
  code: "",
  name: "",
  price: 30000,
  max_devices: 2,
  max_staff: 1,
  sort_order: 40,
  duration_days: 30,
  billing_period: "monthly",
  badge: "",
  features: "",
  is_active: true,
  is_featured: false,
  ...PRESETS.inicial.values,
});

type Banner = { kind: "ok" | "warn" | "err"; text: string } | null;

function ToggleSwitch({
  name,
  checked,
  onChange,
  title,
  desc,
}: {
  name: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  desc?: string;
}) {
  return (
    <label className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 cursor-pointer hover:bg-white/[0.04] transition">
      <span className="min-w-0">
        <span className="block text-xs font-medium text-white/90">{title}</span>
        {desc ? <span className="block text-[11px] leading-snug text-muted mt-0.5">{desc}</span> : null}
      </span>
      <input
        type="checkbox"
        name={name}
        value="on"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        aria-hidden="true"
        className={`mt-0.5 relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? "bg-emerald-500" : "bg-white/15"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </label>
  );
}

function PlanCard({
  plan,
  summary,
  isNew = false,
}: {
  plan?: any;
  summary?: any;
  isNew?: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<PlanFormState>(isNew ? NEW_PLAN_DEFAULTS : toFormState(plan));
  const [banner, setBanner] = useState<Banner>(null);
  const [offerArchive, setOfferArchive] = useState(false);
  const [pending, startTransition] = useTransition();

  const setField = <K extends keyof PlanFormState>(key: K, value: PlanFormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const applyPreset = (presetKey: string) => {
    const p = PRESETS[presetKey];
    if (!p) return;
    setForm((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(p.values)) {
        (next as any)[k] = typeof v === "number" ? String(v) : Boolean(v);
      }
      return next;
    });
    setBanner({ kind: "ok", text: `${p.label} cargado en el formulario. Tocá "Guardar plan" para publicarlo en vivo.` });
  };

  const doSave = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBanner(null);
    setOfferArchive(false);
    startTransition(async () => {
      try {
        await saveAppPlanAction(fd);
        setBanner({
          kind: "ok",
          text: isNew
            ? "Plan creado y publicado. Se propaga en vivo a usuarios activos (one_time y recurring) sin OTA."
            : "Plan guardado. Los switches ya impactan en vivo en la app (one_time y recurring), sin OTA ni recompilar.",
        });
        router.refresh();
      } catch (err: any) {
        setBanner({ kind: "err", text: err?.message || "No se pudo guardar el plan." });
      }
    });
  };

  const doDelete = (formEl: HTMLFormElement | null) => {
    const fd = formEl ? new FormData(formEl) : new FormData();
    if (form?.id && !fd.get("id")) fd.set("id", form.id);
    if (summary && summary.can_delete_physical === false) {
      setBanner(null);
      setOfferArchive(true);
      startTransition(async () => {
        try {
          const res = await deleteAppPlanAction(fd);
          if (res.ok) {
            setBanner({ kind: "ok", text: res.message });
            setOfferArchive(false);
            router.refresh();
          } else {
            setBanner({ kind: "warn", text: res.message });
            setOfferArchive(Boolean(res.blocked));
            router.refresh();
          }
        } catch (err: any) {
          setBanner({ kind: "err", text: err?.message || "No se pudo eliminar el plan." });
        }
      });
      return;
    }
    const okConfirm =
      typeof window === "undefined"
        ? true
        : window.confirm(
            `¿Eliminar físicamente el plan "${form.code}"? Solo se permite porque no tiene usuarios ni historial vinculado. Esta acción no se puede deshacer.`
          );
    if (!okConfirm) return;

    setBanner(null);
    setOfferArchive(false);
    startTransition(async () => {
      try {
        const res = await deleteAppPlanAction(fd);
        if (res.ok) {
          setBanner({ kind: "ok", text: res.message });
          router.refresh();
        } else {
          setBanner({ kind: "warn", text: res.message });
          setOfferArchive(Boolean(res.blocked));
          router.refresh();
        }
      } catch (err: any) {
        setBanner({ kind: "err", text: err?.message || "No se pudo eliminar el plan." });
      }
    });
  };

  const doArchive = (restore = false) => {
    const fd = new FormData();
    fd.set("id", form.id);
    setBanner(null);
    startTransition(async () => {
      try {
        const res = restore ? await restoreAppPlanAction(fd) : await archiveAppPlanAction(fd);
        setForm((prev) => ({ ...prev, is_active: restore }));
        setBanner({ kind: "ok", text: res.message });
        setOfferArchive(false);
        router.refresh();
      } catch (err: any) {
        setBanner({ kind: "err", text: err?.message || "No se pudo actualizar el estado del plan." });
      }
    });
  };

  const groups = ["Roles y Modo Recepción", "Operación de Estudio (también en Recepción)", "Ventas, IA y Reportes (solo Dueño en admin)"];
  const membersCount = Number(summary?.members ?? 0);
  const activeMembersCount = Number(summary?.active_members ?? 0);
  const historyCount = Number(summary?.checkout_attempts ?? 0) + Number(summary?.manual_payments ?? 0) + Number(summary?.historical_events ?? 0);
  const staffRolesEffective = form.staff_roles_enabled || Number(form.max_staff || 1) > 1;

  return (
    <form onSubmit={doSave} className={`rounded-2xl border p-4 space-y-4 ${form.is_active ? "border-white/10 bg-white/[0.02]" : "border-amber-500/30 bg-amber-500/[0.03]"}`}>
      {form.id ? <input type="hidden" name="id" value={form.id} /> : null}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="badge border-accent/30 bg-accent/10 text-accent">{form.code || "nuevo"}</span>
          {form.is_active ? (
            <span className="badge border-emerald-500/30 bg-emerald-500/10 text-emerald-300">Activo en tienda</span>
          ) : (
            <span className="badge border-amber-500/40 bg-amber-500/15 text-amber-200">Archivado (is_active=false)</span>
          )}
        </div>
        <ToggleSwitch
          name="is_active"
          checked={form.is_active}
          onChange={(v) => setField("is_active", v)}
          title="Visible / Activo"
        />
      </div>

      {!isNew && summary ? (
        <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-[11px] text-muted flex flex-wrap gap-x-3 gap-y-1">
          <span>
            Vinculados: <strong className="text-white/90">{membersCount}</strong> usuarios ({activeMembersCount} activos)
          </span>
          <span>Historial/pagos: <strong className="text-white/90">{historyCount}</strong></span>
          <span>Archivado sigue editable; borrado físico solo sin vínculos.</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span>Presets de módulos:</span>
        {Object.entries(PRESETS).map(([k, p]) => (
          <button
            key={k}
            type="button"
            onClick={() => applyPreset(k)}
            className="badge border-white/15 bg-white/5 text-white/80 hover:bg-white/10 px-2 py-0.5 cursor-pointer"
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><div className="label">Nombre</div><input className="input" name="name" value={form.name} onChange={(e) => setField("name", e.target.value)} required placeholder="Estudio" /></label>
        <label className="block"><div className="label">Código</div><input className="input" name="code" value={form.code} onChange={(e) => setField("code", e.target.value)} required placeholder="estudio" /></label>
        <label className="block"><div className="label">Precio (ARS)</div><input className="input" type="number" min="0" step="0.01" name="price" value={form.price} onChange={(e) => setField("price", e.target.value)} /></label>
        <label className="block"><div className="label">Máximo de dispositivos</div><input className="input" type="number" min="1" name="max_devices" value={form.max_devices} onChange={(e) => setField("max_devices", e.target.value)} /></label>
        <label className="block">
          <div className="label">Máximo de personal (max_staff)</div>
          <input className="input" type="number" min="1" max="500" name="max_staff" value={form.max_staff} onChange={(e) => setField("max_staff", e.target.value)} />
          <div className="text-[10px] text-muted mt-1">Si &gt; 1, Modo Recepción con PIN queda habilitado aunque el switch esté apagado.</div>
        </label>
        <label className="block"><div className="label">Orden</div><input className="input" type="number" name="sort_order" value={form.sort_order} onChange={(e) => setField("sort_order", e.target.value)} /></label>
        <label className="block"><div className="label">Duración (días)</div><input className="input" type="number" min="1" max="3650" name="duration_days" value={form.duration_days} onChange={(e) => setField("duration_days", e.target.value)} /></label>
        <label className="block"><div className="label">Período de facturación</div>
          <select className="input" name="billing_period" value={form.billing_period} onChange={(e) => setField("billing_period", e.target.value)}>
            <option value="one_time">Pago único</option>
            <option value="daily">Diario</option>
            <option value="weekly">Semanal</option>
            <option value="monthly">Mensual</option>
            <option value="quarterly">Trimestral</option>
            <option value="semiannual">Semestral</option>
            <option value="annual">Anual</option>
            <option value="lifetime">De por vida</option>
          </select>
        </label>
        <label className="block sm:col-span-2"><div className="label">Etiqueta / badge</div><input className="input" name="badge" value={form.badge} onChange={(e) => setField("badge", e.target.value)} placeholder="Más elegido" /></label>
      </div>

      <div className="rounded-xl border border-white/10 bg-black/20 p-3 flex items-center justify-between gap-3">
        <div className="text-xs">
          <div className="font-medium">Estado Modo Recepción efectivo</div>
          <div className="text-muted text-[11px] mt-0.5">
            {staffRolesEffective
              ? "Habilitado: la app ofrece switch Dueño/Recepción con PIN (staff_roles o max_staff > 1)."
              : "Deshabilitado: la app entra directo como Dueño, sin selector ni PIN."}
          </div>
        </div>
        <span className={`badge ${staffRolesEffective ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-white/15 bg-white/5 text-muted"}`}>
          {staffRolesEffective ? "ON" : "OFF"}
        </span>
      </div>

      <div className="space-y-3">
        {groups.map((group) => (
          <div key={group} className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-accent/90 pt-1">{group}</div>
            <div className="space-y-2">
              {MODULE_SWITCHES.filter((s) => s.group === group).map((s) => (
                <ToggleSwitch
                  key={s.key}
                  name={s.key}
                  checked={form[s.key]}
                  onChange={(v) => setField(s.key, v)}
                  title={s.title}
                  desc={s.desc}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      <label className="block">
        <div className="label">Beneficios mostrados en checkout (uno por línea)</div>
        <textarea className="input text-xs min-h-[80px]" name="features" defaultValue={form.features} key={form.features} />
      </label>
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" name="is_featured" value="on" checked={form.is_featured} onChange={(e) => setField("is_featured", e.target.checked)} className="h-4 w-4 accent-blue-500" />
        Plan destacado en tienda
      </label>

      <div className="text-xs text-muted">
        {formatARS(Number(form.price || 0))} ARS / {form.billing_period}
      </div>

      {banner ? (
        <div
          className={`rounded-xl border p-3 text-xs space-y-2 ${
            banner.kind === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : banner.kind === "warn"
              ? "border-amber-500/40 bg-amber-500/15 text-amber-100"
              : "border-red-500/40 bg-red-500/15 text-red-100"
          }`}
        >
          <div className="flex items-start gap-2">
            {banner.kind === "warn" || banner.kind === "err" ? <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" /> : null}
            <span>{banner.text}</span>
          </div>
          {offerArchive && !isNew ? (
            <button type="button" disabled={pending} onClick={() => doArchive(false)} className="btn-primary text-xs w-full justify-center mt-2 bg-emerald-600 border-emerald-600">
              <Archive className="h-3.5 w-3.5" /> Archivar plan en su lugar (is_active = false)
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2 pt-1">
        <button type="submit" disabled={pending} className="btn-primary w-full justify-center">
          <Save className="h-4 w-4" /> {pending ? "Guardando..." : isNew ? "Crear plan" : "Guardar plan"}
        </button>
        {!isNew ? (
          <div className="grid grid-cols-2 gap-2">
            {form.is_active ? (
              <button type="button" disabled={pending} onClick={() => doArchive(false)} className="btn-ghost w-full justify-center text-xs" title="Oculta el plan de la tienda sin afectar usuarios activos">
                <Archive className="h-3.5 w-3.5" /> Archivar
              </button>
            ) : (
              <button type="button" disabled={pending} onClick={() => doArchive(true)} className="btn-ghost w-full justify-center text-xs border-emerald-500/30 text-emerald-300">
                <RotateCcw className="h-3.5 w-3.5" /> Reactivar
              </button>
            )}
            <button type="button" disabled={pending} onClick={(e) => doDelete(e.currentTarget.form)} className="btn-danger w-full justify-center text-xs" title="Solo borra físicamente si el plan nunca tuvo usuarios ni vínculos">
              <Trash2 className="h-3.5 w-3.5" /> Eliminar
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}

export default function PlansManager({ plans, summaries }: { plans: any[]; summaries: Record<string, any> }) {
  const groups = ["Roles y Modo Recepción", "Operación de Estudio (también en Recepción)", "Ventas, IA y Reportes (solo Dueño en admin)"];

  return (
    <div className="space-y-6">
      <section className="card p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" /> Matriz visual de switches por plan (SSOT app_plans)
            </h2>
            <p className="text-xs text-muted mt-1 max-w-4xl">
              Cada switch escribe en <code>app_plans</code>. La app escucha cambios en vivo (Supabase Realtime + refresco al volver a primer plano) y los usuarios activos (<code>one_time</code> y <code>recurring</code>) reciben los cambios al instante, sin OTA ni recompilar.
              Planes archivados (<code>is_active=false</code>) no se ofrecen a clientes nuevos, pero quienes ya los tenían conservan sus permisos.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/10 text-muted">
                <th className="text-left py-2 pr-4 font-medium">Módulo / capacidad</th>
                {plans.map((p) => (
                  <th key={p.id} className="text-center py-2 px-3 font-semibold">
                    <div className="flex flex-col items-center gap-1">
                      <span className="text-white">{p.name}</span>
                      <span className={`badge ${p.is_active !== false ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-amber-500/40 bg-amber-500/15 text-amber-200"}`}>
                        {p.code}{p.is_active === false ? " · archivado" : ""}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Fragment key={g}>
                  <tr className="bg-white/[0.03]">
                    <td colSpan={plans.length + 1} className="py-1.5 px-2 text-[10px] uppercase tracking-wider text-accent/90 font-semibold">{g}</td>
                  </tr>
                  {MODULE_SWITCHES.filter((s) => s.group === g).map((s) => (
                    <tr key={s.key} className="border-b border-white/5">
                      <td className="py-2 pr-4">
                        <div className="font-medium text-white/90">{s.title}</div>
                        <div className="text-[10px] text-muted">{s.key}</div>
                      </td>
                      {plans.map((p) => {
                        const on = Boolean(p[s.key]);
                        return (
                          <td key={p.id} className="py-2 px-3 text-center">
                            <span className={`badge ${on ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-white/10 bg-white/5 text-muted"}`}>
                              {on ? "ON" : "OFF"}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
              <tr className="border-b border-white/5">
                <td className="py-2 pr-4">
                  <div className="font-medium text-white/90">Máximo de personal (max_staff)</div>
                  <div className="text-[10px] text-muted">Si &gt; 1 activa Modo Recepción con PIN</div>
                </td>
                {plans.map((p) => (
                  <td key={p.id} className="py-2 px-3 text-center font-semibold">{Number(p.max_staff || 1)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-5 space-y-4">
        <div>
          <h2 className="font-semibold">Editar planes y switches ({plans.length})</h2>
          <p className="text-xs text-muted mt-1">
            Archivar (<code>is_active=false</code>) oculta el plan de la tienda sin quitar permisos ni cortar renovaciones. Eliminar solo borra físicamente si el plan nunca tuvo usuarios ni historial; si tiene vínculos, la acción devuelve el bloqueo y ofrece Archivar.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} summary={summaries[String(plan.id)] || null} />
          ))}
        </div>
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="font-semibold">Nuevo plan</h2>
        <PlanCard isNew />
      </section>
    </div>
  );
}
