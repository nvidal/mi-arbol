export type Gender = 'M' | 'F' | 'X' | 'U';

export interface LifeEvent {
  date?: string;
  place?: string;
  note?: string;
}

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

export type ActiveView = 'tree' | 'directory' | 'timeline' | 'io';
export type TreeMode = 'hourglass' | 'ancestors' | 'descendants';
