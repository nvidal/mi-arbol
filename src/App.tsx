import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  GitBranch,
  Map as MapIcon,
  Search,
  UploadCloud,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  ActiveView,
  DocumentCategory,
  DocumentTargetRef,
  EvidenceDocument,
  Family,
  FamilyTreeData,
  GeoCoords,
  Person,
  PersonEvent,
} from './types/genealogy';
import { createEmptyTree, SAMPLE_FAMILY_TREE } from './data/sampleTree';
import {
  deleteDocumentBlob,
  loadBundledPublicTree,
  loadSavedTree,
  saveDocumentBlob,
  saveTree,
} from './services/storage';
import {
  addPersonEvent,
  createPersonRecord,
  deleteDocumentRecord,
  deletePersonEvent,
  deletePersonRecord,
  linkChild,
  linkDocumentToTarget,
  linkParent,
  linkSpouse,
  mergeTreeData,
  nextId,
  setPlaceCoords,
  unlinkFromFamily,
  updateFamilyRecord,
  updatePersonRecord,
  upsertDocument,
} from './services/treeActions';
import { formatLifespan } from './utils/dates';
import { getFullName } from './utils/relationships';
import { TreeCanvas } from './components/TreeCanvas';
import { MapView } from './components/MapView';
import { PersonDrawer, type RelativeRoleToAdd } from './components/PersonDrawer';
import { AddRelativeModal } from './components/AddRelativeModal';
import { DocumentViewerModal } from './components/DocumentViewerModal';
import { DirectoryView } from './components/DirectoryView';
import { TimelineView } from './components/TimelineView';
import { ImportExportView } from './components/ImportExportView';

interface DocModalState {
  open: boolean;
  mode: 'view' | 'create';
  docId?: string;
  target?: DocumentTargetRef;
  defaultCategory?: DocumentCategory;
  defaultTitle?: string;
  instanceKey: number;
}

export function App() {
  const [treeData, setTreeData] = useState<FamilyTreeData>(SAMPLE_FAMILY_TREE);
  const [hydrated, setHydrated] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>('tree');
  const [focusPersonId, setFocusPersonId] = useState<string | undefined>(
    SAMPLE_FAMILY_TREE.meta.rootPersonId
  );
  const [selectedPersonId, setSelectedPersonId] = useState<string | undefined>(undefined);
  const [modalState, setModalState] = useState<{
    open: boolean;
    targetPersonId?: string;
    role?: RelativeRoleToAdd;
  }>({ open: false });
  const [docModal, setDocModal] = useState<DocModalState>({
    open: false,
    mode: 'view',
    instanceKey: 0,
  });

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [quickQuery, setQuickQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  };

  // Load saved IndexedDB tree -> fallback to bundled public/family-tree -> fallback to sample
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = await loadSavedTree();
      if (!active) return;
      if (saved && Object.keys(saved.people).length > 0) {
        setTreeData(saved);
        setFocusPersonId(saved.meta.rootPersonId || Object.keys(saved.people)[0]);
        setHydrated(true);
        return;
      }

      const bundled = await loadBundledPublicTree();
      if (!active) return;
      if (bundled && Object.keys(bundled.people).length > 0) {
        setTreeData(bundled);
        setFocusPersonId(bundled.meta.rootPersonId || Object.keys(bundled.people)[0]);
      }
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Auto-save whenever treeData changes after hydration
  useEffect(() => {
    if (!hydrated) return;
    saveTree(treeData).catch(() => {
      // Ignore storage quota issues silently
    });
  }, [treeData, hydrated]);

  const peopleCount = Object.keys(treeData.people).length;
  const familiesCount = Object.keys(treeData.families).length;

  const selectedPerson = selectedPersonId ? treeData.people[selectedPersonId] : undefined;

  const searchResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return Object.values(treeData.people)
      .filter((p) => {
        const text = `${p.firstName} ${p.lastName} ${p.birth?.place || ''}`.toLowerCase();
        return text.includes(q);
      })
      .slice(0, 8);
  }, [treeData.people, quickQuery]);

  const handleUpdatePerson = (id: string, updates: Partial<Person>) => {
    setTreeData((prev) => updatePersonRecord(prev, id, updates));
    showToast('Perfil actualizado');
  };

  const handleDeletePerson = (id: string) => {
    const name = getFullName(treeData.people[id]);
    const next = deletePersonRecord(treeData, id);
    setTreeData(next);
    if (focusPersonId === id) {
      setFocusPersonId(next.meta.rootPersonId);
    }
    setSelectedPersonId(undefined);
    showToast(`Se eliminó a ${name}`);
  };

  const handleUpdateFamily = (familyId: string, updates: Partial<Family>) => {
    setTreeData((prev) => updateFamilyRecord(prev, familyId, updates));
    showToast('Datos de unión guardados');
  };

  const handleUnlinkRelation = (familyId: string, personId: string, role: 'partner' | 'child') => {
    setTreeData((prev) => unlinkFromFamily(prev, familyId, personId, role));
    showToast('Relación desvinculada');
  };

  const handleCreateNewPerson = (
    partial: Partial<Person> & { firstName: string },
    targetPersonId?: string,
    role?: RelativeRoleToAdd
  ) => {
    const newId = nextId('I', treeData.people);
    setTreeData((prev) => {
      const { data: withPerson, person } = createPersonRecord(prev, partial, newId);
      if (!targetPersonId || !role) {
        return withPerson;
      }
      if (role === 'father' || role === 'mother') {
        return linkParent(withPerson, targetPersonId, person.id);
      }
      if (role === 'spouse') {
        return linkSpouse(withPerson, targetPersonId, person.id);
      }
      return linkChild(withPerson, targetPersonId, person.id);
    });
    setModalState({ open: false });
    setSelectedPersonId(newId);
    if (!focusPersonId) setFocusPersonId(newId);
    showToast('Persona agregada al árbol');
  };

  const handleLinkExisting = (
    existingPersonId: string,
    targetPersonId: string,
    role: RelativeRoleToAdd
  ) => {
    setTreeData((prev) => {
      if (role === 'father' || role === 'mother') {
        return linkParent(prev, targetPersonId, existingPersonId);
      }
      if (role === 'spouse') {
        return linkSpouse(prev, targetPersonId, existingPersonId);
      }
      return linkChild(prev, targetPersonId, existingPersonId);
    });
    setModalState({ open: false });
    showToast('Relación vinculada');
  };

  const handleReplaceTree = (next: FamilyTreeData, message: string) => {
    setTreeData(next);
    const root = next.meta.rootPersonId || Object.keys(next.people)[0];
    setFocusPersonId(root);
    setSelectedPersonId(undefined);
    setActiveView('tree');
    showToast(message);
  };

  const handleMergeTree = (incoming: FamilyTreeData) => {
    setTreeData((prev) => mergeTreeData(prev, incoming));
    setActiveView('tree');
    showToast(`Se fusionaron ${Object.keys(incoming.people).length} personas`);
  };

  /* ==================== EVENTS, DOCUMENTS & GEOCODING HANDLERS ==================== */

  const handleOpenDocument = (docId: string) => {
    setDocModal((prev) => ({
      open: true,
      mode: 'view',
      docId,
      instanceKey: prev.instanceKey + 1,
    }));
  };

  const handleAttachDocument = (
    target: DocumentTargetRef,
    defaultCategory?: DocumentCategory,
    defaultTitle?: string
  ) => {
    setDocModal((prev) => ({
      open: true,
      mode: 'create',
      target,
      defaultCategory,
      defaultTitle,
      instanceKey: prev.instanceKey + 1,
    }));
  };

  const handleSaveDocument = async (
    docInput: Partial<EvidenceDocument> & { title: string; category: DocumentCategory },
    target?: DocumentTargetRef,
    blob?: Blob
  ) => {
    const existingDocs = treeData.documents || {};
    const targetId =
      docInput.id && existingDocs[docInput.id]
        ? docInput.id
        : docInput.id || nextId('S', existingDocs);

    if (blob) {
      await saveDocumentBlob(targetId, blob);
    }

    setTreeData((prev) => upsertDocument(prev, { ...docInput, id: targetId }, target).data);
    showToast(docInput.id ? 'Documento actualizado' : 'Documento adjuntado');
  };

  const handleLinkDocument = (docId: string, target: DocumentTargetRef) => {
    setTreeData((prev) => linkDocumentToTarget(prev, docId, target));
    showToast('Documento vinculado');
  };

  const handleDeleteDocument = async (docId: string) => {
    await deleteDocumentBlob(docId);
    setTreeData((prev) => deleteDocumentRecord(prev, docId));
    showToast('Documento eliminado');
  };

  const handleAddPersonEvent = (personId: string, event: Omit<PersonEvent, 'id'>) => {
    setTreeData((prev) => addPersonEvent(prev, personId, event).data);
    showToast('Hito registrado');
  };

  const handleDeletePersonEvent = (personId: string, eventId: string) => {
    setTreeData((prev) => deletePersonEvent(prev, personId, eventId));
    showToast('Hito eliminado');
  };

  const handleSavePlaceCoords = (placeKey: string, coords: GeoCoords) => {
    setTreeData((prev) => setPlaceCoords(prev, placeKey, coords));
    showToast('Ubicación guardada en el mapa');
  };

  const commitTitleEdit = () => {
    const clean = titleDraft.trim();
    if (clean) {
      setTreeData((prev) => ({
        ...prev,
        meta: { ...prev.meta, title: clean, updatedAt: new Date().toISOString() },
      }));
    }
    setEditingTitle(false);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark" aria-hidden="true">
            <GitBranch size={19} />
          </div>
          <div className="brand-text">
            <div className="brand-title-row">
              {editingTitle ? (
                <input
                  id="tree-title-input"
                  className="brand-title-input"
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitleEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTitleEdit();
                    if (e.key === 'Escape') setEditingTitle(false);
                  }}
                />
              ) : activeView === 'tree' ? (
                <h1
                  id="tree-brand-title"
                  className="brand-title"
                  title="Clic para renombrar tu árbol"
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setTitleDraft(treeData.meta.title);
                    setEditingTitle(true);
                  }}
                >
                  {treeData.meta.title}
                </h1>
              ) : (
                <span
                  id="tree-brand-title"
                  className="brand-title"
                  title="Clic para renombrar tu árbol"
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setTitleDraft(treeData.meta.title);
                    setEditingTitle(true);
                  }}
                >
                  {treeData.meta.title}
                </span>
              )}
            </div>
            <div className="brand-meta">
              <span>
                {peopleCount} personas · {familiesCount} familias
              </span>
              <span className="brand-save-status">
                <span aria-hidden="true">·</span>{' '}
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span className="save-dot" /> Guardado local
                </span>
              </span>
            </div>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Secciones principales">
          <button
            id="nav-tree"
            className={`nav-tab ${activeView === 'tree' ? 'active' : ''}`}
            onClick={() => {
              setActiveView('tree');
            }}
          >
            <GitBranch size={15} />
            <span>Árbol</span>
          </button>
          <button
            id="nav-map"
            className={`nav-tab ${activeView === 'map' ? 'active' : ''}`}
            onClick={() => {
              setSelectedPersonId(undefined);
              setActiveView('map');
            }}
          >
            <MapIcon size={15} />
            <span>Mapa</span>
          </button>
          <button
            id="nav-directory"
            className={`nav-tab ${activeView === 'directory' ? 'active' : ''}`}
            onClick={() => {
              setSelectedPersonId(undefined);
              setActiveView('directory');
            }}
          >
            <Users size={15} />
            <span>Personas</span>
          </button>
          <button
            id="nav-timeline"
            className={`nav-tab ${activeView === 'timeline' ? 'active' : ''}`}
            onClick={() => {
              setSelectedPersonId(undefined);
              setActiveView('timeline');
            }}
          >
            <Clock size={15} />
            <span className="nav-label-desktop">Línea de tiempo</span>
            <span className="nav-label-mobile">Tiempo</span>
          </button>
          <button
            id="nav-io"
            className={`nav-tab ${activeView === 'io' ? 'active' : ''}`}
            onClick={() => {
              setSelectedPersonId(undefined);
              setActiveView('io');
            }}
          >
            <UploadCloud size={15} />
            <span className="nav-label-desktop">MyHeritage / Respaldo</span>
            <span className="nav-label-mobile">Respaldo</span>
          </button>
        </nav>

        <div className="topbar-actions">
          <div className="quick-search">
            <Search size={14} className="quick-search-icon" />
            <input
              id="global-quick-search"
              className="quick-search-input"
              placeholder="Buscar familiar..."
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
            />
            {searchFocused && quickQuery.trim().length > 0 && (
              <div className="search-dropdown" role="listbox">
                {searchResults.length === 0 ? (
                  <div style={{ padding: '10px 12px', fontSize: 12.5, color: 'var(--ink-muted)' }}>
                    Sin resultados para «{quickQuery}»
                  </div>
                ) : (
                  searchResults.map((p) => (
                    <button
                      key={p.id}
                      className="search-dropdown-item"
                      onMouseDown={() => {
                        setFocusPersonId(p.id);
                        setSelectedPersonId(p.id);
                        setActiveView('tree');
                        setQuickQuery('');
                      }}
                    >
                      <div>
                        <div className="search-dropdown-name">{getFullName(p)}</div>
                        <div className="search-dropdown-sub">
                          {p.birth?.place || p.residence || 'Ver en el árbol'}
                        </div>
                      </div>
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 11,
                          color: 'var(--ink-muted)',
                        }}
                      >
                        {formatLifespan(p.birth?.date, p.death?.date, p.isLiving)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            id="btn-mobile-search"
            className="btn-icon mobile-search-trigger"
            aria-label="Buscar familiar"
            onClick={() => setMobileSearchOpen((v) => !v)}
          >
            {mobileSearchOpen ? <X size={16} /> : <Search size={16} />}
          </button>

          <button
            id="btn-new-person"
            className="btn btn-primary"
            aria-label="Agregar persona"
            onClick={() => setModalState({ open: true })}
          >
            <UserPlus size={15} />
            <span>Agregar</span>
          </button>
        </div>
      </header>

      {mobileSearchOpen && (
        <div className="mobile-search-bar">
          <div className="mobile-search-input-wrap">
            <Search size={15} className="quick-search-icon" />
            <input
              id="mobile-quick-search"
              className="mobile-search-input"
              autoFocus
              placeholder="Buscar familiar por nombre o lugar..."
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
            />
            <button
              type="button"
              className="btn-icon"
              aria-label="Cerrar búsqueda"
              onClick={() => {
                setMobileSearchOpen(false);
                setQuickQuery('');
              }}
            >
              <X size={15} />
            </button>
          </div>
          {quickQuery.trim().length > 0 && (
            <div className="mobile-search-results" role="listbox">
              {searchResults.length === 0 ? (
                <div style={{ padding: '10px 12px', fontSize: 13, color: 'var(--ink-muted)' }}>
                  Sin resultados para «{quickQuery}»
                </div>
              ) : (
                searchResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="search-dropdown-item"
                    onClick={() => {
                      setFocusPersonId(p.id);
                      setSelectedPersonId(p.id);
                      setActiveView('tree');
                      setQuickQuery('');
                      setMobileSearchOpen(false);
                    }}
                  >
                    <div>
                      <div className="search-dropdown-name">{getFullName(p)}</div>
                      <div className="search-dropdown-sub">
                        {p.birth?.place || p.residence || 'Ver en el árbol'}
                      </div>
                    </div>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11,
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {formatLifespan(p.birth?.date, p.death?.date, p.isLiving)}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <main className="main-workspace">
        {activeView === 'tree' && (
          <TreeCanvas
            data={treeData}
            focusPersonId={focusPersonId}
            selectedPersonId={selectedPersonId}
            onSelectPerson={(id) => setSelectedPersonId(id)}
            onFocusPerson={(id) => {
              setFocusPersonId(id);
              setSelectedPersonId(id);
            }}
            onAddStandalonePerson={() => setModalState({ open: true })}
          />
        )}

        {activeView === 'map' && (
          <MapView
            data={treeData}
            focusPersonId={focusPersonId || treeData.meta.rootPersonId}
            onSelectPerson={(id) => setSelectedPersonId(id)}
            onOpenDocument={handleOpenDocument}
            onAttachDocument={handleAttachDocument}
            onSavePlaceCoords={handleSavePlaceCoords}
          />
        )}

        {activeView === 'directory' && (
          <DirectoryView
            data={treeData}
            rootPersonId={focusPersonId || treeData.meta.rootPersonId}
            onSelectPerson={(id) => setSelectedPersonId(id)}
            onFocusInTree={(id) => {
              setFocusPersonId(id);
              setSelectedPersonId(id);
              setActiveView('tree');
            }}
            onAddPerson={() => setModalState({ open: true })}
          />
        )}

        {activeView === 'timeline' && (
          <TimelineView
            data={treeData}
            onSelectPerson={(id) => setSelectedPersonId(id)}
            onOpenDocument={handleOpenDocument}
          />
        )}

        {activeView === 'io' && (
          <ImportExportView
            data={treeData}
            onReplaceTree={handleReplaceTree}
            onMergeTree={handleMergeTree}
            onLoadSample={() =>
              handleReplaceTree(SAMPLE_FAMILY_TREE, 'Árbol de demostración cargado')
            }
            onCreateEmpty={() =>
              handleReplaceTree(createEmptyTree(), 'Nuevo árbol en blanco creado')
            }
          />
        )}

        {selectedPerson && (
          <PersonDrawer
            key={selectedPerson.id}
            data={treeData}
            person={selectedPerson}
            rootPersonId={focusPersonId || treeData.meta.rootPersonId}
            onClose={() => setSelectedPersonId(undefined)}
            onSelectPerson={(id) => setSelectedPersonId(id)}
            onFocusPerson={(id) => {
              setFocusPersonId(id);
              setActiveView('tree');
              if (window.innerWidth <= 960) {
                setSelectedPersonId(undefined);
              }
            }}
            onOpenInMap={(id) => {
              setFocusPersonId(id);
              setActiveView('map');
              if (window.innerWidth <= 960) {
                setSelectedPersonId(undefined);
              }
            }}
            onUpdatePerson={handleUpdatePerson}
            onDeletePerson={handleDeletePerson}
            onUpdateFamily={handleUpdateFamily}
            onUnlinkRelation={handleUnlinkRelation}
            onRequestAddRelative={(targetId, role) =>
              setModalState({ open: true, targetPersonId: targetId, role })
            }
            onOpenDocument={handleOpenDocument}
            onAttachDocument={handleAttachDocument}
            onAddEvent={handleAddPersonEvent}
            onDeleteEvent={handleDeletePersonEvent}
          />
        )}
      </main>

      {modalState.open && (
        <AddRelativeModal
          data={treeData}
          targetPersonId={modalState.targetPersonId}
          role={modalState.role}
          onClose={() => setModalState({ open: false })}
          onCreateNew={handleCreateNewPerson}
          onLinkExisting={handleLinkExisting}
        />
      )}

      {docModal.open && (
        <DocumentViewerModal
          key={docModal.instanceKey}
          data={treeData}
          mode={docModal.mode}
          docId={docModal.docId}
          target={docModal.target}
          defaultCategory={docModal.defaultCategory}
          defaultTitle={docModal.defaultTitle}
          onClose={() => setDocModal((prev) => ({ ...prev, open: false }))}
          onSaveDocument={handleSaveDocument}
          onLinkExisting={handleLinkDocument}
          onDeleteDocument={handleDeleteDocument}
          onSelectPerson={(pid) => setSelectedPersonId(pid)}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
