import type { Family, FamilyTreeData, Gender, Person } from '../types/genealogy';

export function getFullName(person?: Person | null): string {
  if (!person) return 'Persona desconocida';
  const parts = [person.firstName, person.lastName].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'Sin nombre';
}

export function getInitials(person?: Person | null): string {
  if (!person) return '?';
  const f = person.firstName?.trim()?.[0] || '';
  const l = person.lastName?.trim()?.[0] || '';
  return (f + l).toUpperCase() || '?';
}

export function getParentFamilies(data: FamilyTreeData, personId: string): Family[] {
  return Object.values(data.families).filter((f) => f.childrenIds.includes(personId));
}

export function getSpouseFamilies(data: FamilyTreeData, personId: string): Family[] {
  return Object.values(data.families).filter(
    (f) => f.partner1Id === personId || f.partner2Id === personId
  );
}

export function getParents(data: FamilyTreeData, personId: string): Person[] {
  const parents: Person[] = [];
  const seen = new Set<string>();
  for (const fam of getParentFamilies(data, personId)) {
    for (const pid of [fam.partner1Id, fam.partner2Id]) {
      if (pid && !seen.has(pid) && data.people[pid]) {
        seen.add(pid);
        parents.push(data.people[pid]);
      }
    }
  }
  return parents;
}

export function getSpouses(data: FamilyTreeData, personId: string): { person: Person; family: Family }[] {
  const result: { person: Person; family: Family }[] = [];
  for (const fam of getSpouseFamilies(data, personId)) {
    const otherId = fam.partner1Id === personId ? fam.partner2Id : fam.partner1Id;
    if (otherId && data.people[otherId]) {
      result.push({ person: data.people[otherId], family: fam });
    }
  }
  return result;
}

export function getChildren(data: FamilyTreeData, personId: string): Person[] {
  const children: Person[] = [];
  const seen = new Set<string>();
  for (const fam of getSpouseFamilies(data, personId)) {
    for (const cid of fam.childrenIds) {
      if (!seen.has(cid) && data.people[cid]) {
        seen.add(cid);
        children.push(data.people[cid]);
      }
    }
  }
  return children;
}

export function getSiblings(data: FamilyTreeData, personId: string): Person[] {
  const siblings: Person[] = [];
  const seen = new Set<string>([personId]);
  for (const fam of getParentFamilies(data, personId)) {
    for (const cid of fam.childrenIds) {
      if (!seen.has(cid) && data.people[cid]) {
        seen.add(cid);
        siblings.push(data.people[cid]);
      }
    }
  }
  return siblings;
}

function gendered(gender: Gender, m: string, f: string, neutral: string): string {
  if (gender === 'M') return m;
  if (gender === 'F') return f;
  return neutral;
}

type EdgeStep = 'up' | 'down' | 'spouse';

/**
 * Computes a natural Spanish kinship description from rootId to targetId.
 */
export function describeRelationship(
  data: FamilyTreeData,
  rootId: string | undefined,
  targetId: string
): string | null {
  if (!rootId || !data.people[rootId] || !data.people[targetId]) return null;
  if (rootId === targetId) return 'Persona raíz';

  const target = data.people[targetId];
  const g = target.gender;

  // BFS storing path of edge types (up = parent, down = child, spouse = partner)
  const visited = new Set<string>([rootId]);
  const queue: { id: string; path: EdgeStep[] }[] = [{ id: rootId, path: [] }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.path.length > 7) continue;

    const neighbors: { id: string; step: EdgeStep }[] = [];
    for (const p of getParents(data, current.id)) {
      neighbors.push({ id: p.id, step: 'up' });
    }
    for (const c of getChildren(data, current.id)) {
      neighbors.push({ id: c.id, step: 'down' });
    }
    for (const s of getSpouses(data, current.id)) {
      neighbors.push({ id: s.person.id, step: 'spouse' });
    }

    for (const n of neighbors) {
      if (visited.has(n.id)) continue;
      const nextPath = [...current.path, n.step];
      if (n.id === targetId) {
        return interpretPath(nextPath, g);
      }
      visited.add(n.id);
      queue.push({ id: n.id, path: nextPath });
    }
  }

  return 'Rama independiente';
}

function interpretPath(path: EdgeStep[], g: Gender): string {
  const key = path.join(',');

  const directMap: Record<string, [string, string, string]> = {
    spouse: ['Esposo / Pareja', 'Esposa / Pareja', 'Pareja'],
    up: ['Padre', 'Madre', 'Progenitor/a'],
    down: ['Hijo', 'Hija', 'Hijo/a'],
    'up,down': ['Hermano', 'Hermana', 'Hermano/a'],
    'up,up': ['Abuelo', 'Abuela', 'Abuelo/a'],
    'up,up,up': ['Bisabuelo', 'Bisabuela', 'Bisabuelo/a'],
    'up,up,up,up': ['Tatarabuelo', 'Tatarabuela', 'Tatarabuelo/a'],
    'up,up,up,up,up': ['Trastatarabuelo', 'Trastatarabuela', 'Ancestro (5.ª gen.)'],
    'down,down': ['Nieto', 'Nieta', 'Nieto/a'],
    'down,down,down': ['Bisnieto', 'Bisnieta', 'Bisnieto/a'],
    'down,down,down,down': ['Tataranieto', 'Tataranieta', 'Tataranieto/a'],
    'up,up,down': ['Tío', 'Tía', 'Tío/a'],
    'up,up,down,spouse': ['Tío político', 'Tía política', 'Tío/a político/a'],
    'up,up,up,down': ['Tío abuelo', 'Tía abuela', 'Tío/a abuelo/a'],
    'up,down,down': ['Sobrino', 'Sobrina', 'Sobrino/a'],
    'up,down,down,down': ['Sobrino nieto', 'Sobrina nieta', 'Sobrino/a nieto/a'],
    'up,up,down,down': ['Primo hermano', 'Prima hermana', 'Primo/a hermano/a'],
    'up,up,up,down,down': ['Tío segundo', 'Tía segunda', 'Primo/a de padre/madre'],
    'up,up,down,down,down': ['Sobrino segundo', 'Sobrina segunda', 'Hijo/a de primo/a'],
    'up,up,up,down,down,down': ['Primo segundo', 'Prima segunda', 'Primo/a segundo/a'],
    'spouse,up': ['Suegro', 'Suegra', 'Suegro/a'],
    'spouse,up,down': ['Cuñado', 'Cuñada', 'Cuñado/a'],
    'up,down,spouse': ['Cuñado', 'Cuñada', 'Cuñado/a'],
    'down,spouse': ['Yerno', 'Nuera', 'Pareja de hijo/a'],
    'spouse,down': ['Hijastro', 'Hijastra', 'Hijastro/a'],
    'up,spouse': ['Padrastro', 'Madrastra', 'Pareja de progenitor/a'],
  };

  if (directMap[key]) {
    const [m, f, n] = directMap[key];
    return gendered(g, m, f, n);
  }

  // Pure ancestors or descendants deeper than mapped
  if (path.every((s) => s === 'up')) {
    return `Ancestro (${path.length}.ª generación)`;
  }
  if (path.every((s) => s === 'down')) {
    return `Descendiente (${path.length}.ª generación)`;
  }

  return `Familiar (${path.length} grados)`;
}
