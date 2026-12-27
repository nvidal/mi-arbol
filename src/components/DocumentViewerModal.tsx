import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  ExternalLink,
  FileText,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentCategory,
  DocumentTargetRef,
  EvidenceDocument,
  FamilyTreeData,
} from '../types/genealogy';
import { loadDocumentBlob, prepareDocumentBlob } from '../services/storage';
import { formatDisplayDate } from '../utils/dates';
import { DOCUMENT_CATEGORIES, getDocumentLinks } from '../utils/mapData';

interface DocumentViewerModalProps {
  data: FamilyTreeData;
  mode: 'view' | 'create';
  docId?: string;
  target?: DocumentTargetRef;
  defaultCategory?: DocumentCategory;
  defaultTitle?: string;
  onClose: () => void;
  onSaveDocument: (
    docInput: Partial<EvidenceDocument> & { title: string; category: DocumentCategory },
    target?: DocumentTargetRef,
    blob?: Blob
  ) => Promise<boolean | void>;
  onLinkExisting: (docId: string, target: DocumentTargetRef) => void;
  onDeleteDocument: (docId: string) => Promise<void>;
  onSelectPerson: (personId: string) => void;
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({
  data,
  mode,
  docId,
  target,
  defaultCategory = 'birth_cert',
  defaultTitle = '',
  onClose,
  onSaveDocument,
  onLinkExisting,
  onDeleteDocument,
  onSelectPerson,
}) => {
  const existingDoc = docId ? data.documents?.[docId] : undefined;
  const allDocs = useMemo(() => Object.values(data.documents || {}), [data.documents]);

  const [panelMode, setPanelMode] = useState<'view' | 'edit' | 'link'>(
    mode === 'create' || !existingDoc ? 'edit' : 'view'
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  // Form fields
  const [title, setTitle] = useState(existingDoc?.title || defaultTitle);
  const [category, setCategory] = useState<DocumentCategory>(
    existingDoc?.category || defaultCategory
  );
  const [date, setDate] = useState(existingDoc?.date || '');
  const [place, setPlace] = useState(existingDoc?.place || '');
  const [archiveRef, setArchiveRef] = useState(existingDoc?.archiveRef || '');
  const [externalUrl, setExternalUrl] = useState(existingDoc?.externalUrl || '');
  const [transcription, setTranscription] = useState(existingDoc?.transcription || '');
  const [pendingBlob, setPendingBlob] = useState<{
    blob: Blob;
    mimeType: string;
    fileName: string;
    fileSize: number;
  } | null>(null);
  const [linkQuery, setLinkQuery] = useState('');

  // Local object URL for blob viewing
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blobLoading, setBlobLoading] = useState(
    Boolean(existingDoc && existingDoc.storageKind === 'indexeddb')
  );

  // Image zoom & pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!existingDoc || existingDoc.storageKind !== 'indexeddb') return;
    let active = true;
    let createdUrl: string | null = null;
    loadDocumentBlob(existingDoc.id)
      .then((blob) => {
        if (!active) return;
        if (blob) {
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);
        } else {
          setBlobUrl(null);
        }
      })
      .finally(() => {
        if (active) setBlobLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [existingDoc]);

  const docLinks = useMemo(
    () => (existingDoc ? getDocumentLinks(data, existingDoc.id) : []),
    [data, existingDoc]
  );

  const linkCandidates = useMemo(() => {
    const q = linkQuery.trim().toLowerCase();
    return allDocs.filter(
      (d) =>
        !q ||
        d.title.toLowerCase().includes(q) ||
        (d.archiveRef || '').toLowerCase().includes(q) ||
        DOCUMENT_CATEGORIES[d.category].label.toLowerCase().includes(q)
    );
  }, [allDocs, linkQuery]);

  const resolvedFileUrl = blobUrl || existingDoc?.externalUrl || undefined;
  const isImage =
    Boolean(existingDoc?.mimeType?.startsWith('image/')) ||
    Boolean(existingDoc?.externalUrl && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(existingDoc.externalUrl));
  const isPdf =
    existingDoc?.mimeType === 'application/pdf' ||
    Boolean(existingDoc?.externalUrl && /\.pdf(\?|$)/i.test(existingDoc.externalUrl));

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    if (file.size > 15 * 1024 * 1024) {
      setFileError('El archivo supera el límite recomendado de 15 MB para almacenamiento local.');
      e.target.value = '';
      return;
    }
    try {
      const prepared = await prepareDocumentBlob(file);
      setPendingBlob(prepared);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'No se pudo procesar el archivo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const hasExternal = externalUrl.trim().length > 0;
      const storageKind: EvidenceDocument['storageKind'] = pendingBlob
        ? 'indexeddb'
        : existingDoc?.storageKind === 'indexeddb'
          ? 'indexeddb'
          : hasExternal
            ? 'external'
            : existingDoc?.storageKind || 'none';

      const result = await onSaveDocument(
        {
          id: existingDoc?.id,
          title: title.trim(),
          category,
          date: date.trim() || undefined,
          place: place.trim() || undefined,
          archiveRef: archiveRef.trim() || undefined,
          externalUrl: externalUrl.trim() || undefined,
          transcription: transcription.trim() || undefined,
          storageKind,
          mimeType: pendingBlob?.mimeType ?? existingDoc?.mimeType,
          fileName: pendingBlob?.fileName ?? existingDoc?.fileName,
          fileSize: pendingBlob?.fileSize ?? existingDoc?.fileSize,
        },
        target,
        pendingBlob?.blob
      );
      if (result !== false) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const catMeta = DOCUMENT_CATEGORIES[existingDoc?.category || category];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="document-viewer-modal"
        className="modal-card doc-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="doc-modal-title"
      >
        <div className="modal-header" style={{ alignItems: 'flex-start', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
              <span className={`doc-badge doc-tone-${catMeta.tone}`}>
                {catMeta.label}
              </span>
              {existingDoc?.date && (
                <span className="doc-date-mono">{formatDisplayDate(existingDoc.date)}</span>
              )}
              {existingDoc?.storageKind === 'indexeddb' && (
                <span className="doc-storage-pill">Archivo local</span>
              )}
              {existingDoc?.storageKind === 'r2' && (
                <span className="doc-storage-pill">Archivo en línea</span>
              )}
            </div>
            <h2 id="doc-modal-title" style={{ lineHeight: 1.25 }}>
              {panelMode === 'view' && existingDoc
                ? existingDoc.title
                : existingDoc
                  ? 'Editar documento'
                  : 'Adjuntar documento o fuente'}
            </h2>
          </div>
          <button
            id="btn-close-doc-modal"
            className="btn-icon"
            onClick={onClose}
            aria-label="Cerrar visor de documento"
          >
            <X size={16} />
          </button>
        </div>

        {/* Toggle between New & Link Existing when attaching a document to a specific target */}
        {!existingDoc && target && allDocs.length > 0 && (
          <div className="segmented-control" style={{ marginBottom: 16, width: '100%' }}>
            <button
              type="button"
              id="doc-tab-new"
              className={`segmented-btn ${panelMode === 'edit' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setPanelMode('edit')}
            >
              Nuevo documento
            </button>
            <button
              type="button"
              id="doc-tab-link"
              className={`segmented-btn ${panelMode === 'link' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setPanelMode('link')}
            >
              Vincular existente ({allDocs.length})
            </button>
          </div>
        )}

        {panelMode === 'view' && existingDoc && (
          <div className="doc-view-body">
            {/* Reference & Place Metadata */}
            {(existingDoc.archiveRef || existingDoc.place || existingDoc.fileName) && (
              <div className="doc-meta-box">
                {existingDoc.archiveRef && (
                  <div className="doc-meta-row">
                    <strong>Referencia de archivo:</strong> {existingDoc.archiveRef}
                  </div>
                )}
                {existingDoc.place && (
                  <div className="doc-meta-row">
                    <strong>Lugar:</strong> {existingDoc.place}
                  </div>
                )}
                {existingDoc.fileName && (
                  <div className="doc-meta-row">
                    <strong>Archivo:</strong> {existingDoc.fileName}
                    {existingDoc.fileSize ? ` (${formatFileSize(existingDoc.fileSize)})` : ''}
                  </div>
                )}
              </div>
            )}

            {/* File / Scan Viewer */}
            {blobLoading ? (
              <div className="doc-placeholder-box">Cargando documento…</div>
            ) : resolvedFileUrl && isImage ? (
              <div className="doc-image-viewer">
                <div className="doc-image-toolbar">
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 28, height: 28 }}
                    aria-label="Alejar imagen"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  >
                    <Minus size={14} />
                  </button>
                  <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 28, height: 28 }}
                    aria-label="Acercar imagen"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  >
                    <Plus size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 28, height: 28 }}
                    aria-label="Restablecer vista"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
                <div
                  className="doc-zoom-stage"
                  onPointerDown={(e) => {
                    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
                    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!dragRef.current) return;
                    setPan({
                      x: dragRef.current.px + (e.clientX - dragRef.current.x),
                      y: dragRef.current.py + (e.clientY - dragRef.current.y),
                    });
                  }}
                  onPointerUp={() => {
                    dragRef.current = null;
                  }}
                  onPointerCancel={() => {
                    dragRef.current = null;
                  }}
                >
                  <img
                    src={resolvedFileUrl}
                    alt={existingDoc.title}
                    draggable={false}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    }}
                  />
                </div>
              </div>
            ) : resolvedFileUrl && isPdf ? (
              <div className="doc-pdf-wrap">
                <iframe
                  title={existingDoc.title}
                  src={resolvedFileUrl}
                  className="doc-pdf-frame"
                />
                <a
                  href={resolvedFileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                  style={{ alignSelf: 'flex-start', marginTop: 8 }}
                >
                  <ExternalLink size={13} /> Abrir PDF en pestaña nueva
                </a>
              </div>
            ) : null}

            {/* External non-image/non-pdf link */}
            {existingDoc.externalUrl && (
              <a
                href={existingDoc.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                style={{ alignSelf: 'flex-start' }}
              >
                <ExternalLink size={14} /> Abrir fuente externa
              </a>
            )}

            {/* Archival Transcription Sheet */}
            {existingDoc.transcription ? (
              <div className="doc-archival-sheet">
                <div className="doc-sheet-header">Transcripción y notas documentales</div>
                <p className="doc-sheet-body">{existingDoc.transcription}</p>
              </div>
            ) : !resolvedFileUrl ? (
              <div className="doc-placeholder-box">
                <FileText size={22} style={{ color: 'var(--ink-muted)' }} />
                <div>Aún no adjuntaste una imagen escaneada, PDF o transcripción.</div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPanelMode('edit')}
                >
                  <Upload size={13} /> Adjuntar archivo o enlace
                </button>
              </div>
            ) : null}

            {/* Cross-references */}
            {docLinks.length > 0 && (
              <div>
                <h3 className="drawer-section-title" style={{ marginTop: 4 }}>
                  Respalda estos hechos ({docLinks.length})
                </h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {docLinks.map((lk, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="doc-chip"
                      onClick={() => {
                        if (lk.personId) {
                          onSelectPerson(lk.personId);
                          onClose();
                        }
                      }}
                    >
                      <FileText size={12} /> {lk.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div>
                {!confirmDelete ? (
                  <button
                    type="button"
                    id="btn-doc-ask-delete"
                    className="btn btn-danger btn-sm"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={13} /> Eliminar
                  </button>
                ) : (
                  <button
                    type="button"
                    id="btn-doc-confirm-delete"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await onDeleteDocument(existingDoc.id);
                      onClose();
                    }}
                  >
                    Confirmar eliminación
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  id="btn-doc-edit"
                  className="btn btn-secondary"
                  onClick={() => setPanelMode('edit')}
                >
                  <Edit3 size={14} /> Editar
                </button>
                <button type="button" className="btn btn-primary" onClick={onClose}>
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        )}

        {panelMode === 'link' && target && (
          <div className="form-stack">
            <div className="field">
              <label htmlFor="doc-link-search">Buscar en documentos existentes</label>
              <input
                id="doc-link-search"
                autoFocus
                placeholder="Ej: Vapor Massilia, partida..."
                value={linkQuery}
                onChange={(e) => setLinkQuery(e.target.value)}
              />
            </div>
            <div style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {linkCandidates.length === 0 ? (
                <p style={{ margin: '8px 0', color: 'var(--ink-muted)', fontSize: 13 }}>
                  No hay documentos que coincidan.
                </p>
              ) : (
                linkCandidates.map((doc) => (
                  <div key={doc.id} className="relation-chip">
                    <div style={{ minWidth: 0 }}>
                      <div className="relation-name">{doc.title}</div>
                      <div className="relation-meta">
                        {DOCUMENT_CATEGORIES[doc.category].shortLabel}
                        {doc.date ? ` · ${formatDisplayDate(doc.date)}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        onLinkExisting(doc.id, target);
                        onClose();
                      }}
                    >
                      <Link2 size={13} /> Vincular
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {panelMode === 'edit' && (
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="doc-title-input">Título del documento *</label>
              <input
                id="doc-title-input"
                autoFocus
                placeholder="Ej: Partida de nacimiento — Montevideo, 1912"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="doc-category-select">Categoría</label>
                <select
                  id="doc-category-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                >
                  {(Object.keys(DOCUMENT_CATEGORIES) as DocumentCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {DOCUMENT_CATEGORIES[key].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="doc-date-input">Fecha del documento</label>
                <input
                  id="doc-date-input"
                  placeholder="Ej: 14 oct 1937"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="doc-place-input">Lugar</label>
                <input
                  id="doc-place-input"
                  placeholder="Puerto, ciudad o registro"
                  value={place}
                  onChange={(e) => setPlace(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="doc-archive-input">Referencia de archivo</label>
                <input
                  id="doc-archive-input"
                  placeholder="Ej: AGN, Libro 1937, Folio 114"
                  value={archiveRef}
                  onChange={(e) => setArchiveRef(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label>Archivo escaneado (Imagen o PDF — guardado en este navegador)</label>
              <div
                className="dropzone"
                style={{ marginTop: 4, padding: '16px 14px' }}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={18} style={{ color: 'var(--accent-forest)', marginBottom: 4 }} />
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {pendingBlob
                    ? `${pendingBlob.fileName} (${formatFileSize(pendingBlob.fileSize)})`
                    : existingDoc?.fileName
                      ? `Reemplazar archivo (${existingDoc.fileName})`
                      : 'Seleccionar imagen (.jpg, .png, .webp) o .pdf'}
                </div>
                <input
                  ref={fileInputRef}
                  id="doc-file-input"
                  type="file"
                  accept="image/*,.pdf,application/pdf"
                  style={{ display: 'none' }}
                  onChange={handleFilePick}
                />
              </div>
              {fileError && (
                <div className="alert-banner alert-error" style={{ marginTop: 6 }}>
                  {fileError}
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="doc-url-input">Enlace externo (FamilySearch, CEMLA, Drive u otro)</label>
              <input
                id="doc-url-input"
                type="url"
                placeholder="https://..."
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="doc-transcription-input">Transcripción / notas</label>
              <textarea
                id="doc-transcription-input"
                placeholder="Transcribí los nombres, edades, puertos, barco o datos relevantes del acta..."
                value={transcription}
                onChange={(e) => setTranscription(e.target.value)}
              />
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => (existingDoc ? setPanelMode('view') : onClose())}
              >
                Cancelar
              </button>
              <button id="btn-doc-save" type="submit" className="btn btn-primary" disabled={saving}>
                <Check size={15} /> {saving ? 'Guardando...' : 'Guardar documento'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
