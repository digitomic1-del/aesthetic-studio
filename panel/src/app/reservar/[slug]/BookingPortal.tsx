"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { CalendarDays, CheckCircle2, Clock3, ExternalLink, RefreshCw, Search, Sparkles, XCircle } from "lucide-react";

type Profile = {
  owner: string; slug: string; business_name: string; logo_url: string | null;
  deposit_percent: number; deposit_mode: string; refund_window_hours: number;
  auto_accept_deposits: boolean; reschedule_enabled: boolean; cancel_enabled: boolean;
  booking_enabled: boolean; booking_fee_enabled: boolean;
  address_text?: string | null; google_maps_url?: string | null; instagram_url?: string | null;
  whatsapp_contact?: string | null; schedule_summary?: string | null; bio_description?: string | null;
};
type Service = { id: string; local_id: number; name: string; description: string; price: number; duration_minutes: number };
type Slot = { id: string; starts_at: string };
type Sponsor = { title: string; rubro: string; cta_type: string; cta_text: string; url: string };
type Appointment = {
  id: string; service_name: string | null; starts_at: string | null; status: string;
  approval_status: string; deposit_status: string; deposit_amount: number; booking_code: string | null;
};
type Staff = { id: string; name: string; role_label: string };
type ProfileResponse = { profile: Profile; services: Service[]; staff?: Staff[]; sponsor: Sponsor | null; error?: string };
type AvailabilityResponse = { date: string; occupied: string[]; slots: Slot[] };

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const publicClient = supabaseUrl && anonKey ? createClient(supabaseUrl, anonKey, { auth: { persistSession: false } }) : null;
const PROFILE_TTL_MS = 60_000;
const profileCache = new Map<string, { ts: number; data: ProfileResponse }>();
const DOUBLE_BOOKING_MESSAGE = "Ese horario acaba de ser reservado por otra persona, elegí otro disponible";

function trackSponsorClick(slug: string) {
  void fetch("/api/booking/track-sponsor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug }),
    keepalive: true,
  }).catch(() => undefined);
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "-";
  try { return new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); }
  catch { return iso; }
}
function fmtHour(iso: string) {
  try { return new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }); }
  catch { return iso; }
}
function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function normalizePhone(value: string) { return value.replace(/\D/g, ""); }
function isValidPhone(value: string) { const d = normalizePhone(value); return d.length >= 8 && d.length <= 15; }
function normalizeBookingCode(value: string) { return value.trim().toUpperCase().replace(/^AS-/, ""); }
function isValidBookingCode(value: string) { return /^[A-Z0-9]{6,8}$/.test(normalizeBookingCode(value)); }
function toFutureIso(value: string) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now() + 60_000) return null;
  return d.toISOString();
}
function isUniqueViolation(e: any) {
  const code = String(e?.code || "");
  const msg = String(e?.message || "");
  return code === "23505" || msg.includes("23505") || /duplicate key value/i.test(msg);
}

export default function BookingPortal({ slug }: { slug: string }) {
  const [tab, setTab] = useState<"request" | "manage">("request");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loadError, setLoadError] = useState("");

  const [selectedDate, setSelectedDate] = useState(() => localDateKey());
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const availabilityLockRef = useRef(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityTick, setAvailabilityTick] = useState(0);

  const [serviceName, setServiceName] = useState("");
  const [staffId, setStaffId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [customStart, setCustomStart] = useState("");
  const [clientName, setClientName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [lookupPhone, setLookupPhone] = useState("");
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const lookupLockRef = useRef(false);
  const [actionBusy, setActionBusy] = useState("");
  const actionLockRef = useRef("");
  const [rescheduleAt, setRescheduleAt] = useState<Record<string, string>>({});
  const [manageFeedback, setManageFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const cached = profileCache.get(slug);
    if (cached && Date.now() - cached.ts < PROFILE_TTL_MS) {
      setData(cached.data);
      setServiceName((cur) => cur || cached.data.services[0]?.name || "");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const r = await fetch(`/api/booking/profile?slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({} as any));
      if (!r.ok) throw new Error(j?.error === "enlace_invalido" ? "No encontramos este estudio." : (j?.error || "No se pudo cargar el enlace."));
      profileCache.set(slug, { ts: Date.now(), data: j as ProfileResponse });
      setData(j as ProfileResponse);
      setServiceName((cur) => cur || j?.services?.[0]?.name || "");
    } catch (e: any) {
      setLoadError(e?.message || "No se pudo cargar el enlace.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (loadError || !data) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setAvailabilityBusy(true);
      setAvailabilityError("");
      (async () => {
        try {
          const r = await fetch(
            `/api/booking/availability?slug=${encodeURIComponent(slug)}&date=${encodeURIComponent(selectedDate)}`,
            { cache: "no-store", signal: controller.signal },
          );
          const j = await r.json().catch(() => ({} as any));
          if (!r.ok) throw new Error(j?.error || "No se pudieron consultar los horarios.");
          if (!controller.signal.aborted) setAvailability(j as AvailabilityResponse);
        } catch (e: any) {
          if (e?.name !== "AbortError") setAvailabilityError(e?.message || "No se pudieron consultar los horarios.");
        } finally {
          if (!controller.signal.aborted) setAvailabilityBusy(false);
        }
      })();
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [slug, selectedDate, availabilityTick, data, loadError]);

  useEffect(() => {
    const onFocus = () => setAvailabilityTick((t) => t + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const refreshAvailability = async () => {
    if (availabilityLockRef.current) return;
    availabilityLockRef.current = true;
    setAvailabilityBusy(true);
    setAvailabilityError("");
    try {
      const r = await fetch(
        `/api/booking/availability?slug=${encodeURIComponent(slug)}&date=${encodeURIComponent(selectedDate)}`,
        { cache: "no-store" },
      );
      const j = await r.json().catch(() => ({} as any));
      if (!r.ok) throw new Error(j?.error || "No se pudieron consultar los horarios.");
      setAvailability(j as AvailabilityResponse);
    } catch (e: any) {
      setAvailabilityError(e?.message || "No se pudieron consultar los horarios.");
    } finally {
      availabilityLockRef.current = false;
      setAvailabilityBusy(false);
    }
  };

  const submitRequest = async () => {
    if (submitLockRef.current || isSubmitting) return;
    setFeedback(null);
    if (!data?.profile.booking_enabled) { setFeedback({ ok: false, text: "El estudio no está recibiendo turnos ahora." }); return; }
    if (!serviceName) { setFeedback({ ok: false, text: "Elegí un servicio." }); return; }
    if (clientName.trim().length < 2) { setFeedback({ ok: false, text: "Ingresá tu nombre." }); return; }
    if (!isValidPhone(phone)) { setFeedback({ ok: false, text: "Ingresá un celular válido (entre 8 y 15 dígitos)." }); return; }
    const selectedSlot = slotId ? availability?.slots.find((s) => s.id === slotId) : null;
    const chosenIso = slotId ? (selectedSlot?.starts_at || null) : toFutureIso(customStart);
    if (!chosenIso) { setFeedback({ ok: false, text: "Elegí una fecha y horario futuros válidos." }); return; }
    if (availability?.occupied.includes(chosenIso)) {
      setFeedback({ ok: false, text: DOUBLE_BOOKING_MESSAGE });
      setSlotId("");
      setAvailabilityTick((t) => t + 1);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const r = await fetch("/api/booking/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          service_name: serviceName,
          staff_id: staffId || null,
          client_name: clientName.trim(),
          phone: normalizePhone(phone),
          email: email.trim(),
          slot_id: slotId || null,
          starts_at: slotId ? null : chosenIso,
          notes: notes.trim(),
        }),
      });
      const j = await r.json().catch(() => ({} as any));
      if (!r.ok) {
        if (r.status === 409) { setSlotId(""); setAvailabilityTick((t) => t + 1); }
        throw new Error(j?.error || "No se pudo enviar la solicitud.");
      }
      if (j?.checkout_url) {
        setFeedback({ ok: true, text: `Solicitud ${j.booking_code} creada. Abriendo Mercado Pago para pagar la seña...` });
        window.location.assign(String(j.checkout_url));
        return;
      }
      setFeedback({ ok: true, text: `¡Listo! Tu solicitud ${j.booking_code} fue enviada. El estudio la confirmará pronto.` });
      setClientName(""); setPhone(""); setEmail(""); setNotes(""); setSlotId(""); setCustomStart("");
      setAvailabilityTick((t) => t + 1);
    } catch (e: any) {
      setFeedback({ ok: false, text: isUniqueViolation(e) ? DOUBLE_BOOKING_MESSAGE : (e?.message || "No se pudo enviar la solicitud.") });
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const lookupAppointments = async () => {
    if (lookupLockRef.current || lookupBusy) return;
    setManageFeedback(null);
    if (!isValidPhone(lookupPhone)) { setManageFeedback({ ok: false, text: "Ingresá un celular válido (entre 8 y 15 dígitos)." }); return; }
    lookupLockRef.current = true;
    setLookupBusy(true);
    try {
      if (!publicClient) throw new Error("La conexión con turnos no está disponible.");
      const { data: rows, error } = await publicClient.rpc("get_client_appointments_by_slug", { p_slug: slug, p_phone: normalizePhone(lookupPhone) });
      if (error) throw new Error(error.message || "No se pudieron consultar tus turnos.");
      setAppointments((Array.isArray(rows) ? rows : []) as Appointment[]);
      if (!rows || (Array.isArray(rows) && rows.length === 0)) {
        setManageFeedback({ ok: true, text: "No encontramos turnos para ese celular en este estudio." });
      }
    } catch (e: any) {
      setAppointments([]);
      setManageFeedback({ ok: false, text: e?.message || "No se pudieron consultar tus turnos." });
    } finally {
      lookupLockRef.current = false;
      setLookupBusy(false);
    }
  };

  const cancelAppointment = async (code: string) => {
    if (actionLockRef.current || actionBusy) return;
    setManageFeedback(null);
    if (!isValidPhone(lookupPhone)) { setManageFeedback({ ok: false, text: "Ingresá un celular válido antes de cancelar." }); return; }
    if (!isValidBookingCode(code)) { setManageFeedback({ ok: false, text: "Código de turno inválido (debe tener entre 6 y 8 caracteres)." }); return; }
    actionLockRef.current = `cancel:${code}`;
    setActionBusy(`cancel:${code}`);
    try {
      if (!publicClient) throw new Error("La conexión con turnos no está disponible.");
      const { data, error } = await publicClient.rpc("cancel_client_appointment_by_slug", { p_slug: slug, p_phone: normalizePhone(lookupPhone), p_booking_code: code });
      const res: any = Array.isArray(data) ? data[0] : data;
      if (error) throw new Error(error.message || "No se pudo cancelar el turno.");
      if (!res?.ok) {
        if (res?.reason === "invalid_code") throw new Error("Código de turno inválido (debe tener entre 6 y 8 caracteres).");
        if (res?.reason === "invalid_phone") throw new Error("Ingresá un celular válido.");
        if (res?.reason === "not_cancellable") throw new Error("Este turno ya no se puede cancelar.");
        throw new Error("No se encontró el turno.");
      }
      setAppointments((prev) => prev.filter((a) => a.booking_code !== code));
      setManageFeedback({ ok: true, text: `Turno ${code} cancelado correctamente.` });
      setAvailabilityTick((t) => t + 1);
    } catch (e: any) {
      setManageFeedback({ ok: false, text: e?.message || "No se pudo cancelar el turno." });
    } finally {
      actionLockRef.current = "";
      setActionBusy("");
    }
  };

  const rescheduleAppointment = async (code: string) => {
    if (actionLockRef.current || actionBusy) return;
    setManageFeedback(null);
    if (!isValidPhone(lookupPhone)) { setManageFeedback({ ok: false, text: "Ingresá un celular válido antes de reprogramar." }); return; }
    if (!isValidBookingCode(code)) { setManageFeedback({ ok: false, text: "Código de turno inválido (debe tener entre 6 y 8 caracteres)." }); return; }
    const nextIso = toFutureIso(rescheduleAt[code] || "");
    if (!nextIso) { setManageFeedback({ ok: false, text: "Elegí una nueva fecha y horario futuros válidos." }); return; }
    if (availability?.occupied.includes(nextIso)) { setManageFeedback({ ok: false, text: DOUBLE_BOOKING_MESSAGE }); setAvailabilityTick((t) => t + 1); return; }
    actionLockRef.current = `reschedule:${code}`;
    setActionBusy(`reschedule:${code}`);
    try {
      if (!publicClient) throw new Error("La conexión con turnos no está disponible.");
      const { data, error } = await publicClient.rpc("reschedule_client_appointment_by_slug", {
        p_slug: slug, p_phone: normalizePhone(lookupPhone), p_booking_code: code, p_new_starts_at: nextIso,
      });
      const res: any = Array.isArray(data) ? data[0] : data;
      if (error) {
        if (isUniqueViolation(error)) throw new Error(DOUBLE_BOOKING_MESSAGE);
        throw new Error(error.message || "No se pudo reprogramar el turno.");
      }
      if (!res?.ok) {
        if (res?.reason === "slot_taken") throw new Error(DOUBLE_BOOKING_MESSAGE);
        if (res?.reason === "invalid_code") throw new Error("Código de turno inválido (debe tener entre 6 y 8 caracteres).");
        if (res?.reason === "invalid_phone") throw new Error("Ingresá un celular válido.");
        if (res?.reason === "invalid_date") throw new Error("Elegí una fecha futura válida.");
        throw new Error("No se pudo reprogramar el turno.");
      }
      setAppointments((prev) => prev.map((a) => a.booking_code === code ? { ...a, starts_at: nextIso } : a));
      setRescheduleAt((prev) => ({ ...prev, [code]: "" }));
      setManageFeedback({ ok: true, text: `Turno ${code} reprogramado para ${fmtDate(nextIso)}.` });
      setAvailabilityTick((t) => t + 1);
    } catch (e: any) {
      setManageFeedback({ ok: false, text: isUniqueViolation(e) ? DOUBLE_BOOKING_MESSAGE : (e?.message || "No se pudo reprogramar el turno.") });
    } finally {
      actionLockRef.current = "";
      setActionBusy("");
    }
  };

  if (loading) return <main className="min-h-screen p-6 flex items-center justify-center text-muted">Cargando agenda...</main>;
  if (loadError || !data) return <main className="min-h-screen p-6 flex items-center justify-center"><div className="card p-8 max-w-md text-center"><h1 className="text-xl font-semibold">Enlace no disponible</h1><p className="text-sm text-muted mt-2">{loadError || "No encontramos este estudio."}</p></div></main>;

  const { profile, services, sponsor } = data;
  const selected = services.find((s) => s.name === serviceName) || null;
  const staffList = data?.staff || [];
  const deposit = profile.deposit_mode === "fixed" ? null : Math.round((Number(selected?.price || 0) * profile.deposit_percent) / 100);
  const occupied = availability?.date === selectedDate ? availability.occupied : [];
  const openSlots = availability?.date === selectedDate ? availability.slots : [];

  return (
    <main className="min-h-screen p-4 md:p-8 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_58%)]">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="card p-6 md:p-8 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              {profile.logo_url ? <img src={profile.logo_url} alt={profile.business_name} className="h-16 w-16 rounded-2xl object-cover border border-white/10" /> : <div className="h-16 w-16 rounded-2xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent"><CalendarDays size={28} /></div>}
              <div>
                <div className="text-xs uppercase tracking-widest text-accent font-semibold">Página del estudio</div>
                <h1 className="text-2xl md:text-3xl font-semibold">{profile.business_name}</h1>
                {profile.bio_description ? <p className="text-sm text-muted mt-2 max-w-2xl">{profile.bio_description}</p> : <p className="text-xs text-muted mt-2">Reservá tu turno o gestioná uno existente</p>}
              </div>
            </div>
            <div className="flex gap-2">
              <button className={tab === "request" ? "btn-primary" : "btn-ghost"} onClick={() => setTab("request")}>Solicitar turno</button>
              <button className={tab === "manage" ? "btn-primary" : "btn-ghost"} onClick={() => setTab("manage")}>Mis turnos</button>
            </div>
          </div>
          {(profile.schedule_summary || profile.address_text) ? (
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
              {profile.schedule_summary ? <span>Horarios: <span className="text-white/80">{profile.schedule_summary}</span></span> : null}
              {profile.address_text ? <span>Dirección: <span className="text-white/80">{profile.address_text}</span></span> : null}
            </div>
          ) : null}
          {(profile.google_maps_url || profile.instagram_url || profile.whatsapp_contact) ? (
            <div className="flex flex-wrap gap-2">
              {profile.google_maps_url ? <a className="btn-ghost text-xs" href={/^https?:\/\//i.test(profile.google_maps_url) ? profile.google_maps_url : `https://${profile.google_maps_url}`} target="_blank" rel="noopener noreferrer">Cómo llegar</a> : null}
              {profile.instagram_url ? <a className="btn-ghost text-xs" href={/^https?:\/\//i.test(profile.instagram_url) ? profile.instagram_url : `https://instagram.com/${profile.instagram_url.replace(/^@/, "")}`} target="_blank" rel="noopener noreferrer">Instagram</a> : null}
              {profile.whatsapp_contact ? <a className="btn-ghost text-xs" href={`https://wa.me/${profile.whatsapp_contact.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">WhatsApp directo</a> : null}
            </div>
          ) : null}
        </header>

        {sponsor?.url ? (() => {
          const raw = String(sponsor.url || "").trim();
          const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
          return (
          <section className="rounded-2xl border border-accent/30 bg-accent/10 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-widest text-accent font-semibold">Sponsor exclusivo</div>
              <div className="text-lg font-semibold mt-1">{sponsor.title || "Sponsor exclusivo"}</div>
              <div className="text-xs text-muted mt-1">{sponsor.rubro || "Sponsor Oficial · Exclusividad de rubro"}</div>
            </div>
            <a className="btn-primary" href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.stopPropagation(); trackSponsorClick(slug); }}>
              {sponsor.cta_text || "Visitar enlace"} <ExternalLink size={14} />
            </a>
          </section>
          );
        })() : null}

        {tab === "request" ? (
          <section className="card p-6 space-y-5">
            <div className="flex items-center gap-2 font-medium"><Sparkles size={16} className="text-accent" />Elegí tu servicio</div>
            <div className="grid gap-3 md:grid-cols-2">
              {services.map((s) => (
                <button key={s.id} type="button" onClick={() => setServiceName(s.name)}
                  className={`text-left rounded-xl border p-4 transition ${serviceName === s.name ? "border-accent bg-accent/10" : "hover:bg-white/5"}`}>
                  <div className="font-medium">{s.name} <span className="text-accent font-semibold">${Number(s.price || 0).toLocaleString("es-AR")}</span></div>
                  <div className="text-xs text-muted mt-1 flex items-center gap-2"><Clock3 size={12} />{s.duration_minutes || 60} min{s.description ? ` ? ${s.description}` : ""}</div>
                </button>
              ))}
              {services.length === 0 ? <p className="text-sm text-muted col-span-full">El estudio todavía no publicó servicios activos.</p> : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2 items-end">
              <label className="block">
                <div className="label">Día</div>
                <input className="input" type="date" value={selectedDate} min={localDateKey()} onChange={(e) => { setSelectedDate(e.target.value); setSlotId(""); }} />
              </label>
              <button type="button" className="btn-ghost self-end" disabled={availabilityBusy} onClick={() => void refreshAvailability()}>
                <RefreshCw size={14} className={availabilityBusy ? "animate-spin" : ""} /> {availabilityBusy ? "Consultando horarios..." : "Actualizar horarios"}
              </button>
            </div>

            {availabilityError ? (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200 flex items-center justify-between gap-2">
                <span>{availabilityError}</span>
                <button type="button" className="btn-ghost text-xs" onClick={() => void refreshAvailability()}>Intentar</button>
              </div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <div className="label">Horario disponible (opcional)</div>
                <select className="input" value={slotId} onChange={(e) => setSlotId(e.target.value)} disabled={availabilityBusy}>
                  <option value="">Elegir fecha y horario manualmente</option>
                  {openSlots.map((s) => <option key={s.id} value={s.id}>{fmtDate(s.starts_at)}</option>)}
                </select>
              </label>
              {!slotId ? (
                <label className="block">
                  <div className="label">Fecha y horario deseado</div>
                  <input className="input" type="datetime-local" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
                </label>
              ) : null}
            </div>

            {occupied.length > 0 ? (
              <div className="text-xs text-muted">
                <span className="font-medium text-red-200">Horarios ya ocupados:</span>{" "}
                {occupied.map((iso) => fmtHour(iso)).join(" ? ")}
              </div>
            ) : !availabilityBusy ? (
              <div className="text-xs text-muted">No hay horarios ocupados para este día.</div>
            ) : null}

            {staffList.length ? (
              <label className="block">
                <div className="label">Profesional (opcional)</div>
                <select className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                  <option value="">Cualquiera disponible</option>
                  {staffList.map((st) => <option key={st.id} value={st.id}>{st.name}{st.role_label ? ` · ${st.role_label}` : ""}</option>)}
                </select>
              </label>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block"><div className="label">Tu nombre</div><input className="input" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Nombre y apellido" /></label>
              <label className="block"><div className="label">Celular (WhatsApp)</div><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="381 4123456" inputMode="tel" /></label>
            </div>
            <label className="block">
              <div className="label">Correo electrónico (para recibir tu comprobante automático)</div>
              <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@email.com" inputMode="email" autoComplete="email" />
            </label>
            <label className="block"><div className="label">Notas (opcional)</div><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Detalles para el estudio" /></label>

            {deposit !== null && deposit > 0 ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
                Seña a pagar con Mercado Pago: <strong>${deposit.toLocaleString("es-AR")}</strong> ({profile.deposit_percent}% del servicio). Reembolso disponible hasta {profile.refund_window_hours} h antes del turno.
              </div>
            ) : null}

            {feedback ? (
              <div className={`rounded-xl border p-3 text-sm flex items-center gap-2 ${feedback.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-red-500/30 bg-red-500/10 text-red-200"}`} aria-live="polite">
                {feedback.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}{feedback.text}
              </div>
            ) : null}

            <button className="btn-primary" disabled={isSubmitting || !serviceName || !profile.booking_enabled} onClick={() => void submitRequest()}>
              {isSubmitting ? "Enviando..." : deposit !== null && deposit > 0 ? "Solicitar turno y pagar seña" : "Solicitar turno"}
            </button>
          </section>
        ) : (
          <section className="card p-6 space-y-5">
            <div className="flex items-center gap-2 font-medium"><Search size={16} className="text-accent" />Consultá tus turnos</div>
            <div className="flex flex-wrap gap-3">
              <label className="block flex-1 min-w-[220px]"><div className="label">Celular usado al reservar</div><input className="input" value={lookupPhone} onChange={(e) => setLookupPhone(e.target.value)} placeholder="381 4123456" inputMode="tel" /></label>
              <button className="btn-primary self-end" disabled={lookupBusy} onClick={() => void lookupAppointments()}>{lookupBusy ? "Buscando..." : "Buscar turnos"}</button>
            </div>

            {manageFeedback ? (
              <div className={`rounded-xl border p-3 text-sm flex items-center gap-2 ${manageFeedback.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-red-500/30 bg-red-500/10 text-red-200"}`} aria-live="polite">
                {manageFeedback.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}{manageFeedback.text}
              </div>
            ) : null}

            <div className="space-y-3">
              {appointments.map((a) => {
                const code = String(a.booking_code || "");
                const statusLabel = a.status === "accepted" ? "Confirmado" : a.status === "pending_payment" ? "Esperando seña" : a.status === "cancelled" || a.status === "rejected" ? "Cancelado" : "Pendiente";
                return (
                  <div key={a.id} className="rounded-xl border border-white/10 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">{a.service_name || "Turno"} <span className="text-xs text-muted">· Código {code || "-"}</span></div>
                        <div className="text-xs text-muted mt-1">{fmtDate(a.starts_at)}</div>
                      </div>
                      <span className="badge border-accent/30 bg-accent/10 text-accent">{statusLabel}</span>
                    </div>
                    {a.deposit_status && a.deposit_status !== "not_required" && a.deposit_status !== "none" ? (
                      <div className="text-xs text-muted">Seña: {a.deposit_status === "paid" ? "pagada" : a.deposit_status === "refunded" ? "reembolsada" : a.deposit_status} {Number(a.deposit_amount || 0) > 0 ? `$ {Number(a.deposit_amount).toLocaleString("es-AR")}` : ""}</div>
                    ) : null}
                    {a.status !== "cancelled" && a.status !== "rejected" ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {profile.cancel_enabled ? (
                          <button className="btn-danger text-xs" disabled={!!actionBusy} onClick={() => void cancelAppointment(code)}>
                            {actionBusy === `cancel:${code}` ? "Cancelando..." : "Cancelar turno"}
                          </button>
                        ) : null}
                        {profile.reschedule_enabled ? (
                          <div className="flex flex-wrap gap-2 items-center">
                            <input className="input w-auto text-xs" type="datetime-local" value={rescheduleAt[code] || ""} onChange={(e) => setRescheduleAt((p) => ({ ...p, [code]: e.target.value }))} />
                            <button className="btn-ghost text-xs" disabled={!!actionBusy} onClick={() => void rescheduleAppointment(code)}>
                              {actionBusy === `reschedule:${code}` ? "Reprogramando..." : "Reprogramar"}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {appointments.length === 0 && !manageFeedback ? <p className="text-sm text-muted">Ingresá tu celular para ver tus turnos.</p> : null}
            </div>

            {sponsor ? (
              <div className="rounded-xl border border-accent/20 bg-accent/5 p-4">
                <div className="text-[11px] font-semibold uppercase tracking-[0.24em]" style={{ color: "var(--accent)" }}>Sponsor exclusivo</div>
                <div className="mt-2 text-base font-semibold">{sponsor.title || "Sponsor exclusivo"}</div>
                <div className="mt-1 text-sm text-muted">{sponsor.rubro || "Sponsor Oficial · Exclusividad de rubro"}</div>
                <a className="btn-primary mt-3 inline-flex" href={sponsor.url} target="_blank" rel="noopener noreferrer" onClick={() => trackSponsorClick(slug)}>{sponsor.cta_text || "Visitar enlace"}</a>
              </div>
            ) : null}
          </section>
        )}
      </div>
    </main>
  );
}
