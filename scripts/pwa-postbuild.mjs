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
  description: "Plataforma integral para centros de estética, estudios de uñas, pestañas, cejas, cosmetología y bienestar (agenda de turnos, portal público de reservas, fichas técnicas con fotos, consentimientos informados, stock de insumos, gift cards, paquetes de sesiones, comisiones, rentabilidad y asistencias con IA)",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#090d14",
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
if (!html.includes('name="description"')) {
  html = html.replace("</head>", `${metaDesc}\n</head>`);
}
if (!html.includes('rel="manifest"')) {
  html = html.replace("</head>", '<link rel="manifest" href="/manifest.json" />\n<link rel="icon" href="/favicon.png" />\n</head>');
}
fs.writeFileSync(indexPath, html, "utf8");
console.log("PWA manifest y favicon listos en dist/");
