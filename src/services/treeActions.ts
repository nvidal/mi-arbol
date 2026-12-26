import type {
  DocumentTargetRef,
  EvidenceDocument,
  Family,
  FamilyTreeData,
  Gender,
  GeoCoords,
  Person,
  PersonEvent,
} from '../types/genealogy';

export function nextId(prefix: 'I' | 'F' | 'S' | 'E', existing: Record<string, unknown>): string {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const key of Object.keys(existing)) {
    const match = key.match(re);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > max) max = num;
    }
  }
  let candidate = `${prefix}${max + 1}`;
  while (existing[candidate]) {
    max += 1;
    candidate = `${prefix}${max + 1}`;
  }
  return candidate;
}

export function createPersonRecord(
  data: FamilyTreeData,
  partial: Partial<Person> & { firstName: string },
  forcedId?: string
): { data: FamilyTreeData; person: Person } {
  const now = new Date().toISOString();
  const id = forcedId && !data.people[forcedId] ? forcedId : nextId('I', data.people);
  const person: Person = {
    id,
    firstName: partial.firstName.trim() || 'Sin nombre',
    lastName: (partial.lastName || '').trim(),
    maidenName: partial.maidenName?.trim() || undefined,
    nickname: partial.nickname?.trim() || undefined,
    gender: partial.gender || 'U',
    isLiving: partial.isLiving ?? true,
    birth: partial.birth,
    death: partial.death,
    burial: partial.burial,
    occupation: partial.occupation?.trim() || undefined,
    residence: partial.residence?.trim() || undefined,
    bio: partial.bio?.trim() || undefined,
    photoUrl: partial.photoUrl,
    events: partial.events,
    documentIds: partial.documentIds,
    createdAt: now,
    updatedAt: now,
  };

  return {
    person,
    data: {
      ...data,
      meta: { ...data.meta, updatedAt: now },
      people: { ...data.people, [id]: person },
    },
  };
}

export function updatePersonRecord(
  data: FamilyTreeData,
  personId: string,
  updates: Partial<Person>
): FamilyTreeData {
  const existing = data.people[personId];
  if (!existing) return data;
  const now = new Date().toISOString();
  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    people: {
      ...data.people,
      [personId]: {
        ...existing,
        ...updates,
        id: personId,
        updatedAt: now,
      },
    },
  };
}

export function deletePersonRecord(data: FamilyTreeData, personId: string): FamilyTreeData {
  if (!data.people[personId]) return data;
  const now = new Date().toISOString();
  const nextPeople = { ...data.people };
  delete nextPeople[personId];

  const nextFamilies: Record<string, Family> = {};
  for (const [fid, fam] of Object.entries(data.families)) {
    const p1 = fam.partner1Id === personId ? undefined : fam.partner1Id;
    const p2 = fam.partner2Id === personId ? undefined : fam.partner2Id;
    const children = fam.childrenIds.filter((cid) => cid !== personId);
    if (p1 || p2 || children.length > 0) {
      nextFamilies[fid] = { ...fam, partner1Id: p1, partner2Id: p2, childrenIds: children };
    }
  }

  let nextRoot = data.meta.rootPersonId;
  if (nextRoot === personId) {
    nextRoot = Object.keys(nextPeople)[0];
  }

  return {
    ...data,
    meta: { ...data.meta, rootPersonId: nextRoot, updatedAt: now },
    people: nextPeople,
    families: nextFamilies,
  };
}

export function updateFamilyRecord(
  data: FamilyTreeData,
  familyId: string,
  updates: Partial<Family>
): FamilyTreeData {
  const existing = data.families[familyId];
  if (!existing) return data;
  const now = new Date().toISOString();
  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    families: {
      ...data.families,
      [familyId]: {
        ...existing,
        ...updates,
        id: familyId,
      },
    },
  };
}

/* ==================== PERSON EVENTS (Migrations / Residences / Baptism) ==================== */

export function addPersonEvent(
  data: FamilyTreeData,
  personId: string,
  partial: Omit<PersonEvent, 'id'>
): { data: FamilyTreeData; event: PersonEvent } {
  const person = data.people[personId];
  const existingEvents = person?.events || [];
  const existingMap: Record<string, boolean> = {};
  for (const p of Object.values(data.people)) {
    for (const ev of p.events || []) existingMap[ev.id] = true;
  }
  const id = nextId('E', existingMap);
  const event: PersonEvent = {
    ...partial,
    id,
    place: partial.place?.trim() || undefined,
    date: partial.date?.trim() || undefined,
    label: partial.label?.trim() || undefined,
    destinationPlace: partial.destinationPlace?.trim() || undefined,
    vessel: partial.vessel?.trim() || undefined,
    port: partial.port?.trim() || undefined,
    note: partial.note?.trim() || undefined,
  };

  if (!person) {
    return { data, event };
  }

  const now = new Date().toISOString();
  return {
    event,
    data: {
      ...data,
      meta: { ...data.meta, updatedAt: now },
      people: {
        ...data.people,
        [personId]: {
          ...person,
          events: [...existingEvents, event],
          updatedAt: now,
        },
      },
    },
  };
}

export function deletePersonEvent(
  data: FamilyTreeData,
  personId: string,
  eventId: string
): FamilyTreeData {
  const person = data.people[personId];
  if (!person || !person.events) return data;
  const now = new Date().toISOString();
  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    people: {
      ...data.people,
      [personId]: {
        ...person,
        events: person.events.filter((ev) => ev.id !== eventId),
        updatedAt: now,
      },
    },
  };
}

/* ==================== EVIDENCE DOCUMENTS & PLACE CACHE ==================== */

function appendUniqueId(list: string[] | undefined, id: string): string[] {
  if (!list) return [id];
  return list.includes(id) ? list : [...list, id];
}

function removeId(list: string[] | undefined, id: string): string[] | undefined {
  if (!list) return undefined;
  const filtered = list.filter((item) => item !== id);
  return filtered.length > 0 ? filtered : undefined;
}

export function linkDocumentToTarget(
  data: FamilyTreeData,
  docId: string,
  target: DocumentTargetRef
): FamilyTreeData {
  const now = new Date().toISOString();
  if (target.kind === 'family_marriage') {
    const fam = data.families[target.familyId];
    if (!fam) return data;
    return {
      ...data,
      meta: { ...data.meta, updatedAt: now },
      families: {
        ...data.families,
        [target.familyId]: {
          ...fam,
          marriage: {
            ...(fam.marriage || {}),
            documentIds: appendUniqueId(fam.marriage?.documentIds, docId),
          },
        },
      },
    };
  }

  const person = data.people[target.personId];
  if (!person) return data;

  if (target.kind === 'person_birth') {
    return updatePersonRecord(data, person.id, {
      birth: {
        ...(person.birth || {}),
        documentIds: appendUniqueId(person.birth?.documentIds, docId),
      },
    });
  }

  if (target.kind === 'person_death') {
    return updatePersonRecord(data, person.id, {
      death: {
        ...(person.death || {}),
        documentIds: appendUniqueId(person.death?.documentIds, docId),
      },
    });
  }

  if (target.kind === 'person_event') {
    const events = (person.events || []).map((ev) =>
      ev.id === target.eventId
        ? { ...ev, documentIds: appendUniqueId(ev.documentIds, docId) }
        : ev
    );
    return updatePersonRecord(data, person.id, { events });
  }

  return updatePersonRecord(data, person.id, {
    documentIds: appendUniqueId(person.documentIds, docId),
  });
}

export function unlinkDocumentFromTarget(
  data: FamilyTreeData,
  docId: string,
  target: DocumentTargetRef
): FamilyTreeData {
  const now = new Date().toISOString();
  if (target.kind === 'family_marriage') {
    const fam = data.families[target.familyId];
    if (!fam || !fam.marriage) return data;
    return {
      ...data,
      meta: { ...data.meta, updatedAt: now },
      families: {
        ...data.families,
        [target.familyId]: {
          ...fam,
          marriage: {
            ...fam.marriage,
            documentIds: removeId(fam.marriage.documentIds, docId),
          },
        },
      },
    };
  }

  const person = data.people[target.personId];
  if (!person) return data;

  if (target.kind === 'person_birth' && person.birth) {
    return updatePersonRecord(data, person.id, {
      birth: { ...person.birth, documentIds: removeId(person.birth.documentIds, docId) },
    });
  }

  if (target.kind === 'person_death' && person.death) {
    return updatePersonRecord(data, person.id, {
      death: { ...person.death, documentIds: removeId(person.death.documentIds, docId) },
    });
  }

  if (target.kind === 'person_event' && person.events) {
    return updatePersonRecord(data, person.id, {
      events: person.events.map((ev) =>
        ev.id === target.eventId ? { ...ev, documentIds: removeId(ev.documentIds, docId) } : ev
      ),
    });
  }

  return updatePersonRecord(data, person.id, {
    documentIds: removeId(person.documentIds, docId),
  });
}

export function upsertDocument(
  data: FamilyTreeData,
  docInput: Partial<EvidenceDocument> & { title: string; category: EvidenceDocument['category'] },
  target?: DocumentTargetRef
): { data: FamilyTreeData; doc: EvidenceDocument } {
  const now = new Date().toISOString();
  const existingDocs = data.documents || {};
  const id = docInput.id && existingDocs[docInput.id] ? docInput.id : docInput.id || nextId('S', existingDocs);
  const existing = existingDocs[id];

  const doc: EvidenceDocument = {
    id,
    title: docInput.title.trim(),
    category: docInput.category,
    date: docInput.date?.trim() || undefined,
    place: docInput.place?.trim() || undefined,
    archiveRef: docInput.archiveRef?.trim() || undefined,
    transcription: docInput.transcription?.trim() || undefined,
    externalUrl: docInput.externalUrl?.trim() || undefined,
    storageKind: docInput.storageKind || existing?.storageKind || (docInput.externalUrl ? 'external' : 'none'),
    mimeType: docInput.mimeType ?? existing?.mimeType,
    fileName: docInput.fileName ?? existing?.fileName,
    fileSize: docInput.fileSize ?? existing?.fileSize,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  let nextData: FamilyTreeData = {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    documents: {
      ...existingDocs,
      [id]: doc,
    },
  };

  if (target) {
    nextData = linkDocumentToTarget(nextData, id, target);
  }

  return { data: nextData, doc };
}

export function deleteDocumentRecord(data: FamilyTreeData, docId: string): FamilyTreeData {
  if (!data.documents || !data.documents[docId]) return data;
  const now = new Date().toISOString();
  const nextDocs = { ...data.documents };
  delete nextDocs[docId];

  const nextPeople: Record<string, Person> = {};
  for (const [pid, person] of Object.entries(data.people)) {
    nextPeople[pid] = {
      ...person,
      birth: person.birth
        ? { ...person.birth, documentIds: removeId(person.birth.documentIds, docId) }
        : undefined,
      death: person.death
        ? { ...person.death, documentIds: removeId(person.death.documentIds, docId) }
        : undefined,
      burial: person.burial
        ? { ...person.burial, documentIds: removeId(person.burial.documentIds, docId) }
        : undefined,
      events: person.events?.map((ev) => ({
        ...ev,
        documentIds: removeId(ev.documentIds, docId),
      })),
      documentIds: removeId(person.documentIds, docId),
    };
  }

  const nextFamilies: Record<string, Family> = {};
  for (const [fid, fam] of Object.entries(data.families)) {
    nextFamilies[fid] = {
      ...fam,
      marriage: fam.marriage
        ? { ...fam.marriage, documentIds: removeId(fam.marriage.documentIds, docId) }
        : undefined,
      divorce: fam.divorce
        ? { ...fam.divorce, documentIds: removeId(fam.divorce.documentIds, docId) }
        : undefined,
    };
  }

  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    people: nextPeople,
    families: nextFamilies,
    documents: Object.keys(nextDocs).length > 0 ? nextDocs : undefined,
  };
}

export function setPlaceCoords(
  data: FamilyTreeData,
  placeKey: string,
  coords: GeoCoords
): FamilyTreeData {
  const now = new Date().toISOString();
  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    placeCache: {
      ...(data.placeCache || {}),
      [placeKey]: coords,
    },
  };
}

/* ==================== RELATIONSHIP LINKING ==================== */

export function linkParent(
  data: FamilyTreeData,
  childId: string,
  parentId: string
): FamilyTreeData {
  if (childId === parentId || !data.people[childId] || !data.people[parentId]) return data;
  const now = new Date().toISOString();
  const nextFamilies = { ...data.families };

  const existingFam = Object.values(nextFamilies).find((f) => f.childrenIds.includes(childId));
  const parentGender: Gender = data.people[parentId].gender;

  if (existingFam) {
    if (existingFam.partner1Id === parentId || existingFam.partner2Id === parentId) {
      return data;
    }
    if (!existingFam.partner1Id && parentGender !== 'F') {
      nextFamilies[existingFam.id] = { ...existingFam, partner1Id: parentId };
    } else if (!existingFam.partner2Id) {
      nextFamilies[existingFam.id] = { ...existingFam, partner2Id: parentId };
    } else if (!existingFam.partner1Id) {
      nextFamilies[existingFam.id] = { ...existingFam, partner1Id: parentId };
    } else {
      const fid = nextId('F', nextFamilies);
      nextFamilies[fid] = {
        id: fid,
        partner1Id: parentGender === 'F' ? undefined : parentId,
        partner2Id: parentGender === 'F' ? parentId : undefined,
        childrenIds: [childId],
        status: 'partner',
      };
    }
  } else {
    const fid = nextId('F', nextFamilies);
    nextFamilies[fid] = {
      id: fid,
      partner1Id: parentGender === 'F' ? undefined : parentId,
      partner2Id: parentGender === 'F' ? parentId : undefined,
      childrenIds: [childId],
      status: 'married',
    };
  }

  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    families: nextFamilies,
  };
}

export function linkSpouse(
  data: FamilyTreeData,
  personId: string,
  spouseId: string
): FamilyTreeData {
  if (personId === spouseId || !data.people[personId] || !data.people[spouseId]) return data;
  const now = new Date().toISOString();
  const nextFamilies = { ...data.families };

  const alreadyLinked = Object.values(nextFamilies).find(
    (f) =>
      (f.partner1Id === personId && f.partner2Id === spouseId) ||
      (f.partner1Id === spouseId && f.partner2Id === personId)
  );
  if (alreadyLinked) return data;

  const singleSlot = Object.values(nextFamilies).find(
    (f) => (f.partner1Id === personId && !f.partner2Id) || (f.partner2Id === personId && !f.partner1Id)
  );
  if (singleSlot) {
    nextFamilies[singleSlot.id] = {
      ...singleSlot,
      partner1Id: singleSlot.partner1Id || spouseId,
      partner2Id: singleSlot.partner2Id || spouseId,
    };
  } else {
    const fid = nextId('F', nextFamilies);
    const p1 = data.people[personId].gender === 'F' && data.people[spouseId].gender === 'M' ? spouseId : personId;
    const p2 = p1 === personId ? spouseId : personId;
    nextFamilies[fid] = {
      id: fid,
      partner1Id: p1,
      partner2Id: p2,
      childrenIds: [],
      status: 'married',
    };
  }

  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    families: nextFamilies,
  };
}

export function linkChild(
  data: FamilyTreeData,
  parentId: string,
  childId: string,
  preferredFamilyId?: string
): FamilyTreeData {
  if (parentId === childId || !data.people[parentId] || !data.people[childId]) return data;
  const now = new Date().toISOString();
  const nextFamilies = { ...data.families };

  const targetFam =
    (preferredFamilyId && nextFamilies[preferredFamilyId]) ||
    Object.values(nextFamilies).find((f) => f.partner1Id === parentId || f.partner2Id === parentId);

  if (targetFam) {
    if (!targetFam.childrenIds.includes(childId)) {
      nextFamilies[targetFam.id] = {
        ...targetFam,
        childrenIds: [...targetFam.childrenIds, childId],
      };
    }
  } else {
    const fid = nextId('F', nextFamilies);
    const parentGender = data.people[parentId].gender;
    nextFamilies[fid] = {
      id: fid,
      partner1Id: parentGender === 'F' ? undefined : parentId,
      partner2Id: parentGender === 'F' ? parentId : undefined,
      childrenIds: [childId],
      status: 'partner',
    };
  }

  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    families: nextFamilies,
  };
}

export function unlinkFromFamily(
  data: FamilyTreeData,
  familyId: string,
  personId: string,
  role: 'partner' | 'child'
): FamilyTreeData {
  const fam = data.families[familyId];
  if (!fam) return data;
  const now = new Date().toISOString();
  const nextFamilies = { ...data.families };

  const updated: Family =
    role === 'child'
      ? { ...fam, childrenIds: fam.childrenIds.filter((c) => c !== personId) }
      : {
          ...fam,
          partner1Id: fam.partner1Id === personId ? undefined : fam.partner1Id,
          partner2Id: fam.partner2Id === personId ? undefined : fam.partner2Id,
        };

  if (!updated.partner1Id && !updated.partner2Id && updated.childrenIds.length === 0) {
    delete nextFamilies[familyId];
  } else {
    nextFamilies[familyId] = updated;
  }

  return {
    ...data,
    meta: { ...data.meta, updatedAt: now },
    families: nextFamilies,
  };
}

export function mergeTreeData(base: FamilyTreeData, incoming: FamilyTreeData): FamilyTreeData {
  const now = new Date().toISOString();
  const nextPeople = { ...base.people };
  const nextFamilies = { ...base.families };
  const nextDocs: Record<string, EvidenceDocument> = { ...(base.documents || {}) };
  const personIdMap: Record<string, string> = {};
  const docIdMap: Record<string, string> = {};

  for (const [oldDocId, doc] of Object.entries(incoming.documents || {})) {
    const newDocId = nextDocs[oldDocId] ? nextId('S', nextDocs) : oldDocId;
    docIdMap[oldDocId] = newDocId;
    nextDocs[newDocId] = { ...doc, id: newDocId, updatedAt: now };
  }

  const remapDocIds = (ids?: string[]) =>
    ids?.map((d) => docIdMap[d]).filter(Boolean);

  for (const [oldId, p] of Object.entries(incoming.people)) {
    const newId = nextPeople[oldId] ? nextId('I', nextPeople) : oldId;
    personIdMap[oldId] = newId;
    nextPeople[newId] = {
      ...p,
      id: newId,
      birth: p.birth ? { ...p.birth, documentIds: remapDocIds(p.birth.documentIds) } : undefined,
      death: p.death ? { ...p.death, documentIds: remapDocIds(p.death.documentIds) } : undefined,
      burial: p.burial ? { ...p.burial, documentIds: remapDocIds(p.burial.documentIds) } : undefined,
      events: p.events?.map((ev) => ({ ...ev, documentIds: remapDocIds(ev.documentIds) })),
      documentIds: remapDocIds(p.documentIds),
      updatedAt: now,
    };
  }

  for (const [oldFid, f] of Object.entries(incoming.families)) {
    const newFid = nextFamilies[oldFid] ? nextId('F', nextFamilies) : oldFid;
    nextFamilies[newFid] = {
      ...f,
      id: newFid,
      partner1Id: f.partner1Id ? personIdMap[f.partner1Id] : undefined,
      partner2Id: f.partner2Id ? personIdMap[f.partner2Id] : undefined,
      childrenIds: f.childrenIds.map((c) => personIdMap[c]).filter(Boolean),
      marriage: f.marriage
        ? { ...f.marriage, documentIds: remapDocIds(f.marriage.documentIds) }
        : undefined,
      divorce: f.divorce
        ? { ...f.divorce, documentIds: remapDocIds(f.divorce.documentIds) }
        : undefined,
    };
  }

  const mergedCache = {
    ...(incoming.placeCache || {}),
    ...(base.placeCache || {}),
  };

  return {
    meta: {
      ...base.meta,
      updatedAt: now,
    },
    people: nextPeople,
    families: nextFamilies,
    documents: Object.keys(nextDocs).length > 0 ? nextDocs : undefined,
    placeCache: Object.keys(mergedCache).length > 0 ? mergedCache : undefined,
  };
}
