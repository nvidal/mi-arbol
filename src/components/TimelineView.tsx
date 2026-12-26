import React, { useMemo, useState } from 'react';
import { FileText, Ship } from 'lucide-react';
import type { FamilyTreeData } from '../types/genealogy';
import { parseGenealogyDate } from '../utils/dates';
import { getFullName } from '../utils/relationships';

interface TimelineViewProps {
  data: FamilyTreeData;
  onSelectPerson: (id: string) => void;
  onOpenDocument: (docId: string) => void;
}

interface TimelineEvent {
  id: string;
  kind: 'birth' | 'marriage' | 'death' | 'migration';
  year: number;
  sortKey: number;
  dateDisplay: string;
  title: string;
  place?: string;
  vessel?: string;
  personId: string;
  documentIds: string[];
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  data,
  onSelectPerson,
  onOpenDocument,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'birth' | 'marriage' | 'migration' | 'death'>('all');
  const validDocs = useMemo(() => data.documents || {}, [data.documents]);

  const events = useMemo(() => {
    const list: TimelineEvent[] = [];

    for (const p of Object.values(data.people)) {
      const bp = parseGenealogyDate(p.birth?.date);
      if (bp?.year) {
        list.push({
          id: `b-${p.id}`,
          kind: 'birth',
          year: bp.year,
          sortKey: bp.sortKey,
          dateDisplay: bp.display,
          title: `Nacimiento de ${getFullName(p)}`,
          place: p.birth?.place,
          personId: p.id,
          documentIds: (p.birth?.documentIds || []).filter((id) => Boolean(validDocs[id])),
        });
      }

      for (const ev of p.events || []) {
        const ep = parseGenealogyDate(ev.date);
        if (!ep?.year) continue;
        const kind: TimelineEvent['kind'] =
          ev.type === 'baptism' ? 'birth' : 'migration';
        const titlePrefix =
          ev.label ||
          (ev.type === 'emigration'
            ? 'Emigración'
            : ev.type === 'immigration'
              ? 'Inmigración'
              : ev.type === 'baptism'
                ? 'Bautismo'
                : ev.type === 'naturalization'
                  ? 'Naturalización'
                  : 'Residencia');
        const placeText = ev.destinationPlace
          ? `${ev.place || 'Origen'} → ${ev.destinationPlace}`
          : ev.place;
        list.push({
          id: `e-${p.id}-${ev.id}`,
          kind,
          year: ep.year,
          sortKey: ep.sortKey,
          dateDisplay: ep.display,
          title: `${titlePrefix} de ${getFullName(p)}`,
          place: placeText,
          vessel: ev.vessel,
          personId: p.id,
          documentIds: (ev.documentIds || []).filter((id) => Boolean(validDocs[id])),
        });
      }

      const dp = parseGenealogyDate(p.death?.date);
      if (dp?.year) {
        list.push({
          id: `d-${p.id}`,
          kind: 'death',
          year: dp.year,
          sortKey: dp.sortKey,
          dateDisplay: dp.display,
          title: `Fallecimiento de ${getFullName(p)}`,
          place: p.death?.place,
          personId: p.id,
          documentIds: (p.death?.documentIds || []).filter((id) => Boolean(validDocs[id])),
        });
      }
    }

    for (const f of Object.values(data.families)) {
      const mp = parseGenealogyDate(f.marriage?.date);
      if (mp?.year && (f.partner1Id || f.partner2Id)) {
        const p1 = f.partner1Id ? data.people[f.partner1Id] : undefined;
        const p2 = f.partner2Id ? data.people[f.partner2Id] : undefined;
        const names = [p1 && getFullName(p1), p2 && getFullName(p2)].filter(Boolean).join(' y ');
        list.push({
          id: `m-${f.id}`,
          kind: 'marriage',
          year: mp.year,
          sortKey: mp.sortKey,
          dateDisplay: mp.display,
          title: `Matrimonio de ${names}`,
          place: f.marriage?.place,
          personId: (p1 || p2)!.id,
          documentIds: (f.marriage?.documentIds || []).filter((id) => Boolean(validDocs[id])),
        });
      }
    }

    return list
      .filter((ev) => filterKind === 'all' || ev.kind === filterKind)
      .sort((a, b) => a.sortKey - b.sortKey);
  }, [data, filterKind, validDocs]);

  const grouped = useMemo(() => {
    const groups: { decade: string; items: TimelineEvent[] }[] = [];
    for (const ev of events) {
      const dec = `${Math.floor(ev.year / 10) * 10}s`;
      const last = groups[groups.length - 1];
      if (last && last.decade === dec) {
        last.items.push(ev);
      } else {
        groups.push({ decade: dec, items: [ev] });
      }
    }
    return groups;
  }, [events]);

  return (
    <div className="page-scroll">
      <div className="page-container" style={{ maxWidth: 840 }}>
        <div className="page-header">
          <div>
            <h1 className="page-title">Línea de tiempo familiar</h1>
            <p className="page-subtitle">
              Crónica de nacimientos, migraciones, matrimonios y hitos ({events.length}{' '}
              {events.length === 1 ? 'evento' : 'eventos'}).
            </p>
          </div>
          <div className="segmented-control timeline-filters">
            {(
              [
                ['all', 'Todos'],
                ['birth', 'Nacimientos'],
                ['migration', 'Migraciones'],
                ['marriage', 'Matrimonios'],
                ['death', 'Defunciones'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                id={`timeline-filter-${k}`}
                className={`segmented-btn ${filterKind === k ? 'active' : ''}`}
                onClick={() => setFilterKind(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {grouped.length === 0 ? (
          <div className="surface-card" style={{ textAlign: 'center', padding: 40 }}>
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              Aún no hay eventos con fechas registradas para mostrar en la línea de tiempo.
            </p>
          </div>
        ) : (
          <div className="timeline-list">
            {grouped.map((g) => (
              <React.Fragment key={g.decade}>
                <div className="timeline-decade">{g.decade}</div>
                {g.items.map((ev) => (
                  <div
                    key={ev.id}
                    className="timeline-item"
                    onClick={() => onSelectPerson(ev.personId)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSelectPerson(ev.personId);
                    }}
                  >
                    <span className={`timeline-dot dot-${ev.kind}`} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontFamily: 'var(--font-serif)', fontSize: 16.5, fontWeight: 600 }}>
                        {ev.title}
                      </div>
                      {ev.place && (
                        <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                          {ev.place}
                        </div>
                      )}
                      {(ev.vessel || ev.documentIds.length > 0) && (
                        <div className="timeline-meta-pills">
                          {ev.vessel && (
                            <span className="doc-badge doc-tone-slate" style={{ fontSize: 11 }}>
                              <Ship size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                              {ev.vessel}
                            </span>
                          )}
                          {ev.documentIds.map((docId) => {
                            const doc = validDocs[docId];
                            if (!doc) return null;
                            return (
                              <button
                                key={docId}
                                type="button"
                                className="doc-chip"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenDocument(docId);
                                }}
                              >
                                <FileText size={11} /> {doc.title}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="timeline-date" style={{ textAlign: 'right' }}>
                      {ev.dateDisplay}
                    </div>
                  </div>
                ))}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
