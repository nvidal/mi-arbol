export type Gender = 'M' | 'F' | 'X' | 'U';

export interface GeoCoords {
  lat: number;
  lng: number;
  precision?: 'exact' | 'city' | 'region' | 'country';
  source?: 'manual' | 'geocoded' | 'gedcom' | 'preset';
}

export interface LifeEvent {
  date?: string;
  place?: string;
  coords?: GeoCoords;
  note?: string;
  documentIds?: string[];
}

export type PersonEventType =
  | 'emigration'
  | 'immigration'
  | 'residence'
  | 'baptism'
  | 'naturalization'
  | 'other';

export interface PersonEvent extends LifeEvent {
  id: string;
  type: PersonEventType;
  label?: string;
  destinationPlace?: string;
  destinationCoords?: GeoCoords;
  vessel?: string;
  port?: string;
}

export type DocumentCategory =
  | 'birth_cert'
  | 'death_cert'
  | 'marriage_cert'
  | 'baptism'
  | 'passenger_list'
  | 'immigration'
  | 'census'
  | 'photo'
  | 'other';

export interface EvidenceDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  date?: string;
  place?: string;
  archiveRef?: string;
  transcription?: string;
  externalUrl?: string;
  storageKind: 'none' | 'indexeddb' | 'external' | 'r2';
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  createdAt: string;
  updatedAt: string;
}

export type DocumentTargetRef =
  | { kind: 'person_birth'; personId: string }
  | { kind: 'person_death'; personId: string }
  | { kind: 'person_event'; personId: string; eventId: string }
  | { kind: 'person_general'; personId: string }
  | { kind: 'family_marriage'; familyId: string };

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  maidenName?: string;
  nickname?: string;
  gender: Gender;
  isLiving: boolean;
  birth?: LifeEvent;
  death?: LifeEvent;
  burial?: LifeEvent;
  occupation?: string;
  residence?: string;
  bio?: string;
  photoUrl?: string;
  events?: PersonEvent[];
  documentIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export type FamilyStatus = 'married' | 'partner' | 'divorced' | 'widowed' | 'separated';

export interface Family {
  id: string;
  partner1Id?: string;
  partner2Id?: string;
  childrenIds: string[];
  marriage?: LifeEvent;
  divorce?: LifeEvent;
  status?: FamilyStatus;
}

export interface TreeMeta {
  title: string;
  subtitle?: string;
  rootPersonId?: string;
  source?: string;
  updatedAt: string;
  version: number;
}

export interface FamilyTreeData {
  meta: TreeMeta;
  people: Record<string, Person>;
  families: Record<string, Family>;
  documents?: Record<string, EvidenceDocument>;
  placeCache?: Record<string, GeoCoords>;
}

export interface GedcomImportSummary {
  data: FamilyTreeData;
  peopleCount: number;
  familiesCount: number;
  earliestYear?: number;
  latestYear?: number;
  warnings: string[];
  sourceName?: string;
}

export type ActiveView = 'tree' | 'map' | 'directory' | 'timeline' | 'io';
export type TreeMode = 'hourglass' | 'ancestors' | 'descendants';
export type MapMode = 'places' | 'migrations';
export type MapEventKind = 'birth' | 'death' | 'marriage' | 'migration' | 'residence';
