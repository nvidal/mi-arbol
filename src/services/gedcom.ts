import type {
  DocumentCategory,
  EvidenceDocument,
  Family,
  FamilyTreeData,
  GedcomImportSummary,
  Gender,
  GeoCoords,
  LifeEvent,
  Person,
  PersonEvent,
  PersonEventType,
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

function parseGedcomCoord(val: string | undefined, negHemisphere: 'S' | 'W'): number | undefined {
  if (!val) return undefined;
  const clean = val.trim().toUpperCase();
  const match = clean.match(/^([NSEW])?\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return undefined;
  const hemi = match[1];
  const num = parseFloat(match[2]);
  if (!Number.isFinite(num)) return undefined;
  if (hemi === negHemisphere) return -Math.abs(num);
  if (hemi === 'N' || hemi === 'E') return Math.abs(num);
  return num;
}

function formatGedcomLat(lat: number): string {
  return `${lat < 0 ? 'S' : 'N'}${Math.abs(lat).toFixed(4)}`;
}

function formatGedcomLng(lng: number): string {
  return `${lng < 0 ? 'W' : 'E'}${Math.abs(lng).toFixed(4)}`;
}

function parsePlaceCoords(placeNode?: GedcomNode): GeoCoords | undefined {
  if (!placeNode) return undefined;
  const mapNode = findChild(placeNode, 'MAP');
  if (!mapNode) return undefined;
  const lat = parseGedcomCoord(findChild(mapNode, 'LATI')?.value, 'S');
  const lng = parseGedcomCoord(findChild(mapNode, 'LONG')?.value, 'W');
  if (lat === undefined || lng === undefined) return undefined;
  return { lat, lng, precision: 'city', source: 'gedcom' };
}

function parseGedcomCategory(abbr?: string): DocumentCategory {
  const allowed: DocumentCategory[] = [
    'birth_cert',
    'death_cert',
    'marriage_cert',
    'baptism',
    'passenger_list',
    'immigration',
    'census',
    'photo',
    'other',
  ];
  const clean = (abbr || '').trim().toLowerCase() as DocumentCategory;
  if (allowed.includes(clean)) return clean;
  if (clean.includes('pasajer') || clean.includes('barco') || clean.includes('ship')) return 'passenger_list';
  if (clean.includes('nacim') || clean.includes('birth')) return 'birth_cert';
  if (clean.includes('defunc') || clean.includes('death')) return 'death_cert';
  if (clean.includes('matrim') || clean.includes('marr')) return 'marriage_cert';
  if (clean.includes('baut') || clean.includes('bapt')) return 'baptism';
  if (clean.includes('censo') || clean.includes('census')) return 'census';
  if (clean.includes('inmig') || clean.includes('pasaporte')) return 'immigration';
  return 'other';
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

  const now = new Date().toISOString();
  const noteMap: Record<string, string> = {};
  const mediaMap: Record<string, string> = {};
  const documents: Record<string, EvidenceDocument> = {};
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
    } else if (node.tag === 'SOUR' && node.xref) {
      const titleNode = findChild(node, 'TITL');
      const title = titleNode ? extractNodeText(titleNode) : node.value.trim() || `Fuente ${node.xref}`;
      const abbr = findChild(node, 'ABBR')?.value.trim();
      const authNode = findChild(node, 'AUTH');
      const archiveRef = authNode ? extractNodeText(authNode) : undefined;
      const dateVal = findChild(node, '_DATE')?.value.trim();
      const placeVal = findChild(node, '_PLAC')?.value.trim();
      const textNode = findChild(node, 'TEXT') || findChild(node, 'NOTE');
      let transcription: string | undefined;
      if (textNode) {
        const v = textNode.value.trim();
        transcription = v.startsWith('@') && v.endsWith('@') ? noteMap[stripXref(v)] : extractNodeText(textNode);
      }

      let externalUrl: string | undefined;
      const objeNode = findChild(node, 'OBJE');
      if (objeNode) {
        const f = findChild(objeNode, 'FILE')?.value.trim();
        if (f && /^https?:\/\//i.test(f)) externalUrl = f;
      }

      documents[node.xref] = {
        id: node.xref,
        title,
        category: parseGedcomCategory(abbr),
        date: dateVal || undefined,
        place: placeVal || undefined,
        archiveRef: archiveRef || undefined,
        transcription: transcription || undefined,
        externalUrl,
        storageKind: externalUrl ? 'external' : 'none',
        createdAt: now,
        updatedAt: now,
      };
    }
  }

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

  const extractDocRefs = (evNode: GedcomNode): string[] | undefined => {
    const refs: string[] = [];
    for (const sour of findChildren(evNode, 'SOUR')) {
      const val = sour.value.trim();
      if (val.startsWith('@') && val.endsWith('@')) {
        const docId = stripXref(val);
        if (documents[docId] && !refs.includes(docId)) {
          refs.push(docId);
        }
      }
    }
    return refs.length > 0 ? refs : undefined;
  };

  const parseLifeEventNode = (ev: GedcomNode): LifeEvent | undefined => {
    const date = findChild(ev, 'DATE')?.value.trim();
    const placNode = findChild(ev, 'PLAC');
    const place = placNode?.value.trim();
    const coords = parsePlaceCoords(placNode);
    const noteChild = findChild(ev, 'NOTE');
    let note: string | undefined;
    if (noteChild) {
      const ref = stripXref(noteChild.value);
      note = noteChild.value.startsWith('@') ? noteMap[ref] : extractNodeText(noteChild);
    }
    const documentIds = extractDocRefs(ev);
    if (!date && !place && !note && !coords && !documentIds && ev.value.trim().toUpperCase() !== 'Y') {
      return undefined;
    }
    trackYear(date);
    return { date, place, coords, note, documentIds };
  };

  // Parse INDI records
  for (const node of tree) {
    if (node.tag !== 'INDI') continue;
    const id = node.xref || `I${Object.keys(people).length + 1}`;
    const nameNode = findChild(node, 'NAME');
    const { firstName, lastName, maidenName, nickname } = parseGedcomName(nameNode);
    const gender = parseGender(findChild(node, 'SEX')?.value);

    const parseSingleEvent = (tag: string) => {
      const ev = findChild(node, tag);
      return ev ? parseLifeEventNode(ev) : undefined;
    };

    const birth = parseSingleEvent('BIRT');
    const deathNode = findChild(node, 'DEAT');
    const death = parseSingleEvent('DEAT');
    const burial = parseSingleEvent('BURI');

    const occuNode = findChild(node, 'OCCU');
    const occupation = occuNode ? extractNodeText(occuNode) || findChild(occuNode, 'PLAC')?.value.trim() : undefined;

    const resiNodes = findChildren(node, 'RESI');
    const firstResi = resiNodes[0];
    const residence = firstResi
      ? findChild(firstResi, 'PLAC')?.value.trim() || extractNodeText(firstResi) || undefined
      : undefined;

    // Parse extra person events: EMIG, IMMI, BAPM/CHR, NATU, and dated/documented RESI
    const events: PersonEvent[] = [];
    const tagToType: { tag: string; type: PersonEventType }[] = [
      { tag: 'EMIG', type: 'emigration' },
      { tag: 'IMMI', type: 'immigration' },
      { tag: 'BAPM', type: 'baptism' },
      { tag: 'CHR', type: 'baptism' },
      { tag: 'NATU', type: 'naturalization' },
      { tag: 'RESI', type: 'residence' },
    ];
    for (const mapping of tagToType) {
      for (const evNode of findChildren(node, mapping.tag)) {
        const parsedEv = parseLifeEventNode(evNode);
        if (!parsedEv) continue;
        // Skip first simple undated RESI without coords/docs so residence doesn't duplicate
        if (
          mapping.tag === 'RESI' &&
          !parsedEv.date &&
          !parsedEv.coords &&
          !parsedEv.documentIds &&
          !parsedEv.note &&
          evNode === firstResi
        ) {
          continue;
        }
        const label = findChild(evNode, 'TYPE')?.value.trim() || undefined;
        const vessel = findChild(evNode, '_VESL')?.value.trim() || undefined;
        const port = findChild(evNode, '_PORT')?.value.trim() || undefined;
        const destNode = findChild(evNode, '_DEST');
        const destinationPlace = destNode?.value.trim() || undefined;
        const destinationCoords = parsePlaceCoords(destNode);
        events.push({
          ...parsedEv,
          id: `E${events.length + 1}`,
          type: mapping.type,
          label,
          vessel,
          port,
          destinationPlace,
          destinationCoords,
        });
      }
    }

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

    const personDocIds = extractDocRefs(node);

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
      events: events.length > 0 ? events : undefined,
      documentIds: personDocIds,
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
    const marriage = marrNode ? parseLifeEventNode(marrNode) : undefined;

    const divNode = findChild(node, 'DIV');
    const divorce = divNode ? parseLifeEventNode(divNode) : undefined;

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
      documents: Object.keys(documents).length > 0 ? documents : undefined,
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

function writePlaceAndMap(lines: string[], level: number, place?: string, coords?: GeoCoords) {
  if (place) {
    lines.push(`${level} PLAC ${place}`);
    if (coords) {
      lines.push(`${level + 1} MAP`);
      lines.push(`${level + 2} LATI ${formatGedcomLat(coords.lat)}`);
      lines.push(`${level + 2} LONG ${formatGedcomLng(coords.lng)}`);
    }
  } else if (coords) {
    lines.push(`${level} PLAC`);
    lines.push(`${level + 1} MAP`);
    lines.push(`${level + 2} LATI ${formatGedcomLat(coords.lat)}`);
    lines.push(`${level + 2} LONG ${formatGedcomLng(coords.lng)}`);
  }
}

function writeEventDetails(lines: string[], level: number, ev: LifeEvent, validDocs: Record<string, EvidenceDocument>) {
  if (ev.date) lines.push(`${level} DATE ${toGedcomDate(ev.date)}`);
  writePlaceAndMap(lines, level, ev.place, ev.coords);
  if (ev.note) writeMultilineTag(lines, level, 'NOTE', ev.note);
  for (const docId of ev.documentIds || []) {
    if (validDocs[docId]) lines.push(`${level} SOUR @${docId}@`);
  }
}

function eventTypeToGedcomTag(type: PersonEventType): string {
  switch (type) {
    case 'emigration':
      return 'EMIG';
    case 'immigration':
      return 'IMMI';
    case 'residence':
      return 'RESI';
    case 'baptism':
      return 'BAPM';
    case 'naturalization':
      return 'NATU';
    default:
      return 'EVEN';
  }
}

export function exportGedcom(data: FamilyTreeData): string {
  const lines: string[] = [];
  const validDocs = data.documents || {};
  const today = new Date();
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const gedToday = `${today.getDate()} ${months[today.getMonth()]} ${today.getFullYear()}`;

  lines.push('0 HEAD');
  lines.push('1 SOUR Linaje');
  lines.push('2 VERS 1.1');
  lines.push('2 NAME Linaje — Árbol Genealógico Propio');
  lines.push(`1 DATE ${gedToday}`);
  lines.push('1 CHAR UTF-8');
  lines.push('1 GEDC');
  lines.push('2 VERS 5.5.1');
  lines.push('2 FORM LINEAGE-LINKED');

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

    if (person.birth && (person.birth.date || person.birth.place || person.birth.coords || person.birth.documentIds?.length)) {
      lines.push('1 BIRT');
      writeEventDetails(lines, 2, person.birth, validDocs);
    }

    if (!person.isLiving || person.death?.date || person.death?.place || person.death?.coords || person.death?.documentIds?.length) {
      if (person.death && (person.death.date || person.death.place || person.death.coords || person.death.documentIds?.length)) {
        lines.push('1 DEAT');
        writeEventDetails(lines, 2, person.death, validDocs);
      } else {
        lines.push('1 DEAT Y');
      }
    }

    if (person.burial && (person.burial.date || person.burial.place || person.burial.coords || person.burial.documentIds?.length)) {
      lines.push('1 BURI');
      writeEventDetails(lines, 2, person.burial, validDocs);
    }

    if (person.occupation) {
      lines.push(`1 OCCU ${person.occupation}`);
    }

    if (person.residence) {
      lines.push('1 RESI');
      lines.push(`2 PLAC ${person.residence}`);
    }

    for (const ev of person.events || []) {
      const tag = eventTypeToGedcomTag(ev.type);
      lines.push(`1 ${tag}`);
      if (ev.label) lines.push(`2 TYPE ${ev.label}`);
      writeEventDetails(lines, 2, ev, validDocs);
      if (ev.vessel) lines.push(`2 _VESL ${ev.vessel}`);
      if (ev.port) lines.push(`2 _PORT ${ev.port}`);
      if (ev.destinationPlace || ev.destinationCoords) {
        lines.push(`2 _DEST${ev.destinationPlace ? ` ${ev.destinationPlace}` : ''}`);
        if (ev.destinationCoords) {
          lines.push('3 MAP');
          lines.push(`4 LATI ${formatGedcomLat(ev.destinationCoords.lat)}`);
          lines.push(`4 LONG ${formatGedcomLng(ev.destinationCoords.lng)}`);
        }
      }
    }

    if (person.bio) {
      writeMultilineTag(lines, 1, 'NOTE', person.bio);
    }

    for (const docId of person.documentIds || []) {
      if (validDocs[docId]) lines.push(`1 SOUR @${docId}@`);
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
    if (fam.marriage && (fam.marriage.date || fam.marriage.place || fam.marriage.coords || fam.marriage.documentIds?.length)) {
      lines.push('1 MARR');
      writeEventDetails(lines, 2, fam.marriage, validDocs);
    }
    if (fam.status === 'divorced' || fam.divorce?.date || fam.divorce?.place) {
      if (fam.divorce && (fam.divorce.date || fam.divorce.place || fam.divorce.coords)) {
        lines.push('1 DIV');
        writeEventDetails(lines, 2, fam.divorce, validDocs);
      } else {
        lines.push('1 DIV Y');
      }
    }
  }

  for (const doc of Object.values(validDocs)) {
    lines.push(`0 @${doc.id}@ SOUR`);
    writeMultilineTag(lines, 1, 'TITL', doc.title);
    lines.push(`1 ABBR ${doc.category}`);
    if (doc.archiveRef) writeMultilineTag(lines, 1, 'AUTH', doc.archiveRef);
    if (doc.date) lines.push(`1 _DATE ${doc.date}`);
    if (doc.place) lines.push(`1 _PLAC ${doc.place}`);
    if (doc.transcription) writeMultilineTag(lines, 1, 'TEXT', doc.transcription);
    if (doc.externalUrl && /^https?:\/\//i.test(doc.externalUrl)) {
      lines.push('1 OBJE');
      lines.push(`2 FILE ${doc.externalUrl}`);
    }
  }

  lines.push('0 TRLR');
  return lines.join('\r\n');
}
