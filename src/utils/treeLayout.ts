import type { FamilyTreeData, Person, TreeMode } from '../types/genealogy';
import { getParentFamilies, getSpouseFamilies } from './relationships';

export const CARD_W = 228;
export const CARD_H = 88;
export const COUPLE_GAP = 60;
export const H_GAP = 40;
export const V_GAP = 84;

export interface LayoutNode {
  key: string;
  person: Person;
  x: number; // left edge
  y: number; // top edge
  generation: number; // 0 = focus, negative = ancestors, positive = descendants
  role: 'focus' | 'spouse' | 'sibling' | 'ancestor' | 'descendant';
  hasHiddenAncestors?: boolean;
  hasHiddenDescendants?: boolean;
}

export interface LayoutEdge {
  id: string;
  kind: 'marriage' | 'lineage';
  d: string;
  label?: string;
  labelX?: number;
  labelY?: number;
}

export interface TreeLayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    height: number;
  };
  focusCenter: { x: number; y: number };
}

interface AncestorBranch {
  personId: string;
  parentFamilyId?: string;
  marriageYear?: string;
  father?: AncestorBranch;
  mother?: AncestorBranch;
  width: number;
  hasHiddenAncestors: boolean;
}

interface DescendantUnit {
  personId: string;
  spouses: { personId: string; familyId: string; marriageYear?: string }[];
  childrenGroups: {
    familyId: string;
    spouseIndex: number; // -1 if single parent
    children: DescendantUnit[];
  }[];
  coupleWidth: number;
  width: number;
  hasHiddenDescendants: boolean;
}

function extractShortYear(date?: string): string | undefined {
  if (!date) return undefined;
  const m = date.match(/\b(1\d{3}|20\d{2})\b/);
  return m ? m[1] : undefined;
}

function hasParents(data: FamilyTreeData, personId: string): boolean {
  return getParentFamilies(data, personId).some((f) => Boolean(f.partner1Id || f.partner2Id));
}

function hasChildren(data: FamilyTreeData, personId: string): boolean {
  return getSpouseFamilies(data, personId).some((f) => f.childrenIds.length > 0);
}

function buildAncestorBranch(
  data: FamilyTreeData,
  personId: string,
  depth: number,
  maxDepth: number,
  visited: Set<string>
): AncestorBranch {
  const nextVisited = new Set(visited);
  nextVisited.add(personId);

  const parentFam = getParentFamilies(data, personId)[0];
  const p1 = parentFam?.partner1Id && data.people[parentFam.partner1Id] ? parentFam.partner1Id : undefined;
  const p2 = parentFam?.partner2Id && data.people[parentFam.partner2Id] ? parentFam.partner2Id : undefined;

  if (depth >= maxDepth || (!p1 && !p2)) {
    return {
      personId,
      width: CARD_W,
      hasHiddenAncestors: depth >= maxDepth && Boolean(p1 || p2),
    };
  }

  const father = p1 && !nextVisited.has(p1) ? buildAncestorBranch(data, p1, depth + 1, maxDepth, nextVisited) : undefined;
  const mother = p2 && !nextVisited.has(p2) ? buildAncestorBranch(data, p2, depth + 1, maxDepth, nextVisited) : undefined;

  let parentsWidth = 0;
  if (father && mother) {
    parentsWidth = father.width + COUPLE_GAP + mother.width;
  } else if (father) {
    parentsWidth = father.width;
  } else if (mother) {
    parentsWidth = mother.width;
  }

  return {
    personId,
    parentFamilyId: parentFam?.id,
    marriageYear: extractShortYear(parentFam?.marriage?.date),
    father,
    mother,
    width: Math.max(CARD_W, parentsWidth),
    hasHiddenAncestors: false,
  };
}

function buildDescendantUnit(
  data: FamilyTreeData,
  personId: string,
  depth: number,
  maxDepth: number,
  visited: Set<string>
): DescendantUnit {
  const nextVisited = new Set(visited);
  nextVisited.add(personId);

  const spouseFams = getSpouseFamilies(data, personId);
  const spouses: DescendantUnit['spouses'] = [];
  const childrenGroups: DescendantUnit['childrenGroups'] = [];

  spouseFams.forEach((fam) => {
    const otherId = fam.partner1Id === personId ? fam.partner2Id : fam.partner1Id;
    let spouseIndex = -1;
    if (otherId && data.people[otherId] && !nextVisited.has(otherId)) {
      spouseIndex = spouses.length;
      spouses.push({
        personId: otherId,
        familyId: fam.id,
        marriageYear: extractShortYear(fam.marriage?.date),
      });
      nextVisited.add(otherId);
    }

    if (depth < maxDepth) {
      const childUnits: DescendantUnit[] = [];
      for (const cid of fam.childrenIds) {
        if (data.people[cid] && !nextVisited.has(cid)) {
          childUnits.push(buildDescendantUnit(data, cid, depth + 1, maxDepth, nextVisited));
        }
      }
      if (childUnits.length > 0) {
        childrenGroups.push({
          familyId: fam.id,
          spouseIndex,
          children: childUnits,
        });
      }
    }
  });

  const coupleWidth = CARD_W + spouses.length * (CARD_W + COUPLE_GAP);
  const allChildren = childrenGroups.flatMap((g) => g.children);
  const childrenWidth =
    allChildren.length > 0
      ? allChildren.reduce((sum, c) => sum + c.width, 0) + (allChildren.length - 1) * H_GAP
      : 0;

  return {
    personId,
    spouses,
    childrenGroups,
    coupleWidth,
    width: Math.max(coupleWidth, childrenWidth),
    hasHiddenDescendants: depth >= maxDepth && hasChildren(data, personId),
  };
}

export function computeTreeLayout(
  data: FamilyTreeData,
  focusPersonId: string | undefined,
  mode: TreeMode = 'hourglass',
  maxAncestorDepth = 4,
  maxDescendantDepth = 4
): TreeLayoutResult {
  const peopleIds = Object.keys(data.people);
  const rootId =
    (focusPersonId && data.people[focusPersonId] ? focusPersonId : undefined) ||
    (data.meta.rootPersonId && data.people[data.meta.rootPersonId] ? data.meta.rootPersonId : undefined) ||
    peopleIds[0];

  if (!rootId || !data.people[rootId]) {
    return {
      nodes: [],
      edges: [],
      bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 },
      focusCenter: { x: 0, y: 0 },
    };
  }

  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  const placedKeys = new Set<string>();

  const addNode = (node: LayoutNode) => {
    if (placedKeys.has(node.key)) return;
    placedKeys.add(node.key);
    nodes.push(node);
  };

  // 1. Place focus person at center x = 0, y = 0
  const focusX = -CARD_W / 2;
  const focusY = 0;

  // Determine focus siblings (shown to the left in hourglass mode)
  const parentFamOfFocus = getParentFamilies(data, rootId)[0];
  const siblingIds =
    mode === 'hourglass' && parentFamOfFocus
      ? parentFamOfFocus.childrenIds.filter((cid) => cid !== rootId && Boolean(data.people[cid]))
      : [];

  // Build descendant unit from focus (includes spouses even in ancestors mode if helpful, or only in hourglass/descendants)
  const descDepth = mode === 'ancestors' ? 0 : maxDescendantDepth;
  const rootDescUnit = buildDescendantUnit(data, rootId, 0, descDepth, new Set());

  // Add focus node
  addNode({
    key: `person-${rootId}`,
    person: data.people[rootId],
    x: focusX,
    y: focusY,
    generation: 0,
    role: 'focus',
    hasHiddenAncestors: mode === 'descendants' && hasParents(data, rootId),
    hasHiddenDescendants: mode === 'ancestors' && hasChildren(data, rootId),
  });

  // Place siblings to the left of focus
  const siblingCentersX: number[] = [];
  siblingIds.forEach((sid, idx) => {
    const sx = focusX - (idx + 1) * (CARD_W + H_GAP);
    siblingCentersX.push(sx + CARD_W / 2);
    addNode({
      key: `person-${sid}`,
      person: data.people[sid],
      x: sx,
      y: focusY,
      generation: 0,
      role: 'sibling',
      hasHiddenDescendants: hasChildren(data, sid),
    });
  });

  // Place focus spouses to the right of focus (in hourglass & descendants modes)
  const spouseLeftEdges: number[] = [];
  if (mode !== 'ancestors') {
    rootDescUnit.spouses.forEach((sp, idx) => {
      const sx = focusX + (idx + 1) * (CARD_W + COUPLE_GAP);
      spouseLeftEdges.push(sx);
      addNode({
        key: `person-${sp.personId}`,
        person: data.people[sp.personId],
        x: sx,
        y: focusY,
        generation: 0,
        role: 'spouse',
        hasHiddenAncestors: hasParents(data, sp.personId),
      });

      const prevRight = idx === 0 ? focusX + CARD_W : spouseLeftEdges[idx - 1] + CARD_W;
      const midY = focusY + CARD_H / 2;
      edges.push({
        id: `marr-root-${sp.familyId}`,
        kind: 'marriage',
        d: `M ${prevRight} ${midY} L ${sx} ${midY}`,
        label: sp.marriageYear ? `∞ ${sp.marriageYear}` : undefined,
        labelX: (prevRight + sx) / 2,
        labelY: midY - 12,
      });
    });
  }

  // 2. Layout Ancestors above focus (y < 0)
  if (mode !== 'descendants') {
    const ancBranch = buildAncestorBranch(data, rootId, 0, maxAncestorDepth, new Set());

    const placeAncestors = (
      branch: AncestorBranch,
      childCenterX: number,
      childTopY: number,
      childGen: number,
      extraSiblingCenters: number[] = []
    ) => {
      const { father, mother } = branch;
      if (!father && !mother) return;

      const parentY = childTopY - V_GAP - CARD_H;
      const parentGen = childGen - 1;

      // Center parents above the child (or over child + siblings for focus generation)
      const allChildrenX = [...extraSiblingCenters, childCenterX];
      const minChildX = Math.min(...allChildrenX);
      const maxChildX = Math.max(...allChildrenX);
      const anchorX = (minChildX + maxChildX) / 2;

      let fatherCenterX: number | undefined;
      let motherCenterX: number | undefined;

      if (father && mother) {
        const totalParentsW = father.width + COUPLE_GAP + mother.width;
        const startX = anchorX - totalParentsW / 2;
        fatherCenterX = startX + father.width / 2;
        motherCenterX = startX + father.width + COUPLE_GAP + mother.width / 2;

        addNode({
          key: `anc-${father.personId}-${parentGen}`,
          person: data.people[father.personId],
          x: fatherCenterX - CARD_W / 2,
          y: parentY,
          generation: parentGen,
          role: 'ancestor',
          hasHiddenAncestors: father.hasHiddenAncestors,
        });

        addNode({
          key: `anc-${mother.personId}-${parentGen}`,
          person: data.people[mother.personId],
          x: motherCenterX - CARD_W / 2,
          y: parentY,
          generation: parentGen,
          role: 'ancestor',
          hasHiddenAncestors: mother.hasHiddenAncestors,
        });

        // Marriage line between father and mother
        const midY = parentY + CARD_H / 2;
        const fRight = fatherCenterX + CARD_W / 2;
        const mLeft = motherCenterX - CARD_W / 2;
        const coupleMidX = (fRight + mLeft) / 2;

        edges.push({
          id: `anc-marr-${branch.parentFamilyId || `${father.personId}-${mother.personId}`}`,
          kind: 'marriage',
          d: `M ${fRight} ${midY} L ${mLeft} ${midY}`,
          label: branch.marriageYear ? `∞ ${branch.marriageYear}` : undefined,
          labelX: coupleMidX,
          labelY: midY - 12,
        });

        // Lineage connector from marriage midpoint down to child(ren)
        const busY = childTopY - V_GAP / 2;
        edges.push({
          id: `anc-stem-${branch.personId}`,
          kind: 'lineage',
          d: `M ${coupleMidX} ${midY} L ${coupleMidX} ${busY}`,
        });

        if (allChildrenX.length > 1) {
          edges.push({
            id: `anc-bus-${branch.personId}`,
            kind: 'lineage',
            d: `M ${minChildX} ${busY} L ${maxChildX} ${busY}`,
          });
          allChildrenX.forEach((cx, i) => {
            edges.push({
              id: `anc-drop-${branch.personId}-${i}`,
              kind: 'lineage',
              d: `M ${cx} ${busY} L ${cx} ${childTopY}`,
            });
          });
        } else {
          edges.push({
            id: `anc-drop-${branch.personId}`,
            kind: 'lineage',
            d: `M ${coupleMidX} ${busY} L ${childCenterX} ${busY} L ${childCenterX} ${childTopY}`,
          });
        }

        placeAncestors(father, fatherCenterX, parentY, parentGen);
        placeAncestors(mother, motherCenterX, parentY, parentGen);
      } else {
        const single = (father || mother)!;
        const singleCenterX = anchorX;
        addNode({
          key: `anc-${single.personId}-${parentGen}`,
          person: data.people[single.personId],
          x: singleCenterX - CARD_W / 2,
          y: parentY,
          generation: parentGen,
          role: 'ancestor',
          hasHiddenAncestors: single.hasHiddenAncestors,
        });

        const busY = childTopY - V_GAP / 2;
        edges.push({
          id: `anc-single-stem-${branch.personId}`,
          kind: 'lineage',
          d: `M ${singleCenterX} ${parentY + CARD_H} L ${singleCenterX} ${busY}`,
        });
        if (allChildrenX.length > 1) {
          edges.push({
            id: `anc-single-bus-${branch.personId}`,
            kind: 'lineage',
            d: `M ${minChildX} ${busY} L ${maxChildX} ${busY}`,
          });
          allChildrenX.forEach((cx, i) => {
            edges.push({
              id: `anc-single-drop-${branch.personId}-${i}`,
              kind: 'lineage',
              d: `M ${cx} ${busY} L ${cx} ${childTopY}`,
            });
          });
        } else {
          edges.push({
            id: `anc-single-drop-${branch.personId}`,
            kind: 'lineage',
            d: `M ${singleCenterX} ${busY} L ${childCenterX} ${childTopY}`,
          });
        }

        placeAncestors(single, singleCenterX, parentY, parentGen);
      }
    };

    placeAncestors(ancBranch, 0, focusY, 0, siblingCentersX);
  }

  // 3. Layout Descendants below focus (y > 0)
  if (mode !== 'ancestors') {
    const placeDescendantChildren = (
      unit: DescendantUnit,
      primaryLeftX: number,
      coupleTopY: number,
      gen: number
    ) => {
      const allChildren = unit.childrenGroups.flatMap((g) =>
        g.children.map((child) => ({ child, group: g }))
      );
      if (allChildren.length === 0) return;

      const childY = coupleTopY + CARD_H + V_GAP;
      const totalChildrenW =
        allChildren.reduce((sum, item) => sum + item.child.width, 0) +
        (allChildren.length - 1) * H_GAP;

      // Anchor children under the couple center
      const coupleCenterX = primaryLeftX + unit.coupleWidth / 2;
      let cursorX = coupleCenterX - totalChildrenW / 2;

      const busY = coupleTopY + CARD_H + V_GAP / 2;
      const childDropXs: number[] = [];

      allChildren.forEach(({ child }) => {
        // Place the child's primary card centered within its couple block, centered inside child.width
        const coupleStartX = cursorX + (child.width - child.coupleWidth) / 2;
        const childPrimaryCenterX = coupleStartX + CARD_W / 2;
        childDropXs.push(childPrimaryCenterX);

        addNode({
          key: `desc-${child.personId}-${gen + 1}`,
          person: data.people[child.personId],
          x: coupleStartX,
          y: childY,
          generation: gen + 1,
          role: 'descendant',
          hasHiddenDescendants: child.hasHiddenDescendants,
        });

        // Place child's spouses
        child.spouses.forEach((sp, spIdx) => {
          const spX = coupleStartX + (spIdx + 1) * (CARD_W + COUPLE_GAP);
          addNode({
            key: `desc-sp-${sp.personId}-${gen + 1}`,
            person: data.people[sp.personId],
            x: spX,
            y: childY,
            generation: gen + 1,
            role: 'spouse',
            hasHiddenAncestors: hasParents(data, sp.personId),
          });

          const prevRight = spX - COUPLE_GAP;
          const midY = childY + CARD_H / 2;
          edges.push({
            id: `desc-marr-${sp.familyId}`,
            kind: 'marriage',
            d: `M ${prevRight} ${midY} L ${spX} ${midY}`,
            label: sp.marriageYear ? `∞ ${sp.marriageYear}` : undefined,
            labelX: (prevRight + spX) / 2,
            labelY: midY - 12,
          });
        });

        placeDescendantChildren(child, coupleStartX, childY, gen + 1);
        cursorX += child.width + H_GAP;
      });

      // Stem from couple midpoint (marriage line if spouse exists, otherwise bottom of primary card)
      const stemX =
        unit.spouses.length > 0 ? primaryLeftX + CARD_W + COUPLE_GAP / 2 : primaryLeftX + CARD_W / 2;
      const stemStartY = unit.spouses.length > 0 ? coupleTopY + CARD_H / 2 : coupleTopY + CARD_H;

      edges.push({
        id: `desc-stem-${unit.personId}-${gen}`,
        kind: 'lineage',
        d: `M ${stemX} ${stemStartY} L ${stemX} ${busY}`,
      });

      const minDropX = Math.min(...childDropXs, stemX);
      const maxDropX = Math.max(...childDropXs, stemX);
      if (maxDropX > minDropX) {
        edges.push({
          id: `desc-bus-${unit.personId}-${gen}`,
          kind: 'lineage',
          d: `M ${minDropX} ${busY} L ${maxDropX} ${busY}`,
        });
      }

      childDropXs.forEach((cx, idx) => {
        edges.push({
          id: `desc-drop-${unit.personId}-${gen}-${idx}`,
          kind: 'lineage',
          d: `M ${cx} ${busY} L ${cx} ${childY}`,
        });
      });
    };

    placeDescendantChildren(rootDescUnit, focusX, focusY, 0);
  }

  // Compute overall bounds
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x + CARD_W > maxX) maxX = n.x + CARD_W;
    if (n.y < minY) minY = n.y;
    if (n.y + CARD_H > maxY) maxY = n.y + CARD_H;
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = CARD_W;
    minY = 0;
    maxY = CARD_H;
  }

  return {
    nodes,
    edges,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
    },
    focusCenter: {
      x: focusX + CARD_W / 2,
      y: focusY + CARD_H / 2,
    },
  };
}
