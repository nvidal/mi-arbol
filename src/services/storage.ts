import type { FamilyTreeData, GeoCoords } from '../types/genealogy';
import { parseGedcom } from './gedcom';

const DB_NAME = 'linaje-genealogia-db';
const DB_VERSION = 2;
const STORE_TREES = 'trees';
const STORE_BLOBS = 'documentBlobs';
const STORE_GEOCACHE = 'geocodeCache';
const TREE_KEY = 'active-tree';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_TREES)) {
        db.createObjectStore(STORE_TREES);
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_GEOCACHE)) {
        db.createObjectStore(STORE_GEOCACHE);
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
      const tx = db.transaction(STORE_TREES, 'readonly');
      const store = tx.objectStore(STORE_TREES);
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
    const tx = db.transaction(STORE_TREES, 'readwrite');
    const store = tx.objectStore(STORE_TREES);
    const req = store.put(data, TREE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearSavedTree(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_TREES, 'readwrite');
    const store = tx.objectStore(STORE_TREES);
    const req = store.delete(TREE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/* ==================== DOCUMENT BLOB STORAGE (R2-ready adapter) ==================== */

export async function saveDocumentBlob(docId: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BLOBS, 'readwrite');
    const store = tx.objectStore(STORE_BLOBS);
    const req = store.put(blob, docId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function loadDocumentBlob(docId: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const store = tx.objectStore(STORE_BLOBS);
      const req = store.get(docId);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteDocumentBlob(docId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      const store = tx.objectStore(STORE_BLOBS);
      const req = store.delete(docId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore storage cleanup failure
  }
}

export async function prepareDocumentBlob(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  fileName: string;
  fileSize: number;
}> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return {
      blob: file,
      mimeType: 'application/pdf',
      fileName: file.name,
      fileSize: file.size,
    };
  }

  if (file.type.startsWith('image/')) {
    const compressed = await compressImageToBlob(file, 1800, 0.88);
    return {
      blob: compressed,
      mimeType: 'image/jpeg',
      fileName: file.name,
      fileSize: compressed.size,
    };
  }

  return {
    blob: file,
    mimeType: file.type || 'application/octet-stream',
    fileName: file.name,
    fileSize: file.size,
  };
}

function compressImageToBlob(file: File, maxSize: number, quality: number): Promise<Blob> {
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
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error('No se pudo comprimir la imagen'));
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error('Archivo de imagen inválido'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Error leyendo el archivo'));
    reader.readAsDataURL(file);
  });
}

/* ==================== GEOCODE CACHE ==================== */

export async function loadGeocodeCache(): Promise<Record<string, GeoCoords>> {
  try {
    const db = await openDb();
    return await new Promise<Record<string, GeoCoords>>((resolve, reject) => {
      const tx = db.transaction(STORE_GEOCACHE, 'readonly');
      const store = tx.objectStore(STORE_GEOCACHE);
      const out: Record<string, GeoCoords> = {};
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          out[String(cursor.key)] = cursor.value as GeoCoords;
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return {};
  }
}

export async function saveGeocodeEntry(placeKey: string, coords: GeoCoords): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_GEOCACHE, 'readwrite');
      const store = tx.objectStore(STORE_GEOCACHE);
      const req = store.put(coords, placeKey);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore cache write errors
  }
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
