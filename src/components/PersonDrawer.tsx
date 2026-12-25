import React, { useRef, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Camera,
  Check,
  Crosshair,
  Edit3,
  Heart,
  Home,
  MapPin,
  Plus,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type { Family, FamilyTreeData, Gender, Person } from '../types/genealogy';
import { computeAge, formatDisplayDate, formatLifespan } from '../utils/dates';
import {
  describeRelationship,
  getChildren,
  getFullName,
  getInitials,
  getParentFamilies,
  getParents,
  getSiblings,
  getSpouses,
} from '../utils/relationships';
import { compressImageFile } from '../services/storage';

export type RelativeRoleToAdd = 'father' | 'mother' | 'spouse' | 'child';

interface PersonDrawerProps {
  data: FamilyTreeData;
  person: Person;
  rootPersonId?: string;
  onClose: () => void;
  onSelectPerson: (id: string) => void;
  onFocusPerson: (id: string) => void;
  onUpdatePerson: (id: string, updates: Partial<Person>) => void;
  onDeletePerson: (id: string) => void;
  onUpdateFamily: (familyId: string, updates: Partial<Family>) => void;
  onUnlinkRelation: (familyId: string, personId: string, role: 'partner' | 'child') => void;
  onRequestAddRelative: (personId: string, role: RelativeRoleToAdd) => void;
}

function avatarToneClass(gender: Gender): string {
  if (gender === 'M') return 'avatar-m';
  if (gender === 'F') return 'avatar-f';
  return 'avatar-u';
}

export const PersonDrawer: React.FC<PersonDrawerProps> = ({
  data,
  person,
  rootPersonId,
  onClose,
  onSelectPerson,
  onFocusPerson,
  onUpdatePerson,
  onDeletePerson,
  onUpdateFamily,
  onUnlinkRelation,
  onRequestAddRelative,
}) => {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingFamilyId, setEditingFamilyId] = useState<string | null>(null);
  const [famDate, setFamDate] = useState('');
  const [famPlace, setFamPlace] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    firstName: person.firstName,
    lastName: person.lastName,
    maidenName: person.maidenName || '',
    nickname: person.nickname || '',
    gender: person.gender,
    isLiving: person.isLiving,
    birthDate: person.birth?.date || '',
    birthPlace: person.birth?.place || '',
    deathDate: person.death?.date || '',
    deathPlace: person.death?.place || '',
    occupation: person.occupation || '',
    residence: person.residence || '',
    bio: person.bio || '',
  });

  const startEditing = () => {
    setForm({
      firstName: person.firstName,
      lastName: person.lastName,
      maidenName: person.maidenName || '',
      nickname: person.nickname || '',
      gender: person.gender,
      isLiving: person.isLiving,
      birthDate: person.birth?.date || '',
      birthPlace: person.birth?.place || '',
      deathDate: person.death?.date || '',
      deathPlace: person.death?.place || '',
      occupation: person.occupation || '',
      residence: person.residence || '',
      bio: person.bio || '',
    });
    setConfirmDelete(false);
    setEditing(true);
  };

  const parents = getParents(data, person.id);
  const parentFamilies = getParentFamilies(data, person.id);
  const spouses = getSpouses(data, person.id);
  const siblings = getSiblings(data, person.id);
  const children = getChildren(data, person.id);
  const kinship = describeRelationship(data, rootPersonId, person.id);
  const age = computeAge(person.birth?.date, person.death?.date, person.isLiving);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdatePerson(person.id, {
      firstName: form.firstName.trim() || 'Sin nombre',
      lastName: form.lastName.trim(),
      maidenName: form.maidenName.trim() || undefined,
      nickname: form.nickname.trim() || undefined,
      gender: form.gender,
      isLiving: form.isLiving,
      birth:
        form.birthDate.trim() || form.birthPlace.trim()
          ? { date: form.birthDate.trim() || undefined, place: form.birthPlace.trim() || undefined }
          : undefined,
      death:
        !form.isLiving && (form.deathDate.trim() || form.deathPlace.trim())
          ? { date: form.deathDate.trim() || undefined, place: form.deathPlace.trim() || undefined }
          : undefined,
      occupation: form.occupation.trim() || undefined,
      residence: form.residence.trim() || undefined,
      bio: form.bio.trim() || undefined,
    });
    setEditing(false);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      onUpdatePerson(person.id, { photoUrl: compressed });
    } catch {
      // Ignore bad image
    } finally {
      e.target.value = '';
    }
  };

  const startEditFamily = (fam: Family) => {
    setEditingFamilyId(fam.id);
    setFamDate(fam.marriage?.date || '');
    setFamPlace(fam.marriage?.place || '');
  };

  const saveFamilyEdit = (famId: string) => {
    onUpdateFamily(famId, {
      marriage:
        famDate.trim() || famPlace.trim()
          ? { date: famDate.trim() || undefined, place: famPlace.trim() || undefined }
          : undefined,
    });
    setEditingFamilyId(null);
  };

  const renderPersonRow = (
    rel: Person,
    subtitle: string,
    onUnlink?: () => void
  ) => (
    <div key={rel.id} className="relation-chip">
      <button
        className="relation-chip-main"
        onClick={() => onSelectPerson(rel.id)}
      >
        <span className={`relation-mini-avatar ${avatarToneClass(rel.gender)}`}>
          {rel.photoUrl ? (
            <img src={rel.photoUrl} alt={getFullName(rel)} />
          ) : (
            getInitials(rel)
          )}
        </span>
        <span style={{ minWidth: 0 }}>
          <div className="relation-name">{getFullName(rel)}</div>
          <div className="relation-meta">{subtitle}</div>
        </span>
      </button>
      {onUnlink && (
        <button
          className="btn-icon"
          style={{ width: 28, height: 28, border: 'none' }}
          title="Desvincular relación"
          onClick={onUnlink}
        >
          <Unlink size={13} />
        </button>
      )}
    </div>
  );

  return (
    <aside id="person-inspector-drawer" className="inspector-drawer" aria-label="Detalle de persona">
      <div className="drawer-header">
        <div className="drawer-profile-head">
          <div className="drawer-avatar-wrap">
            <div className={`drawer-avatar ${avatarToneClass(person.gender)}`}>
              {person.photoUrl ? (
                <img src={person.photoUrl} alt={getFullName(person)} />
              ) : (
                <span>{getInitials(person)}</span>
              )}
            </div>
            <button
              id="btn-upload-photo"
              className="avatar-upload-btn"
              title="Subir o cambiar foto"
              onClick={() => fileInputRef.current?.click()}
            >
              <Camera size={12} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handlePhotoUpload}
            />
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 className="drawer-name">{getFullName(person)}</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {kinship && <span className="drawer-kinship">{kinship}</span>}
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)' }}>
                {person.id}
              </span>
            </div>
          </div>
        </div>
        <button
          id="btn-close-drawer"
          className="btn-icon"
          onClick={onClose}
          aria-label="Cerrar panel"
        >
          <X size={16} />
        </button>
      </div>

      <div className="drawer-toolbar">
        <button
          id="btn-focus-from-drawer"
          className="btn btn-secondary btn-sm"
          onClick={() => onFocusPerson(person.id)}
        >
          <Crosshair size={13} /> Centrar árbol aquí
        </button>
        {!editing ? (
          <button
            id="btn-edit-person"
            className="btn btn-primary btn-sm"
            onClick={startEditing}
          >
            <Edit3 size={13} /> Editar perfil
          </button>
        ) : (
          <button
            id="btn-cancel-edit"
            className="btn btn-ghost btn-sm"
            onClick={() => setEditing(false)}
          >
            Cancelar
          </button>
        )}
      </div>

      <div className="drawer-body">
        {editing ? (
          <form className="form-stack" onSubmit={handleSave}>
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="edit-first-name">Nombre</label>
                <input
                  id="edit-first-name"
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="edit-last-name">Apellidos</label>
                <input
                  id="edit-last-name"
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="edit-maiden">Apellido de nacimiento</label>
                <input
                  id="edit-maiden"
                  placeholder="Opcional"
                  value={form.maidenName}
                  onChange={(e) => setForm({ ...form, maidenName: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-gender">Género</label>
                <select
                  id="edit-gender"
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as Gender })}
                >
                  <option value="F">Femenino</option>
                  <option value="M">Masculino</option>
                  <option value="X">Otro / No binario</option>
                  <option value="U">Sin especificar</option>
                </select>
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.isLiving}
                onChange={(e) => setForm({ ...form, isLiving: e.target.checked })}
              />
              Persona viva actualmente
            </label>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="edit-birth-date">Fecha de nacimiento</label>
                <input
                  id="edit-birth-date"
                  placeholder="Ej: 14 mar 1948 o 1948"
                  value={form.birthDate}
                  onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-birth-place">Lugar de nacimiento</label>
                <input
                  id="edit-birth-place"
                  placeholder="Montevideo, Uruguay"
                  value={form.birthPlace}
                  onChange={(e) => setForm({ ...form, birthPlace: e.target.value })}
                />
              </div>
            </div>

            {!form.isLiving && (
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="edit-death-date">Fecha de defunción</label>
                  <input
                    id="edit-death-date"
                    placeholder="Ej: 4 nov 1991"
                    value={form.deathDate}
                    onChange={(e) => setForm({ ...form, deathDate: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="edit-death-place">Lugar de defunción</label>
                  <input
                    id="edit-death-place"
                    placeholder="Ciudad, País"
                    value={form.deathPlace}
                    onChange={(e) => setForm({ ...form, deathPlace: e.target.value })}
                  />
                </div>
              </div>
            )}

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="edit-occupation">Ocupación</label>
                <input
                  id="edit-occupation"
                  placeholder="Ej: Arquitecto"
                  value={form.occupation}
                  onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-residence">Residencia</label>
                <input
                  id="edit-residence"
                  placeholder="Ciudad o barrio"
                  value={form.residence}
                  onChange={(e) => setForm({ ...form, residence: e.target.value })}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="edit-bio">Biografía y notas históricas</label>
              <textarea
                id="edit-bio"
                placeholder="Recuerdos, anécdotas, fuentes documentales..."
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
              />
            </div>

            {person.photoUrl && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => onUpdatePerson(person.id, { photoUrl: undefined })}
              >
                Quitar fotografía
              </button>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              {!confirmDelete ? (
                <button
                  type="button"
                  id="btn-ask-delete"
                  className="btn btn-danger btn-sm"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={13} /> Eliminar
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-confirm-delete"
                  className="btn btn-danger btn-sm"
                  onClick={() => onDeletePerson(person.id)}
                >
                  Confirmar eliminación
                </button>
              )}

              <button id="btn-save-person" type="submit" className="btn btn-primary">
                <Check size={15} /> Guardar cambios
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* Vital Facts */}
            <section>
              <h3 className="drawer-section-title">Datos biográficos</h3>
              <div className="fact-list">
                <div className="fact-row">
                  <Calendar size={15} className="fact-icon" />
                  <div>
                    <div className="fact-label">Nacimiento</div>
                    <div className="fact-value">
                      {formatDisplayDate(person.birth?.date) || 'Fecha sin registrar'}
                      {age !== undefined && person.isLiving ? ` (${age} años)` : ''}
                    </div>
                    {person.birth?.place && <div className="fact-sub">{person.birth.place}</div>}
                  </div>
                </div>

                {!person.isLiving && (
                  <div className="fact-row">
                    <MapPin size={15} className="fact-icon" />
                    <div>
                      <div className="fact-label">Defunción</div>
                      <div className="fact-value">
                        {formatDisplayDate(person.death?.date) || 'Fallecido/a'}
                        {age !== undefined ? ` (a los ${age} años)` : ''}
                      </div>
                      {person.death?.place && <div className="fact-sub">{person.death.place}</div>}
                    </div>
                  </div>
                )}

                {person.occupation && (
                  <div className="fact-row">
                    <Briefcase size={15} className="fact-icon" />
                    <div>
                      <div className="fact-label">Ocupación</div>
                      <div className="fact-value">{person.occupation}</div>
                    </div>
                  </div>
                )}

                {person.residence && (
                  <div className="fact-row">
                    <Home size={15} className="fact-icon" />
                    <div>
                      <div className="fact-label">Residencia</div>
                      <div className="fact-value">{person.residence}</div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Bio / Notes */}
            {person.bio && (
              <section>
                <h3 className="drawer-section-title">Historia y notas</h3>
                <div className="bio-box">{person.bio}</div>
              </section>
            )}

            {/* Quick Add Relatives */}
            <section>
              <h3 className="drawer-section-title">Ampliar esta rama</h3>
              <div className="quick-add-grid">
                <button
                  id="btn-add-father"
                  className="quick-add-btn"
                  onClick={() => onRequestAddRelative(person.id, 'father')}
                >
                  <Plus size={14} /> Agregar padre
                </button>
                <button
                  id="btn-add-mother"
                  className="quick-add-btn"
                  onClick={() => onRequestAddRelative(person.id, 'mother')}
                >
                  <Plus size={14} /> Agregar madre
                </button>
                <button
                  id="btn-add-spouse"
                  className="quick-add-btn"
                  onClick={() => onRequestAddRelative(person.id, 'spouse')}
                >
                  <Plus size={14} /> Agregar pareja
                </button>
                <button
                  id="btn-add-child"
                  className="quick-add-btn"
                  onClick={() => onRequestAddRelative(person.id, 'child')}
                >
                  <Plus size={14} /> Agregar hijo/a
                </button>
              </div>
            </section>

            {/* Family Relations */}
            <section>
              <h3 className="drawer-section-title">Padres ({parents.length})</h3>
              {parents.length > 0 ? (
                <div className="relation-group">
                  {parents.map((p) => {
                    const pf = parentFamilies.find(
                      (f) => f.partner1Id === p.id || f.partner2Id === p.id
                    );
                    return renderPersonRow(
                      p,
                      formatLifespan(p.birth?.date, p.death?.date, p.isLiving) || 'Progenitor/a',
                      pf ? () => onUnlinkRelation(pf.id, person.id, 'child') : undefined
                    );
                  })}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  Aún no se registraron padres.
                </p>
              )}
            </section>

            <section>
              <h3 className="drawer-section-title">Parejas y matrimonios ({spouses.length})</h3>
              {spouses.length > 0 ? (
                <div className="relation-group">
                  {spouses.map(({ person: sp, family }) => (
                    <div key={family.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {renderPersonRow(
                        sp,
                        family.marriage?.date
                          ? `Casados ${formatDisplayDate(family.marriage.date)}${family.marriage.place ? ` · ${family.marriage.place}` : ''}`
                          : formatLifespan(sp.birth?.date, sp.death?.date, sp.isLiving) || 'Pareja',
                        () => onUnlinkRelation(family.id, sp.id, 'partner')
                      )}
                      {editingFamilyId === family.id ? (
                        <div className="preview-box" style={{ marginTop: 0, padding: 10 }}>
                          <div className="form-grid-2">
                            <div className="field">
                              <label htmlFor="marriage-date-input">Fecha unión</label>
                              <input
                                id="marriage-date-input"
                                placeholder="Ej: 15 oct 1978"
                                value={famDate}
                                onChange={(e) => setFamDate(e.target.value)}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor="marriage-place-input">Lugar</label>
                              <input
                                id="marriage-place-input"
                                placeholder="Montevideo"
                                value={famPlace}
                                onChange={(e) => setFamPlace(e.target.value)}
                              />
                            </div>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => setEditingFamilyId(null)}
                            >
                              Cancelar
                            </button>
                            <button
                              id="btn-save-marriage"
                              className="btn btn-primary btn-sm"
                              onClick={() => saveFamilyEdit(family.id)}
                            >
                              Guardar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          id={`btn-edit-marriage-${family.id}`}
                          className="btn btn-ghost btn-sm"
                          style={{ alignSelf: 'flex-start', padding: '0 6px', fontSize: 11.5 }}
                          onClick={() => startEditFamily(family)}
                        >
                          <Heart size={11} />{' '}
                          {family.marriage?.date || family.marriage?.place
                            ? 'Editar fecha/lugar de matrimonio'
                            : 'Agregar fecha de matrimonio'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  Sin parejas registradas.
                </p>
              )}
            </section>

            {siblings.length > 0 && (
              <section>
                <h3 className="drawer-section-title">Hermanos ({siblings.length})</h3>
                <div className="relation-group">
                  {siblings.map((sib) =>
                    renderPersonRow(
                      sib,
                      formatLifespan(sib.birth?.date, sib.death?.date, sib.isLiving) || 'Hermano/a'
                    )
                  )}
                </div>
              </section>
            )}

            <section>
              <h3 className="drawer-section-title">Hijos ({children.length})</h3>
              {children.length > 0 ? (
                <div className="relation-group">
                  {children.map((ch) => {
                    const cf = Object.values(data.families).find(
                      (f) =>
                        (f.partner1Id === person.id || f.partner2Id === person.id) &&
                        f.childrenIds.includes(ch.id)
                    );
                    return renderPersonRow(
                      ch,
                      formatLifespan(ch.birth?.date, ch.death?.date, ch.isLiving) || 'Hijo/a',
                      cf ? () => onUnlinkRelation(cf.id, ch.id, 'child') : undefined
                    );
                  })}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  Sin hijos registrados.
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
  );
};
