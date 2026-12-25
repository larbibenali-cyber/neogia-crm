import React, { useEffect, useRef, useState } from 'react';
import { FolderKanban, Plus, ChevronDown, ChevronUp, Download, Upload, Trash2, Pencil, Paperclip } from 'lucide-react';
import { api, downloadFile } from '../../lib/api';
import { Loading, EmptyState } from '../../components/ui';
import { useToast } from '../../lib/ToastContext';
import { useConfirm } from '../../lib/ConfirmContext';
import { formatDate, formatMoney } from '../../lib/format';
import ProjetFormModal, { STATUTS } from '../../components/ProjetFormModal';

// Nombre de jours facturables par mois, fixé par Larbi — sert de base à
// tous les calculs de rentabilité ci-dessous (ne pas rendre configurable
// sans son accord, c'est une hypothèse commerciale volontairement simple).
const JOURS_PAR_MOIS = 18;

const STATUT_BADGE = {
  en_cours: 'bg-emerald-50 text-emerald-600',
  termine: 'bg-slate2-100 text-slate2-500',
  suspendu: 'bg-amber-50 text-amber-600',
};

function dureeEnMois(valeur, unite) {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  const v = Number(valeur);
  if (Number.isNaN(v)) return null;
  if (unite === 'jours') return v / JOURS_PAR_MOIS;
  if (unite === 'ans') return v * 12;
  return v;
}

// Calcule la rentabilité du projet à partir du prix de vente/achat journaliers
// et de la durée prévisionnelle (estimée par le client). Toute valeur absente
// (prix non renseigné, durée non renseignée) rend le résultat correspondant
// `null` plutôt que 0, pour ne jamais afficher un chiffre trompeur.
function computeRentabilite(p) {
  const prixVente = p.prix_vente !== null && p.prix_vente !== undefined ? Number(p.prix_vente) : null;
  const prixAchat = p.prix_achat !== null && p.prix_achat !== undefined ? Number(p.prix_achat) : null;
  const margeJournaliere = (prixVente !== null && prixAchat !== null) ? prixVente - prixAchat : null;
  // Taux de rentabilité = marge brute rapportée au prix de vente (marge / prix de vente),
  // exprimé en %. Ne se calcule que si prix de vente et prix d'achat sont tous deux
  // renseignés et le prix de vente n'est pas nul.
  const tauxRentabilite = (margeJournaliere !== null && prixVente) ? (margeJournaliere / prixVente) * 100 : null;
  const caMensuel = prixVente !== null ? prixVente * JOURS_PAR_MOIS : null;
  const margeMensuelle = margeJournaliere !== null ? margeJournaliere * JOURS_PAR_MOIS : null;
  const moisPrevisionnel = dureeEnMois(p.duree_previsionnelle_valeur, p.duree_previsionnelle_unite);
  const caProjete = (caMensuel !== null && moisPrevisionnel !== null) ? caMensuel * moisPrevisionnel : null;
  const margeProjetee = (margeMensuelle !== null && moisPrevisionnel !== null) ? margeMensuelle * moisPrevisionnel : null;
  return { margeJournaliere, tauxRentabilite, caMensuel, margeMensuelle, moisPrevisionnel, caProjete, margeProjetee };
}

function dureeLabel(valeur, unite) {
  if (valeur === null || valeur === undefined || valeur === '') return '—';
  const unitLabel = unite === 'jours' ? (valeur > 1 ? 'jours' : 'jour') : unite === 'ans' ? (valeur > 1 ? 'ans' : 'an') : (valeur > 1 ? 'mois' : 'mois');
  return `${valeur} ${unitLabel}`;
}

export default function ProjetsList() {
  const [projets, setProjets] = useState(null);
  const [error, setError] = useState(null);
  const [modalState, setModalState] = useState({ open: false, projet: null });
  const [expanded, setExpanded] = useState(null);
  const toast = useToast();
  const confirm = useConfirm();

  const load = () => {
    api.get('/projets').then(setProjets).catch((e) => setError(e.message || 'Impossible de charger les projets.'));
  };
  useEffect(() => { load(); }, []);

  const deleteProjet = async (p) => {
    if (!(await confirm({
      title: 'Supprimer ce projet ?',
      danger: true,
      message: `Le projet "${p.intitule}" et ses documents seront définitivement supprimés.`,
    }))) return;
    try {
      await api.del(`/projets/${p.id}`);
      toast('Projet supprimé.', 'success');
      load();
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-heading font-semibold text-slate2-900 flex items-center gap-2">
            <FolderKanban size={22} className="text-brand" /> Projets
          </h1>
          <p className="text-slate2-500 text-sm mt-1">
            Missions démarrées par vos consultants : rentabilité et documents contractuels.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setModalState({ open: true, projet: null })}>
          <Plus size={14} /> Nouveau projet
        </button>
      </div>

      {error && <EmptyState title="Impossible de charger les projets" description={error} />}
      {!error && !projets && <Loading />}
      {!error && projets && projets.length === 0 && (
        <EmptyState icon={FolderKanban} title="Aucun projet" description="Créez un premier projet pour une mission qui a démarré." />
      )}

      {!error && projets && projets.length > 0 && (
        <div className="space-y-3">
          {projets.map((p) => (
            <ProjetCard
              key={p.id}
              projet={p}
              open={expanded === p.id}
              onToggle={() => setExpanded(expanded === p.id ? null : p.id)}
              onEdit={() => setModalState({ open: true, projet: p })}
              onDelete={() => deleteProjet(p)}
              onChanged={load}
            />
          ))}
        </div>
      )}

      <ProjetFormModal
        open={modalState.open}
        projet={modalState.projet}
        onClose={() => setModalState({ open: false, projet: null })}
        onSaved={load}
      />
    </div>
  );
}

function ProjetCard({ projet: p, open, onToggle, onEdit, onDelete, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const fileInput = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [documents, setDocuments] = useState(null);
  const r = computeRentabilite(p);

  const loadDocuments = () => {
    api.get(`/projets/${p.id}`).then((d) => setDocuments(d.documents || [])).catch(() => setDocuments([]));
  };

  useEffect(() => {
    if (open && documents === null) loadDocuments();
  }, [open]);

  const uploadDocuments = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setUploading(true);
    const fd = new FormData();
    files.forEach((f) => fd.append('documents', f));
    try {
      await api.post(`/projets/${p.id}/documents`, fd);
      toast(files.length > 1 ? `${files.length} documents déposés.` : 'Document déposé.', 'success');
      loadDocuments();
    } catch (err) {
      toast(err.message, 'error');
    } finally { setUploading(false); }
  };

  const download = async (doc) => {
    try {
      await downloadFile(`/projets/${p.id}/documents/${doc.id}/download`, doc.original_name);
    } catch (err) { toast(err.message, 'error'); }
  };

  const deleteDoc = async (doc) => {
    if (!(await confirm({ title: 'Supprimer ce document ?', danger: true, message: doc.original_name }))) return;
    try {
      await api.del(`/projets/${p.id}/documents/${doc.id}`);
      toast('Document supprimé.', 'success');
      loadDocuments();
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-3 cursor-pointer" onClick={onToggle}>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-heading font-semibold text-slate2-900">{p.intitule}</h3>
            <span className={`tech-tag ${STATUT_BADGE[p.statut] || STATUT_BADGE.en_cours}`}>
              {STATUTS.find((s) => s.value === p.statut)?.label || p.statut}
            </span>
          </div>
          <p className="text-sm text-slate2-500 mt-1">
            {p.consultant_prenom} {p.consultant_nom}
            {p.entreprise_nom ? ` — ${p.entreprise_nom}` : ''}
            {p.responsable_prenom || p.responsable_nom ? ` · Responsable client : ${[p.responsable_prenom, p.responsable_nom].filter(Boolean).join(' ')}` : ''}
            {p.date_debut ? ` · Début le ${formatDate(p.date_debut)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); onEdit(); }}><Pencil size={14} /></button>
          <button className="btn btn-ghost text-red-500" onClick={(e) => { e.stopPropagation(); onDelete(); }}><Trash2 size={14} /></button>
          <button className="btn btn-ghost">{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
        </div>
      </div>

      {open && (
        <div className="mt-4 pt-4 border-t border-slate2-100 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
            <Stat label="Prix de vente" value={p.prix_vente !== null ? `${formatMoney(p.prix_vente)}/j` : '—'} />
            <Stat label="Prix d'achat" value={p.prix_achat !== null ? `${formatMoney(p.prix_achat)}/j` : '—'} />
            <Stat label="Taux de rentabilité" value={r.tauxRentabilite !== null ? `${r.tauxRentabilite.toFixed(1)} %` : '—'} hint="Marge / prix de vente" />
            <Stat label="Durée validée" value={dureeLabel(p.duree_validee_valeur, p.duree_validee_unite)} />
            <Stat label="Durée prévisionnelle" value={dureeLabel(p.duree_previsionnelle_valeur, p.duree_previsionnelle_unite)} />
          </div>

          <div className="bg-brand-50/40 rounded-xl p-3 grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
            <Stat label="Rentabilité mensuelle" value={r.margeMensuelle !== null ? formatMoney(r.margeMensuelle) : '—'} highlight />
            <Stat label="CA prévisionnel" value={r.caProjete !== null ? formatMoney(r.caProjete) : '—'} highlight hint="Sur la durée prévisionnelle" />
            <Stat label="Rentabilité projetée" value={r.margeProjetee !== null ? formatMoney(r.margeProjetee) : '—'} highlight hint="Sur la durée prévisionnelle" />
          </div>

          {p.notes && <p className="text-sm text-slate2-600 whitespace-pre-wrap">{p.notes}</p>}

          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-medium text-slate2-700 flex items-center gap-1.5"><Paperclip size={14} /> Documents contractuels</h4>
              <button className="btn btn-ghost" disabled={uploading} onClick={() => fileInput.current?.click()}>
                <Upload size={13} /> {uploading ? 'Envoi...' : 'Ajouter'}
              </button>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { uploadDocuments(e.target.files); e.target.value = ''; }} />
            </div>
            {documents === null && <Loading label="Chargement..." />}
            {documents !== null && documents.length === 0 && (
              <p className="text-sm text-slate2-400">Aucun document pour le moment.</p>
            )}
            {documents !== null && documents.length > 0 && (
              <div className="space-y-1.5">
                {documents.map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between text-sm py-1.5 border-b border-slate2-50 last:border-0">
                    <span className="text-slate2-700 truncate">{doc.original_name}</span>
                    <div className="flex gap-1 shrink-0">
                      <button className="btn btn-ghost" onClick={() => download(doc)}><Download size={13} /></button>
                      <button className="btn btn-ghost text-red-500" onClick={() => deleteDoc(doc)}><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, highlight, hint }) {
  return (
    <div>
      <div className="text-xs text-slate2-400">{label}</div>
      <div className={highlight ? 'font-heading font-semibold text-brand-700' : 'text-slate2-800'}>{value}</div>
      {hint && <div className="text-[11px] text-slate2-400">{hint}</div>}
    </div>
  );
}
