const fs = require("fs");
const path = require("path");
const os = require("os");
const { exec } = require("child_process");
const { createClient } = require("@supabase/supabase-js");

function loadEnv(file) {
  if (!file || !fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}

const here = __dirname;
loadEnv(path.join(here, ".env"));
loadEnv(path.join(here, "..", "panel", ".env.local"));

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const APP_ID = process.env.APPCOMMAND_APP_ID || "";
const AGENT_NAME = process.env.PC_AGENT_NAME || os.hostname();
const POLL_SECONDS = Math.max(10, Number(process.env.POLL_SECONDS || 20));
const PROJECT_DIR = process.env.PROJECT_DIR || path.resolve(here, "..");

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("[pc-agent] Falta SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY. Configura pc-agent/.env o panel/.env.local");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function nowIso() { return new Date().toISOString(); }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function runShell(command, cwd = PROJECT_DIR, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const started = Date.now();
    exec(command, { cwd, windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024 * 4, shell: "powershell.exe" }, (error, stdout, stderr) => {
      const durationMs = Date.now() - started;
      resolve({
        ok: !error,
        code: error && typeof error.code === "number" ? error.code : (error ? 1 : 0),
        durationMs,
        stdout: String(stdout || "").trim(),
        stderr: String(stderr || "").trim(),
        error: error ? String(error.message || error) : "",
      });
    });
  });
}

async function safeMapCommand(cmd) {
  const text = String(cmd.command_text || "").trim();
  const lower = text.toLowerCase();
  const type = String(cmd.action_type || "voice_task").toLowerCase();
  const logs = [];
  const push = (s) => { logs.push(`[${nowIso()}] ${s}`); console.log(s); };

  push(`Orden recibida (${type}): ${text}`);

  if (lower.includes("estado") || lower.includes("status") || type === "status") {
    const host = os.hostname();
    const up = Math.round(os.uptime() / 60);
    push(`PC: ${host} | uptime_min=${up} | platform=${process.platform} ${os.release()}`);
    const ping = await runShell("Get-Date -Format o; Write-Output '---'; Get-Location | Select-Object -ExpandProperty Path", PROJECT_DIR, 30000);
    if (ping.stdout) push(ping.stdout);
    if (ping.stderr) push(`stderr: ${ping.stderr}`);
    return { ok: true, log: logs.join("\n") };
  }

  if (lower.includes("sincron") || lower.includes("sync")) {
    const r = await runShell("git status --short", PROJECT_DIR, 60000);
    push(`git status (cwd=${PROJECT_DIR})\n${r.stdout || "(sin cambios)"}`);
    if (r.stderr) push(`stderr: ${r.stderr}`);
    return { ok: r.ok, log: logs.join("\n") };
  }

  if (lower.includes("compilar") || lower.includes("build")) {
    push("Ejecutando build del panel (npm run build)...");
    const r = await runShell("npm run build", path.join(PROJECT_DIR, "panel"), 300000);
    push((r.stdout || "").slice(-6000) || "(sin stdout)");
    if (r.stderr) push(`stderr: ${(r.stderr || "").slice(-2000)}`);
    return { ok: r.ok, log: logs.join("\n") };
  }

  if (lower.includes("abrir")) {
    const m = text.match(/abrir\s+(.+)/i);
    const target = (m ? m[1] : "").trim();
    const allowed = {
      "panel": "http://localhost:3000",
      "dashboard": "http://localhost:3000/dashboard",
      "supabase": "https://supabase.com/dashboard/project/kptynmsmelbvonxavmau",
      "github": "https://github.com/digitomic1-del/aesthetic-studio",
    };
    const key = target.toLowerCase();
    const url = allowed[key] || (/^https?:\/\//i.test(target) ? target : null);
    if (!url) {
      push(`Destino no permitido: "${target}". Permitidos: ${Object.keys(allowed).join(", ")} o URL http(s).`);
      return { ok: false, log: logs.join("\n") };
    }
    const r = await runShell(`Start-Process ${JSON.stringify(url)}`, PROJECT_DIR, 15000);
    push(`Abriendo: ${url}`);
    if (r.stderr) push(`stderr: ${r.stderr}`);
    return { ok: r.ok, log: logs.join("\n") };
  }

  if (lower.includes("opencode") || type === "opencode") {
    const prompt = text.replace(/^.*?opencode\s*[:,-]?\s*/i, "").trim() || text;
    push("Ejecutando opencode (no interactivo)...");
    const safePrompt = prompt.replace(/'/g, "''");
    const cmdline = `opencode run --dir ${JSON.stringify(PROJECT_DIR)} '${safePrompt}'`;
    const r = await runShell(cmdline, PROJECT_DIR, 600000);
    push((r.stdout || "").slice(-8000) || "(sin stdout)");
    if (r.stderr) push(`stderr: ${(r.stderr || "").slice(-2000)}`);
    if (r.error) push(`error: ${r.error}`);
    return { ok: r.ok, log: logs.join("\n") };
  }

  // Fallback seguro: no ejecutar texto arbitrario; registrar para revisión.
  push("No se reconoció una acción segura mapeada. Orden registrada sin ejecución destructiva.");
  push("Acciones soportadas: estado/status, sincronizar, compilar/build panel, abrir <panel|dashboard|supabase|github|url>, opencode <prompt>.");
  return { ok: true, log: logs.join("\n") };
}

async function markRunning(id) {
  await supabase.from("pc_commands").update({ status: "running", updated_at: nowIso() }).eq("id", id).in("status", ["pending"]);
}

async function completeCommand(id, ok, log) {
  await supabase.from("pc_commands").update({
    status: ok ? "completed" : "failed",
    result_log: String(log || "").slice(0, 20000),
    executed_at: nowIso(),
    updated_at: nowIso(),
  }).eq("id", id);
}

async function processCommand(cmd) {
  if (!cmd || !cmd.id) return;
  if (cmd.status === "cancelled") return;
  console.log(`[pc-agent] procesando ${cmd.id}`);
  await markRunning(cmd.id);
  try {
    const res = await safeMapCommand(cmd);
    await completeCommand(cmd.id, !!res.ok, res.log);
  } catch (e) {
    await completeCommand(cmd.id, false, `Error interno: ${e && e.message ? e.message : String(e)}`);
  }
}

async function processPending() {
  let q = supabase.from("pc_commands").select("*").eq("status", "pending").order("created_at", { ascending: true }).limit(20);
  if (APP_ID) q = q.eq("app_id", APP_ID);
  const { data, error } = await q;
  if (error) { console.error("[pc-agent] error leyendo pendientes:", error.message); return; }
  for (const cmd of (data || [])) {
    // re-check latest status
    const { data: fresh } = await supabase.from("pc_commands").select("*").eq("id", cmd.id).maybeSingle();
    if (!fresh || fresh.status !== "pending") continue;
    await processCommand(fresh);
  }
}

async function main() {
  console.log(`[pc-agent] iniciando. app_id=${APP_ID || "(todas)"} host=${os.hostname()} dir=${PROJECT_DIR}`);
  await processPending();

  const presenceChannel = supabase.channel(`pc-status:${APP_ID || "global"}`, { config: { presence: { key: `agent-${os.hostname()}` } } });
  presenceChannel.subscribe(async (status) => {
    if (status === "SUBSCRIBED") {
      await presenceChannel.track({ role: "pc-agent", hostname: os.hostname(), at: nowIso(), pid: process.pid });
      console.log("[pc-agent] presence online");
    }
  });
  setInterval(() => { presenceChannel.track({ role: "pc-agent", hostname: os.hostname(), at: nowIso(), pid: process.pid }).catch(() => {}); }, 30000);

  const changes = supabase.channel(`pc-commands-agent:${APP_ID || "global"}`);
  const filter = APP_ID ? { event: "INSERT", schema: "public", table: "pc_commands", filter: `app_id=eq.${APP_ID}` } : { event: "INSERT", schema: "public", table: "pc_commands" };
  changes.on("postgres_changes", filter, async (payload) => {
    const cmd = payload.new;
    if (!cmd || cmd.status !== "pending") return;
    await processCommand(cmd);
  });
  changes.subscribe((status) => console.log("[pc-agent] realtime:", status));

  // polling fallback (covers missed realtime / offline recovery)
  setInterval(() => { processPending().catch((e) => console.error("[pc-agent] poll error", e.message)); }, POLL_SECONDS * 1000);
}

main().catch((e) => { console.error("[pc-agent] fatal", e); process.exit(1); });
