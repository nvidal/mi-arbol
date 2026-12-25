import React, { useMemo, useState } from 'react';
import { Crosshair, Search, UserPlus } from 'lucide-react';
import type { FamilyTreeData } from '../types/genealogy';
import { extractYear, formatDisplayDate, formatLifespan } from '../utils/dates';
import { describeRelationship, getFullName, getInitials } from '../utils/relationships';

interface DirectoryViewProps {
  data: FamilyTreeData;
  rootPersonId?: string;
  onSelectPerson: (id: string) => void;
  onFocusInTree: (id: string) => void;
  onAddPerson: () => void;
}

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  data,
  rootPersonId,
  onSelectPerson,
  onFocusInTree,
  onAddPerson,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'living' | 'deceased'>('all');
  const [surnameFilter, setSurnameFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'name' | 'birthAsc' | 'birthDesc'>('birthAsc');

  const people = useMemo(() => Object.values(data.people), [data.people]);

  const surnames = useMemo(() => {
    const set = new Set<string>();
    for (const p of people) {
      const primary = p.lastName?.trim().split(/\s+/)[0];
      if (primary) set.add(primary);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [people]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people
      .filter((p) => {
        if (statusFilter === 'living' && !p.isLiving) return false;
        if (statusFilter === 'deceased' && p.isLiving) return false;
        if (
          surnameFilter !== 'all' &&
          !p.lastName.toLowerCase().includes(surnameFilter.toLowerCase())
        ) {
          return false;
        }
        if (!q) return true;
        const haystack = [
          p.firstName,
          p.lastName,
          p.maidenName,
          p.birth?.place,
          p.death?.place,
          p.occupation,
          p.residence,
          p.birth?.date,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'name') {
          return getFullName(a).localeCompare(getFullName(b));
        }
        const ya = extractYear(a.birth?.date) ?? 9999;
        const yb = extractYear(b.birth?.date) ?? 9999;
        return sortBy === 'birthAsc' ? ya - yb : yb - ya;
      });
  }, [people, query, statusFilter, surnameFilter, sortBy]);

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Directorio familiar</h1>
            <p className="page-subtitle">
              {people.length} {people.length === 1 ? 'persona registrada' : 'personas registradas'} en{' '}
              {Object.keys(data.families).length} núcleos familiares.
            </p>
          </div>
          <button id="btn-directory-add" className="btn btn-primary" onClick={onAddPerson}>
            <UserPlus size={15} /> Nueva persona
          </button>
        </div>

        <div className="filter-bar">
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 200 }}>
            <Search size={15} className="quick-search-icon" />
            <input
              id="directory-search"
              className="filter-input"
              placeholder="Buscar por nombre, apellido, lugar u ocupación..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <select
            id="directory-status-filter"
            className="filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'living' | 'deceased')}
          >
            <option value="all">Todos los estados</option>
            <option value="living">Personas vivas</option>
            <option value="deceased">Personas fallecidas</option>
          </select>

          <select
            id="directory-surname-filter"
            className="filter-select"
            value={surnameFilter}
            onChange={(e) => setSurnameFilter(e.target.value)}
          >
            <option value="all">Todos los apellidos</option>
            {surnames.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            id="directory-sort"
            className="filter-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'birthAsc' | 'birthDesc')}
          >
            <option value="birthAsc">Nacimiento (más antiguo)</option>
            <option value="birthDesc">Nacimiento (más reciente)</option>
            <option value="name">Orden alfabético</option>
          </select>
        </div>

        <div className="directory-table-wrap">
          <table className="directory-table">
            <thead>
              <tr>
                <th>Persona</th>
                <th className="col-hide-mobile">Parentesco</th>
                <th className="col-hide-mobile">Nacimiento</th>
                <th className="col-hide-mobile">Lugar / Residencia</th>
                <th>Estado</th>
                <th style={{ textAlign: 'right' }}>Árbol</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 36, color: 'var(--ink-muted)' }}>
                    No se encontraron personas con esos criterios.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const kinship = describeRelationship(data, rootPersonId, p.id);
                  const lifespan = formatLifespan(p.birth?.date, p.death?.date, p.isLiving);
                  const mobileMeta = [kinship, lifespan].filter(Boolean).join(' · ');
                  const tone = p.gender === 'M' ? 'avatar-m' : p.gender === 'F' ? 'avatar-f' : 'avatar-u';
                  return (
                    <tr key={p.id} onClick={() => onSelectPerson(p.id)}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                          <span className={`relation-mini-avatar ${tone}`} style={{ width: 34, height: 34 }}>
                            {p.photoUrl ? (
                              <img src={p.photoUrl} alt={getFullName(p)} />
                            ) : (
                              getInitials(p)
                            )}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontFamily: 'var(--font-serif)', fontSize: 15.5 }}>
                              {getFullName(p)}
                            </div>
                            {p.occupation && (
                              <div className="col-hide-mobile" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                                {p.occupation}
                              </div>
                            )}
                            {mobileMeta && (
                              <div className="mobile-only-meta">{mobileMeta}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="col-hide-mobile" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                        {kinship || '—'}
                      </td>
                      <td
                        className="col-hide-mobile"
                        style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink-secondary)' }}
                      >
                        {formatDisplayDate(p.birth?.date) || '—'}
                      </td>
                      <td className="col-hide-mobile" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                        {p.birth?.place || p.residence || '—'}
                      </td>
                      <td>
                        <span className={`status-tag ${p.isLiving ? 'status-living' : 'status-deceased'}`}>
                          {p.isLiving ? 'Vivo/a' : `† ${extractYear(p.death?.date) || 'Fallecido/a'}`}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          aria-label={`Ver a ${getFullName(p)} en el árbol`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onFocusInTree(p.id);
                          }}
                        >
                          <Crosshair size={13} />
                          <span className="hide-mobile">Ver en árbol</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
