import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Download,
  FileJson,
  FileSpreadsheet,
  LogIn,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { FamilyTreeData, GedcomImportSummary } from '../types/genealogy';
import { exportGedcom, parseGedcom } from '../services/gedcom';
import { downloadTextFile } from '../services/storage';

interface ImportExportViewProps {
  data: FamilyTreeData;
  isSignedIn: boolean;
  userEmail?: string | null;
  onSignIn: () => void;
  onReplaceTree: (next: FamilyTreeData, message: string) => void;
  onMergeTree: (incoming: FamilyTreeData) => void;
  onLoadSample: () => void;
  onCreateEmpty: () => void;
}

export const ImportExportView: React.FC<ImportExportViewProps> = ({
  data,
  isSignedIn,
  userEmail,
  onSignIn,
  onReplaceTree,
  onMergeTree,
  onLoadSample,
  onCreateEmpty,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<GedcomImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const processFile = async (file: File) => {
    setError(null);
    setPreview(null);
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text) as FamilyTreeData;
        if (!parsed || !parsed.people || !parsed.families) {
          throw new Error('El archivo JSON no tiene el formato de respaldo de Linaje.');
        }
        const peopleCount = Object.keys(parsed.people).length;
        const familiesCount = Object.keys(parsed.families).length;
        setPreview({
          data: parsed,
          peopleCount,
          familiesCount,
          warnings: [],
          sourceName: 'Respaldo JSON de Linaje',
        });
      } else {
        const summary = parseGedcom(text, file.name);
        setPreview(summary);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No pudimos leer el archivo. Asegurate de subir un archivo .ged (GEDCOM) o .json.'
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleExportGedcom = () => {
    const slug = (data.meta.title || 'arbol-genealogico')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const ged = exportGedcom(data);
    downloadTextFile(`${slug || 'arbol-genealogico'}.ged`, ged, 'text/plain;charset=utf-8');
  };

  const handleExportJson = () => {
    const json = JSON.stringify(data, null, 2);
    downloadTextFile('family-tree.json', json, 'application/json;charset=utf-8');
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Importar desde MyHeritage y respaldos</h1>
            <p className="page-subtitle">
              Traé tu árbol actual en segundos mediante GEDCOM (<code>.ged</code>), guardalo en tu
              cuenta y descargá copias de seguridad cuando quieras.
            </p>
          </div>
        </div>

        <div className="io-grid">
          {/* Left: Import Card */}
          <div className="surface-card">
            <h2>Importar archivo GEDCOM o respaldo JSON</h2>
            <p style={{ margin: '4px 0 0', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              Compatible con exportaciones de MyHeritage, Ancestry, FamilySearch, Gramps y respaldos{' '}
              <code>.json</code> de Linaje.
            </p>

            <div
              id="gedcom-dropzone"
              className={`dropzone ${dragActive ? 'drag-active' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
            >
              <Upload size={26} style={{ color: 'var(--accent-forest)', marginBottom: 8 }} />
              <div style={{ fontWeight: 600, fontSize: 15 }}>
                Arrastrá tu archivo <code>.ged</code> o <code>.json</code> aquí
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                o hacé clic para elegirlo desde tu computadora
              </div>
              <input
                ref={fileInputRef}
                id="gedcom-file-input"
                type="file"
                accept=".ged,.gedcom,.json,text/plain,application/json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            </div>

            {error && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            {preview && (
              <div id="import-preview-box" className="preview-box">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <CheckCircle2 size={17} style={{ color: 'var(--accent-forest)' }} />
                  <span>Archivo listo para importar: {preview.data.meta.title}</span>
                </div>

                <div className="stat-strip">
                  <div className="stat-item">
                    <span className="stat-num">{preview.peopleCount}</span>
                    <span className="stat-lbl">Personas</span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-num">{preview.familiesCount}</span>
                    <span className="stat-lbl">Familias</span>
                  </div>
                  {preview.earliestYear && (
                    <div className="stat-item">
                      <span className="stat-num">
                        {preview.earliestYear}–{preview.latestYear || '?'}
                      </span>
                      <span className="stat-lbl">Rango histórico</span>
                    </div>
                  )}
                </div>

                {preview.warnings.map((w, i) => (
                  <div key={i} className="alert-banner alert-info">
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{w}</span>
                  </div>
                ))}

                <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                  <button
                    id="btn-confirm-replace-tree"
                    className="btn btn-primary"
                    onClick={() => {
                      onReplaceTree(
                        preview.data,
                        `Árbol importado (${preview.peopleCount} personas)`
                      );
                      setPreview(null);
                    }}
                  >
                    Reemplazar árbol actual
                  </button>
                  <button
                    id="btn-confirm-merge-tree"
                    className="btn btn-secondary"
                    onClick={() => {
                      onMergeTree(preview.data);
                      setPreview(null);
                    }}
                  >
                    Fusionar con el actual
                  </button>
                </div>
              </div>
            )}

            <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                ¿Cómo exportar tu árbol desde MyHeritage?
              </div>
              <ol className="steps-list">
                <li>
                  Ingresá a tu sitio familiar en <strong>MyHeritage</strong>.
                </li>
                <li>
                  En el menú superior, entrá a <strong>Árbol genealógico → Administrar árboles</strong>.
                </li>
                <li>
                  Hacé clic en <strong>Exportar a GEDCOM</strong> al costado de tu árbol y descargá
                  el archivo <code>.ged</code> (también te llega el enlace por correo).
                </li>
                <li>
                  Subí ese archivo <code>.ged</code> acá arriba y guardalo de forma privada en tu
                  cuenta.
                </li>
              </ol>
            </div>
          </div>

          {/* Right: Export & Sync Card */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="surface-card">
              <h2>Exportar y respaldar tu árbol</h2>
              <p style={{ margin: '4px 0 16px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                Cuando iniciás sesión con Google, tus cambios se guardan automáticamente en tu
                cuenta privada. También podés descargar copias en cualquier momento:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button
                  id="btn-export-gedcom"
                  className="btn btn-primary io-export-btn"
                  onClick={handleExportGedcom}
                >
                  <FileSpreadsheet size={17} />
                  <span>Descargar GEDCOM estándar (.ged)</span>
                  <Download size={14} style={{ marginLeft: 'auto', opacity: 0.8 }} />
                </button>

                <button
                  id="btn-export-json"
                  className="btn btn-secondary io-export-btn"
                  onClick={handleExportJson}
                >
                  <FileJson size={17} />
                  <span>Descargar respaldo completo con fotos (.json)</span>
                  <Download size={14} style={{ marginLeft: 'auto', opacity: 0.7 }} />
                </button>
              </div>
            </div>

            <div className="surface-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cloud size={18} style={{ color: 'var(--accent-forest)' }} />
                <h2 style={{ margin: 0 }}>Tu árbol sincronizado</h2>
              </div>
              {isSignedIn ? (
                <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
                  Tu cuenta está conectada{userEmail ? ` (${userEmail})` : ''}. Cada cambio en
                  personas, familias, mapa y referencias documentales se sincroniza de forma privada
                  en todos tus dispositivos. Los archivos escaneados que subas desde esta pantalla se
                  conservan localmente en este navegador o mediante enlace externo.
                </p>
              ) : (
                <>
                  <p style={{ margin: '8px 0 14px', fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
                    Podés explorar libremente el árbol de ejemplo. Al iniciar sesión con Google, tus
                    cambios y tu archivo importado desde MyHeritage quedan guardados de forma
                    privada para acceder desde cualquier dispositivo.
                  </p>
                  <button
                    id="btn-io-google-signin"
                    className="btn btn-primary btn-sm"
                    onClick={onSignIn}
                  >
                    <LogIn size={14} /> Iniciar sesión con Google
                  </button>
                </>
              )}
            </div>

            <div className="surface-card">
              <h2 style={{ fontSize: 17 }}>Opciones de inicio</h2>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button id="btn-load-sample" className="btn btn-secondary btn-sm" onClick={onLoadSample}>
                  <Sparkles size={13} /> Cargar árbol de ejemplo
                </button>
                <button id="btn-create-empty" className="btn btn-ghost btn-sm" onClick={onCreateEmpty}>
                  <RefreshCw size={13} /> Empezar árbol en blanco
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
