import React, { useEffect, useState } from 'react';
import { Modal, Field, Select } from './ui';
import { usePickLists } from '../lib/PickListsContext';
import { useToast } from '../lib/ToastContext';
import { api } from '../lib/api';
import RdvDateModal from './RdvDateModal';
import VoiceDictationButton from './VoiceDictationButton';
import { formatDate } from '../lib/format';

// Format une Date en "YYYY-MM-DDTHH:MM" en heure LOCALE (contrairement à
// toISOString() qui convertit en UTC) — c'est le format attendu par un
// input type="datetime-local".
function toLocalDatetimeInput(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Une date_echange existante peut ne contenir que "YYYY-MM-DD" (échanges
// créés avant l'ajout de l'heure, ou import en masse) : on complète avec
// 00:00 pour que l'input datetime-local l'affiche correctement.
function toDatetimeInputValue(v) {
  if (!v) return toLocalDatetimeInput(new Date());
  return v.includes('T') ? v.slice(0, 16) : `${v}T00:00`;
}

const EMPTY = {
  date_echange: toLocalDatetimeInput(new Date()), type: 'appel', objet: '', compte_rendu: '', prochaine_action: '',
  date_relance: '', auteur: 'Administrateur Neogia', date_rdv: '', heure_rdv: '',
};
// Conservé et exporté pour compatibilité (ex. filtre "Objet" du Journal des
// échanges, qui retrouve les échanges déjà enregistrés sous ces objets) —
// le champ "Objet / titre" n'est en revanche plus proposé dans ce formulaire
// (simplifié pour ne garder que le "Type" comme qualificatif de l'échange).
export const OBJET_PRESETS = ['Appel', 'Mail', 'Rendez-vous'];

export default function EchangeFormModal({ open, onClose, onSaved, contactId, echange }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [rdvModalOpen, setRdvModalOpen] = useState(false);
  const { getOptions } = usePickLists();
  const toast = useToast();

  useEffect(() => {
    if (open) {
      // EMPTY.date_echange est calculé une seule fois, au chargement du module
      // (pas à chaque ouverture) : si l'onglet reste ouvert un moment, réutiliser
      // EMPTY tel quel affichait l'heure du chargement de la page, pas l'heure
      // actuelle — d'où des horaires qui semblaient "aléatoires". On recalcule
      // donc l'heure courante à chaque ouverture pour un nouvel échange.
      const next = echange
        ? { ...EMPTY, ...echange, date_echange: toDatetimeInputValue(echange.date_echange) }
        : { ...EMPTY, date_echange: toLocalDatetimeInput(new Date()) };
      setForm(next);
    }
  }, [open, echange]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Choisir "Rendez-vous" (ou "Déjeuner", compté comme un RDV au même titre)
  // ouvre aussitôt la fenêtre dédiée à la date du RDV — sur le même principe
  // que la fenêtre "Entretien planifié" côté candidats — plutôt que de
  // réutiliser la date de l'échange lui-même.
  const isRdvType = (t) => t === 'rendez_vous' || t === 'dejeuner';
  const setType = (e) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, type: value }));
    if (isRdvType(value)) setRdvModalOpen(true);
  };

  const saveRdvDate = (date_rdv, heure_rdv) => setForm((f) => ({ ...f, date_rdv, heure_rdv }));

  const submit = async () => {
    if (!form.compte_rendu) return toast('Merci de renseigner un compte-rendu.', 'error');
    if (isRdvType(form.type) && !form.date_rdv) {
      setRdvModalOpen(true);
      return toast('Merci d’indiquer la date du RDV.', 'error');
    }
    setSaving(true);
    try {
      if (echange) await api.put(`/echanges/${echange.id}`, form);
      else await api.post(`/contacts/${contactId}/echanges`, form);
      toast('Échange enregistré.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally { setSaving(false); }
  };

  return (
    <>
    <Modal open={open} onClose={onClose} title={echange ? "Modifier l'échange" : 'Nouvel échange'} wide>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Date et heure" required hint="Date à laquelle cet échange a réellement eu lieu">
          <input type="datetime-local" className="input" value={form.date_echange || ''} onChange={set('date_echange')} />
        </Field>
        <Field label="Type">
          <Select value={form.type} onChange={setType}>
            {getOptions('echange_type').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
      </div>
      {isRdvType(form.type) && (
        <p className="text-xs text-slate2-500 -mt-3 mb-4">
          {form.date_rdv ? (
            <>RDV prévu le {formatDate(form.date_rdv)}{form.heure_rdv ? ` à ${form.heure_rdv}` : ''} — </>
          ) : (
            <>Aucune date de RDV renseignée — </>
          )}
          <button type="button" className="text-brand underline" onClick={() => setRdvModalOpen(true)}>
            {form.date_rdv ? 'modifier' : 'indiquer la date du RDV'}
          </button>
        </p>
      )}
      <Field label="Compte rendu" required>
        <div className="flex items-start gap-2">
          <textarea
            className="input flex-1"
            rows={10}
            style={{ resize: 'vertical', minHeight: '10rem' }}
            value={form.compte_rendu || ''}
            onChange={set('compte_rendu')}
          />
          <VoiceDictationButton value={form.compte_rendu} onChange={set('compte_rendu')} />
        </div>
      </Field>
      <Field label="Prochaine action"><input className="input" value={form.prochaine_action || ''} onChange={set('prochaine_action')} /></Field>
      <Field label="Date de relance (facultatif)"><input type="date" className="input" value={form.date_relance || ''} onChange={set('date_relance')} /></Field>

      <div className="flex justify-end gap-2 mt-4">
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Enregistrement...' : 'Enregistrer'}</button>
      </div>
    </Modal>

    <RdvDateModal
      open={rdvModalOpen}
      dateRdv={form.date_rdv}
      heureRdv={form.heure_rdv}
      onClose={() => setRdvModalOpen(false)}
      onSave={saveRdvDate}
    />
    </>
  );
}
