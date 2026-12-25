import type { Family, FamilyTreeData, Gender, Person } from '../types/genealogy';

export function nextId(prefix: 'I' | 'F', existing: Record<string, unknown>): string {
  let max = 0;
  for (const key of Object.keys(existing)) {
    const match = key.match(new RegExp(`^${prefix}(\\d+)$`));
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

export function linkParent(
  data: FamilyTreeData,
  childId: string,
  parentId: string
): FamilyTreeData {
  if (childId === parentId || !data.people[childId] || !data.people[parentId]) return data;
  const now = new Date().toISOString();
  const nextFamilies = { ...data.families };

  // Find existing family where childId is already a child and has an open parent slot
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
      // Both slots filled: create a secondary parent family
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
    // Check if parentId already has a family where we can add childId? Better: create dedicated family or reuse single-parent family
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

  // If personId has a single-parent family with children and no second partner, fill it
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

  let targetFam =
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
  const personIdMap: Record<string, string> = {};

  for (const [oldId, p] of Object.entries(incoming.people)) {
    const newId = nextPeople[oldId] ? nextId('I', nextPeople) : oldId;
    personIdMap[oldId] = newId;
    nextPeople[newId] = { ...p, id: newId, updatedAt: now };
  }

  for (const [oldFid, f] of Object.entries(incoming.families)) {
    const newFid = nextFamilies[oldFid] ? nextId('F', nextFamilies) : oldFid;
    nextFamilies[newFid] = {
      ...f,
      id: newFid,
      partner1Id: f.partner1Id ? personIdMap[f.partner1Id] : undefined,
      partner2Id: f.partner2Id ? personIdMap[f.partner2Id] : undefined,
      childrenIds: f.childrenIds.map((c) => personIdMap[c]).filter(Boolean),
    };
  }

  return {
    meta: {
      ...base.meta,
      updatedAt: now,
    },
    people: nextPeople,
    families: nextFamilies,
  };
}
