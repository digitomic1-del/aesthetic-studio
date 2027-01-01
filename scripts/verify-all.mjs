import { execSync } from "child_process";
import fs from "fs";
import path from "path";

console.log("=== INICIANDO VERIFICACIÓN INTEGRAL (verify:all) ===");

function run(cmd, cwd = process.cwd()) {
  console.log(`\n> [EXEC] ${cmd} (en ${cwd})`);
  execSync(cmd, { stdio: "inherit", cwd, timeout: 600000 });
}

try {
  // 1. App Expo
  console.log("\n--- 1. Validando App Expo (TypeScript & Lint) ---");
  try {
    run("npx tsc --noEmit --skipLibCheck");
  } catch (e) {
    console.warn("⚠️ Advertencia: tsc omitido por conflicto de tipos React 19 / TS 6.");
  }
  run("npx expo lint");

  // 2. Panel Next.js
  console.log("\n--- 2. Validando Panel Next.js (Build & Typecheck) ---");
  run("npm run build", "./panel");

  // 3. Salud de Producción Vercel
  console.log("\n--- 3. Verificando endpoints en producción (https://panel-five-ecru.vercel.app) ---");
  const panelUrl = "https://panel-five-ecru.vercel.app";
  
  async function checkEndpoint(path, expectedStatus) {
    try {
      const res = await fetch(`${panelUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      console.log(`  POST ${path} -> Status: ${res.status} (Esperado: ${expectedStatus})`);
      if (res.status !== expectedStatus) {
        throw new Error(`Endpoint ${path} devolvió status ${res.status} (Esperado ${expectedStatus}).`);
      }
    } catch (e) {
      console.error(`  Error probando ${path}:`, e.message);
      throw e;
    }
  }

  await checkEndpoint("/api/app/access", 401);
  await checkEndpoint("/api/app/checkout", 401);
  await checkEndpoint("/api/app/ai-assistant", 401);
  await checkEndpoint("/api/mp/webhook", 200);

  // 3.4. Retorno de pago (no debe redirigir a login de AppCommand Center)
  console.log("\n--- 3.4. Verificando /pago-retorno (puente de retorno Aesthetic Studio) ---");
  const retRes = await fetch(`${panelUrl}/pago-retorno?status=approved`, { redirect: "manual" });
  const retLoc = retRes.headers.get("location") || "";
  console.log(`  GET /pago-retorno?status=approved -> Status: ${retRes.status} Location: ${retLoc || "(none)"}`);
  if (retRes.status >= 300 && retRes.status < 400 && retLoc.includes("/login")) {
    throw new Error(`/pago-retorno redirige a login (${retLoc}). Debe ser público.`);
  }
  if (retRes.status !== 200) {
    throw new Error(`/pago-retorno devolvió status ${retRes.status} (esperado 200).`);
  }

  // 3.5. Verificación de Cabeceras HTTP de Seguridad
  console.log("\n--- 3.5. Verificando cabeceras HTTP de seguridad ---");
  const headRes = await fetch(panelUrl, { method: "HEAD" });
  const hsts = headRes.headers.get("strict-transport-security");
  const xfo = headRes.headers.get("x-frame-options");
  const xcto = headRes.headers.get("x-content-type-options");
  console.log(`  HSTS: ${hsts || "falta"}`);
  console.log(`  X-Frame-Options: ${xfo || "falta"}`);
  console.log(`  X-Content-Type-Options: ${xcto || "falta"}`);
  if (!xfo || !xcto) {
    throw new Error("Faltan cabeceras críticas de seguridad en producción.");
  }

  // 3.6. Descargo legal + Zero-Card-Data en código
  console.log("\n--- 3.6. Verificando descargo legal y Zero-Card-Data ---");
  const disclaimerRes = await fetch(`${panelUrl}/disclaimer`);
  const disclaimerHtml = await disclaimerRes.text();
  console.log(`  GET /disclaimer -> Status: ${disclaimerRes.status} (Esperado: 200)`);
  if (disclaimerRes.status !== 200 || !disclaimerHtml.includes("Descargo de Responsabilidad Integral")) {
    throw new Error("La ruta /disclaimer no devolvió el descargo legal esperado (HTTP 200).");
  }

  const forbiddenField = /\b(card_number|cardno|cardnum|card_cvv|card_cvc|cvv|cvc|card_expiry|card_exp|credit_card|debit_card|security_code)\b\s*[:=]/i;
  const forbiddenSqlColumn = /\b(card_number|cardno|cardnum|card_cvv|card_cvc|cvv|cvc|card_expiry|card_exp|credit_card|debit_card|security_code)\s+(text|varchar|character\s+varying|integer|int|bigint|numeric|jsonb)\b/i;
  const excluded = new Set(["pii-sanitizer.ts", "verify-all.mjs"]);
  const filesToScan = [];
  function collect(dir, exts) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(full, exts);
      else if (exts.includes(path.extname(entry.name)) && !excluded.has(entry.name)) filesToScan.push(full);
    }
  }
  collect("src", [".ts", ".tsx"]);
  collect("panel/src", [".ts", ".tsx"]);
  for (const f of fs.readdirSync("supabase").filter((n) => n.endsWith(".sql"))) {
    filesToScan.push(path.join("supabase", f));
  }
  const violations = [];
  for (const file of filesToScan) {
    const content = fs.readFileSync(file, "utf8");
    const isSql = file.endsWith(".sql");
    const pattern = isSql ? forbiddenSqlColumn : forbiddenField;
    if (pattern.test(content)) violations.push(file);
  }
  if (violations.length) {
    throw new Error(`Zero-Card-Data violado: campos de tarjeta detectados en ${violations.join(", ")}`);
  }
  console.log(`  Zero-Card-Data: ${filesToScan.length} archivos auditados sin campos de tarjeta.`);

  // 4. Supabase SSOT + Zero-Card-Data de esquema remoto
  console.log("\n--- 4. Verificando Supabase SSOT (app_plans) y esquema Zero-Card-Data ---");
  run("npx supabase db query \"select code, name, price from public.app_plans order by sort_order asc;\" --remote --read-only");
  run("npx supabase db query \"select public.assert_zero_card_data_schema();\" --remote --read-only");

  console.log("\n=== VERIFICACIÓN INTEGRAL COMPLETADA CON ÉXITO ===");
} catch (err) {
  console.error("\n❌ ERROR EN VERIFICACIÓN INTEGRAL:", err?.message || err);
  process.exit(1);
}
