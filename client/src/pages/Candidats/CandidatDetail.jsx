import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  ArrowLeft, Pencil, Archive, Mail, Phone, MapPin, UploadCloud, FileText, Download, Eye,
  Trash2, Sparkles, Briefcase, Target, Plus, CalendarClock,
} from 'lucide-react';
import { api } from '../../lib/api';
import { supabase } from '../../lib/supabaseClient';
import { Loading, EmptyState, Avatar, Modal, Field, Select } from '../../components/ui';
import StatusBadge from '../../components/StatusBadge';
import TechCloud from '../../components/TechCloud';
import CandidatFormModal from '../../components/CandidatFormModal';
import BesoinCombo from '../../components/BesoinCombo';
import EntretienDateModal from '../../components/EntretienDateModal';
import VoiceDictationButton from '../../components/VoiceDictationButton';
import { usePickLists } from '../../lib/PickListsContext';
import { useToast } from '../../lib/ToastContext';
import { useConfirm } from '../../lib/ConfirmContext';
import { formatDate } from '../../lib/format';

const ENTRETIEN_STATUTS = ['entretien_planifie', 'entretien_realise'];

export default function CandidatDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [candidat, setCandidat] = useState(null);
  const [tab, setTab] = useState('profil');
  const [editOpen, setEditOpen] = useState(false);
  const [positionOpen, setPositionOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [extraction, setExtraction] = useState(null);
  const [entretienFocusId, setEntretienFocusId] = useState(null);
  const [entretienModal, setEntretienModal] = useState({ open: false, positionnement: null, statut: null });
  const fileInput = useRef(null);
  const toast = useToast();
  const confirm = useConfirm();
  const { getOptions } = usePickLists();

  const [error, setError] = useState(null);
  const load = () => {
    setError(null);
    return api.get(`/candidats/${id}`).then(setCandidat).catch((e) => setError(e.message || 'Impossible de charger ce candidat.'));
  };
  useEffect(() => { load(); }, [id]);

  // Arrivée depuis la fiche d'un besoin après passage d'un positionnement au statut
  // « Entretien planifié / réalisé » : on est automatiquement redirigé ici sur
  // l'onglet Entretien, avec le positionnement concerné mis en avant.
  useEffect(() => {
    if (location.state?.tab) setTab(location.state.tab);
    if (location.state?.focusPositionId) setEntretienFocusId(location.state.focusPositionId);
  }, [location.state]);

  const updatePositionStatus = async (p, statut) => {
    if (ENTRETIEN_STATUTS.includes(statut)) {
      // On ouvre directement une fenêtre pour indiquer la date (et l'heure) de
      // l'entretien avant de valider le changement de statut, en un seul
      // aller-retour — cette date alimente ensuite le diagramme « Activité du
      // mois » du tableau de bord (barre « Entretiens planifiés »).
      setEntretienModal({ open: true, positionnement: p, statut });
      return;
    }
    await api.put(`/positionnements/${p.id}`, { statut });
    toast('Statut du positionnement mis à jour.', 'success');
    await load();
  };

  if (error) return <EmptyState title="Impossible de charger le candidat" description={error} />;
  if (!candidat) return <Loading />;

  // Positionnements concernés par un entretien : statut actuel « entretien
  // planifié/réalisé », ou ayant déjà une date/heure d'entretien renseignée
  // (conservés visibles même après un changement de statut ultérieur).
  const entretiens = candidat.positionnements.filter(
    (p) => ENTRETIEN_STATUTS.includes(p.statut) || p.date_entretien || p.heure_entretien
  );

  const archive = async () => {
    if (!(await confirm({ title: 'Archiver ce candidat ?', message: `${candidat.prenom} ${candidat.nom} sera archivé.`, confirmLabel: 'Archiver' }))) return;
    await api.del(`/candidats/${id}`);
    toast('Candidat archivé.', 'success');
    navigate('/candidats');
  };

  const MAX_CVS = 3;

  // Accepte un fichier unique (sélecteur classique) ou plusieurs à la fois
  // (glisser-déposer groupé), dans la limite de 3 CV au total par candidat.
  const uploadCv = async (fileOrFileList) => {
    const files = fileOrFileList instanceof FileList || Array.isArray(fileOrFileList)
      ? Array.from(fileOrFileList)
      : [fileOrFileList].filter(Boolean);
    if (files.length === 0) return;
    if (files.some((f) => f.type !== 'application/pdf')) {
      return toast('Seuls les fichiers PDF sont acceptés.', 'error');
    }
    const remaining = MAX_CVS - candidat.cvs.length;
    if (remaining <= 0) {
      return toast(`${MAX_CVS} CV maximum par candidat : supprimez-en un avant d'en ajouter un autre.`, 'error');
    }
    if (files.length > remaining) {
      return toast(`Vous ne pouvez ajouter que ${remaining} fichier(s) de plus (${MAX_CVS} CV maximum par candidat).`, 'error');
    }
    setUploading(true);
    const fd = new FormData();
    files.forEach((f) => fd.append('cv', f));
    try {
      const created = await api.post(`/candidats/${id}/cv`, fd);
      toast(created.length > 1 ? `${created.length} CV déposés avec succès.` : 'CV déposé avec succès.', 'success');
      load();
      const first = created[0];
      if (first) {
        const { suggestion, note } = await api.post(`/candidats/${id}/cv/${first.id}/extract`, {});
        setExtraction({ cvId: first.id, suggestion, note });
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally { setUploading(false); }
  };

  const deleteCv = async (cvId) => {
    if (!(await confirm({ title: 'Supprimer ce CV ?', danger: true, message: 'Le fichier sera définitivement supprimé.' }))) return;
    await api.del(`/candidats/${id}/cv/${cvId}`);
    toast('CV supprimé.', 'success');
    load();
  };

  const applyExtraction = async (fields) => {
    await api.put(`/candidats/${id}`, fields);
    toast('Fiche mise à jour à partir du CV.', 'success');
    setExtraction(null);
    load();
  };

  const downloadCv = async (cv) => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      const res = await fetch(`/api/candidats/${id}/cv/${cv.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Téléchargement impossible.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = cv.original_name || 'cv.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // Ouvre le CV dans un nouvel onglet pour consultation (le serveur renvoie déjà
  // Content-Disposition: inline) sans déclencher de téléchargement automatique
  // comme downloadCv le fait via l'attribut a.download.
  const openCv = async (cv) => {
    const win = window.open('', '_blank');
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      const res = await fetch(`/api/candidats/${id}/cv/${cv.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Impossible d'ouvrir le CV.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (win) {
        win.location.href = url;
      } else {
        toast('Autorisez les popups pour prévisualiser le CV, ou téléchargez-le.', 'error');
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      if (win) win.close();
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-slate2-500 hover:text-brand">
        <ArrowLeft size={14} /> Retour
      </button>

      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar prenom={candidat.prenom} nom={candidat.nom} size={56} />
            <div>
              <h1 className="text-xl font-heading font-semibold text-slate2-900">{candidat.prenom} {candidat.nom}</h1>
              <p className="text-slate2-500 text-sm">{candidat.intitule_profil || candidat.metier || 'Profil non renseigné'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <StatusBadge category="candidat_status" value={candidat.statut} />
            <button className="btn btn-primary" onClick={() => setPositionOpen(true)}><Target size={14} /> Positionner sur un besoin</button>
            <button className="btn btn-secondary" onClick={() => setEditOpen(true)}><Pencil size={14} /> Modifier</button>
            <button className="btn btn-danger" onClick={archive}><Archive size={14} /> Archiver</button>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 mt-5 pt-5 border-t border-slate2-100 text-sm">
          <InfoRow icon={Mail} value={candidat.email} href={candidat.email ? `mailto:${candidat.email}` : null} />
          <InfoRow icon={Phone} value={candidat.telephone} href={candidat.telephone ? `tel:${candidat.telephone}` : null} />
          <InfoRow icon={MapPin} value={candidat.localisation} />
        </div>
        <div className="grid sm:grid-cols-4 gap-3 mt-4 text-xs text-slate2-500">
          <div>Métier : <span className="text-slate2-700">{candidat.metier || '—'}</span></div>
          <div>Expérience : <span className="text-slate2-700">{candidat.annees_experience ?? '—'} an(s)</span></div>
          <div>Disponibilité : <span className="text-slate2-700">{candidat.disponibilite || '—'} {candidat.disponibilite_date ? `(${formatDate(candidat.disponibilite_date)})` : ''}</span></div>
          <div>TJM : <span className="text-slate2-700">{candidat.tjm ? `${candidat.tjm} €` : '—'}</span></div>
          <div>Mobilité : <span className="text-slate2-700">{candidat.mobilite || '—'}</span></div>
          <div>Anglais : <span className="text-slate2-700">{candidat.niveau_anglais || '—'}</span></div>
          <div>Secteurs : <span className="text-slate2-700">{candidat.secteurs || '—'}</span></div>
          <div>Source : <span className="text-slate2-700">{candidat.source || '—'}</span></div>
        </div>
        {candidat.competences_principales && <p className="text-sm text-slate2-600 mt-3">{candidat.competences_principales}</p>}
        {candidat.notes && <div className="mt-3 p-3 bg-slate2-50 rounded-xl text-sm text-slate2-700 whitespace-pre-wrap">{candidat.notes}</div>}
      </div>

      <div className="card p-6">
        <h2 className="font-heading font-semibold text-slate2-900 mb-3">Environnement technique</h2>
        <TechCloud technologies={candidat.technologies.map((t) => ({ ...t, weight: 1 }))} size="lg" />
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="flex border-b border-slate2-100">
          <TabBtn active={tab === 'profil'} onClick={() => setTab('profil')}>CV</TabBtn>
          <TabBtn active={tab === 'positionnements'} onClick={() => setTab('positionnements')}>Positionnements ({candidat.positionnements.length})</TabBtn>
          <TabBtn active={tab === 'entretien'} onClick={() => setTab('entretien')}>Entretiens ({entretiens.length})</TabBtn>
        </div>

        {tab === 'profil' && (
          <div className="p-6">
            {candidat.cvs.length < MAX_CVS ? (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); uploadCv(e.dataTransfer.files); }}
                className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors ${dragOver ? 'border-brand bg-brand-50' : 'border-slate2-200'}`}
              >
                <UploadCloud size={28} className="mx-auto text-brand mb-2" />
                <p className="text-sm text-slate2-600">Glissez-déposez jusqu'à {MAX_CVS} CV au format PDF, ou</p>
                <button className="btn btn-secondary mt-2" onClick={() => fileInput.current?.click()} disabled={uploading}>
                  {uploading ? 'Envoi en cours...' : 'Parcourir'}
                </button>
                <p className="text-xs text-slate2-400 mt-2">{candidat.cvs.length}/{MAX_CVS} CV — encore {MAX_CVS - candidat.cvs.length} possible(s)</p>
                <input ref={fileInput} type="file" accept="application/pdf" multiple hidden onChange={(e) => uploadCv(e.target.files)} />
              </div>
            ) : (
              <div className="border-2 border-dashed rounded-2xl p-8 text-center border-slate2-200 bg-slate2-50">
                <UploadCloud size={28} className="mx-auto text-slate2-300 mb-2" />
                <p className="text-sm text-slate2-500">Limite de {MAX_CVS} CV atteinte — supprimez-en un pour en ajouter un autre.</p>
              </div>
            )}

            {candidat.cvs.length > 0 && (
              <div className="mt-5 space-y-2">
                {candidat.cvs.map((cv) => (
                  <div key={cv.id} className="flex items-center justify-between p-3 rounded-xl border border-slate2-100">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText size={18} className="text-brand shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate2-800 truncate">{cv.original_name}</p>
                        <p className="text-xs text-slate2-400">Ajouté le {formatDate(cv.uploaded_at)}</p>
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button className="btn btn-ghost !px-2 !py-1" title="Voir le CV" onClick={() => openCv(cv)}><Eye size={14} /></button>
                      <button className="btn btn-ghost !px-2 !py-1" title="Télécharger le CV" onClick={() => downloadCv(cv)}><Download size={14} /></button>
                      <button className="btn btn-ghost !px-2 !py-1 text-red-500" title="Supprimer le CV" onClick={() => deleteCv(cv.id)}><Trash2 size={14} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'positionnements' && (
          <div className="p-6">
            {candidat.positionnements.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="Aucun positionnement"
                description="Ce candidat n'a pas encore été positionné sur un besoin."
                action={<button className="btn btn-primary" onClick={() => setPositionOpen(true)}><Plus size={14} /> Positionner sur un besoin</button>}
              />
            ) : (
              <div className="space-y-2">
                {candidat.positionnements.map((p) => (
                  <div key={p.id} className="flex items-center justify-between p-3 rounded-xl hover:bg-slate2-50 border border-slate2-100">
                    <Link to={`/besoins/${p.besoin_id}`} className="min-w-0">
                      <p className="text-sm font-medium text-slate2-800 truncate">{p.besoin_titre}</p>
                      <p className="text-xs text-slate2-400">{p.entreprise_nom} — {p.besoin_reference} — {formatDate(p.date_positionnement)}</p>
                    </Link>
                    <div className="flex items-center gap-2 shrink-0">
                      {p.score_compatibilite !== null && <span className="text-xs font-semibold text-brand">{Math.round(p.score_compatibilite)}%</span>}
                      <select
                        className="input !py-1 !text-xs w-auto"
                        value={p.statut}
                        onChange={(e) => updatePositionStatus(p, e.target.value)}
                      >
                        {getOptions('positionnement_status').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'entretien' && (
          <div className="p-6">
            {entretiens.length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title="Aucun entretien"
                description="Passez un positionnement au statut « Entretien planifié » ou « Entretien réalisé » pour renseigner une date et une heure ici."
              />
            ) : (
              <div className="space-y-3">
                {entretiens.map((p) => (
                  <EntretienCard key={p.id} positionnement={p} focused={p.id === entretienFocusId} onSaved={load} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <CandidatFormModal open={editOpen} onClose={() => setEditOpen(false)} candidat={candidat} onSaved={load} />

      <PositionnerModal
        open={positionOpen}
        candidatId={id}
        candidatLabel={`${candidat.prenom} ${candidat.nom}`}
        onClose={() => setPositionOpen(false)}
        onSaved={() => { load(); setTab('positionnements'); }}
      />

      <Modal open={!!extraction} onClose={() => setExtraction(null)} title="Informations extraites du CV" wide>
        {extraction && (
          <ExtractionReview extraction={extraction} onValidate={applyExtraction} onCancel={() => setExtraction(null)} />
        )}
      </Modal>

      <EntretienDateModal
        open={entretienModal.open}
        positionnement={entretienModal.positionnement}
        statut={entretienModal.statut}
        candidatLabel={`${candidat.prenom} ${candidat.nom}`}
        contextLabel={entretienModal.positionnement ? `${entretienModal.positionnement.besoin_titre} — ${entretienModal.positionnement.entreprise_nom}` : ''}
        onClose={() => setEntretienModal({ open: false, positionnement: null, statut: null })}
        onSaved={async () => {
          const savedId = entretienModal.positionnement?.id;
          await load();
          setTab('entretien');
          setEntretienFocusId(savedId);
        }}
      />
    </div>
  );
}

function ExtractionReview({ extraction, onValidate, onCancel }) {
  const [fields, setFields] = useState({
    prenom: extraction.suggestion.prenom || '',
    nom: extraction.suggestion.nom || '',
    email: extraction.suggestion.email || '',
    telephone: extraction.suggestion.telephone || '',
    annees_experience: extraction.suggestion.annees_experience || '',
    intitule_profil: extraction.suggestion.intitule_profil || '',
    technologies: (extraction.suggestion.technologies || []).join(', '),
  });
  return (
    <div>
      <div className="flex items-start gap-2 p-3 bg-brand-50 rounded-xl text-sm text-brand-700 mb-4">
        <Sparkles size={16} className="mt-0.5 shrink-0" />
        <p>{extraction.note}</p>
      </div>
      <div className="grid md:grid-cols-2 gap-x-4">
        <Field label="Prénom détecté"><input className="input" value={fields.prenom} onChange={(e) => setFields((f) => ({ ...f, prenom: e.target.value }))} /></Field>
        <Field label="Nom détecté"><input className="input" value={fields.nom} onChange={(e) => setFields((f) => ({ ...f, nom: e.target.value }))} /></Field>
        <Field label="E-mail détecté"><input className="input" value={fields.email} onChange={(e) => setFields((f) => ({ ...f, email: e.target.value }))} /></Field>
        <Field label="Téléphone détecté"><input className="input" value={fields.telephone} onChange={(e) => setFields((f) => ({ ...f, telephone: e.target.value }))} /></Field>
        <Field label="Années d'expérience détectées"><input className="input" value={fields.annees_experience} onChange={(e) => setFields((f) => ({ ...f, annees_experience: e.target.value }))} /></Field>
        <Field label="Intitulé détecté"><input className="input" value={fields.intitule_profil} onChange={(e) => setFields((f) => ({ ...f, intitule_profil: e.target.value }))} /></Field>
      </div>
      <Field label="Technologies détectées" hint="Séparées par des virgules">
        <input className="input" value={fields.technologies} onChange={(e) => setFields((f) => ({ ...f, technologies: e.target.value }))} />
      </Field>
      <div className="flex justify-end gap-2 mt-2">
        <button className="btn btn-ghost" onClick={onCancel}>Ignorer</button>
        <button
          className="btn btn-primary"
          onClick={() => onValidate({
            ...fields,
            technologies: fields.technologies.split(',').map((t) => t.trim()).filter(Boolean),
          })}
        >
          Valider et mettre à jour la fiche
        </button>
      </div>
    </div>
  );
}

function PositionnerModal({ open, candidatId, candidatLabel, onClose, onSaved }) {
  const [besoinId, setBesoinId] = useState('');
  const [statut, setStatut] = useState('positionne');
  const [date, setDate] = useState('');
  const [tjm, setTjm] = useState('');
  const [commentaires, setCommentaires] = useState('');
  const [saving, setSaving] = useState(false);
  const { getOptions } = usePickLists();
  const toast = useToast();

  useEffect(() => {
    if (open) {
      setBesoinId('');
      setStatut('positionne');
      setDate(new Date().toISOString().slice(0, 10));
      setTjm('');
      setCommentaires('');
    }
  }, [open]);

  if (!open) return null;

  const submit = async () => {
    if (!besoinId) return toast('Merci de sélectionner un besoin.', 'error');
    setSaving(true);
    try {
      await api.post('/positionnements', {
        candidat_id: candidatId, besoin_id: besoinId, statut,
        date_positionnement: date || undefined, tjm_propose: tjm || null, commentaires,
      });
      toast('Candidat positionné sur ce besoin.', 'success');
      onSaved();
      onClose();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Positionner ${candidatLabel} sur un besoin`}>
      <Field label="Besoin" required><BesoinCombo value={besoinId} onChange={setBesoinId} /></Field>
      <div className="grid md:grid-cols-2 gap-x-4">
        <Field label="Statut du positionnement">
          <Select value={statut} onChange={(e) => setStatut(e.target.value)}>
            {getOptions('positionnement_status').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
        <Field label="Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="TJM proposé (€)"><input type="number" className="input" value={tjm} onChange={(e) => setTjm(e.target.value)} /></Field>
      </div>
      <Field label="Commentaire">
        <div className="flex items-start gap-2">
          <textarea className="input flex-1" rows={3} value={commentaires} onChange={(e) => setCommentaires(e.target.value)} />
          <VoiceDictationButton value={commentaires} onChange={(e) => setCommentaires(e.target.value)} />
        </div>
      </Field>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Enregistrement...' : 'Confirmer le positionnement'}</button>
      </div>
    </Modal>
  );
}

function EntretienCard({ positionnement: p, focused, onSaved }) {
  const [date, setDate] = useState(p.date_entretien || '');
  const [heure, setHeure] = useState(p.heure_entretien || '');
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const ref = useRef(null);

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focused]);

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/positionnements/${p.id}`, { date_entretien: date || null, heure_entretien: heure || null });
      toast('Entretien enregistré.', 'success');
      onSaved();
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <div ref={ref} className={`border rounded-xl p-4 transition-colors ${focused ? 'border-brand bg-brand-50' : 'border-slate2-100'}`}>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <Link to={`/besoins/${p.besoin_id}`} className="text-sm font-medium text-slate2-800 hover:text-brand">
          {p.besoin_titre} <span className="text-slate2-400 font-normal">— {p.entreprise_nom}</span>
        </Link>
        <StatusBadge category="positionnement_status" value={p.statut} small />
      </div>
      <div className="grid sm:grid-cols-2 gap-x-4">
        <Field label="Date de l'entretien"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Heure de l'entretien"><input type="time" className="input" value={heure} onChange={(e) => setHeure(e.target.value)} /></Field>
      </div>
      <div className="flex justify-end mt-2">
        <button className="btn btn-primary !py-1.5 !text-xs" disabled={saving} onClick={save}>{saving ? 'Enregistrement...' : 'Enregistrer'}</button>
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, value, href }) {
  if (!value) return <div className="flex items-center gap-2 text-slate2-300"><Icon size={14} /> <span className="italic">Non renseigné</span></div>;
  const content = <><Icon size={14} /> <span className="truncate">{value}</span></>;
  return href ? <a href={href} className="flex items-center gap-2 text-brand hover:underline">{content}</a> : <div className="flex items-center gap-2 text-slate2-700">{content}</div>;
}
function TabBtn({ active, onClick, children }) {
  return <button onClick={onClick} className={`px-6 py-3.5 text-sm font-medium border-b-2 transition-colors ${active ? 'border-brand text-brand' : 'border-transparent text-slate2-500 hover:text-slate2-800'}`}>{children}</button>;
}
