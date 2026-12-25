import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useToast } from '../lib/ToastContext';
import { Modal, Field, Select } from './ui';
import EntrepriseCombo from './EntrepriseCombo';

const EMPTY = {
  consultant_id: '',
  entreprise_id: null,
  intitule: '',
  responsable_contact_id: '',
  prix_vente: '',
  prix_achat: '',
  duree_validee_valeur: '',
  duree_validee_unite: 'mois',
  duree_previsionnelle_valeur: '',
  duree_previsionnelle_unite: 'mois',
  date_debut: '',
  statut: 'en_cours',
  notes: '',
};

export const STATUTS = [
  { value: 'en_cours', label: 'En cours' },
  { value: 'termine', label: 'Terminé' },
  { value: 'suspendu', label: 'Suspendu' },
];

export default function ProjetFormModal({ open, onClose, onSaved, projet, defaults }) {
  const [form, setForm] = useState(EMPTY);
  const [consultants, setConsultants] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const editing = Boolean(projet);

  useEffect(() => {
    if (open) api.get('/consultants').then(setConsultants).catch(() => setConsultants([]));
  }, [open]);

  // Les contacts proposés pour "Responsable côté client" sont ceux de la
  // fiche entreprise sélectionnée (même logique que le contact principal
  // d'un besoin : on les retrouve automatiquement, pas de ressaisie).
  useEffect(() => {
    if (form.entreprise_id) api.get(`/entreprises/${form.entreprise_id}`).then((e) => setContacts(e.contacts || [])).catch(() => setContacts([]));
    else setContacts([]);
  }, [form.entreprise_id]);

  useEffect(() => {
    if (!open) return;
    if (projet) {
      setForm({
        consultant_id: projet.consultant_id || '',
        entreprise_id: projet.entreprise_id || null,
        intitule: projet.intitule || '',
        responsable_contact_id: projet.responsable_contact_id || '',
        prix_vente: projet.prix_vente ?? '',
        prix_achat: projet.prix_achat ?? '',
        duree_validee_valeur: projet.duree_validee_valeur ?? '',
        duree_validee_unite: projet.duree_validee_unite || 'mois',
        duree_previsionnelle_valeur: projet.duree_previsionnelle_valeur ?? '',
        duree_previsionnelle_unite: projet.duree_previsionnelle_unite || 'mois',
        date_debut: projet.date_debut ? projet.date_debut.slice(0, 10) : '',
        statut: projet.statut || 'en_cours',
        notes: projet.notes || '',
      });
    } else {
      setForm({ ...EMPTY, ...(defaults || {}) });
    }
  }, [open, projet, defaults]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.consultant_id) return toast('Merci de sélectionner un consultant.', 'error');
    if (!form.intitule.trim()) return toast('Merci de renseigner un intitulé de projet.', 'error');
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/projets/${projet.id}`, form);
      } else {
        await api.post('/projets', form);
      }
      onSaved();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Modifier le projet' : 'Nouveau projet'}>
      <Field label="Consultant" required>
        <Select value={form.consultant_id} onChange={set('consultant_id')}>
          <option value="">Sélectionner...</option>
          {consultants.map((c) => (
            <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>
          ))}
        </Select>
      </Field>
      <Field label="Intitulé du projet" required hint="Ex. BNP, Primonial...">
        <input className="input" value={form.intitule} onChange={set('intitule')} />
      </Field>
      <Field label="Entreprise cliente">
        <EntrepriseCombo value={form.entreprise_id} onChange={(id) => setForm((f) => ({ ...f, entreprise_id: id, responsable_contact_id: '' }))} />
      </Field>
      <Field label="Responsable côté client" hint="Contact de l'entreprise cliente en charge du besoin">
        <Select value={form.responsable_contact_id || ''} onChange={set('responsable_contact_id')}>
          <option value="">—</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>{c.prenom} {c.nom}{c.fonction ? ` (${c.fonction})` : ''}</option>
          ))}
        </Select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Prix de vente (€/jour)">
          <input className="input" type="number" step="0.01" value={form.prix_vente} onChange={set('prix_vente')} />
        </Field>
        <Field label="Prix d'achat (€/jour)">
          <input className="input" type="number" step="0.01" value={form.prix_achat} onChange={set('prix_achat')} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Durée validée">
          <div className="flex gap-2">
            <div className="flex-1 min-w-0">
              <input className="input" type="number" step="0.1" value={form.duree_validee_valeur} onChange={set('duree_validee_valeur')} />
            </div>
            <div className="w-24 shrink-0">
              <Select value={form.duree_validee_unite} onChange={set('duree_validee_unite')}>
                <option value="jours">jours</option>
                <option value="mois">mois</option>
                <option value="ans">ans</option>
              </Select>
            </div>
          </div>
        </Field>
        <Field label="Durée prévisionnelle" hint="Estimée par le client">
          <div className="flex gap-2">
            <div className="flex-1 min-w-0">
              <input className="input" type="number" step="0.1" value={form.duree_previsionnelle_valeur} onChange={set('duree_previsionnelle_valeur')} />
            </div>
            <div className="w-24 shrink-0">
              <Select value={form.duree_previsionnelle_unite} onChange={set('duree_previsionnelle_unite')}>
                <option value="jours">jours</option>
                <option value="mois">mois</option>
                <option value="ans">ans</option>
              </Select>
            </div>
          </div>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Date de début">
          <input className="input" type="date" value={form.date_debut} onChange={set('date_debut')} />
        </Field>
        <Field label="Statut">
          <Select value={form.statut} onChange={set('statut')}>
            {STATUTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
      </div>

      <Field label="Notes">
        <textarea className="input" rows={3} value={form.notes} onChange={set('notes')} />
      </Field>

      <div className="flex justify-end gap-2 mt-4">
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} onClick={submit}>
          {saving ? 'Enregistrement...' : editing ? 'Enregistrer' : 'Créer'}
        </button>
      </div>
    </Modal>
  );
}
