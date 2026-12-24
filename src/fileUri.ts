import * as FileSystem from 'expo-file-system';
import { Directory, File, Paths } from 'expo-file-system';

const ABSOLUTE_URI = /^(file|content|https?):\/\//i;

function normalizeScheme(raw: string): string | null {
  const clean = String(raw || '').trim().replace(/\\/g, '/');
  if (!clean || clean === 'file://' || clean === 'content://') return null;
  if (ABSOLUTE_URI.test(clean)) return clean;
  if (clean.startsWith('/')) return `file://${clean}`;
  return null;
}

export function documentRootUri(): string | null {
  try {
    const uri = normalizeScheme(String((Paths.document as any)?.uri || ''));
    if (uri) return uri.replace(/\/+$/, '');
  } catch {}
  try {
    const uri = normalizeScheme(String((FileSystem as any).documentDirectory || ''));
    if (uri) return uri.replace(/\/+$/, '');
  } catch {}
  return null;
}

export function toSafeFileUri(pathOrUri: string | null | undefined): string | null {
  if (typeof pathOrUri !== 'string') return null;
  const direct = normalizeScheme(pathOrUri);
  if (direct) return direct;
  const root = documentRootUri();
  if (!root) return null;
  const rel = pathOrUri.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!rel || rel === '.' || rel === '..') return null;
  return `${root}/${rel}`;
}

export function toSafeFile(pathOrUri: string | null | undefined): File | null {
  const uri = toSafeFileUri(pathOrUri);
  if (!uri) return null;
  try {
    return new File(uri);
  } catch {
    return null;
  }
}

export function toSafeDirectory(pathOrUri: string | null | undefined): Directory | null {
  const uri = toSafeFileUri(pathOrUri);
  if (!uri) return null;
  try {
    return new Directory(uri);
  } catch {
    return null;
  }
}

export function photosDirectory(): Directory | null {
  const root = documentRootUri();
  return root ? toSafeDirectory(`${root}/photos`) : null;
}

export function toSafePhotoFile(name: string | null | undefined): File | null {
  if (!name) return null;
  const raw = String(name).trim();
  if (ABSOLUTE_URI.test(raw)) return toSafeFile(raw);
  const root = documentRootUri();
  if (!root) return null;
  return toSafeFile(`${root}/photos/${raw.replace(/^\/+/, '')}`);
}

export function safePhotoUri(name: string | null | undefined): string {
  if (!name) return '';
  const raw = String(name).trim();
  if (ABSOLUTE_URI.test(raw)) return normalizeScheme(raw) ?? '';
  return toSafePhotoFile(raw)?.uri ?? '';
}

export function safePersistPhoto(tmpUri: string | null | undefined, name: string): string | null {
  const src = toSafeFile(tmpUri);
  const dir = photosDirectory();
  if (!src || !dir) return null;
  try {
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = toSafeFile(`${dir.uri}/${name}`);
    if (!dest) return null;
    if (src.uri === dest.uri) return name;
    if (src.exists) {
      src.copy(dest);
      return name;
    }
  } catch {}
  return null;
}

export function safeDeletePhotoFile(name: string | null | undefined): void {
  const file = toSafePhotoFile(name);
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {}
}
