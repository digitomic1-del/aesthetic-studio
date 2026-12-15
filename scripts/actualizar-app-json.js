// Actualiza app.json y eas.json SIN pisar lo que EAS ya configuró (projectId, updates.url, runtimeVersion).
// Mantiene package/slug/projectId originales para actualizar la app instalada sin perder datos locales.
const fs = require('fs');

const j = JSON.parse(fs.readFileSync('app.json', 'utf8'));
const e = j.expo;
e.name = 'Aesthetic Studio';
e.version = '1.3.0';
e.scheme = 'estudiounas';
e.icon = './assets/icon.png';
e.slug = 'estudio-unas';
const PKG = 'com.estudio.unas';
e.android = { ...e.android, package: PKG, adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#E8CFC4' } };
e.ios = { ...e.ios, bundleIdentifier: PKG, supportsTablet: true };
e.android.permissions = Array.from(new Set([...(e.android.permissions || []), 'CAMERA', 'ACCESS_COARSE_LOCATION']));
const plugins = (e.plugins || []).filter((p) => !(Array.isArray(p) ? p[0] : p).match(/^expo-(secure-store|location|web-browser)$/));
plugins.push('expo-secure-store', 'expo-web-browser', ['expo-location', { locationWhenInUsePermission: 'Se usa solo para detectar tu provincia al registrarte.' }]);
e.plugins = plugins;
fs.writeFileSync('app.json', JSON.stringify(j, null, 2) + '\n');

const k = JSON.parse(fs.readFileSync('eas.json', 'utf8'));
for (const perfil of ['preview', 'production']) {
  if (k.build && k.build[perfil]) k.build[perfil].autoIncrement = true;
}
fs.writeFileSync('eas.json', JSON.stringify(k, null, 2) + '\n');
console.log('Listo: app.json (version ' + e.version + ') y eas.json actualizados.');
