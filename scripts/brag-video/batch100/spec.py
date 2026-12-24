from __future__ import annotations

HOOKS = [
    {
        "eyebrow": "¿SIGUES ANOTANDO TURNOS A MANO?",
        "headline": "Se te escapa<br />un turno cada día.",
        "lead": "WhatsApp, idas y vueltas y señas que nadie confirma.",
        "notif": "Nuevo mensaje sin responder · 22:14",
    },
    {
        "eyebrow": "TU AGENDA, SIN LLAMADAS",
        "headline": "Tu celular<br />reserva por vos.",
        "lead": "Clients eligen día y horario a cualquier hora.",
        "notif": "Nueva reserva confirmada · 09:41",
    },
    {
        "eyebrow": "SEÑA AUTOMÁTICA",
        "headline": "Cobra la seña<br />antes de abrir.",
        "lead": "Mercado Pago confirma y reembolsa con 1 toque.",
        "notif": "Seña acreditada $8.000 · Mercado Pago",
    },
    {
        "eyebrow": "NO MÁS AUSENTISMOS",
        "headline": "Cada turno<br />llega avisado.",
        "lead": "Recordatorios automáticos 24h y 2h antes.",
        "notif": "Recordatorio enviado a Sofía M. · 10:30",
    },
    {
        "eyebrow": "TU LINK, TU ESTUDIO",
        "headline": "Un link.<br />Turnos infinitos.",
        "lead": "Mandalo por Instagram, WhatsApp o tu bio.",
        "notif": "Link compartido · 3 reservas nuevas",
    },
    {
        "eyebrow": "FICHA TÉCNICA REAL",
        "headline": "Cada clienta,<br />su historial.",
        "lead": "Alergias, notas y evolución Antes/Después.",
        "notif": "Ficha actualizada · Valentina R.",
    },
    {
        "eyebrow": "CAJA QUE CUADRA",
        "headline": "Sabés cuánto<br />entró hoy.",
        "lead": "Efectivo, Transferencia y Mercado Pago en un solo arqueo.",
        "notif": "Arqueo del día listo · $94.500",
    },
    {
        "eyebrow": "BASE COAT AL LÍMITE",
        "headline": "Nunca te quedes<br />sin material.",
        "lead": "Alertas de stock mínimo antes del próximo turno.",
        "notif": "Stock mínimo: Base Coat · quedan 2",
    },
    {
        "eyebrow": "CELULAR Y RECEPCIÓN",
        "headline": "Tu equipo<br />sincronizado.",
        "lead": "Android y PC ven la misma agenda en tiempo real.",
        "notif": "Cambio de horario sincronizado · PC",
    },
    {
        "eyebrow": "LA PRUEBA SE PAGA SOLA",
        "headline": "1 turno salvado<br />cubre el mes.",
        "lead": "Empezá gratis y pasate a plan cuando quieras.",
        "notif": "Prueba gratis activa · 14 días",
    },
]

APPROACHES = [
    {
        "tag": "01 · SEÑA AUTOMÁTICA",
        "title": "La seña entra<br />sola y sin chat.",
        "lead": "Generás el link de pago, la clienta paga y el turno queda confirmado al instante.",
        "words": "seña automática con mercado pago y reembolso en un toque sin idas ni vueltas",
        "steps": ["Elegir día y horario", "Pagar la seña con MP", "Turno confirmado al instante"],
        "rows": [("Seña · Esmaltado", "$8.000", "Acreditada"), ("Reembolso 1 clic", "$8.000", "Listo")],
        "quote": "«Dejé de perseguir señas por WhatsApp.»",
        "notifs": ["Seña acreditada $8.000 · MP", "Turno confirmado automáticamente"],
    },
    {
        "tag": "02 · LINK DE RESERVAS",
        "title": "Compartí tu link.<br />El turno se reserva solo.",
        "lead": "Tu portal /reservar/[slug] funciona 24/7 con tus servicios, precios y disponibilidad real.",
        "words": "compartí tu link de turnos y reservá desde el celular en treinta segundos sin llamar",
        "steps": ["Copiar tu link único", "Elegir servicio y horario", "Confirmar reserva"],
        "rows": [("Link activo", "24/7", "Online"), ("Reservas del mes", "38", "+12")],
        "quote": "«Puse el link en la bio y dejé de atender el teléfono.»",
        "notifs": ["Reserva nueva desde tu link · 18:22", "Portal publicado correctamente"],
    },
    {
        "tag": "03 · AGENDA INTELIGENTE",
        "title": "Cada turno,<br />bajo control.",
        "lead": "Reprogramación y cancelación con 1 toque, con recordatorios que bajan el ausentismo.",
        "words": "agenda inteligente con avisos automáticos y reprogramación en un toque sin perder turnos",
        "steps": ["Ver turnos del día", "Reprogramar con 1 toque", "Aviso automático a la clienta"],
        "rows": [("Hoy · 3 turnos", "10:30", "Sofía M."), ("Recordatorios", "24h / 2h", "Activos")],
        "quote": "«Se acabaron los turnos que se olvidaban.»",
        "notifs": ["Recordatorio 24h enviado", "Turno reprogramado a las 16:00"],
    },
    {
        "tag": "04 · FICHA TÉCNICA",
        "title": "Antes y Después<br />con historial real.",
        "lead": "Notas técnicas, alergias y fotos de cada sesión ordenadas por clienta.",
        "words": "ficha técnica con fotos antes y después notas de alergias y evolución de cada sesión",
        "steps": ["Abrir ficha de la clienta", "Subir Antes/Después", "Guardar notas técnicas"],
        "rows": [("Valentina R.", "3 sesiones", "Ficha"), ("Alergias", "Ninguna", "OK")],
        "quote": "«En 2 segundos veo qué le hice la vez pasada.»",
        "notifs": ["Foto Antes/Después guardada", "Ficha técnica actualizada"],
    },
    {
        "tag": "05 · PAQUETES Y CUPONERAS",
        "title": "Cuponeras que<br />fidelizan.",
        "lead": "Vendé paquetes de 1/6 o 2/6, controlá usos restantes y cobrá una sola vez.",
        "words": "paquetes prepago y cuponeras de seis sesiones con control de usos y cobro único",
        "steps": ["Crear paquete 1/6", "Cobrar una vez", "Descontar en cada visita"],
        "rows": [("Cuponera 1/6", "5 restantes", "Activa"), ("Cuponera 2/6", "4 restantes", "Activa")],
        "quote": "«Mis clientas vuelven porque ya tienen su paquete.»",
        "notifs": ["Cuponera descontada · 1/6", "Paquete vendido · $72.000"],
    },
    {
        "tag": "06 · MULTI-PROFESIONAL",
        "title": "Varios profesionales.<br />Una sola agenda.",
        "lead": "Cada profesional tiene su calendario, comisiones y turnos sin superponerse.",
        "words": "multi profesional con agenda individual comisiones claras y turnos sin superposición",
        "steps": ["Asignar profesional", "Definir comisión", "Ver agenda unificada"],
        "rows": [("Sofía · Nail art", "35%", "Activa"), ("Camila · Esmaltado", "40%", "Activa")],
        "quote": "«Ahora sé cuánto corresponde a cada una.»",
        "notifs": ["Turno asignado a Sofía", "Comisión calculada automáticamente"],
    },
    {
        "tag": "07 · ARQUEO DE CAJA",
        "title": "Cierre de caja<br />en 1 minuto.",
        "lead": "Efectivo, Transferencia y Mercado Pago separados, con total del día al instante.",
        "words": "arqueo de caja con efectivo transferencia y mercado pago separados y total exacto del día",
        "steps": ["Ver cobros del día", "Revisar por medio de pago", "Cerrar arqueo"],
        "rows": [("Mercado Pago", "$54.000", "12"), ("Efectivo", "$28.500", "5")],
        "quote": "«Cierro la caja sin calculators ni planillas.»",
        "notifs": ["Arqueo del día · $94.500", "Cobro registrado · Transferencia"],
    },
    {
        "tag": "08 · ALERTAS DE STOCK",
        "title": "Tu stock avisa<br />antes de faltar.",
        "lead": "Umbral mínimo por producto y alerta en pantalla cuando queda poco.",
        "words": "alertas de stock mínimo para que nunca falte base coat ni material en pleno turno",
        "steps": ["Cargar producto", "Definir mínimo", "Recibir alerta"],
        "rows": [("Base Coat", "2 und.", "Mínimo 3"), ("Top Gloss", "6 und.", "OK")],
        "quote": "«Me avisa antes de que me quede sin base.»",
        "notifs": ["Stock mínimo: Base Coat", "Reposición registrada · +5 und."],
    },
    {
        "tag": "09 · ANDROID + PC",
        "title": "Celular y PC,<br />siempre iguales.",
        "lead": "Sync en tiempo real: atendés en el celular y la recepción ve todo al instante.",
        "words": "sincronización real entre celular android y computadora de recepción sin cargar dos veces",
        "steps": ["Abrir en Android", "Abrir en PC", "Todo se actualiza solo"],
        "rows": [("Android · Caja", "Online", "Ahora"), ("PC · Recepción", "Online", "Ahora")],
        "quote": "«Cargo un turno en el celular y ya está en la PC.»",
        "notifs": ["Sincronizado con PC · 0s", "Cambio guardado en la nube"],
    },
    {
        "tag": "10 · PRUEBA GRATIS",
        "title": "Empezá gratis.<br />Se paga solo.",
        "lead": "14 días sin tarjeta: un solo turno salvado ya cubre el plan mensual.",
        "words": "probá gratis catorce días sin tarjeta y pasate al plan cuando un turno salvado lo pague",
        "steps": ["Crear tu estudio", "Compartir tu link", "Cobrar tu primer turno"],
        "rows": [("Plan Inicial", "$16.000/mes", "1 turno"), ("Prueba gratis", "14 días", "Activa")],
        "quote": "«A los 3 días ya tenía 4 turnos reservados.»",
        "notifs": ["Prueba gratis activada", "Primer turno cobrado · $15.000"],
    },
]

PALETTES = [
    {
        "name": "Nude & Rose Gold Editorial",
        "ground": "#181416", "glow": "#3A2A30", "card": "#241E21", "border": "#4A3B3F",
        "text": "#F6EDE4", "sub": "#D4C3B8", "accent": "#E2A9B4", "accent_dark": "#C88A97",
        "teal": "#9DBFD6", "ok": "#8FC7AD", "ink": "#181416",
    },
    {
        "name": "Dark Luxury SaaS",
        "ground": "#0E1014", "glow": "#242A36", "card": "#161A22", "border": "#333C4C",
        "text": "#F2F4F8", "sub": "#A9B4C6", "accent": "#D9B980", "accent_dark": "#B9965E",
        "teal": "#8CB7D9", "ok": "#8ED1B0", "ink": "#0E1014",
    },
    {
        "name": "Clean Minimal Beauty",
        "ground": "#F4F0EC", "glow": "#FFFFFF", "card": "#FFFFFF", "border": "#E2D9D2",
        "text": "#2B2428", "sub": "#6E6168", "accent": "#C87E92", "accent_dark": "#AA6579",
        "teal": "#5C8FA8", "ok": "#4E9F7E", "ink": "#FFFFFF",
    },
    {
        "name": "Matcha & Champagne",
        "ground": "#151C16", "glow": "#2B3A2C", "card": "#1D271E", "border": "#3B4C3C",
        "text": "#F2F4E9", "sub": "#C4CDB7", "accent": "#C9D79B", "accent_dark": "#A9BA7C",
        "teal": "#B9C7A6", "ok": "#9BD6B4", "ink": "#151C16",
    },
    {
        "name": "Vibrant Magenta & Pearl",
        "ground": "#1B101C", "glow": "#3E1D42", "card": "#271629", "border": "#52305A",
        "text": "#FDF2FB", "sub": "#DFC3DC", "accent": "#F08CC6", "accent_dark": "#D16BA8",
        "teal": "#A7C9E8", "ok": "#94DAB8", "ink": "#1B101C",
    },
]

AUDIO = [
    {"name": "Rose Lo-Fi 96 BPM", "bpm": 96, "root": 220.0, "chords": [[220.0, 261.63, 329.63, 392.0], [174.61, 220.0, 261.63, 329.63], [196.0, 246.94, 293.66, 392.0], [174.61, 220.0, 293.66, 349.23]], "bright": 1.0},
    {"name": "Luxury Pulse 108 BPM", "bpm": 108, "root": 196.0, "chords": [[196.0, 233.08, 293.66, 349.23], [174.61, 220.0, 261.63, 349.23], [164.81, 207.65, 246.94, 329.63], [196.0, 246.94, 293.66, 392.0]], "bright": 0.85},
    {"name": "Minimal Glass 88 BPM", "bpm": 88, "root": 261.63, "chords": [[261.63, 329.63, 392.0, 493.88], [220.0, 261.63, 329.63, 440.0], [174.61, 220.0, 293.66, 440.0], [196.0, 261.63, 329.63, 493.88]], "bright": 1.25},
    {"name": "Matcha Groove 112 BPM", "bpm": 112, "root": 164.81, "chords": [[164.81, 196.0, 246.94, 329.63], [146.83, 174.61, 220.0, 293.66], [130.81, 164.81, 196.0, 261.63], [146.83, 196.0, 246.94, 329.63]], "bright": 0.9},
    {"name": "Magenta Drive 120 BPM", "bpm": 120, "root": 246.94, "chords": [[246.94, 293.66, 369.99, 440.0], [220.0, 261.63, 329.63, 440.0], [196.0, 246.94, 293.66, 392.0], [220.0, 277.18, 329.63, 440.0]], "bright": 1.15},
]

CTAS = [
    {"button": "RESERVÁ TU TURNO HOY", "url": "aestheticstudio.pages.dev", "sub": "Link en la bio · confirmación inmediata"},
    {"button": "PROBÁ 14 DÍAS GRATIS", "url": "aestheticstudio.pages.dev", "sub": "Sin tarjeta · se activa en 2 minutos"},
    {"button": "ACTIVEÑO TU SEÑA AUTOMÁTICA", "url": "aestheticstudio.pages.dev", "sub": "Mercado Pago + reembolso en 1 toque"},
    {"button": "COMPARTÍ TU LINK DE TURNOS", "url": "aestheticstudio.pages.dev", "sub": "Lo recibís listo para tu Instagram"},
    {"button": "DEJÁ DE PERDER TURNOS", "url": "aestheticstudio.pages.dev", "sub": "Recordatorios 24h y 2h automáticos"},
    {"button": "TENÉ TU CAJA BAJO CONTROL", "url": "aestheticstudio.pages.dev", "sub": "Efectivo, Transferencia y MP en un lugar"},
    {"button": "ORGANIZÁ TUS FICHAS TÉCNICAS", "url": "aestheticstudio.pages.dev", "sub": "Antes/Después y notas por clienta"},
    {"button": "VENDÉ PAQUETES PREPAGO", "url": "aestheticstudio.pages.dev", "sub": "Cuponeras 1/6 y 2/6 sin planillas"},
    {"button": "SINCRONIZÁ CELULAR Y PC", "url": "aestheticstudio.pages.dev", "sub": "Android + recepción en tiempo real"},
    {"button": "EMPEZÁ CON 1 TURNO SALVADO", "url": "aestheticstudio.pages.dev", "sub": "El plan se paga solo desde el primer mes"},
]

TRANSITIONS = ["dissolve", "rise", "zoom", "slide", "dissolve", "zoom", "rise", "slide", "dissolve", "zoom"]
MOCKUPS = ["ios", "android", "ios", "android", "ios", "android", "ios", "android", "ios", "android"]


def catalog_row(i: int) -> dict:
    assert 0 <= i < 100
    h, a = i % 10, i // 10
    return {
        "numero": i + 1,
        "nombre_archivo": f"aesthetic_studio_{i + 1:03d}.mp4",
        "hook": HOOKS[h],
        "approach": APPROACHES[(a + 3 * h) % 10],
        "palette": PALETTES[(a + 2 * h) % 5],
        "audio": AUDIO[(a + h) % 5],
        "audio_idx": (a + h) % 5,
        "cta": CTAS[(a + 7 * h) % 10],
        "transition": TRANSITIONS[(a + 4 * h) % 10],
        "mockup": MOCKUPS[(a + 5 * h) % 10],
        "rhythm": (a + 6 * h) % 10,
        "scene_lengths": scene_lengths((a + 6 * h) % 10),
        "hook_idx": h,
        "approach_idx": (a + 3 * h) % 10,
        "cta_idx": (a + 7 * h) % 10,
    }


def scene_lengths(rhythm: int) -> list[float]:
    lengths = [5.0]
    dev = [4.0] * 8
    deltas = [3, -3, 2, -2, 4, -4, 1, -1]
    shift = rhythm % 8
    for k in range(8):
        dev[(k + shift) % 8] += deltas[k] * 0.1
    assert abs(sum(dev) - 32.0) < 1e-9
    assert all(3.5 <= d <= 5.0 for d in dev)
    cta = [4.0 + (rhythm % 3 - 1) * 0.3, 4.0 - (rhythm % 3 - 1) * 0.3]
    assert abs(sum(cta) - 8.0) < 1e-9
    assert all(3.5 <= d <= 5.0 for d in cta)
    return lengths + dev + cta


def all_rows() -> list[dict]:
    rows = [catalog_row(i) for i in range(100)]
    keys = {(r["hook_idx"], r["approach_idx"], r["palette"]["name"], r["audio"]["name"], r["cta_idx"]) for r in rows}
    assert len(keys) == 100, "las 100 combinaciones deben ser únicas"
    for r in rows:
        assert abs(sum(r["scene_lengths"]) - 45.0) < 1e-9
    return rows
