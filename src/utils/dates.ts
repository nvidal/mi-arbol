const GEDCOM_MONTHS: Record<string, { num: number; es: string }> = {
  JAN: { num: 1, es: 'ene' },
  FEB: { num: 2, es: 'feb' },
  MAR: { num: 3, es: 'mar' },
  APR: { num: 4, es: 'abr' },
  MAY: { num: 5, es: 'may' },
  JUN: { num: 6, es: 'jun' },
  JUL: { num: 7, es: 'jul' },
  AUG: { num: 8, es: 'ago' },
  SEP: { num: 9, es: 'sep' },
  OCT: { num: 10, es: 'oct' },
  NOV: { num: 11, es: 'nov' },
  DEC: { num: 12, es: 'dic' },
};

const SPANISH_TO_GEDCOM_MONTH: Record<string, string> = {
  ene: 'JAN',
  enero: 'JAN',
  feb: 'FEB',
  febrero: 'FEB',
  mar: 'MAR',
  marzo: 'MAR',
  abr: 'APR',
  abril: 'APR',
  may: 'MAY',
  mayo: 'MAY',
  jun: 'JUN',
  junio: 'JUN',
  jul: 'JUL',
  julio: 'JUL',
  ago: 'AUG',
  agosto: 'AUG',
  sep: 'SEP',
  sept: 'SEP',
  septiembre: 'SEP',
  oct: 'OCT',
  octubre: 'OCT',
  nov: 'NOV',
  noviembre: 'NOV',
  dic: 'DEC',
  diciembre: 'DEC',
};

const NUM_TO_ES_MONTH = [
  '',
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

const NUM_TO_GEDCOM_MONTH = [
  '',
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

export interface ParsedDate {
  raw: string;
  year?: number;
  month?: number;
  day?: number;
  qualifier?: 'ABT' | 'BEF' | 'AFT' | 'EST' | 'CAL' | 'BET';
  sortKey: number;
  display: string;
}

export function extractYear(dateStr?: string): number | undefined {
  if (!dateStr) return undefined;
  const match = dateStr.match(/\b(1\d{3}|20\d{2}|[5-9]\d{2})\b/);
  return match ? parseInt(match[1], 10) : undefined;
}

export function parseGenealogyDate(raw?: string): ParsedDate | null {
  if (!raw || !raw.trim()) return null;
  const clean = raw.trim();
  const upper = clean.toUpperCase();

  // Handle ISO YYYY-MM-DD
  const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    const esMonth = NUM_TO_ES_MONTH[month] || '';
    return {
      raw: clean,
      year,
      month,
      day,
      sortKey: year * 10000 + month * 100 + day,
      display: esMonth ? `${day} ${esMonth} ${year}` : `${year}`,
    };
  }

  // Handle DD/MM/YYYY
  const slashMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const day = parseInt(slashMatch[1], 10);
    const month = parseInt(slashMatch[2], 10);
    const year = parseInt(slashMatch[3], 10);
    const esMonth = NUM_TO_ES_MONTH[month] || '';
    return {
      raw: clean,
      year,
      month,
      day,
      sortKey: year * 10000 + month * 100 + day,
      display: esMonth ? `${day} ${esMonth} ${year}` : `${year}`,
    };
  }

  // Handle GEDCOM qualifiers: ABT, EST, CAL, BEF, AFT, BET ... AND ...
  let qualifier: ParsedDate['qualifier'];
  let rest = upper;
  let prefixDisplay = '';

  const betMatch = upper.match(/^BET\s+(.+?)\s+AND\s+(.+)$/);
  if (betMatch) {
    const y1 = extractYear(betMatch[1]);
    const y2 = extractYear(betMatch[2]);
    return {
      raw: clean,
      year: y1,
      qualifier: 'BET',
      sortKey: (y1 ?? 9999) * 10000,
      display: y1 && y2 ? `entre ${y1} y ${y2}` : clean,
    };
  }

  if (rest.startsWith('ABT ') || rest.startsWith('EST ') || rest.startsWith('CAL ')) {
    qualifier = rest.slice(0, 3) as 'ABT' | 'EST' | 'CAL';
    rest = rest.slice(4).trim();
    prefixDisplay = 'c. ';
  } else if (rest.startsWith('BEF ')) {
    qualifier = 'BEF';
    rest = rest.slice(4).trim();
    prefixDisplay = 'antes de ';
  } else if (rest.startsWith('AFT ')) {
    qualifier = 'AFT';
    rest = rest.slice(4).trim();
    prefixDisplay = 'después de ';
  }

  // GEDCOM standard: "14 MAR 1948" or "MAR 1948" or "1948"
  const fullGed = rest.match(/^(\d{1,2})\s+([A-Z]{3})\s+(\d{3,4})$/);
  if (fullGed && GEDCOM_MONTHS[fullGed[2]]) {
    const day = parseInt(fullGed[1], 10);
    const m = GEDCOM_MONTHS[fullGed[2]];
    const year = parseInt(fullGed[3], 10);
    return {
      raw: clean,
      year,
      month: m.num,
      day,
      qualifier,
      sortKey: year * 10000 + m.num * 100 + day,
      display: `${prefixDisplay}${day} ${m.es} ${year}`,
    };
  }

  const monthGed = rest.match(/^([A-Z]{3})\s+(\d{3,4})$/);
  if (monthGed && GEDCOM_MONTHS[monthGed[1]]) {
    const m = GEDCOM_MONTHS[monthGed[1]];
    const year = parseInt(monthGed[2], 10);
    return {
      raw: clean,
      year,
      month: m.num,
      qualifier,
      sortKey: year * 10000 + m.num * 100,
      display: `${prefixDisplay}${m.es} ${year}`,
    };
  }

  const yearOnly = rest.match(/^(\d{3,4})$/);
  if (yearOnly) {
    const year = parseInt(yearOnly[1], 10);
    return {
      raw: clean,
      year,
      qualifier,
      sortKey: year * 10000,
      display: `${prefixDisplay}${year}`,
    };
  }

  // Spanish informal date like "14 mar 1948" or "14 de marzo de 1948"
  const esMatch = clean
    .toLowerCase()
    .match(/^(\d{1,2})\s+(?:de\s+)?([a-záéíóú]+)\s+(?:de\s+)?(\d{4})$/);
  if (esMatch && SPANISH_TO_GEDCOM_MONTH[esMatch[2]]) {
    const day = parseInt(esMatch[1], 10);
    const gedM = SPANISH_TO_GEDCOM_MONTH[esMatch[2]];
    const m = GEDCOM_MONTHS[gedM];
    const year = parseInt(esMatch[3], 10);
    return {
      raw: clean,
      year,
      month: m.num,
      day,
      sortKey: year * 10000 + m.num * 100 + day,
      display: `${day} ${m.es} ${year}`,
    };
  }

  const fallbackYear = extractYear(clean);
  return {
    raw: clean,
    year: fallbackYear,
    sortKey: (fallbackYear ?? 9999) * 10000,
    display: clean,
  };
}

export function formatDisplayDate(raw?: string): string {
  const parsed = parseGenealogyDate(raw);
  return parsed ? parsed.display : '';
}

export function toGedcomDate(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  const parsed = parseGenealogyDate(raw);
  if (!parsed) return raw.trim();
  if (parsed.qualifier === 'BET') return raw.trim().toUpperCase();
  const prefix = parsed.qualifier ? `${parsed.qualifier} ` : '';
  if (parsed.year && parsed.month && parsed.day) {
    return `${prefix}${parsed.day} ${NUM_TO_GEDCOM_MONTH[parsed.month]} ${parsed.year}`;
  }
  if (parsed.year && parsed.month) {
    return `${prefix}${NUM_TO_GEDCOM_MONTH[parsed.month]} ${parsed.year}`;
  }
  if (parsed.year) {
    return `${prefix}${parsed.year}`;
  }
  return raw.trim();
}

export function formatLifespan(birthDate?: string, deathDate?: string, isLiving?: boolean): string {
  const by = extractYear(birthDate);
  const dy = extractYear(deathDate);
  if (by && dy) return `${by} – ${dy}`;
  if (by && !isLiving) return `${by} – †`;
  if (by) return `n. ${by}`;
  if (dy) return `† ${dy}`;
  return isLiving === false ? 'Fallecido/a' : '';
}

export function computeAge(birthDate?: string, deathDate?: string, isLiving?: boolean): number | undefined {
  const by = extractYear(birthDate);
  if (!by) return undefined;
  const dy = extractYear(deathDate);
  if (dy) return Math.max(0, dy - by);
  if (isLiving) {
    const currentYear = new Date().getFullYear();
    const age = currentYear - by;
    return age >= 0 && age <= 125 ? age : undefined;
  }
  return undefined;
}
