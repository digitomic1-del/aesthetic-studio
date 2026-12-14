export const PROVINCES: { name: string; area: string }[] = [
  { name: 'Buenos Aires', area: '221' }, { name: 'Ciudad Autónoma de Buenos Aires', area: '11' },
  { name: 'Catamarca', area: '383' }, { name: 'Chaco', area: '362' }, { name: 'Chubut', area: '280' },
  { name: 'Córdoba', area: '351' }, { name: 'Corrientes', area: '379' }, { name: 'Entre Ríos', area: '343' },
  { name: 'Formosa', area: '370' }, { name: 'Jujuy', area: '388' }, { name: 'La Pampa', area: '2954' },
  { name: 'La Rioja', area: '380' }, { name: 'Mendoza', area: '261' }, { name: 'Misiones', area: '376' },
  { name: 'Neuquén', area: '299' }, { name: 'Río Negro', area: '2920' }, { name: 'Salta', area: '387' },
  { name: 'San Juan', area: '264' }, { name: 'San Luis', area: '266' }, { name: 'Santa Cruz', area: '2966' },
  { name: 'Santa Fe', area: '342' }, { name: 'Santiago del Estero', area: '385' },
  { name: 'Tierra del Fuego', area: '2901' }, { name: 'Tucumán', area: '381' },
];

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function provinceFromRegion(region: string | null | undefined, city?: string | null): string | null {
  const r = plain(region || '');
  const c = plain(city || '');
  if (r.includes('autonoma') || r.includes('caba') || (r.includes('buenos aires') && c === 'buenos aires')) return 'Ciudad Autónoma de Buenos Aires';
  const hit = PROVINCES.find((p) => r.includes(plain(p.name)));
  return hit ? hit.name : null;
}

/** Normaliza celular argentino a formato WhatsApp 549 + código de área + número (13 dígitos).
 *  Acepta formatos comunes: con/sin +54, con/sin 9, con/sin 0, con/sin 15, espacios/guiones. */
export function normalizeArPhone(rawOrArea: string, number?: string): string | null {
  let d = (number === undefined ? rawOrArea : `${rawOrArea}${number}`).replace(/\D/g, '');
  d = d.replace(/^00/, '');
  if (d.startsWith('549') && d.length === 13) return d;
  if (d.startsWith('54') && !d.startsWith('549') && d.length === 12) return '549' + d.slice(2);
  if (d.startsWith('9') && d.length === 11) return '54' + d;
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 12 || d.length === 11) {
    for (const pos of [2, 3, 4]) {
      if (d.slice(pos, pos + 2) === '15') {
        const c = d.slice(0, pos) + d.slice(pos + 2);
        if (c.length === 10) return '549' + c;
      }
    }
  }
  if (d.length === 10) return '549' + d;
  return null;
}

const AREAS = Array.from(new Set(PROVINCES.map((p) => p.area).concat(['11']))).sort((a, b) => b.length - a.length);

/** Formato legible para mostrar: +54 9 381 412-3456 */
export function formatArPhone(phone: string | null | undefined): string {
  const d = String(phone || '').replace(/\D/g, '');
  if (!d.startsWith('549') || d.length !== 13) return phone || '';
  const rest = d.slice(3);
  const area = AREAS.find((a) => rest.startsWith(a)) ?? rest.slice(0, 3);
  const num = rest.slice(area.length);
  const pretty = num.length > 4 ? `${num.slice(0, -4)}-${num.slice(-4)}` : num;
  return `+54 9 ${area} ${pretty}`;
}
export const isEmail = (s: string) => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(s.trim());

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Usá letras y números en la contraseña.';
  return null;
}
