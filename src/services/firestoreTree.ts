import {
  Timestamp,
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  DocumentCategory,
  EvidenceDocument,
  Family,
  FamilyStatus,
  FamilyTreeData,
  Gender,
  GeoCoords,
  LifeEvent,
  Person,
  PersonEvent,
  PersonEventType,
} from '../types/genealogy';
import { OperationType, db, handleFirestoreError } from './firebase';

const MAX_BATCH_OPS = 400;
const MAX_ID_LIST = 30;

const VALID_GENDERS = new Set<Gender>(['M', 'F', 'X', 'U']);
const VALID_FAMILY_STATUSES = new Set<FamilyStatus>([
  'married',
  'partner',
  'divorced',
  'widowed',
  'separated',
]);
const VALID_EVENT_TYPES = new Set<PersonEventType>([
  'emigration',
  'immigration',
  'residence',
  'baptism',
  'naturalization',
  'other',
]);
const VALID_DOC_CATEGORIES = new Set<DocumentCategory>([
  'birth_cert',
  'death_cert',
  'marriage_cert',
  'baptism',
  'passenger_list',
  'immigration',
  'census',
  'photo',
  'other',
]);
const VALID_STORAGE_KINDS = new Set<EvidenceDocument['storageKind']>([
  'none',
  'indexeddb',
  'external',
  'r2',
]);
const VALID_PRECISIONS = new Set<NonNullable<GeoCoords['precision']>>([
  'exact',
  'city',
  'region',
  'country',
]);
const VALID_GEO_SOURCES = new Set<NonNullable<GeoCoords['source']>>([
  'manual',
  'geocoded',
  'gedcom',
  'preset',
]);

// Cache immutable createdAt timestamps per Firestore doc path (e.g. "people/uid_I1")
const createdAtCache = new Map<string, Timestamp>();

function fnv1aHex(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function clampStr(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function clampRequiredStr(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLen);
}

function clampHttpUrl(value: unknown): string | undefined {
  const s = clampStr(value, 2048);
  if (!s) return undefined;
  const match = s.match(/^(https?):\/\/([^\s/]+.*)$/i);
  if (!match) return undefined;
  return `${match[1].toLowerCase()}://${match[2]}`;
}

function clampPhotoUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const httpMatch = trimmed.match(/^(https?):\/\/([^\s/]+.*)$/i);
  if (httpMatch) {
    const normalized = `${httpMatch[1].toLowerCase()}://${httpMatch[2]}`;
    return normalized.length <= 250000 ? normalized : undefined;
  }

  const dataMatch = trimmed.match(
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,([\s\S]+)$/i
  );
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    const payload = dataMatch[2].replace(/\s+/g, '');
    if (!payload || !/^[A-Za-z0-9+/=]+$/.test(payload)) return undefined;
    const normalized = `data:image/${mime};base64,${payload}`;
    return normalized.length <= 250000 ? normalized : undefined;
  }

  return undefined;
}

function sanitizeCoords(coords?: GeoCoords): Record<string, unknown> | undefined {
  if (!coords || typeof coords.lat !== 'number' || typeof coords.lng !== 'number') {
    return undefined;
  }
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return undefined;
  if (coords.lat < -90 || coords.lat > 90 || coords.lng < -180 || coords.lng > 180) {
    return undefined;
  }
  const out: Record<string, unknown> = { lat: coords.lat, lng: coords.lng };
  if (coords.precision && VALID_PRECISIONS.has(coords.precision)) {
    out.precision = coords.precision;
  }
  if (coords.source && VALID_GEO_SOURCES.has(coords.source)) {
    out.source = coords.source;
  }
  return out;
}

function sanitizeUniqueIdList(list: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim().length > 0 && item.length <= maxLen) {
      if (!seen.has(item)) {
        seen.add(item);
        out.push(item);
        if (out.length >= maxItems) break;
      }
    }
  }
  return out;
}

function sanitizeLifeEvent(ev?: LifeEvent): Record<string, unknown> | undefined {
  if (!ev) return undefined;
  const out: Record<string, unknown> = {};
  const date = clampStr(ev.date, 64);
  const place = clampStr(ev.place, 300);
  const note = clampStr(ev.note, 2000);
  const coords = sanitizeCoords(ev.coords);
  const docIds = ev.documentIds ? sanitizeUniqueIdList(ev.documentIds, MAX_ID_LIST, 64) : undefined;
  if (date) out.date = date;
  if (place) out.place = place;
  if (note) out.note = note;
  if (coords) out.coords = coords;
  if (docIds && docIds.length > 0) out.documentIds = docIds;
  return Object.keys(out).length > 0 ? out : undefined;
}

function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((v) => stripUndefined(v)) as unknown as T;
  }
  if (obj && typeof obj === 'object' && !(obj instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

/**
 * Produces a collision-free Firestore ID segment. Plain alphanumeric IDs <= 48 chars
 * stay readable (`I1` -> `I1`), while IDs containing special chars or truncated length
 * get a deterministic FNV-1a hash suffix so `@I1@` and `_I1_` never collide.
 */
function safeDocSegment(raw: string): string {
  if (/^[a-zA-Z0-9_-]{1,48}$/.test(raw)) {
    return raw;
  }
  const slug = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 36) || 'item';
  return `${slug}-${fnv1aHex(raw)}`;
}

function normalizePlaceKey(placeKey: string): string {
  return placeKey.trim().toLowerCase().slice(0, 300);
}

export function encodePlaceDocId(placeKey: string): string {
  const normalized = normalizePlaceKey(placeKey);
  const hex = fnv1aHex(normalized);
  const slug = normalized
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  return `${slug || 'place'}-${hex}`;
}

function getCreatedAt(pathKey: string, existing?: Timestamp): Timestamp {
  if (existing instanceof Timestamp) {
    createdAtCache.set(pathKey, existing);
    return existing;
  }
  const cached = createdAtCache.get(pathKey);
  if (cached) return cached;
  const now = Timestamp.now();
  createdAtCache.set(pathKey, now);
  return now;
}

function toIso(ts: unknown): string {
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof ts === 'string' && ts) return ts;
  return new Date().toISOString();
}

function buildTreePayload(
  uid: string,
  meta: FamilyTreeData['meta'],
  now: Timestamp
): Record<string, unknown> {
  const pathKey = `trees/${uid}`;
  const version =
    typeof meta.version === 'number' && Number.isFinite(meta.version)
      ? Math.max(1, Math.min(1000, Math.round(meta.version)))
      : 1;
  return stripUndefined({
    ownerId: uid,
    title: clampRequiredStr(meta.title, 200, 'Mi Árbol Familiar') || 'Mi Árbol Familiar',
    subtitle: clampStr(meta.subtitle, 300),
    rootPersonId: clampStr(meta.rootPersonId, 64),
    source: clampStr(meta.source, 120),
    version,
    createdAt: getCreatedAt(pathKey),
    updatedAt: now,
  });
}

function buildPersonPayload(uid: string, p: Person, now: Timestamp): Record<string, unknown> {
  const docId = `${uid}_${safeDocSegment(p.id)}`;
  const pathKey = `people/${docId}`;
  const docIds = p.documentIds ? sanitizeUniqueIdList(p.documentIds, MAX_ID_LIST, 64) : undefined;
  return stripUndefined({
    ownerId: uid,
    treeId: uid,
    personId: clampRequiredStr(p.id, 64, 'I1'),
    firstName: clampRequiredStr(p.firstName, 120, 'Sin nombre') || 'Sin nombre',
    lastName: clampRequiredStr(p.lastName, 120, ''),
    maidenName: clampStr(p.maidenName, 120),
    nickname: clampStr(p.nickname, 120),
    gender: VALID_GENDERS.has(p.gender) ? p.gender : 'U',
    isLiving: Boolean(p.isLiving),
    birth: sanitizeLifeEvent(p.birth),
    death: sanitizeLifeEvent(p.death),
    burial: sanitizeLifeEvent(p.burial),
    occupation: clampStr(p.occupation, 200),
    residence: clampStr(p.residence, 300),
    bio: clampStr(p.bio, 10000),
    photoUrl: clampPhotoUrl(p.photoUrl),
    documentIds: docIds && docIds.length > 0 ? docIds : undefined,
    createdAt: getCreatedAt(pathKey),
    updatedAt: now,
  });
}

function buildPersonEventDocId(uid: string, personId: string, eventId: string): string {
  return `${uid}_${safeDocSegment(personId)}_${safeDocSegment(eventId)}`;
}

function buildPersonEventPayload(
  uid: string,
  personId: string,
  ev: PersonEvent,
  now: Timestamp
): Record<string, unknown> {
  const docId = buildPersonEventDocId(uid, personId, ev.id);
  const pathKey = `personEvents/${docId}`;
  const docIds = ev.documentIds ? sanitizeUniqueIdList(ev.documentIds, MAX_ID_LIST, 64) : undefined;
  return stripUndefined({
    ownerId: uid,
    treeId: uid,
    personId: clampRequiredStr(personId, 64, 'I1'),
    eventId: clampRequiredStr(ev.id, 64, 'E1'),
    type: VALID_EVENT_TYPES.has(ev.type) ? ev.type : 'other',
    label: clampStr(ev.label, 120),
    date: clampStr(ev.date, 64),
    place: clampStr(ev.place, 300),
    coords: sanitizeCoords(ev.coords),
    destinationPlace: clampStr(ev.destinationPlace, 300),
    destinationCoords: sanitizeCoords(ev.destinationCoords),
    vessel: clampStr(ev.vessel, 120),
    port: clampStr(ev.port, 120),
    note: clampStr(ev.note, 2000),
    documentIds: docIds && docIds.length > 0 ? docIds : undefined,
    createdAt: getCreatedAt(pathKey),
    updatedAt: now,
  });
}

function buildFamilyPayload(uid: string, f: Family, now: Timestamp): Record<string, unknown> {
  const docId = `${uid}_${safeDocSegment(f.id)}`;
  const pathKey = `families/${docId}`;
  return stripUndefined({
    ownerId: uid,
    treeId: uid,
    familyId: clampRequiredStr(f.id, 64, 'F1'),
    partner1Id: clampStr(f.partner1Id, 64),
    partner2Id: clampStr(f.partner2Id, 64),
    childrenIds: sanitizeUniqueIdList(f.childrenIds, MAX_ID_LIST, 64),
    marriage: sanitizeLifeEvent(f.marriage),
    divorce: sanitizeLifeEvent(f.divorce),
    status: f.status && VALID_FAMILY_STATUSES.has(f.status) ? f.status : undefined,
    createdAt: getCreatedAt(pathKey),
    updatedAt: now,
  });
}

function buildDocumentPayload(
  uid: string,
  d: EvidenceDocument,
  now: Timestamp
): Record<string, unknown> {
  const docId = `${uid}_${safeDocSegment(d.id)}`;
  const pathKey = `documents/${docId}`;
  const fileSize =
    typeof d.fileSize === 'number' && Number.isFinite(d.fileSize)
      ? Math.max(0, Math.min(50000000, Math.round(d.fileSize)))
      : undefined;
  return stripUndefined({
    ownerId: uid,
    treeId: uid,
    documentId: clampRequiredStr(d.id, 64, 'S1'),
    title: clampRequiredStr(d.title, 250, 'Documento sin título') || 'Documento sin título',
    category: VALID_DOC_CATEGORIES.has(d.category) ? d.category : 'other',
    date: clampStr(d.date, 64),
    place: clampStr(d.place, 300),
    archiveRef: clampStr(d.archiveRef, 300),
    transcription: clampStr(d.transcription, 20000),
    externalUrl: clampHttpUrl(d.externalUrl),
    storageKind: VALID_STORAGE_KINDS.has(d.storageKind) ? d.storageKind : 'none',
    mimeType: clampStr(d.mimeType, 120),
    fileName: clampStr(d.fileName, 255),
    fileSize,
    createdAt: getCreatedAt(pathKey),
    updatedAt: now,
  });
}

function buildPlacePayload(
  uid: string,
  placeKey: string,
  coords: GeoCoords,
  now: Timestamp
): Record<string, unknown> | null {
  const normalizedKey = normalizePlaceKey(placeKey);
  const safe = sanitizeCoords(coords);
  if (!normalizedKey || !safe) return null;
  const docId = `${uid}_${encodePlaceDocId(normalizedKey)}`;
  const pathKey = `places/${docId}`;
  return stripUndefined({
    ownerId: uid,
    treeId: uid,
    placeKey: normalizedKey,
    lat: safe.lat,
    lng: safe.lng,
    precision: safe.precision,
    source: safe.source,
    createdAt: getCreatedAt(pathKey),
    updatedAt: now,
  });
}

function stableCompareKey(val: unknown): string {
  return JSON.stringify(stripUndefined(val));
}

function normalizePlaceCacheMap(cache?: Record<string, GeoCoords>): Record<string, GeoCoords> {
  const out: Record<string, GeoCoords> = {};
  if (!cache) return out;
  for (const [k, v] of Object.entries(cache)) {
    const norm = normalizePlaceKey(k);
    if (norm) out[norm] = v;
  }
  return out;
}

interface SnapshotBuckets {
  tree: Record<string, unknown> | null;
  people: Record<string, Person>;
  personEvents: Record<string, PersonEvent[]>;
  families: Record<string, Family>;
  documents: Record<string, EvidenceDocument>;
  placeCache: Record<string, GeoCoords>;
  ready: {
    trees: boolean;
    people: boolean;
    personEvents: boolean;
    families: boolean;
    documents: boolean;
    places: boolean;
  };
}

function assembleTree(buckets: SnapshotBuckets): FamilyTreeData | null {
  const { tree, people, personEvents, families, documents, placeCache } = buckets;
  if (!tree && Object.keys(people).length === 0 && Object.keys(families).length === 0) {
    return null;
  }

  const hydratedPeople: Record<string, Person> = {};
  for (const [id, person] of Object.entries(people)) {
    const evList = personEvents[id];
    if (evList && evList.length > 0) {
      const sorted = [...evList].sort((a, b) =>
        a.id.localeCompare(b.id, undefined, { numeric: true })
      );
      hydratedPeople[id] = { ...person, events: sorted };
    } else {
      hydratedPeople[id] = { ...person, events: undefined };
    }
  }

  const rootCandidate =
    typeof tree?.rootPersonId === 'string' && hydratedPeople[tree.rootPersonId]
      ? tree.rootPersonId
      : Object.keys(hydratedPeople)[0];

  return {
    meta: {
      title: typeof tree?.title === 'string' ? tree.title : 'Mi Árbol Familiar',
      subtitle: typeof tree?.subtitle === 'string' ? tree.subtitle : undefined,
      rootPersonId: rootCandidate,
      source: typeof tree?.source === 'string' ? tree.source : undefined,
      version: typeof tree?.version === 'number' ? tree.version : 1,
      updatedAt: toIso(tree?.updatedAt),
    },
    people: hydratedPeople,
    families,
    documents,
    placeCache,
  };
}

function mapPersonDoc(id: string, data: Record<string, unknown>): Person {
  const personId = typeof data.personId === 'string' ? data.personId : id;
  return {
    id: personId,
    firstName: typeof data.firstName === 'string' ? data.firstName : '',
    lastName: typeof data.lastName === 'string' ? data.lastName : '',
    maidenName: typeof data.maidenName === 'string' ? data.maidenName : undefined,
    nickname: typeof data.nickname === 'string' ? data.nickname : undefined,
    gender: VALID_GENDERS.has(data.gender as Gender) ? (data.gender as Gender) : 'U',
    isLiving: Boolean(data.isLiving),
    birth: data.birth as LifeEvent | undefined,
    death: data.death as LifeEvent | undefined,
    burial: data.burial as LifeEvent | undefined,
    occupation: typeof data.occupation === 'string' ? data.occupation : undefined,
    residence: typeof data.residence === 'string' ? data.residence : undefined,
    bio: typeof data.bio === 'string' ? data.bio : undefined,
    photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : undefined,
    documentIds: Array.isArray(data.documentIds) ? (data.documentIds as string[]) : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapPersonEventDoc(data: Record<string, unknown>): { personId: string; event: PersonEvent } | null {
  const personId = typeof data.personId === 'string' ? data.personId : '';
  const eventId = typeof data.eventId === 'string' ? data.eventId : '';
  if (!personId || !eventId) return null;
  return {
    personId,
    event: {
      id: eventId,
      type: VALID_EVENT_TYPES.has(data.type as PersonEventType)
        ? (data.type as PersonEventType)
        : 'other',
      label: typeof data.label === 'string' ? data.label : undefined,
      date: typeof data.date === 'string' ? data.date : undefined,
      place: typeof data.place === 'string' ? data.place : undefined,
      coords: data.coords as GeoCoords | undefined,
      destinationPlace:
        typeof data.destinationPlace === 'string' ? data.destinationPlace : undefined,
      destinationCoords: data.destinationCoords as GeoCoords | undefined,
      vessel: typeof data.vessel === 'string' ? data.vessel : undefined,
      port: typeof data.port === 'string' ? data.port : undefined,
      note: typeof data.note === 'string' ? data.note : undefined,
      documentIds: Array.isArray(data.documentIds) ? (data.documentIds as string[]) : undefined,
    },
  };
}

function mapFamilyDoc(id: string, data: Record<string, unknown>): Family {
  const familyId = typeof data.familyId === 'string' ? data.familyId : id;
  return {
    id: familyId,
    partner1Id: typeof data.partner1Id === 'string' ? data.partner1Id : undefined,
    partner2Id: typeof data.partner2Id === 'string' ? data.partner2Id : undefined,
    childrenIds: Array.isArray(data.childrenIds) ? (data.childrenIds as string[]) : [],
    marriage: data.marriage as LifeEvent | undefined,
    divorce: data.divorce as LifeEvent | undefined,
    status: VALID_FAMILY_STATUSES.has(data.status as FamilyStatus)
      ? (data.status as FamilyStatus)
      : undefined,
  };
}

function mapDocumentDoc(id: string, data: Record<string, unknown>): EvidenceDocument {
  const documentId = typeof data.documentId === 'string' ? data.documentId : id;
  return {
    id: documentId,
    title: typeof data.title === 'string' ? data.title : 'Documento',
    category: VALID_DOC_CATEGORIES.has(data.category as DocumentCategory)
      ? (data.category as DocumentCategory)
      : 'other',
    date: typeof data.date === 'string' ? data.date : undefined,
    place: typeof data.place === 'string' ? data.place : undefined,
    archiveRef: typeof data.archiveRef === 'string' ? data.archiveRef : undefined,
    transcription: typeof data.transcription === 'string' ? data.transcription : undefined,
    externalUrl: typeof data.externalUrl === 'string' ? data.externalUrl : undefined,
    storageKind: VALID_STORAGE_KINDS.has(data.storageKind as EvidenceDocument['storageKind'])
      ? (data.storageKind as EvidenceDocument['storageKind'])
      : 'none',
    mimeType: typeof data.mimeType === 'string' ? data.mimeType : undefined,
    fileName: typeof data.fileName === 'string' ? data.fileName : undefined,
    fileSize: typeof data.fileSize === 'number' ? data.fileSize : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export function subscribeUserTree(
  uid: string,
  onData: (tree: FamilyTreeData | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const buckets: SnapshotBuckets = {
    tree: null,
    people: {},
    personEvents: {},
    families: {},
    documents: {},
    placeCache: {},
    ready: {
      trees: false,
      people: false,
      personEvents: false,
      families: false,
      documents: false,
      places: false,
    },
  };

  const emitIfReady = () => {
    const r = buckets.ready;
    if (r.trees && r.people && r.personEvents && r.families && r.documents && r.places) {
      onData(assembleTree(buckets));
    }
  };

  const reportError = (err: unknown, path: string) => {
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch (wrapped) {
      onError(wrapped);
    }
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(collection(db, 'trees'), where('ownerId', '==', uid)),
      (snap) => {
        const treeDoc = snap.docs.find((d) => d.id === uid) || snap.docs[0];
        if (treeDoc) {
          const data = treeDoc.data();
          getCreatedAt(`trees/${treeDoc.id}`, data.createdAt as Timestamp | undefined);
          buckets.tree = data;
        } else {
          buckets.tree = null;
        }
        buckets.ready.trees = true;
        emitIfReady();
      },
      (err) => reportError(err, 'trees')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'people'), where('ownerId', '==', uid)),
      (snap) => {
        const next: Record<string, Person> = {};
        for (const d of snap.docs) {
          const data = d.data();
          getCreatedAt(`people/${d.id}`, data.createdAt as Timestamp | undefined);
          const p = mapPersonDoc(d.id, data);
          next[p.id] = p;
        }
        buckets.people = next;
        buckets.ready.people = true;
        emitIfReady();
      },
      (err) => reportError(err, 'people')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'personEvents'), where('ownerId', '==', uid)),
      (snap) => {
        const grouped: Record<string, PersonEvent[]> = {};
        for (const d of snap.docs) {
          const data = d.data();
          getCreatedAt(`personEvents/${d.id}`, data.createdAt as Timestamp | undefined);
          const parsed = mapPersonEventDoc(data);
          if (!parsed) continue;
          if (!grouped[parsed.personId]) grouped[parsed.personId] = [];
          grouped[parsed.personId].push(parsed.event);
        }
        buckets.personEvents = grouped;
        buckets.ready.personEvents = true;
        emitIfReady();
      },
      (err) => reportError(err, 'personEvents')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'families'), where('ownerId', '==', uid)),
      (snap) => {
        const next: Record<string, Family> = {};
        for (const d of snap.docs) {
          const data = d.data();
          getCreatedAt(`families/${d.id}`, data.createdAt as Timestamp | undefined);
          const f = mapFamilyDoc(d.id, data);
          next[f.id] = f;
        }
        buckets.families = next;
        buckets.ready.families = true;
        emitIfReady();
      },
      (err) => reportError(err, 'families')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'documents'), where('ownerId', '==', uid)),
      (snap) => {
        const next: Record<string, EvidenceDocument> = {};
        for (const d of snap.docs) {
          const data = d.data();
          getCreatedAt(`documents/${d.id}`, data.createdAt as Timestamp | undefined);
          const docRec = mapDocumentDoc(d.id, data);
          next[docRec.id] = docRec;
        }
        buckets.documents = next;
        buckets.ready.documents = true;
        emitIfReady();
      },
      (err) => reportError(err, 'documents')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'places'), where('ownerId', '==', uid)),
      (snap) => {
        const next: Record<string, GeoCoords> = {};
        for (const d of snap.docs) {
          const data = d.data();
          getCreatedAt(`places/${d.id}`, data.createdAt as Timestamp | undefined);
          const key = typeof data.placeKey === 'string' ? normalizePlaceKey(data.placeKey) : '';
          if (key && typeof data.lat === 'number' && typeof data.lng === 'number') {
            next[key] = {
              lat: data.lat,
              lng: data.lng,
              precision: data.precision as GeoCoords['precision'],
              source: data.source as GeoCoords['source'],
            };
          }
        }
        buckets.placeCache = next;
        buckets.ready.places = true;
        emitIfReady();
      },
      (err) => reportError(err, 'places')
    )
  );

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export async function loadUserTreeOnce(uid: string): Promise<FamilyTreeData | null> {
  const buckets: SnapshotBuckets = {
    tree: null,
    people: {},
    personEvents: {},
    families: {},
    documents: {},
    placeCache: {},
    ready: {
      trees: true,
      people: true,
      personEvents: true,
      families: true,
      documents: true,
      places: true,
    },
  };

  try {
    const [treesSnap, peopleSnap, eventsSnap, familiesSnap, docsSnap, placesSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'trees'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'people'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'personEvents'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'families'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'documents'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'places'), where('ownerId', '==', uid))),
      ]);

    const treeDoc = treesSnap.docs.find((d) => d.id === uid) || treesSnap.docs[0];
    if (treeDoc) {
      const data = treeDoc.data();
      getCreatedAt(`trees/${treeDoc.id}`, data.createdAt as Timestamp | undefined);
      buckets.tree = data;
    }
    for (const d of peopleSnap.docs) {
      const data = d.data();
      getCreatedAt(`people/${d.id}`, data.createdAt as Timestamp | undefined);
      const p = mapPersonDoc(d.id, data);
      buckets.people[p.id] = p;
    }
    for (const d of eventsSnap.docs) {
      const data = d.data();
      getCreatedAt(`personEvents/${d.id}`, data.createdAt as Timestamp | undefined);
      const parsed = mapPersonEventDoc(data);
      if (!parsed) continue;
      if (!buckets.personEvents[parsed.personId]) buckets.personEvents[parsed.personId] = [];
      buckets.personEvents[parsed.personId].push(parsed.event);
    }
    for (const d of familiesSnap.docs) {
      const data = d.data();
      getCreatedAt(`families/${d.id}`, data.createdAt as Timestamp | undefined);
      const f = mapFamilyDoc(d.id, data);
      buckets.families[f.id] = f;
    }
    for (const d of docsSnap.docs) {
      const data = d.data();
      getCreatedAt(`documents/${d.id}`, data.createdAt as Timestamp | undefined);
      const docRec = mapDocumentDoc(d.id, data);
      buckets.documents[docRec.id] = docRec;
    }
    for (const d of placesSnap.docs) {
      const data = d.data();
      getCreatedAt(`places/${d.id}`, data.createdAt as Timestamp | undefined);
      const key = typeof data.placeKey === 'string' ? normalizePlaceKey(data.placeKey) : '';
      if (key && typeof data.lat === 'number' && typeof data.lng === 'number') {
        buckets.placeCache[key] = {
          lat: data.lat,
          lng: data.lng,
          precision: data.precision as GeoCoords['precision'],
          source: data.source as GeoCoords['source'],
        };
      }
    }

    return assembleTree(buckets);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `trees/${uid}`);
  }
}

type BatchOp =
  | { kind: 'set'; col: string; id: string; data: Record<string, unknown> }
  | { kind: 'delete'; col: string; id: string };

function flattenPersonEvents(
  uid: string,
  people: Record<string, Person>
): Map<string, { personId: string; event: PersonEvent }> {
  const map = new Map<string, { personId: string; event: PersonEvent }>();
  for (const [personId, person] of Object.entries(people)) {
    for (const event of person.events || []) {
      if (!event?.id) continue;
      const docId = buildPersonEventDocId(uid, personId, event.id);
      map.set(docId, { personId, event });
    }
  }
  return map;
}

export async function syncTreeToFirestore(
  uid: string,
  next: FamilyTreeData,
  prev: FamilyTreeData | null
): Promise<void> {
  const now = Timestamp.now();
  const ops: BatchOp[] = [];

  // Tree metadata
  const prevMetaKey = prev ? stableCompareKey({ ...prev.meta, updatedAt: '' }) : '';
  const nextMetaKey = stableCompareKey({ ...next.meta, updatedAt: '' });
  if (!prev || prevMetaKey !== nextMetaKey) {
    ops.push({
      kind: 'set',
      col: 'trees',
      id: uid,
      data: buildTreePayload(uid, next.meta, now),
    });
  }

  // People diff (excluding events, stored in personEvents collection)
  const prevPeople = prev?.people || {};
  for (const [id, person] of Object.entries(next.people)) {
    const oldP = prevPeople[id];
    const changed =
      !oldP ||
      stableCompareKey({ ...oldP, events: undefined, createdAt: '', updatedAt: '' }) !==
        stableCompareKey({ ...person, events: undefined, createdAt: '', updatedAt: '' });
    if (changed) {
      ops.push({
        kind: 'set',
        col: 'people',
        id: `${uid}_${safeDocSegment(id)}`,
        data: buildPersonPayload(uid, person, now),
      });
    }
  }
  for (const id of Object.keys(prevPeople)) {
    if (!next.people[id]) {
      const docId = `${uid}_${safeDocSegment(id)}`;
      createdAtCache.delete(`people/${docId}`);
      ops.push({ kind: 'delete', col: 'people', id: docId });
    }
  }

  // PersonEvents diff
  const prevEvents = flattenPersonEvents(uid, prevPeople);
  const nextEvents = flattenPersonEvents(uid, next.people);
  for (const [docId, entry] of nextEvents.entries()) {
    const oldEntry = prevEvents.get(docId);
    if (!oldEntry || stableCompareKey(oldEntry.event) !== stableCompareKey(entry.event)) {
      ops.push({
        kind: 'set',
        col: 'personEvents',
        id: docId,
        data: buildPersonEventPayload(uid, entry.personId, entry.event, now),
      });
    }
  }
  for (const docId of prevEvents.keys()) {
    if (!nextEvents.has(docId)) {
      createdAtCache.delete(`personEvents/${docId}`);
      ops.push({ kind: 'delete', col: 'personEvents', id: docId });
    }
  }

  // Families diff
  const prevFamilies = prev?.families || {};
  for (const [id, family] of Object.entries(next.families)) {
    const oldF = prevFamilies[id];
    if (!oldF || stableCompareKey(oldF) !== stableCompareKey(family)) {
      ops.push({
        kind: 'set',
        col: 'families',
        id: `${uid}_${safeDocSegment(id)}`,
        data: buildFamilyPayload(uid, family, now),
      });
    }
  }
  for (const id of Object.keys(prevFamilies)) {
    if (!next.families[id]) {
      const docId = `${uid}_${safeDocSegment(id)}`;
      createdAtCache.delete(`families/${docId}`);
      ops.push({ kind: 'delete', col: 'families', id: docId });
    }
  }

  // Documents diff
  const prevDocs = prev?.documents || {};
  const nextDocs = next.documents || {};
  for (const [id, docRec] of Object.entries(nextDocs)) {
    const oldD = prevDocs[id];
    const changed =
      !oldD ||
      stableCompareKey({ ...oldD, createdAt: '', updatedAt: '' }) !==
        stableCompareKey({ ...docRec, createdAt: '', updatedAt: '' });
    if (changed) {
      ops.push({
        kind: 'set',
        col: 'documents',
        id: `${uid}_${safeDocSegment(id)}`,
        data: buildDocumentPayload(uid, docRec, now),
      });
    }
  }
  for (const id of Object.keys(prevDocs)) {
    if (!nextDocs[id]) {
      const docId = `${uid}_${safeDocSegment(id)}`;
      createdAtCache.delete(`documents/${docId}`);
      ops.push({ kind: 'delete', col: 'documents', id: docId });
    }
  }

  // Places diff (normalized lowercase keys so immutable placeKey matches docId)
  const prevPlaces = normalizePlaceCacheMap(prev?.placeCache);
  const nextPlaces = normalizePlaceCacheMap(next.placeCache);
  for (const [placeKey, coords] of Object.entries(nextPlaces)) {
    const oldCoords = prevPlaces[placeKey];
    if (!oldCoords || stableCompareKey(oldCoords) !== stableCompareKey(coords)) {
      const payload = buildPlacePayload(uid, placeKey, coords, now);
      if (payload) {
        ops.push({
          kind: 'set',
          col: 'places',
          id: `${uid}_${encodePlaceDocId(placeKey)}`,
          data: payload,
        });
      }
    }
  }
  for (const placeKey of Object.keys(prevPlaces)) {
    if (!nextPlaces[placeKey]) {
      const docId = `${uid}_${encodePlaceDocId(placeKey)}`;
      createdAtCache.delete(`places/${docId}`);
      ops.push({ kind: 'delete', col: 'places', id: docId });
    }
  }

  if (ops.length === 0) return;

  try {
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
      const chunk = ops.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.col, op.id);
        if (op.kind === 'set') {
          batch.set(ref, op.data);
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `trees/${uid}`);
  }
}
