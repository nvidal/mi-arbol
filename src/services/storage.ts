import type { FamilyTreeData } from '../types/genealogy';
import { parseGedcom } from './gedcom';

const DB_NAME = 'linaje-genealogia-db';
const DB_VERSION = 1;
const STORE_NAME = 'trees';
const TREE_KEY = 'active-tree';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadSavedTree(): Promise<FamilyTreeData | null> {
  try {
    const db = await openDb();
    return await new Promise<FamilyTreeData | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(TREE_KEY);
      req.onsuccess = () => resolve((req.result as FamilyTreeData) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveTree(data: FamilyTreeData): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(data, TREE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearSavedTree(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(TREE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/**
 * Checks whether the user bundled a static /family-tree.json or /family-tree.ged
 * inside public/ for zero-backend Vercel publishing.
 */
export async function loadBundledPublicTree(): Promise<FamilyTreeData | null> {
  try {
    const jsonRes = await fetch('/family-tree.json', { cache: 'no-store' });
    if (jsonRes.ok) {
      const contentType = jsonRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const parsed = (await jsonRes.json()) as FamilyTreeData;
        if (parsed && parsed.people && parsed.families) {
          return parsed;
        }
      }
    }
  } catch {
    // No bundled JSON
  }

  try {
    const gedRes = await fetch('/family-tree.ged', { cache: 'no-store' });
    if (gedRes.ok) {
      const text = await gedRes.text();
      if (text.includes('0 HEAD') && text.includes('INDI')) {
        return parseGedcom(text, 'family-tree.ged').data;
      }
    }
  } catch {
    // No bundled GEDCOM
  }

  return null;
}

export function compressImageFile(file: File, maxSize = 420): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else if (height > maxSize) {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.onerror = () => reject(new Error('Archivo de imagen inválido'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Error leyendo el archivo'));
    reader.readAsDataURL(file);
  });
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
