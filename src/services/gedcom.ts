import type {
  Family,
  FamilyTreeData,
  GedcomImportSummary,
  Gender,
  Person,
} from '../types/genealogy';
import { extractYear, toGedcomDate } from '../utils/dates';

interface GedcomLine {
  level: number;
  xref?: string;
  tag: string;
  value: string;
}

interface GedcomNode {
  level: number;
  xref?: string;
  tag: string;
  value: string;
  children: GedcomNode[];
}

function parseGedcomLines(rawText: string): GedcomLine[] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rawLines = text.split(/\r?\n/);
  const lines: GedcomLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Match: <level> [@xref@] <TAG> [value]
    const match = trimmed.match(/^(\d+)\s+(?:@([^@]+)@\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/);
    if (!match) continue;

    lines.push({
      level: parseInt(match[1], 10),
      xref: match[2]?.trim(),
      tag: match[3].toUpperCase(),
      value: match[4] ?? '',
    });
  }

  return lines;
}

function buildGedcomTree(lines: GedcomLine[]): GedcomNode[] {
  const roots: GedcomNode[] = [];
  const stack: GedcomNode[] = [];

  for (const line of lines) {
    const node: GedcomNode = {
      level: line.level,
      xref: line.xref,
      tag: line.tag,
      value: line.value,
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }

    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }

  return roots;
}

function extractNodeText(node: GedcomNode): string {
  let text = node.value || '';
  for (const child of node.children) {
    if (child.tag === 'CONT') {
      text += '\n' + (child.value || '');
    } else if (child.tag === 'CONC') {
      text += child.value || '';
    }
  }
  return text.trim();
}

function findChild(node: GedcomNode, tag: string): GedcomNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function findChildren(node: GedcomNode, tag: string): GedcomNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function stripXref(val: string): string {
  return val.trim().replace(/^@/, '').replace(/@$/, '');
}

function parseGedcomName(nameNode?: GedcomNode): {
  firstName: string;
  lastName: string;
  maidenName?: string;
  nickname?: string;
} {
  if (!nameNode) {
    return { firstName: 'Sin nombre', lastName: '' };
  }

  const raw = nameNode.value.trim();
  const givn = findChild(nameNode, 'GIVN')?.value.trim();
  const surn = findChild(nameNode, 'SURN')?.value.trim();
  const marnm = findChild(nameNode, '_MARNM')?.value.trim();
  const maid = findChild(nameNode, '_MAID')?.value.trim();
  const nick = findChild(nameNode, 'NICK')?.value.trim();

  // Standard GEDCOM format: "Given Names /Surname/ Suffix"
  const slashMatch = raw.match(/^(.*?)\s*\/([^/]*)\/(.*)$/);
  let firstName = givn || '';
  let lastName = surn || '';

  if (slashMatch) {
    if (!firstName) firstName = slashMatch[1].trim();
    if (!lastName) lastName = slashMatch[2].trim();
  } else if (!firstName && !lastName) {
    const parts = raw.split(/\s+/).filter(Boolean);
    firstName = parts[0] || 'Sin nombre';
    lastName = parts.slice(1).join(' ');
  }

  // MyHeritage sometimes stores maiden name in SURN and married name in _MARNM; Linaje exports _MAID
  const maidenName =
    maid || (marnm && surn && marnm.toLowerCase() !== surn.toLowerCase() ? surn : undefined);

  return {
    firstName: firstName || 'Sin nombre',
    lastName,
    maidenName,
    nickname: nick || undefined,
  };
}

function parseGender(val?: string): Gender {
  const v = (val || '').trim().toUpperCase();
  if (v === 'M') return 'M';
  if (v === 'F') return 'F';
  if (v === 'X') return 'X';
  return 'U';
}

export function parseGedcom(rawText: string, fileName?: string): GedcomImportSummary {
  const lines = parseGedcomLines(rawText);
  const tree = buildGedcomTree(lines);
  const warnings: string[] = [];

  if (tree.length === 0) {
    throw new Error(
      'El archivo no contiene registros GEDCOM válidos. Verificá que sea un archivo .ged exportado desde MyHeritage u otro programa genealógico.'
    );
  }

  // First pass: collect top-level NOTE and OBJE records for pointer resolution
  const noteMap: Record<string, string> = {};
  const mediaMap: Record<string, string> = {};
  let sourceName = 'Importación GEDCOM';
  let headerTitle: string | undefined;

  for (const node of tree) {
    if (node.tag === 'HEAD') {
      const sour = findChild(node, 'SOUR');
      if (sour) {
        const name = findChild(sour, 'NAME')?.value.trim() || sour.value.trim();
        if (name) sourceName = name;
      }
      const fileTag = findChild(node, 'FILE')?.value.trim();
      if (fileTag) {
        headerTitle = fileTag.replace(/\.ged$/i, '').replace(/[_-]+/g, ' ').trim();
      }
    } else if (node.tag === 'NOTE' && node.xref) {
      noteMap[node.xref] = extractNodeText(node);
    } else if (node.tag === 'OBJE' && node.xref) {
      const fileUrl = findChild(node, 'FILE')?.value.trim();
      if (fileUrl && /^https?:\/\//i.test(fileUrl)) {
        mediaMap[node.xref] = fileUrl;
      }
    }
  }

  const now = new Date().toISOString();
  const people: Record<string, Person> = {};
  const families: Record<string, Family> = {};
  let earliestYear: number | undefined;
  let latestYear: number | undefined;

  const trackYear = (dateStr?: string) => {
    const y = extractYear(dateStr);
    if (!y) return;
    if (earliestYear === undefined || y < earliestYear) earliestYear = y;
    if (latestYear === undefined || y > latestYear) latestYear = y;
  };

  // Parse INDI records
  for (const node of tree) {
    if (node.tag !== 'INDI') continue;
    const id = node.xref || `I${Object.keys(people).length + 1}`;
    const nameNode = findChild(node, 'NAME');
    const { firstName, lastName, maidenName, nickname } = parseGedcomName(nameNode);
    const gender = parseGender(findChild(node, 'SEX')?.value);

    const parseEvent = (tag: string) => {
      const ev = findChild(node, tag);
      if (!ev) return undefined;
      const date = findChild(ev, 'DATE')?.value.trim();
      const place = findChild(ev, 'PLAC')?.value.trim();
      const noteChild = findChild(ev, 'NOTE');
      let note: string | undefined;
      if (noteChild) {
        const ref = stripXref(noteChild.value);
        note = noteChild.value.startsWith('@') ? noteMap[ref] : extractNodeText(noteChild);
      }
      if (!date && !place && !note && ev.value.trim().toUpperCase() !== 'Y') {
        return undefined;
      }
      trackYear(date);
      return { date, place, note };
    };

    const birth = parseEvent('BIRT');
    const deathNode = findChild(node, 'DEAT');
    const death = parseEvent('DEAT');
    const burial = parseEvent('BURI');

    const occuNode = findChild(node, 'OCCU');
    const occupation = occuNode ? extractNodeText(occuNode) || findChild(occuNode, 'PLAC')?.value.trim() : undefined;

    const resiNode = findChild(node, 'RESI');
    const residence = resiNode
      ? findChild(resiNode, 'PLAC')?.value.trim() || extractNodeText(resiNode) || undefined
      : undefined;

    // Combine NOTE entries
    const noteParts: string[] = [];
    for (const n of findChildren(node, 'NOTE')) {
      const v = n.value.trim();
      if (v.startsWith('@') && v.endsWith('@')) {
        const resolved = noteMap[stripXref(v)];
        if (resolved) noteParts.push(resolved);
      } else {
        const txt = extractNodeText(n);
        if (txt) noteParts.push(txt);
      }
    }

    // Check OBJE for photo URL (MyHeritage exports photo URLs inside OBJE -> FILE)
    let photoUrl: string | undefined;
    for (const obje of findChildren(node, 'OBJE')) {
      const refVal = obje.value.trim();
      if (refVal.startsWith('@') && refVal.endsWith('@')) {
        const resolved = mediaMap[stripXref(refVal)];
        if (resolved) {
          photoUrl = resolved;
          break;
        }
      } else {
        const fileChild = findChild(obje, 'FILE')?.value.trim();
        if (fileChild && /^https?:\/\//i.test(fileChild)) {
          const isPrimary = findChild(obje, '_PRIM')?.value.trim().toUpperCase() === 'Y';
          photoUrl = fileChild;
          if (isPrimary) break;
        }
      }
    }

    // Determine living status
    const birthYear = extractYear(birth?.date);
    const currentYear = new Date().getFullYear();
    const isDeceased =
      Boolean(deathNode) ||
      Boolean(death) ||
      Boolean(burial) ||
      (birthYear !== undefined && currentYear - birthYear > 110);

    people[id] = {
      id,
      firstName,
      lastName,
      maidenName,
      nickname,
      gender,
      isLiving: !isDeceased,
      birth,
      death,
      burial,
      occupation: occupation || undefined,
      residence: residence || undefined,
      bio: noteParts.length > 0 ? noteParts.join('\n\n') : undefined,
      photoUrl,
      createdAt: now,
      updatedAt: now,
    };
  }

  // Parse FAM records
  for (const node of tree) {
    if (node.tag !== 'FAM') continue;
    const id = node.xref || `F${Object.keys(families).length + 1}`;
    const husbVal = findChild(node, 'HUSB')?.value;
    const wifeVal = findChild(node, 'WIFE')?.value;
    const partner1Id = husbVal ? stripXref(husbVal) : undefined;
    const partner2Id = wifeVal ? stripXref(wifeVal) : undefined;

    const childrenIds = findChildren(node, 'CHIL')
      .map((c) => stripXref(c.value))
      .filter((cid) => Boolean(cid) && Boolean(people[cid]));

    const marrNode = findChild(node, 'MARR');
    let marriage: Family['marriage'];
    if (marrNode) {
      const date = findChild(marrNode, 'DATE')?.value.trim();
      const place = findChild(marrNode, 'PLAC')?.value.trim();
      trackYear(date);
      if (date || place) {
        marriage = { date, place };
      }
    }

    const divNode = findChild(node, 'DIV');
    let divorce: Family['divorce'];
    if (divNode) {
      const date = findChild(divNode, 'DATE')?.value.trim();
      const place = findChild(divNode, 'PLAC')?.value.trim();
      if (date || place) {
        divorce = { date, place };
      }
    }

    const validP1 = partner1Id && people[partner1Id] ? partner1Id : undefined;
    const validP2 = partner2Id && people[partner2Id] ? partner2Id : undefined;

    if (!validP1 && !validP2 && childrenIds.length === 0) {
      continue;
    }

    families[id] = {
      id,
      partner1Id: validP1,
      partner2Id: validP2,
      childrenIds,
      marriage,
      divorce,
      status: divNode ? 'divorced' : marrNode ? 'married' : 'partner',
    };
  }

  const peopleList = Object.values(people);
  if (peopleList.length === 0) {
    throw new Error('No se encontraron personas (registros INDI) en el archivo GEDCOM.');
  }

  // Pick a sensible root person (first living person with parents, or person with most connections)
  let rootPersonId = peopleList[0].id;
  const childSet = new Set<string>();
  const parentSet = new Set<string>();
  for (const fam of Object.values(families)) {
    fam.childrenIds.forEach((c) => childSet.add(c));
    if (fam.partner1Id) parentSet.add(fam.partner1Id);
    if (fam.partner2Id) parentSet.add(fam.partner2Id);
  }
  const bridgePerson = peopleList.find((p) => childSet.has(p.id) && parentSet.has(p.id));
  if (bridgePerson) {
    rootPersonId = bridgePerson.id;
  }

  const cleanFileName = fileName?.replace(/\.ged$/i, '').replace(/[_-]+/g, ' ').trim();
  const title = cleanFileName || headerTitle || 'Mi Árbol Genealógico';

  if (Object.values(people).some((p) => p.photoUrl && p.photoUrl.includes('myheritage'))) {
    warnings.push(
      'Algunas fotos apuntan a enlaces privados de MyHeritage que podrían requerir sesión activa; podés subir fotos locales en cualquier perfil para guardarlas en tu árbol.'
    );
  }

  return {
    data: {
      meta: {
        title,
        subtitle: `Importado desde ${sourceName}`,
        rootPersonId,
        source: sourceName,
        updatedAt: now,
        version: 1,
      },
      people,
      families,
    },
    peopleCount: peopleList.length,
    familiesCount: Object.keys(families).length,
    earliestYear,
    latestYear,
    warnings,
    sourceName,
  };
}

function writeMultilineTag(lines: string[], level: number, tag: string, text: string) {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  paragraphs.forEach((para, idx) => {
    const chunkSize = 200;
    if (para.length === 0) {
      lines.push(idx === 0 ? `${level} ${tag}` : `${level + 1} CONT`);
      return;
    }
    for (let offset = 0; offset < para.length; offset += chunkSize) {
      const chunk = para.slice(offset, offset + chunkSize);
      if (idx === 0 && offset === 0) {
        lines.push(`${level} ${tag} ${chunk}`);
      } else if (offset === 0) {
        lines.push(`${level + 1} CONT ${chunk}`);
      } else {
        lines.push(`${level + 1} CONC ${chunk}`);
      }
    }
  });
}

export function exportGedcom(data: FamilyTreeData): string {
  const lines: string[] = [];
  const today = new Date();
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const gedToday = `${today.getDate()} ${months[today.getMonth()]} ${today.getFullYear()}`;

  lines.push('0 HEAD');
  lines.push('1 SOUR Linaje');
  lines.push('2 VERS 1.0');
  lines.push('2 NAME Linaje — Árbol Genealógico Propio');
  lines.push(`1 DATE ${gedToday}`);
  lines.push('1 CHAR UTF-8');
  lines.push('1 GEDC');
  lines.push('2 VERS 5.5.1');
  lines.push('2 FORM LINEAGE-LINKED');

  // Precompute FAMC and FAMS lookups
  const famcMap: Record<string, string[]> = {};
  const famsMap: Record<string, string[]> = {};
  for (const fam of Object.values(data.families)) {
    if (fam.partner1Id) {
      famsMap[fam.partner1Id] = famsMap[fam.partner1Id] || [];
      famsMap[fam.partner1Id].push(fam.id);
    }
    if (fam.partner2Id) {
      famsMap[fam.partner2Id] = famsMap[fam.partner2Id] || [];
      famsMap[fam.partner2Id].push(fam.id);
    }
    for (const cid of fam.childrenIds) {
      famcMap[cid] = famcMap[cid] || [];
      famcMap[cid].push(fam.id);
    }
  }

  for (const person of Object.values(data.people)) {
    lines.push(`0 @${person.id}@ INDI`);
    const surname = person.lastName || '';
    lines.push(`1 NAME ${person.firstName || ''} /${surname}/`);
    if (person.firstName) lines.push(`2 GIVN ${person.firstName}`);
    if (surname) lines.push(`2 SURN ${surname}`);
    if (person.maidenName) lines.push(`2 _MAID ${person.maidenName}`);
    if (person.nickname) lines.push(`2 NICK ${person.nickname}`);
    lines.push(`1 SEX ${person.gender}`);

    if (person.birth && (person.birth.date || person.birth.place)) {
      lines.push('1 BIRT');
      if (person.birth.date) lines.push(`2 DATE ${toGedcomDate(person.birth.date)}`);
      if (person.birth.place) lines.push(`2 PLAC ${person.birth.place}`);
    }

    if (!person.isLiving || person.death?.date || person.death?.place) {
      if (person.death?.date || person.death?.place) {
        lines.push('1 DEAT');
        if (person.death.date) lines.push(`2 DATE ${toGedcomDate(person.death.date)}`);
        if (person.death.place) lines.push(`2 PLAC ${person.death.place}`);
      } else {
        lines.push('1 DEAT Y');
      }
    }

    if (person.burial && (person.burial.date || person.burial.place)) {
      lines.push('1 BURI');
      if (person.burial.date) lines.push(`2 DATE ${toGedcomDate(person.burial.date)}`);
      if (person.burial.place) lines.push(`2 PLAC ${person.burial.place}`);
    }

    if (person.occupation) {
      lines.push(`1 OCCU ${person.occupation}`);
    }

    if (person.residence) {
      lines.push('1 RESI');
      lines.push(`2 PLAC ${person.residence}`);
    }

    if (person.bio) {
      writeMultilineTag(lines, 1, 'NOTE', person.bio);
    }

    if (person.photoUrl && /^https?:\/\//i.test(person.photoUrl)) {
      lines.push('1 OBJE');
      lines.push(`2 FILE ${person.photoUrl}`);
      lines.push('2 _PRIM Y');
    }

    for (const fid of famsMap[person.id] || []) {
      lines.push(`1 FAMS @${fid}@`);
    }
    for (const fid of famcMap[person.id] || []) {
      lines.push(`1 FAMC @${fid}@`);
    }
  }

  for (const fam of Object.values(data.families)) {
    lines.push(`0 @${fam.id}@ FAM`);
    if (fam.partner1Id) lines.push(`1 HUSB @${fam.partner1Id}@`);
    if (fam.partner2Id) lines.push(`1 WIFE @${fam.partner2Id}@`);
    for (const cid of fam.childrenIds) {
      lines.push(`1 CHIL @${cid}@`);
    }
    if (fam.marriage && (fam.marriage.date || fam.marriage.place)) {
      lines.push('1 MARR');
      if (fam.marriage.date) lines.push(`2 DATE ${toGedcomDate(fam.marriage.date)}`);
      if (fam.marriage.place) lines.push(`2 PLAC ${fam.marriage.place}`);
    }
    if (fam.status === 'divorced' || fam.divorce?.date || fam.divorce?.place) {
      if (fam.divorce?.date || fam.divorce?.place) {
        lines.push('1 DIV');
        if (fam.divorce.date) lines.push(`2 DATE ${toGedcomDate(fam.divorce.date)}`);
        if (fam.divorce.place) lines.push(`2 PLAC ${fam.divorce.place}`);
      } else {
        lines.push('1 DIV Y');
      }
    }
  }

  lines.push('0 TRLR');
  return lines.join('\r\n');
}
