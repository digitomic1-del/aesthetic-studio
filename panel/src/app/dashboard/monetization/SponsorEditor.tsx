"use client";

import { useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { saveMonetizationAction } from "@/lib/v14-actions";

type Form = {
  sponsor_enabled: boolean;
  sponsor_show_in_app: boolean;
  sponsor_show_in_booking: boolean;
  sponsor_title: string;
  sponsor_rubro: string;
  sponsor_cta_type: string;
  sponsor_cta_text: string;
  sponsor_url: string;
  referral_enabled: boolean;
  referral_reward_type: "days" | "percent";
  referral_reward_value: string;
  booking_fee_enabled: boolean;
  booking_fee_percent: string;
};

export default function SponsorEditor({ initial }: { initial: Form }) {
  const [form, setForm] = useState<Form>(initial);
  const [msg, setMsg] = useState<{ok:boolean;text:string}|null>(null);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((p) => ({ ...p, [k]: v }));
  const ctaText = form.sponsor_cta_text || (form.sponsor_cta_type === "whatsapp" ? "WhatsApp" : form.sponsor_cta_type === "instagram" ? "Instagram" : "Ver catálogo");

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setMsg(null);
    startTransition(async () => {
      try {
        await saveMonetizationAction(fd);
        setMsg({ ok: true, text: "Monetización guardada correctamente." });
      } catch (err: any) {
        setMsg({ ok: false, text: err?.message || "No se pudo guardar monetización." });
      }
    });
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sponsor_enabled} onChange={(e) => set("sponsor_enabled", e.target.checked)} className="h-4 w-4 accent-blue-500" /> Sponsor habilitado</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sponsor_show_in_app} onChange={(e) => set("sponsor_show_in_app", e.target.checked)} className="h-4 w-4 accent-blue-500" /> Mostrar dentro de la App</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sponsor_show_in_booking} onChange={(e) => set("sponsor_show_in_booking", e.target.checked)} className="h-4 w-4 accent-blue-500" /> Mostrar en portal de turnos</label>
        </div>
        <label className="block"><div className="label">Marca / título</div><input name="sponsor_title" className="input" value={form.sponsor_title} onChange={(e) => set("sponsor_title", e.target.value)} placeholder="Ej: Estudio Aliado" /></label>
        <label className="block"><div className="label">Rubro en exclusiva</div><input name="sponsor_rubro" className="input" value={form.sponsor_rubro} onChange={(e) => set("sponsor_rubro", e.target.value)} placeholder="Ej: EXTENSIONES DE PESTAÑAS" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><div className="label">Tipo de botón</div>
            <select name="sponsor_cta_type" className="input" value={form.sponsor_cta_type} onChange={(e) => set("sponsor_cta_type", e.target.value)}>
              <option value="catalogo">Catálogo</option><option value="instagram">Instagram</option><option value="whatsapp">WhatsApp</option>
            </select>
          </label>
          <label className="block"><div className="label">Texto del botón</div><input name="sponsor_cta_text" className="input" value={form.sponsor_cta_text} onChange={(e) => set("sponsor_cta_text", e.target.value)} placeholder={ctaText} /></label>
        </div>
        <label className="block"><div className="label">Enlace de destino (URL)</div><input name="sponsor_url" className="input" value={form.sponsor_url} onChange={(e) => set("sponsor_url", e.target.value)} placeholder="https://..." /></label>
        <input type="hidden" name="sponsor_enabled" value={form.sponsor_enabled ? "on" : ""} />
        <input type="hidden" name="sponsor_show_in_app" value={form.sponsor_show_in_app ? "on" : ""} />
        <input type="hidden" name="sponsor_show_in_booking" value={form.sponsor_show_in_booking ? "on" : ""} />

        <div className="border-t border-white/10 pt-4 space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.referral_enabled} onChange={(e) => set("referral_enabled", e.target.checked)} className="h-4 w-4 accent-blue-500" /> Programa de referidos activo</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><div className="label">Recompensa por referido</div>
              <select name="referral_reward_type" className="input" value={form.referral_reward_type} onChange={(e) => set("referral_reward_type", e.target.value as "days" | "percent")}>
                <option value="days">Días de membresía (al que refiere)</option><option value="percent">% de descuento (al referido)</option>
              </select>
            </label>
            <label className="block"><div className="label">{form.referral_reward_type === "days" ? "Días" : "Porcentaje (%)"}</div>
              <input name="referral_reward_value" type="number" min="0" className="input" value={form.referral_reward_value} onChange={(e) => set("referral_reward_value", e.target.value)} />
            </label>
          </div>
          <input type="hidden" name="referral_enabled" value={form.referral_enabled ? "on" : ""} />
        </div>

        <div className="border-t border-white/10 pt-4 space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.booking_fee_enabled} onChange={(e) => set("booking_fee_enabled", e.target.checked)} className="h-4 w-4 accent-blue-500" /> Comisión por seña (application_fee)</label>
          <label className="block"><div className="label">Porcentaje de comisión (%)</div>
            <input name="booking_fee_percent" type="number" min="0" max="50" step="0.01" className="input w-40" value={form.booking_fee_percent} onChange={(e) => set("booking_fee_percent", e.target.value)} />
          </label>
          <input type="hidden" name="booking_fee_enabled" value={form.booking_fee_enabled ? "on" : ""} />
        </div>
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando..." : "Guardar monetización"}</button>
        {msg ? <p className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</p> : null}
      </div>

      <div className="space-y-4">
        <div className="text-xs uppercase tracking-widest text-muted">Vista previa en vivo</div>
        {form.sponsor_enabled && form.sponsor_show_in_app ? (
          <div className="rounded-2xl border border-white/10 bg-[#111827] p-4 space-y-1">
            <div className="text-[10px] font-bold tracking-widest text-blue-400">SPONSOR EXCLUSIVO</div>
            <div className="text-sm font-semibold">{form.sponsor_title || "Marca aliada"}</div>
            <div className="text-xs text-slate-400">Exclusividad de rubro{form.sponsor_rubro ? `: ${form.sponsor_rubro}` : ""}</div>
            {form.sponsor_url ? <span className="inline-block mt-2 rounded-lg border border-blue-500 px-3 py-1.5 text-xs font-semibold text-blue-400">{ctaText}</span> : null}
          </div>
        ) : <div className="rounded-2xl border border-dashed border-white/15 p-4 text-xs text-muted">Vista previa en la App oculta</div>}
        {form.sponsor_enabled && form.sponsor_show_in_booking ? (
          <div className="rounded-2xl border border-blue-500/30 bg-blue-500/10 p-5 flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-bold tracking-widest text-blue-400">SPONSOR EXCLUSIVO</div>
              <div className="text-base font-semibold mt-1">{form.sponsor_title || "Marca aliada"}</div>
              <div className="text-xs text-slate-400 mt-1">Exclusividad de rubro{form.sponsor_rubro ? `: ${form.sponsor_rubro}` : ""}</div>
            </div>
            {form.sponsor_url ? <span className="btn-primary text-xs">{ctaText} <ExternalLink size={12} /></span> : null}
          </div>
        ) : <div className="rounded-2xl border border-dashed border-white/15 p-4 text-xs text-muted">Vista previa en portal de turnos oculta</div>}
      </div>
    </form>
  );
}
