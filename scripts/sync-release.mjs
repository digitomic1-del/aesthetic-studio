import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const apkUrl = args[0] || "https://expo.dev/artifacts/eas/FEp159jTK2AiygSa9Vqv_9SBV5xXNVsdYEVoJzcKvpM.apk";
const versionName = args[1] || "1.3.0";
const versionCode = parseInt(args[2] || "9", 10);

async function main() {
  console.log(`[Release Sync] Descargando APK desde: ${apkUrl}`);
  const res = await fetch(apkUrl);
  if (!res.ok) {
    throw new Error(`Error descargando APK: ${res.status} ${res.statusText}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileSize = buffer.length;

  const checksum = crypto.createHash("sha256").update(buffer).digest("hex").toUpperCase();
  console.log(`[Release Sync] APK descargada. Tamaño: ${fileSize} bytes. SHA-256: ${checksum}`);

  const cleanVersion = String(versionName).replace(/^v/i, "").trim();
  const cleanApkFileName = `Aesthetic-Studio-v${cleanVersion}.apk`;

  // Actualizar panel/src/app/download/page.tsx (usa siempre el endpoint local con nombre limpio)
  const downloadPagePath = path.join(process.cwd(), "panel", "src", "app", "download", "page.tsx");
  if (fs.existsSync(downloadPagePath)) {
    let content = fs.readFileSync(downloadPagePath, "utf8");
    content = content.replace(/const APK_URL = .*\r?\n/, "");
    content = content.replace(/const APK_DOWNLOAD_PATH = ".*";/, 'const APK_DOWNLOAD_PATH = "/api/download/apk";');
    content = content.replace(/href=\{APK_URL\}/g, "href={APK_DOWNLOAD_PATH}");
    content = content.replace(/const EXPECTED_SHA256 = ".*"/, `const EXPECTED_SHA256 = "${checksum}"`);
    content = content.replace(/const VERSION = ".*"/, `const VERSION = "${cleanVersion}"`);
    fs.writeFileSync(downloadPagePath, content, "utf8");
    console.log(`[Release Sync] panel/src/app/download/page.tsx actualizado -> ${cleanApkFileName} vía /api/download/apk (SHA-256 ${checksum}).`);
  }

  // Cargar env de panel/.env.local para Supabase service role
  const envLocalPath = path.join(process.cwd(), "panel", ".env.local");
  let supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  let serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (fs.existsSync(envLocalPath)) {
    const envContent = fs.readFileSync(envLocalPath, "utf8");
    for (const line of envContent.split("\n")) {
      const match = line.match(/^([^#=]+)=(.*)$/);
      if (match) {
        const key = match[1].trim();
        const val = match[2].trim();
        if (key === "NEXT_PUBLIC_SUPABASE_URL" && !supabaseUrl) supabaseUrl = val;
        if (key === "SUPABASE_SERVICE_ROLE_KEY" && !serviceKey) serviceKey = val;
      }
    }
  }

  if (supabaseUrl && serviceKey) {
    console.log("[Release Sync] Registrando release en Supabase (app_releases)...");
    const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const now = new Date().toISOString();
    
    const { data, error } = await supabase.from("app_releases").upsert({
      environment: "end_user",
      version: cleanVersion,
      build_number: versionCode,
      apk_url: apkUrl,
      file_size: fileSize,
      checksum,
      platform: "android",
      release_notes: `Versión oficial v${cleanVersion} (Build #${versionCode}) - Fases 1 a 7 completas con dictado por voz y mejoras de rentabilidad/suscripciones.`,
      changelog: `Versión oficial v${cleanVersion} (Build #${versionCode})`,
      is_active: true,
      release_type: "apk",
      published_at: now,
      updated_at: now,
    }, { onConflict: "environment" }).select("*");

    if (error) {
      console.error("❌ Error guardando en Supabase app_releases:", error.message);
    } else {
      console.log("✅ Release registrado exitosamente en Supabase:", data);
    }
  } else {
    console.warn("⚠️ No se encontró SUPABASE_SERVICE_ROLE_KEY; se omitió el upsert en Supabase, pero se actualizó la página de descarga.");
  }

  console.log(`[Release Sync] Descarga pública limpia: /api/download/apk -> Content-Disposition filename="${cleanApkFileName}"`);
  console.log("=== SINCRONIZACIÓN DE RELEASE COMPLETADA ===");
}

main().catch((err) => {
  console.error("❌ Error en sync-release:", err);
  process.exit(1);
});
