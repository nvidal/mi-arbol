import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Clock,
  ExternalLink,
  GitBranch,
  LogIn,
  LogOut,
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
import { deleteDocumentBlob, saveDocumentBlob } from './services/storage';
import {
  auth,
  getStandaloneUrl,
  isEmbeddedWebview,
  redirectLoopbackToLocalhost,
  signInWithGoogle,
  signOutUser,
} from './services/firebase';
import {
  loadUserTreeOnce,
  subscribeUserTree,
  syncTreeToFirestore,
} from './services/firestoreTree';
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

type SyncStatus = 'preview' | 'loading' | 'saving' | 'synced' | 'error';

export function App() {
  const [treeData, setTreeData] = useState<FamilyTreeData>(SAMPLE_FAMILY_TREE);
  const [user, setUser] = useState<User | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('preview');
  const [authFallback, setAuthFallback] = useState<{ message: string; url: string } | null>(null);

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
  const cloudTreeRef = useRef<FamilyTreeData | null>(null);
  const treeDataRef = useRef<FamilyTreeData>(SAMPLE_FAMILY_TREE);
  const syncStatusRef = useRef<SyncStatus>('preview');

  useEffect(() => {
    treeDataRef.current = treeData;
  }, [treeData]);

  useEffect(() => {
    syncStatusRef.current = syncStatus;
  }, [syncStatus]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  };

  // Redirect 127.0.0.1 -> localhost so Google Sign-In popup uses an authorized origin
  useEffect(() => {
    redirectLoopbackToLocalhost();
  }, []);

  // Gate all Firestore listeners inside onAuthStateChanged — zero unauthenticated reads
  useEffect(() => {
    let unsubFirestore: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }

      setUser(nextUser);

      if (!nextUser) {
        cloudTreeRef.current = null;
        setSyncStatus('preview');
        return;
      }

      setAuthFallback(null);
      setSyncStatus('loading');

      unsubFirestore = subscribeUserTree(
        nextUser.uid,
        (cloudTree) => {
          cloudTreeRef.current = cloudTree;
          if (cloudTree && Object.keys(cloudTree.people).length > 0) {
            setTreeData(cloudTree);
            setFocusPersonId((prev) =>
              prev && cloudTree.people[prev]
                ? prev
                : cloudTree.meta.rootPersonId || Object.keys(cloudTree.people)[0]
            );
            setSelectedPersonId((prev) => (prev && cloudTree.people[prev] ? prev : undefined));
          } else if (cloudTree) {
            setTreeData(cloudTree);
            setFocusPersonId(cloudTree.meta.rootPersonId);
            setSelectedPersonId(undefined);
          }
          setSyncStatus('synced');
        },
        () => {
          setSyncStatus('error');
          showToast('No pudimos sincronizar tu árbol en este momento');
        }
      );
    });

    return () => {
      if (unsubFirestore) unsubFirestore();
      unsubAuth();
    };
  }, []);

  const ensureSignedIn = async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;

    const res = await signInWithGoogle();
    if (res.user) {
      setAuthFallback(null);
      return res.user;
    }

    if (res.fallbackNeeded || isEmbeddedWebview()) {
      setAuthFallback({
        message:
          res.errorMessage ||
          'Abrí la aplicación en una pestaña independiente del navegador para iniciar sesión con Google.',
        url: getStandaloneUrl(),
      });
    } else if (res.errorMessage) {
      showToast(res.errorMessage);
    }
    return null;
  };

  const handleManualSignIn = async () => {
    const signedIn = await ensureSignedIn();
    if (signedIn) {
      showToast('Sesión iniciada con Google');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    cloudTreeRef.current = null;
    setTreeData(SAMPLE_FAMILY_TREE);
    setFocusPersonId(SAMPLE_FAMILY_TREE.meta.rootPersonId);
    setSelectedPersonId(undefined);
    setSyncStatus('preview');
    showToast('Sesión cerrada · estás viendo el árbol de ejemplo');
  };

  const commitTreeChange = async (
    computeNext: (current: FamilyTreeData) => FamilyTreeData,
    toastMsg: string,
    options?: {
      forceReplace?: boolean;
      onAfterApply?: (next: FamilyTreeData) => void;
    }
  ): Promise<boolean> => {
    if (auth.currentUser && syncStatusRef.current === 'loading') {
      showToast('Esperá un instante mientras cargamos tu árbol guardado');
      return false;
    }

    const wasSignedOut = !auth.currentUser;
    const activeUser = await ensureSignedIn();
    if (!activeUser) return false;

    try {
      let baseCloud = cloudTreeRef.current;
      if (wasSignedOut) {
        setSyncStatus('loading');
        syncStatusRef.current = 'loading';
        baseCloud = await loadUserTreeOnce(activeUser.uid);
        cloudTreeRef.current = baseCloud;

        // Protect an existing cloud tree from being accidentally overwritten by a quick demo edit
        if (baseCloud && !options?.forceReplace) {
          setTreeData(baseCloud);
          const root = baseCloud.meta.rootPersonId || Object.keys(baseCloud.people)[0];
          setFocusPersonId(root);
          setSelectedPersonId(undefined);
          setSyncStatus('synced');
          showToast('Sesión iniciada · cargamos tu árbol guardado');
          return false;
        }
      }

      const previousTree = treeDataRef.current;
      const nextTree = computeNext(previousTree);
      setTreeData(nextTree);
      options?.onAfterApply?.(nextTree);
      setSyncStatus('saving');

      await syncTreeToFirestore(activeUser.uid, nextTree, baseCloud);
      cloudTreeRef.current = nextTree;
      setSyncStatus('synced');
      showToast(toastMsg);
      return true;
    } catch {
      if (cloudTreeRef.current) {
        setTreeData(cloudTreeRef.current);
      }
      setSyncStatus('error');
      showToast('No se pudieron guardar los cambios en tu cuenta');
      return false;
    }
  };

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
    void commitTreeChange((prev) => updatePersonRecord(prev, id, updates), 'Perfil actualizado');
  };

  const handleDeletePerson = (id: string) => {
    const name = getFullName(treeData.people[id]);
    void commitTreeChange(
      (prev) => deletePersonRecord(prev, id),
      `Se eliminó a ${name}`,
      {
        onAfterApply: (next) => {
          if (focusPersonId === id) {
            setFocusPersonId(next.meta.rootPersonId);
          }
          setSelectedPersonId(undefined);
        },
      }
    );
  };

  const handleUpdateFamily = (familyId: string, updates: Partial<Family>) => {
    void commitTreeChange(
      (prev) => updateFamilyRecord(prev, familyId, updates),
      'Datos de unión guardados'
    );
  };

  const handleUnlinkRelation = (familyId: string, personId: string, role: 'partner' | 'child') => {
    void commitTreeChange(
      (prev) => unlinkFromFamily(prev, familyId, personId, role),
      'Relación desvinculada'
    );
  };

  const handleCreateNewPerson = (
    partial: Partial<Person> & { firstName: string },
    targetPersonId?: string,
    role?: RelativeRoleToAdd
  ) => {
    const newId = nextId('I', treeData.people);
    void commitTreeChange(
      (prev) => {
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
      },
      'Persona agregada al árbol',
      {
        onAfterApply: () => {
          setModalState({ open: false });
          setSelectedPersonId(newId);
          if (!focusPersonId) setFocusPersonId(newId);
        },
      }
    );
  };

  const handleLinkExisting = (
    existingPersonId: string,
    targetPersonId: string,
    role: RelativeRoleToAdd
  ) => {
    void commitTreeChange(
      (prev) => {
        if (role === 'father' || role === 'mother') {
          return linkParent(prev, targetPersonId, existingPersonId);
        }
        if (role === 'spouse') {
          return linkSpouse(prev, targetPersonId, existingPersonId);
        }
        return linkChild(prev, targetPersonId, existingPersonId);
      },
      'Relación vinculada',
      {
        onAfterApply: () => setModalState({ open: false }),
      }
    );
  };

  const handleReplaceTree = (next: FamilyTreeData, message: string) => {
    void commitTreeChange(() => next, message, {
      forceReplace: true,
      onAfterApply: (applied) => {
        const root = applied.meta.rootPersonId || Object.keys(applied.people)[0];
        setFocusPersonId(root);
        setSelectedPersonId(undefined);
        setActiveView('tree');
      },
    });
  };

  const handleMergeTree = (incoming: FamilyTreeData) => {
    void commitTreeChange(
      (prev) => mergeTreeData(prev, incoming),
      `Se fusionaron ${Object.keys(incoming.people).length} personas`,
      {
        forceReplace: true,
        onAfterApply: () => setActiveView('tree'),
      }
    );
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
  ): Promise<boolean> => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return false;

    const existingDocs = treeDataRef.current.documents || {};
    const targetId =
      docInput.id && existingDocs[docInput.id]
        ? docInput.id
        : docInput.id || nextId('S', existingDocs);

    const saved = await commitTreeChange(
      (prev) => upsertDocument(prev, { ...docInput, id: targetId }, target).data,
      docInput.id ? 'Documento actualizado' : 'Documento adjuntado'
    );

    if (saved && blob) {
      await saveDocumentBlob(targetId, blob);
    }

    return saved;
  };

  const handleLinkDocument = (docId: string, target: DocumentTargetRef) => {
    void commitTreeChange(
      (prev) => linkDocumentToTarget(prev, docId, target),
      'Documento vinculado'
    );
  };

  const handleDeleteDocument = async (docId: string) => {
    const deleted = await commitTreeChange(
      (prev) => deleteDocumentRecord(prev, docId),
      'Documento eliminado'
    );
    if (deleted) {
      await deleteDocumentBlob(docId);
    }
  };

  const handleAddPersonEvent = (personId: string, event: Omit<PersonEvent, 'id'>) => {
    void commitTreeChange(
      (prev) => addPersonEvent(prev, personId, event).data,
      'Hito registrado'
    );
  };

  const handleDeletePersonEvent = (personId: string, eventId: string) => {
    void commitTreeChange(
      (prev) => deletePersonEvent(prev, personId, eventId),
      'Hito eliminado'
    );
  };

  const handleSavePlaceCoords = (placeKey: string, coords: GeoCoords) => {
    void commitTreeChange(
      (prev) => setPlaceCoords(prev, placeKey, coords),
      'Ubicación guardada en el mapa'
    );
  };

  const commitTitleEdit = () => {
    const clean = titleDraft.trim();
    if (clean && clean !== treeData.meta.title) {
      void commitTreeChange(
        (prev) => ({
          ...prev,
          meta: { ...prev.meta, title: clean, updatedAt: new Date().toISOString() },
        }),
        'Nombre del árbol actualizado'
      );
    }
    setEditingTitle(false);
  };

  const statusLabel =
    syncStatus === 'preview'
      ? 'Vista previa'
      : syncStatus === 'loading'
        ? 'Cargando...'
        : syncStatus === 'saving'
          ? 'Guardando...'
          : syncStatus === 'synced'
            ? 'Sincronizado'
            : 'Error al sincronizar';

  const userInitial = (user?.displayName || user?.email || 'U').trim().charAt(0).toUpperCase();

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
                  <span
                    className={`save-dot ${syncStatus === 'error' ? 'save-dot-error' : syncStatus === 'preview' ? 'save-dot-preview' : ''}`}
                  />{' '}
                  {statusLabel}
                </span>
              </span>
            </div>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Secciones principales">
          <button
            id="nav-tree"
            className={`nav-tab ${activeView === 'tree' ? 'active' : ''}`}
            onClick={() => setActiveView('tree')}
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

          {user ? (
            <div className="auth-user-chip" title={user.email || user.displayName || 'Sesión iniciada'}>
              {user.photoURL ? (
                <img src={user.photoURL} alt="" className="auth-avatar" referrerPolicy="no-referrer" />
              ) : (
                <span className="auth-avatar auth-avatar-fallback" aria-hidden="true">
                  {userInitial}
                </span>
              )}
              <button
                id="btn-signout"
                type="button"
                className="btn-icon auth-signout-btn"
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
                onClick={() => void handleSignOut()}
              >
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <button
              id="btn-google-signin"
              type="button"
              className="btn btn-secondary btn-auth"
              aria-label="Iniciar sesión con Google"
              onClick={() => void handleManualSignIn()}
            >
              <LogIn size={14} />
              <span className="auth-btn-label">Entrar</span>
            </button>
          )}

          <button
            id="btn-new-person"
            className="btn btn-primary"
            aria-label="Agregar persona"
            onClick={() => setModalState({ open: true })}
          >
            <UserPlus size={15} />
            <span className="add-btn-label">Agregar</span>
          </button>
        </div>
      </header>

      {authFallback && (
        <div className="auth-fallback-banner" role="alert">
          <span>{authFallback.message}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <a
              href={authFallback.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm"
            >
              <ExternalLink size={13} /> Abrir en el navegador para iniciar sesión
            </a>
            <button
              type="button"
              className="btn-icon"
              aria-label="Cerrar aviso"
              onClick={() => setAuthFallback(null)}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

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
            isSignedIn={Boolean(user)}
            userEmail={user?.email}
            onSignIn={() => void handleManualSignIn()}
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
