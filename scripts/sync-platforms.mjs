import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const configPath = path.join(root, "platform.config.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
const ALL = ["github", "vercel", "supabase", "expo", "cloudflare"];

function argsOf(argv) {
  const out = { action: argv[2] || "status", platforms: [], reason: "", runId: "" };
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--platforms" || a === "-p") out.platforms = String(argv[i + 1] || "").split(",").map(s => s.trim()).filter(Boolean);
    else if (a === "--reason") out.reason = String(argv[i + 1] || "");
    else if (a === "--run-id") out.runId = String(argv[i + 1] || "");
  }
  if (!out.platforms.length) out.platforms = [...ALL];
  return out;
}

function cleanReason(reason) {
  const base = String(reason || "sync").replace(/[^0-9A-Za-z .\-_]/g, " ").replace(/\s+/g, " ").trim();
  return base.slice(0, 120) || "sync";
}

function redact(text) {
  return String(text || "")
    .replace(/sb_secret_[A-Za-z0-9_\-]+/g, "[redacted]")
    .replace(/eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g, "[redacted]")
    .replace(/(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]+/g, "[redacted]")
    .replace(/(sk-[A-Za-z0-9_\-]{12,})/g, "[redacted]");
}

function run(command, cmdArgs, workdir = root) {
  return new Promise((resolve) => {
    const child = spawn(command, cmdArgs, {
      cwd: path.resolve(root, workdir),
      env: { ...process.env, CI: "1", SUPABASE_YES: "1" },
      shell: process.platform === "win32",
      windowsHide: true,
    });
    let output = "";
    child.stdout?.on("data", d => { output += d.toString(); });
    child.stderr?.on("data", d => { output += d.toString(); });
    child.on("error", err => resolve({ ok: false, command, code: -1, output: redact(err.message) }));
    child.on("close", code => resolve({ ok: code === 0, command, code, output: redact(output).slice(-12000) }));
  });
}

function hasToken(name) {
  return Boolean(process.env[name]);
}

async function status() {
  const [branch, log, gitStatus] = await Promise.all([
    run("git", ["branch", "--show-current"]),
    run("git", ["log", "-1", "--pretty=oneline"]),
    run("git", ["status", "--short"]),
  ]);
  return {
    ok: true,
    repository: config.repository,
    branch: branch.output.trim() || config.branch,
    commit: log.output.trim(),
    worktreeChanges: gitStatus.output.trim().split("\n").filter(Boolean).length,
    platforms: Object.entries(config.platforms).map(([name, p]) => ({
      name,
      enabled: p.enabled,
      tokens: {
        github: hasToken("GITHUB_TOKEN") || hasToken("INTEGRATION_GITHUB_TOKEN"),
        vercel: hasToken("VERCEL_TOKEN"),
        supabase: hasToken("SUPABASE_ACCESS_TOKEN"),
        expo: hasToken("EXPO_TOKEN"),
        cloudflare: hasToken("CLOUDFLARE_API_TOKEN"),
      },
    })),
  };
}

async function validate() {
  const required = [
    "platform.config.json",
    "package.json",
    "app.json",
    "panel/package.json",
    "panel/supabase/schema.sql",
    "panel/supabase/apk_sync.sql",
    ".github/workflows/sync-platforms.yml",
    "scripts/sync-platforms.mjs",
    "web/index.html",
  ];
  const missing = required.filter(f => !existsSync(path.join(root, f)));
  return { ok: missing.length === 0, missing, config: config.repository, branch: config.branch };
}

async function syncPlatforms(platforms, reason) {
  const results = [];
  const clean = cleanReason(reason);
  for (const name of platforms) {
    if (!ALL.includes(name)) {
      results.push({ platform: name, ok: false, output: "unknown_platform" });
      continue;
    }
    const p = config.platforms[name];
    if (!p?.enabled) {
      results.push({ platform: name, ok: true, skipped: "disabled" });
      continue;
    }
    if (name === "github") {
      results.push({ platform: name, ...(await run("git", ["fetch", "origin", config.branch])), ...(await run("git", ["push", "origin", `HEAD:${config.branch}`])) });
      continue;
    }
    if (name === "vercel") {
      results.push({ platform: name, ...(await run("npx", ["--yes", "vercel@latest", "deploy", "--prod", "--yes"], p.workdir)) });
      continue;
    }
    if (name === "supabase") {
      for (const sqlFile of p.sqlFiles || []) {
        if (!existsSync(path.join(root, sqlFile))) {
          results.push({ platform: name, ok: false, output: `missing ${sqlFile}` });
          continue;
        }
        results.push({ platform: name, file: sqlFile, ...(await run("npx", ["--yes", "supabase@latest", "db", "query", `--remote=${p.projectRef}`, "--file", sqlFile, "--yes"])) });
      }
      for (const fn of p.edgeFunctions || []) {
        results.push({ platform: name, function: fn, ...(await run("npx", ["--yes", "supabase@latest", "functions", "deploy", fn, `--remote=${p.projectRef}`, "--use-api", "--yes"])) });
      }
      continue;
    }
    if (name === "expo") {
      results.push({ platform: name, ...(await run("npx", ["--yes", "eas-cli@latest", "update", "--environment", p.branch, "--non-interactive", "--message", clean])), });
      continue;
    }
    if (name === "cloudflare") {
      results.push({ platform: name, ...(await run("npx", ["--yes", "wrangler@3.114.1", "pages", "deploy", ".", "--project-name", p.project, "--branch", "main", "--commit-dirty=true"], "web")) });
      continue;
    }
  }
  return { ok: results.every(r => r.ok), reason: clean, results };
}

async function callback(runId, payload) {
  if (!runId) return { ok: false, output: "missing_run_id" };
  const callbackUrl = process.env.INTEGRATION_CALLBACK_URL;
  if (!callbackUrl) return { ok: false, output: "missing_callback_url" };
  const res = await fetch(callbackUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-integration-secret": process.env.INTEGRATION_CALLBACK_SECRET || "" },
    body: JSON.stringify({ run_id: runId, status: process.env.INTEGRATION_STATUS || payload.status || "success", ...payload }),
  });
  return { ok: res.ok, output: `callback_http_${res.status}` };
}

const opts = argsOf(process.argv);
let result;
try {
  if (opts.action === "status") result = await status();
  else if (opts.action === "validate") result = await validate();
  else if (opts.action === "sync" || opts.action === "all") result = await syncPlatforms(opts.platforms, opts.reason);
  else if (opts.action === "callback") result = await callback(opts.runId, { status: "success", details: { reason: cleanReason(opts.reason) } });
  else result = { ok: false, output: "unknown_action" };
} catch (err) {
  result = { ok: false, output: redact(err?.message || String(err)) };
}

console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
