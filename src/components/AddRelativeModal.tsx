import React, { useEffect, useMemo, useState } from 'react';
import { Link2, UserPlus, X } from 'lucide-react';
import type { FamilyTreeData, Gender, Person } from '../types/genealogy';
import { formatLifespan } from '../utils/dates';
import { getFullName } from '../utils/relationships';
import type { RelativeRoleToAdd } from './PersonDrawer';

interface AddRelativeModalProps {
  data: FamilyTreeData;
  targetPersonId?: string;
  role?: RelativeRoleToAdd;
  onClose: () => void;
  onCreateNew: (
    partial: Partial<Person> & { firstName: string },
    targetPersonId?: string,
    role?: RelativeRoleToAdd
  ) => void;
  onLinkExisting: (existingPersonId: string, targetPersonId: string, role: RelativeRoleToAdd) => void;
}

const ROLE_LABELS: Record<RelativeRoleToAdd, string> = {
  father: 'Agregar padre',
  mother: 'Agregar madre',
  spouse: 'Agregar pareja / cónyuge',
  child: 'Agregar hijo o hija',
};

export const AddRelativeModal: React.FC<AddRelativeModalProps> = ({
  data,
  targetPersonId,
  role,
  onClose,
  onCreateNew,
  onLinkExisting,
}) => {
  const targetPerson = targetPersonId ? data.people[targetPersonId] : undefined;
  const defaultGender: Gender = role === 'father' ? 'M' : role === 'mother' ? 'F' : 'U';
  const defaultLastName =
    role === 'father' || role === 'child' ? targetPerson?.lastName || '' : '';

  const [tab, setTab] = useState<'new' | 'existing'>('new');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState(defaultLastName);
  const [gender, setGender] = useState<Gender>(defaultGender);
  const [isLiving, setIsLiving] = useState(true);
  const [birthDate, setBirthDate] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [occupation, setOccupation] = useState('');
  const [searchExisting, setSearchExisting] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const candidates = useMemo(() => {
    const q = searchExisting.trim().toLowerCase();
    return Object.values(data.people)
      .filter((p) => p.id !== targetPersonId)
      .filter((p) => !q || getFullName(p).toLowerCase().includes(q))
      .sort((a, b) => getFullName(a).localeCompare(getFullName(b)));
  }, [data.people, targetPersonId, searchExisting]);

  const title = role ? ROLE_LABELS[role] : 'Nueva persona en el árbol';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) return;
    onCreateNew(
      {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        gender,
        isLiving,
        birth:
          birthDate.trim() || birthPlace.trim()
            ? { date: birthDate.trim() || undefined, place: birthPlace.trim() || undefined }
            : undefined,
        occupation: occupation.trim() || undefined,
      },
      targetPersonId,
      role
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="add-relative-modal"
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title-heading"
      >
        <div className="modal-header">
          <div>
            <h2 id="modal-title-heading">{title}</h2>
            {targetPerson && (
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                En relación con <strong>{getFullName(targetPerson)}</strong>
              </div>
            )}
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        {targetPerson && role && (
          <div className="segmented-control" style={{ marginBottom: 16, width: '100%' }}>
            <button
              type="button"
              className={`segmented-btn ${tab === 'new' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setTab('new')}
            >
              Crear persona nueva
            </button>
            <button
              type="button"
              className={`segmented-btn ${tab === 'existing' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setTab('existing')}
            >
              Vincular existente
            </button>
          </div>
        )}

        {tab === 'new' ? (
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="new-first-name">Nombre *</label>
                <input
                  id="new-first-name"
                  autoFocus
                  placeholder="Ej: Lucía"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="new-last-name">Apellidos</label>
                <input
                  id="new-last-name"
                  placeholder="Ej: Méndez"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="new-gender">Género</label>
                <select
                  id="new-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as Gender)}
                >
                  <option value="F">Femenino</option>
                  <option value="M">Masculino</option>
                  <option value="X">Otro / No binario</option>
                  <option value="U">Sin especificar</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="new-occupation">Ocupación</label>
                <input
                  id="new-occupation"
                  placeholder="Opcional"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="new-birth-date">Fecha de nacimiento</label>
                <input
                  id="new-birth-date"
                  placeholder="Ej: 12 abr 1965 o 1965"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="new-birth-place">Lugar de nacimiento</label>
                <input
                  id="new-birth-place"
                  placeholder="Ciudad, País"
                  value={birthPlace}
                  onChange={(e) => setBirthPlace(e.target.value)}
                />
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isLiving}
                onChange={(e) => setIsLiving(e.target.checked)}
              />
              Persona viva actualmente
            </label>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancelar
              </button>
              <button id="btn-submit-new-person" type="submit" className="btn btn-primary">
                <UserPlus size={15} /> Guardar persona
              </button>
            </div>
          </form>
        ) : (
          <div className="form-stack">
            <div className="field">
              <label htmlFor="search-existing-person">Buscar en tu árbol</label>
              <input
                id="search-existing-person"
                autoFocus
                placeholder="Escribí un nombre o apellido..."
                value={searchExisting}
                onChange={(e) => setSearchExisting(e.target.value)}
              />
            </div>

            <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {candidates.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '12px 0' }}>
                  No hay coincidencias.
                </p>
              ) : (
                candidates.map((cand) => (
                  <div key={cand.id} className="relation-chip">
                    <div style={{ minWidth: 0 }}>
                      <div className="relation-name">{getFullName(cand)}</div>
                      <div className="relation-meta">
                        {formatLifespan(cand.birth?.date, cand.death?.date, cand.isLiving) || cand.id}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => targetPersonId && role && onLinkExisting(cand.id, targetPersonId, role)}
                    >
                      <Link2 size={13} /> Vincular
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
