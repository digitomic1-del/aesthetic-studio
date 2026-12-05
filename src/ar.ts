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

/** Celular argentino: código de área (2-4 dígitos, sin 0) + número (sin 15) = 10 dígitos. Devuelve 549XXXXXXXXXX. */
export function normalizeArPhone(area: string, number: string): string | null {
  const a = area.replace(/\D/g, '').replace(/^0/, '');
  let n = number.replace(/\D/g, '');
  if (n.startsWith('15')) n = n.slice(2);
  if (a.length < 2 || a.length > 4 || a.length + n.length !== 10) return null;
  return '549' + a + n;
}

export const isEmail = (s: string) => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(s.trim());

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Usá letras y números en la contraseña.';
  return null;
}
