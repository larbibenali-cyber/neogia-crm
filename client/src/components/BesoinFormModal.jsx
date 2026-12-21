import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Modal, Field, Select } from './ui';
import EntrepriseCombo from './EntrepriseCombo';
import TagsInput from './TagsInput';
import VoiceDictationButton from './VoiceDictationButton';
import { usePickLists } from '../lib/PickListsContext';
import { useToast } from '../lib/ToastContext';
import { useCelebration } from '../lib/CelebrationContext';
import { api } from '../lib/api';

const EMPTY = {
  titre: '', entreprise_id: '', contact_id: '', description_contexte: '', missions: '',
  technologies_obligatoires: [], technologies_appreciees: [], niveau_experience: '', localisation: '',
  teletravail: '', date_demarrage: '', duree_estimee: '', tjm_client: '', tjm_candidat: '',
  priorite: 'normale', date_limite_reponse: '', source: 'Module Besoins', notes_internes: '', statut: 'a_venir',
};

// Champs secondaires, rarement renseignés à la création manuelle d'un besoin
// (cf. analyse des besoins déjà saisis) : repliés par défaut sous "Plus de
// détails" pour désencombrer le formulaire, mais toujours modifiables —
// rien n'est supprimé, notamment pour les besoins remontés par import/veille
// qui, eux, les renseignent souvent.
function hasExtraDetails(f) {
  return !!(
    f.missions || (f.technologies_obligatoires || []).length || (f.technologies_appreciees || []).length
    || f.niveau_experience || f.localisation || f.teletravail || f.duree_estimee || f.date_limite_reponse
    || (f.source && f.source !== 'Module Besoins') || f.notes_internes
  );
}

export default function BesoinFormModal({ open, onClose, onSaved, besoin, defaults }) {
  const [form, setForm] = useState(EMPTY);
  const [contacts, setContacts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const { getOptions } = usePickLists();
  const toast = useToast();
  const celebrate = useCelebration();

  useEffect(() => {
    if (open) {
      const f = besoin
        ? { ...EMPTY, ...besoin, technologies_obligatoires: (besoin.technologies || []).filter((t) => t.obligatoire).map((t) => t.nom), technologies_appreciees: (besoin.technologies || []).filter((t) => !t.obligatoire).map((t) => t.nom) }
        : { ...EMPTY, ...defaults };
      setForm(f);
      // Si le besoin édité a déjà des infos dans les champs secondaires
      // (import/veille), on les affiche d'emblée plutôt que de les cacher.
      setShowMore(hasExtraDetails(f));
    }
  }, [open, besoin, defaults]);

  useEffect(() => {
    if (form.entreprise_id) api.get(`/entreprises/${form.entreprise_id}`).then((e) => setContacts(e.contacts || [])).catch(() => setContacts([]));
    else setContacts([]);
  }, [form.entreprise_id]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.entreprise_id) return toast('Merci de sélectionner une entreprise cliente.', 'error');
    if (!form.titre) return toast('Merci de renseigner un titre.', 'error');
    setSaving(true);
    try {
      const saved = besoin ? await api.put(`/besoins/${besoin.id}`, form) : await api.post('/besoins', form);
      toast(besoin ? 'Besoin mis à jour.' : `Besoin créé (${saved.reference}).`, 'success');
      // Petite animation de célébration quand le besoin passe (ou est créé
      // directement) au statut "Gagné" — pas de répétition si le besoin était déjà gagné.
      if (form.statut === 'gagne' && besoin?.statut !== 'gagne') celebrate();
      onSaved(saved);
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={besoin ? 'Modifier le besoin' : 'Nouveau besoin'} size="xl">
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-x-4">
        <Field label="Titre du besoin" required><input className="input" value={form.titre} onChange={set('titre')} /></Field>
        <Field label="Priorité">
          <Select value={form.priorite} onChange={set('priorite')}>
            {getOptions('besoin_priorite').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
        <Field label="Entreprise cliente" required>
          <EntrepriseCombo value={form.entreprise_id} onChange={(id) => setForm((f) => ({ ...f, entreprise_id: id, contact_id: '' }))} />
        </Field>
        <Field label="Contact principal">
          <Select value={form.contact_id || ''} onChange={set('contact_id')}>
            <option value="">—</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
          </Select>
        </Field>
      </div>

      <Field label="Description du contexte">
        <div className="flex items-start gap-2">
          <textarea
            className="input flex-1"
            rows={8}
            style={{ resize: 'vertical', minHeight: '12rem' }}
            value={form.description_contexte}
            onChange={set('description_contexte')}
          />
          <VoiceDictationButton value={form.description_contexte} onChange={set('description_contexte')} />
        </div>
      </Field>

      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-x-4">
        <Field label="Date de démarrage"><input type="date" className="input" value={form.date_demarrage || ''} onChange={set('date_demarrage')} /></Field>
        <Field label="TJM client (€)"><input type="number" className="input" value={form.tjm_client ?? ''} onChange={set('tjm_client')} /></Field>
        <Field label="TJM candidat / consultant (€)"><input type="number" className="input" value={form.tjm_candidat ?? ''} onChange={set('tjm_candidat')} /></Field>
        <Field label="Statut">
          <Select value={form.statut} onChange={set('statut')}>
            {getOptions('besoin_status').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
      </div>

      <button
        type="button"
        className="flex items-center gap-1 text-sm text-slate2-500 hover:text-brand mt-2 mb-1"
        onClick={() => setShowMore((v) => !v)}
      >
        {showMore ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        Plus de détails
      </button>

      {showMore && (
        <>
          <Field label="Missions attendues">
            <div className="flex items-start gap-2">
              <textarea
                className="input flex-1"
                rows={6}
                style={{ resize: 'vertical', minHeight: '9rem' }}
                value={form.missions}
                onChange={set('missions')}
              />
              <VoiceDictationButton value={form.missions} onChange={set('missions')} />
            </div>
          </Field>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-x-4">
            <Field label="Compétences / technologies obligatoires">
              <TagsInput value={form.technologies_obligatoires} onChange={(v) => setForm((f) => ({ ...f, technologies_obligatoires: v }))} />
            </Field>
            <Field label="Compétences / technologies appréciées">
              <TagsInput value={form.technologies_appreciees} onChange={(v) => setForm((f) => ({ ...f, technologies_appreciees: v }))} />
            </Field>
            <Field label="Niveau d'expérience recherché" hint="ex: 5 ans minimum"><input className="input" value={form.niveau_experience} onChange={set('niveau_experience')} /></Field>
            <Field label="Localisation"><input className="input" value={form.localisation} onChange={set('localisation')} /></Field>
            <Field label="Modalités de télétravail"><input className="input" value={form.teletravail} onChange={set('teletravail')} /></Field>
            <Field label="Durée estimée"><input className="input" value={form.duree_estimee} onChange={set('duree_estimee')} /></Field>
            <Field label="Date limite de réponse"><input type="date" className="input" value={form.date_limite_reponse || ''} onChange={set('date_limite_reponse')} /></Field>
            <Field label="Source du besoin"><input className="input" value={form.source} onChange={set('source')} /></Field>
          </div>
          <Field label="Notes internes">
            <div className="flex items-start gap-2">
              <textarea className="input flex-1" rows={2} value={form.notes_internes} onChange={set('notes_internes')} />
              <VoiceDictationButton value={form.notes_internes} onChange={set('notes_internes')} />
            </div>
          </Field>
        </>
      )}

      <div className="flex justify-end gap-2 mt-4">
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Enregistrement...' : 'Enregistrer'}</button>
      </div>
    </Modal>
  );
}
