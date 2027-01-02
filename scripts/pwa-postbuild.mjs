import fs from "fs";
import path from "path";

const root = process.cwd();
const dist = path.join(root, "dist");
if (!fs.existsSync(dist)) throw new Error("dist no existe; ejecutá expo export antes del postbuild");

const faviconSrc = path.join(root, "web", "favicon.png");
if (fs.existsSync(faviconSrc)) fs.copyFileSync(faviconSrc, path.join(dist, "favicon.png"));

const manifest = {
  name: "Aesthetic Studio",
  short_name: "Aesthetic Studio",
  description: "Plataforma integral para centros de est�tica, estudios de u�as, pesta�as, cejas, cosmetolog�a y bienestar (agenda de turnos, portal p�blico de reservas, fichas t�cnicas con fotos, consentimientos informados, stock de insumos, gift cards, paquetes de sesiones, comisiones, rentabilidad y asistencias con IA)",
  start_url: "/",
  scope: "/",
  display: "standalone",
  orientation: "any",
  background_color: "#181416",
  theme_color: "#D89AAC",
  lang: "es-AR",
  icons: [
    { src: "/favicon.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
  ],
};
fs.writeFileSync(path.join(dist, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

const indexPath = path.join(dist, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
const metaDesc = '<meta name="description" content="Aesthetic Studio es una plataforma integral para centros de estética, estudios de uñas, pestañas, cejas, cosmetología y bienestar (agenda de turnos, portal público de reservas, fichas técnicas con fotos, consentimientos informados, stock de insumos, gift cards, paquetes de sesiones, comisiones, rentabilidad y asistencias con IA)" />';
const desktopCss = '<style>html,body{background:#181416 !important;margin:0;min-height:100%;width:100%;overflow-x:hidden;}#root,body>div:first-child{min-height:100vh;width:100%;background:#181416;}</style>';
if (!html.includes('name=\"description\"')) {
  html = html.replace('</head>', `${metaDesc}\n</head>`);
}
if (html.includes('name=\"viewport\"') && !html.includes('viewport-fit=cover')) {
  html = html.replace(/<meta name=\"viewport\" content=\"[^\"]*\"\s*\/?>/i, '<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\" />');
}
if (!html.includes('rel="manifest"')) {
  html = html.replace("</head>", '<link rel="manifest" href="/manifest.json" />\n<link rel="icon" href="/favicon.png" />\n<link rel="apple-touch-icon" href="/favicon.png" />\n<meta name="apple-mobile-web-app-capable" content="yes" />\n<meta name="mobile-web-app-capable" content="yes" />\n</head>');
}
if (!html.includes('min-height:100vh;width:100%;background:#181416')) {
  html = html.replace("</head>", `${desktopCss}\n</head>`);
}
fs.writeFileSync(indexPath, html, "utf8");

const vercelConfig = {
  rewrites: [{ source: "/(.*)", destination: "/index.html" }],
};
fs.writeFileSync(path.join(dist, "vercel.json"), JSON.stringify(vercelConfig, null, 2), "utf8");

const defaultProject = {
  projectId: "prj_qshmjVIYGdX1eqv1Vd0ShIEAhHso",
  orgId: "team_QcMJ0QT3GJZiP5l3TyaR4AdD",
  projectName: "aesthetic-studio-pc",
};
const rootProjectPath = path.join(root, ".vercel", "project.json");
let projectInfo = defaultProject;
if (fs.existsSync(rootProjectPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(rootProjectPath, "utf8"));
    if (parsed?.projectId && parsed?.orgId) projectInfo = parsed;
  } catch {
    projectInfo = defaultProject;
  }
}

const distVercelDir = path.join(dist, ".vercel");
const outputDir = path.join(distVercelDir, "output");
const staticDir = path.join(outputDir, "static");
fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(staticDir, { recursive: true });
fs.writeFileSync(path.join(distVercelDir, "project.json"), JSON.stringify(projectInfo, null, 2), "utf8");

for (const entry of fs.readdirSync(dist, { withFileTypes: true })) {
  if (entry.name === ".vercel" || entry.name === ".gitignore") continue;
  const src = path.join(dist, entry.name);
  const dest = path.join(staticDir, entry.name);
  fs.cpSync(src, dest, { recursive: true });
}

const buildOutputConfig = {
  version: 3,
  routes: [
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/index.html" },
  ],
};
fs.writeFileSync(path.join(outputDir, "config.json"), JSON.stringify(buildOutputConfig, null, 2), "utf8");

console.log("PWA manifest, favicon, rewrite SPA (.vercel/output/config.json y vercel.json) listos en dist/ para vercel deploy --prebuilt --prod");

