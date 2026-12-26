import type {
  DocumentCategory,
  DocumentTargetRef,
  FamilyTreeData,
  GeoCoords,
  MapEventKind,
  Person,
} from '../types/genealogy';
import { extractYear, formatDisplayDate, parseGenealogyDate } from './dates';
import { getFullName, getParentFamilies } from './relationships';
import { resolvePlaceInstant } from '../services/geocoding';

export interface DocumentCategoryMeta {
  label: string;
  shortLabel: string;
  tone: 'forest' | 'terracotta' | 'ochre' | 'slate' | 'neutral';
}

export const DOCUMENT_CATEGORIES: Record<DocumentCategory, DocumentCategoryMeta> = {
  birth_cert: { label: 'Partida de nacimiento', shortLabel: 'Nacimiento', tone: 'forest' },
  death_cert: { label: 'Partida de defunción', shortLabel: 'Defunción', tone: 'terracotta' },
  marriage_cert: { label: 'Acta de matrimonio', shortLabel: 'Matrimonio', tone: 'ochre' },
  baptism: { label: 'Acta de bautismo', shortLabel: 'Bautismo', tone: 'forest' },
  passenger_list: { label: 'Lista de pasajeros / Barco', shortLabel: 'Pasajeros', tone: 'slate' },
  immigration: { label: 'Inmigración / Pasaporte', shortLabel: 'Inmigración', tone: 'slate' },
  census: { label: 'Censo histórico', shortLabel: 'Censo', tone: 'neutral' },
  photo: { label: 'Fotografía documental', shortLabel: 'Foto', tone: 'neutral' },
  other: { label: 'Otro documento', shortLabel: 'Documento', tone: 'neutral' },
};

export interface MapPinEvent {
  id: string;
  kind: MapEventKind;
  title: string;
  subtitle: string;
  place: string;
  coords?: GeoCoords;
  year?: number;
  sortKey: number;
  dateDisplay?: string;
  personId: string;
  familyId?: string;
  eventId?: string;
  vessel?: string;
  port?: string;
  documentIds: string[];
  target: DocumentTargetRef;
  defaultDocCategory: DocumentCategory;
}

export interface PlaceCluster {
  id: string;
  lat: number;
  lng: number;
  placeLabel: string;
  events: MapPinEvent[];
  docCount: number;
  dominantKind: MapEventKind | 'mixed';
}

export interface MigrationArc {
  id: string;
  perspective: 'individual' | 'lineage';
  personId: string;
  childPersonId?: string;
  personName: string;
  from: GeoCoords;
  to: GeoCoords;
  fromPlace: string;
  toPlace: string;
  year?: number;
  dateLabel?: string;
  label: string;
  vessel?: string;
  port?: string;
  documented: boolean;
  documentIds: string[];
  distanceKm: number;
  curveIndex: number;
  target: DocumentTargetRef;
}

export function haversineKm(a: GeoCoords, b: GeoCoords): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function extractMapEvents(
  data: FamilyTreeData,
  extraCache?: Record<string, GeoCoords>
): { located: MapPinEvent[]; unlocated: MapPinEvent[] } {
  const located: MapPinEvent[] = [];
  const unlocated: MapPinEvent[] = [];
  const validDocs = data.documents || {};

  const pushEvent = (ev: MapPinEvent) => {
    const cleanDocs = ev.documentIds.filter((id) => Boolean(validDocs[id]));
    const normalized: MapPinEvent = { ...ev, documentIds: cleanDocs };
    if (normalized.coords) located.push(normalized);
    else unlocated.push(normalized);
  };

  for (const person of Object.values(data.people)) {
    const fullName = getFullName(person);

    if (person.birth?.place || person.birth?.coords) {
      const place = person.birth.place || 'Ubicación registrada';
      const coords =
        person.birth.coords || resolvePlaceInstant(person.birth.place, data.placeCache, extraCache);
      const parsed = parseGenealogyDate(person.birth.date);
      pushEvent({
        id: `birth-${person.id}`,
        kind: 'birth',
        title: `Nacimiento de ${fullName}`,
        subtitle: fullName,
        place,
        coords,
        year: parsed?.year,
        sortKey: parsed?.sortKey ?? 99990000,
        dateDisplay: formatDisplayDate(person.birth.date) || undefined,
        personId: person.id,
        documentIds: person.birth.documentIds || [],
        target: { kind: 'person_birth', personId: person.id },
        defaultDocCategory: 'birth_cert',
      });
    }

    if (person.death?.place || person.death?.coords) {
      const place = person.death.place || 'Ubicación registrada';
      const coords =
        person.death.coords || resolvePlaceInstant(person.death.place, data.placeCache, extraCache);
      const parsed = parseGenealogyDate(person.death.date);
      pushEvent({
        id: `death-${person.id}`,
        kind: 'death',
        title: `Defunción de ${fullName}`,
        subtitle: fullName,
        place,
        coords,
        year: parsed?.year,
        sortKey: parsed?.sortKey ?? 99990000,
        dateDisplay: formatDisplayDate(person.death.date) || undefined,
        personId: person.id,
        documentIds: person.death.documentIds || [],
        target: { kind: 'person_death', personId: person.id },
        defaultDocCategory: 'death_cert',
      });
    }

    let hasExplicitResidenceForPlace = false;
    for (const ev of person.events || []) {
      const parsed = parseGenealogyDate(ev.date);
      const kind: MapEventKind =
        ev.type === 'emigration' || ev.type === 'immigration' || ev.type === 'naturalization'
          ? 'migration'
          : ev.type === 'baptism'
            ? 'birth'
            : 'residence';
      if (ev.type === 'residence' && ev.place && person.residence && ev.place.toLowerCase() === person.residence.toLowerCase()) {
        hasExplicitResidenceForPlace = true;
      }

      if (ev.place || ev.coords) {
        const place = ev.place || 'Ubicación registrada';
        const coords = ev.coords || resolvePlaceInstant(ev.place, data.placeCache, extraCache);
        const typeLabel =
          ev.label ||
          (ev.type === 'emigration'
            ? 'Salida / emigración'
            : ev.type === 'immigration'
              ? 'Arribo / inmigración'
              : ev.type === 'baptism'
                ? 'Bautismo'
                : ev.type === 'naturalization'
                  ? 'Naturalización'
                  : 'Residencia');
        pushEvent({
          id: `ev-${person.id}-${ev.id}`,
          kind,
          title: `${typeLabel} — ${fullName}`,
          subtitle: ev.vessel ? `${fullName} · ${ev.vessel}` : fullName,
          place,
          coords,
          year: parsed?.year,
          sortKey: parsed?.sortKey ?? 99990000,
          dateDisplay: formatDisplayDate(ev.date) || undefined,
          personId: person.id,
          eventId: ev.id,
          vessel: ev.vessel,
          port: ev.port,
          documentIds: ev.documentIds || [],
          target: { kind: 'person_event', personId: person.id, eventId: ev.id },
          defaultDocCategory:
            ev.type === 'emigration' || ev.type === 'immigration'
              ? 'passenger_list'
              : ev.type === 'baptism'
                ? 'baptism'
                : 'census',
        });
      }

      if (ev.destinationPlace || ev.destinationCoords) {
        const destPlace = ev.destinationPlace || 'Destino registrado';
        const destCoords =
          ev.destinationCoords || resolvePlaceInstant(ev.destinationPlace, data.placeCache, extraCache);
        pushEvent({
          id: `ev-dest-${person.id}-${ev.id}`,
          kind: 'migration',
          title: `Arribo — ${fullName}`,
          subtitle: ev.vessel ? `${fullName} · ${ev.vessel}` : fullName,
          place: destPlace,
          coords: destCoords,
          year: parsed?.year,
          sortKey: (parsed?.sortKey ?? 99990000) + 1,
          dateDisplay: formatDisplayDate(ev.date) || undefined,
          personId: person.id,
          eventId: ev.id,
          vessel: ev.vessel,
          port: ev.port || destPlace,
          documentIds: ev.documentIds || [],
          target: { kind: 'person_event', personId: person.id, eventId: ev.id },
          defaultDocCategory: 'passenger_list',
        });
      }
    }

    if (person.residence && !hasExplicitResidenceForPlace) {
      const coords = resolvePlaceInstant(person.residence, data.placeCache, extraCache);
      pushEvent({
        id: `res-${person.id}`,
        kind: 'residence',
        title: `Residencia de ${fullName}`,
        subtitle: fullName,
        place: person.residence,
        coords,
        year: undefined,
        sortKey: 99980000,
        personId: person.id,
        documentIds: person.documentIds || [],
        target: { kind: 'person_general', personId: person.id },
        defaultDocCategory: 'census',
      });
    }
  }

  for (const fam of Object.values(data.families)) {
    if (!fam.marriage?.place && !fam.marriage?.coords) continue;
    const p1 = fam.partner1Id ? data.people[fam.partner1Id] : undefined;
    const p2 = fam.partner2Id ? data.people[fam.partner2Id] : undefined;
    const primary = p1 || p2;
    if (!primary) continue;
    const names = [p1 && getFullName(p1), p2 && getFullName(p2)].filter(Boolean).join(' y ');
    const place = fam.marriage.place || 'Ubicación registrada';
    const coords =
      fam.marriage.coords || resolvePlaceInstant(fam.marriage.place, data.placeCache, extraCache);
    const parsed = parseGenealogyDate(fam.marriage.date);
    pushEvent({
      id: `marr-${fam.id}`,
      kind: 'marriage',
      title: `Matrimonio de ${names}`,
      subtitle: names,
      place,
      coords,
      year: parsed?.year,
      sortKey: parsed?.sortKey ?? 99990000,
      dateDisplay: formatDisplayDate(fam.marriage.date) || undefined,
      personId: primary.id,
      familyId: fam.id,
      documentIds: fam.marriage.documentIds || [],
      target: { kind: 'family_marriage', familyId: fam.id },
      defaultDocCategory: 'marriage_cert',
    });
  }

  return { located, unlocated };
}

export function clusterEventsByLocation(events: MapPinEvent[]): PlaceCluster[] {
  const map = new Map<string, PlaceCluster>();

  for (const ev of events) {
    if (!ev.coords) continue;
    const key = `${ev.coords.lat.toFixed(2)},${ev.coords.lng.toFixed(2)}`;
    const existing = map.get(key);
    if (existing) {
      existing.events.push(ev);
      existing.docCount += ev.documentIds.length > 0 ? 1 : 0;
      if (existing.dominantKind !== ev.kind) {
        existing.dominantKind = 'mixed';
      }
    } else {
      map.set(key, {
        id: key,
        lat: ev.coords.lat,
        lng: ev.coords.lng,
        placeLabel: ev.place,
        events: [ev],
        docCount: ev.documentIds.length > 0 ? 1 : 0,
        dominantKind: ev.kind,
      });
    }
  }

  return Array.from(map.values()).map((c) => ({
    ...c,
    events: [...c.events].sort((a, b) => a.sortKey - b.sortKey),
  }));
}

function assignCurveIndices(arcs: MigrationArc[]): MigrationArc[] {
  const groupCounts = new Map<string, number>();
  const keyOf = (a: MigrationArc) => {
    const p1 = `${a.from.lat.toFixed(1)},${a.from.lng.toFixed(1)}`;
    const p2 = `${a.to.lat.toFixed(1)},${a.to.lng.toFixed(1)}`;
    return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
  };

  return arcs.map((arc) => {
    const k = keyOf(arc);
    const idx = groupCounts.get(k) || 0;
    groupCounts.set(k, idx + 1);
    // 0, 1, -1, 2, -2...
    const signed = idx === 0 ? 0 : idx % 2 === 1 ? Math.ceil(idx / 2) : -idx / 2;
    return { ...arc, curveIndex: signed };
  });
}

function uniqueDocIds(lists: (string[] | undefined)[]): string[] {
  const set = new Set<string>();
  for (const list of lists) {
    for (const id of list || []) set.add(id);
  }
  return Array.from(set);
}

export function buildMigrationArcs(
  data: FamilyTreeData,
  locatedEvents: MapPinEvent[],
  perspective: 'individual' | 'lineage',
  extraCache?: Record<string, GeoCoords>
): MigrationArc[] {
  const validDocs = data.documents || {};
  const arcs: MigrationArc[] = [];

  if (perspective === 'lineage') {
    for (const child of Object.values(data.people)) {
      const childCoords =
        child.birth?.coords || resolvePlaceInstant(child.birth?.place, data.placeCache, extraCache);
      if (!childCoords || !child.birth?.place) continue;
      for (const fam of getParentFamilies(data, child.id)) {
        for (const pid of [fam.partner1Id, fam.partner2Id]) {
          if (!pid) continue;
          const parent = data.people[pid];
          if (!parent) continue;
          const parentCoords =
            parent.birth?.coords ||
            resolvePlaceInstant(parent.birth?.place, data.placeCache, extraCache);
          if (!parentCoords || !parent.birth?.place) continue;
          const dist = haversineKm(parentCoords, childCoords);
          if (dist < 10) continue;

          const docs = uniqueDocIds([parent.birth?.documentIds, child.birth?.documentIds]).filter(
            (id) => Boolean(validDocs[id])
          );
          const py = extractYear(parent.birth?.date);
          const cy = extractYear(child.birth?.date);
          arcs.push({
            id: `lin-${parent.id}-${child.id}`,
            perspective: 'lineage',
            personId: parent.id,
            childPersonId: child.id,
            personName: `${getFullName(parent)} → ${getFullName(child)}`,
            from: parentCoords,
            to: childCoords,
            fromPlace: parent.birth.place,
            toPlace: child.birth.place,
            year: cy || py,
            dateLabel: py && cy ? `${py} → ${cy}` : cy ? `${cy}` : py ? `${py}` : undefined,
            label: `${parent.firstName} → ${child.firstName}`,
            documented: false,
            documentIds: docs,
            distanceKm: Math.round(dist),
            curveIndex: 0,
            target: { kind: 'person_birth', personId: child.id },
          });
        }
      }
    }
    return assignCurveIndices(arcs);
  }

  // Individual perspective
  const stopsByPerson = new Map<string, MapPinEvent[]>();
  for (const ev of locatedEvents) {
    if (!ev.coords) continue;
    const list = stopsByPerson.get(ev.personId) || [];
    list.push(ev);
    stopsByPerson.set(ev.personId, list);
  }

  const orderRank = (ev: MapPinEvent): number => {
    if (ev.kind === 'birth') return 0;
    if (ev.kind === 'migration') return 1;
    if (ev.kind === 'marriage') return 2;
    if (ev.kind === 'residence') return 3;
    return 4;
  };

  for (const person of Object.values(data.people)) {
    const fullName = getFullName(person);
    const coveredSegments = new Set<string>();

    // 1. Explicit documented migration events with destinationPlace/Coords
    for (const ev of person.events || []) {
      if ((ev.type !== 'emigration' && ev.type !== 'immigration') || !ev.destinationPlace) continue;
      const fromCoords = ev.coords || resolvePlaceInstant(ev.place, data.placeCache, extraCache);
      const toCoords =
        ev.destinationCoords ||
        resolvePlaceInstant(ev.destinationPlace, data.placeCache, extraCache);
      if (!fromCoords || !toCoords) continue;
      const dist = haversineKm(fromCoords, toCoords);
      if (dist < 8) continue;

      const year = extractYear(ev.date);
      const segKey = `${fromCoords.lat.toFixed(1)},${fromCoords.lng.toFixed(1)}->${toCoords.lat.toFixed(1)},${toCoords.lng.toFixed(1)}`;
      coveredSegments.add(segKey);
      const docs = (ev.documentIds || []).filter((id) => Boolean(validDocs[id]));

      arcs.push({
        id: `doc-mig-${person.id}-${ev.id}`,
        perspective: 'individual',
        personId: person.id,
        personName: fullName,
        from: fromCoords,
        to: toCoords,
        fromPlace: ev.place || 'Origen',
        toPlace: ev.destinationPlace,
        year,
        dateLabel: formatDisplayDate(ev.date) || (year ? String(year) : undefined),
        label: ev.vessel ? `${year ? `${year} · ` : ''}${ev.vessel}` : year ? `${year}` : fullName,
        vessel: ev.vessel,
        port: ev.port,
        documented: true,
        documentIds: docs,
        distanceKm: Math.round(dist),
        curveIndex: 0,
        target: { kind: 'person_event', personId: person.id, eventId: ev.id },
      });
    }

    // 2. Chronological inferred moves between stops separated by > 10 km
    const stops = (stopsByPerson.get(person.id) || [])
      .filter((s) => Boolean(s.coords))
      .sort((a, b) => {
        if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
        return orderRank(a) - orderRank(b);
      });

    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (!a.coords || !b.coords) continue;
      // Avoid duplicating an explicit departure -> destination pair from same event
      if (a.eventId && a.eventId === b.eventId) continue;

      const dist = haversineKm(a.coords, b.coords);
      if (dist < 10) continue;

      const segKey = `${a.coords.lat.toFixed(1)},${a.coords.lng.toFixed(1)}->${b.coords.lat.toFixed(1)},${b.coords.lng.toFixed(1)}`;
      if (coveredSegments.has(segKey)) continue;
      coveredSegments.add(segKey);

      const docs = uniqueDocIds([a.documentIds, b.documentIds]).filter((id) =>
        Boolean(validDocs[id])
      );
      const dateLabel =
        a.year && b.year && a.year !== b.year
          ? `${a.year} → ${b.year}`
          : b.year
            ? String(b.year)
            : a.year
              ? String(a.year)
              : undefined;

      arcs.push({
        id: `inf-mig-${person.id}-${a.id}-${b.id}`,
        perspective: 'individual',
        personId: person.id,
        personName: fullName,
        from: a.coords,
        to: b.coords,
        fromPlace: a.place,
        toPlace: b.place,
        year: b.year || a.year,
        dateLabel,
        label: dateLabel ? `${person.firstName} · ${dateLabel}` : person.firstName,
        documented: false,
        documentIds: docs,
        distanceKm: Math.round(dist),
        curveIndex: 0,
        target: b.target,
      });
    }
  }

  return assignCurveIndices(arcs);
}

export function getDocumentLinks(
  data: FamilyTreeData,
  docId: string
): { personId?: string; label: string }[] {
  const links: { personId?: string; label: string }[] = [];

  for (const p of Object.values(data.people)) {
    const name = getFullName(p);
    if (p.birth?.documentIds?.includes(docId)) {
      links.push({ personId: p.id, label: `Nacimiento · ${name}` });
    }
    if (p.death?.documentIds?.includes(docId)) {
      links.push({ personId: p.id, label: `Defunción · ${name}` });
    }
    for (const ev of p.events || []) {
      if (ev.documentIds?.includes(docId)) {
        links.push({ personId: p.id, label: `${ev.label || 'Migración / Hito'} · ${name}` });
      }
    }
    if (p.documentIds?.includes(docId)) {
      links.push({ personId: p.id, label: `Perfil · ${name}` });
    }
  }

  for (const f of Object.values(data.families)) {
    if (f.marriage?.documentIds?.includes(docId)) {
      const p1 = f.partner1Id ? data.people[f.partner1Id] : undefined;
      const p2 = f.partner2Id ? data.people[f.partner2Id] : undefined;
      const names = [p1 && getFullName(p1), p2 && getFullName(p2)].filter(Boolean).join(' y ');
      links.push({ personId: (p1 || p2)?.id, label: `Matrimonio · ${names}` });
    }
  }

  return links;
}

export function getAncestorIds(data: FamilyTreeData, rootId: string | undefined): Set<string> {
  const result = new Set<string>();
  if (!rootId || !data.people[rootId]) return result;
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (result.has(cur)) continue;
    result.add(cur);
    for (const fam of getParentFamilies(data, cur)) {
      if (fam.partner1Id && data.people[fam.partner1Id]) queue.push(fam.partner1Id);
      if (fam.partner2Id && data.people[fam.partner2Id]) queue.push(fam.partner2Id);
    }
  }
  return result;
}

export function getPersonShortList(person: Person): string {
  return getFullName(person);
}
