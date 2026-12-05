import React, { useEffect, useState } from 'react';
import { Users, Plus, ChevronDown, ChevronUp, Download, Mail } from 'lucide-react';
import { api, downloadFile } from '../../lib/api';
import { Loading, EmptyState, Modal, Field } from '../../components/ui';
import { useToast } from '../../lib/ToastContext';
import EntrepriseCombo from '../../components/EntrepriseCombo';

const EMPTY = { prenom: '', nom: '', email: '', entreprise_id: null, mission: '', date_debut_mission: '' };

const STATUT_BADGE = {
  en_attente: 'bg-slate2-100 text-slate2-500',
  cra_depose: 'bg-amber-50 text-amber-600',
  facture_deposee: 'bg-amber-50 text-amber-600',
  complet: 'bg-emerald-50 text-emerald-600',
};

export default function ConsultantsList() {
  const [consultants, setConsultants] = useState(null);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const toast = useToast();

  const load = () => {
    api.get('/consultants').then(setConsultants).catch((e) => setError(e.message || 'Impossible de charger les consultants.'));
  };
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-heading font-semibold text-slate2-900 flex items-center gap-2">
            <Users size={22} className="text-brand" /> Consultants
          </h1>
          <p className="text-slate2-500 text-sm mt-1">
            Accès restreint pour vos consultants en mission : dépôt mensuel du CRA signé et de la facture uniquement — aucun autre accès au CRM.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setModalOpen(true)}>
          <Plus size={14} /> Nouveau consultant
        </button>
      </div>

      {error && <EmptyState title="Impossible de charger les consultants" description={error} />}
      {!error && !consultants && <Loading />}
      {!error && consultants && consultants.length === 0 && (
        <EmptyState icon={Users} title="Aucun consultant" description="Créez un premier accès consultant pour le dépôt de CRA." />
      )}

      {!error && consultants && consultants.length > 0 && (
        <div className="space-y-3">
          {consultants.map((c) => (
            <ConsultantCard
              key={c.id}
              consultant={c}
              open={expanded === c.id}
              onToggle={() => setExpanded(expanded === c.id ? null : c.id)}
            />
          ))}
        </div>
      )}

      <CreateModal open={modalOpen} onClose={() => setModalOpen(false)} onCreated={load} />
    </div>
  );
}

function ConsultantCard({ consultant: c, open, onToggle }) {
  const [detail, setDetail] = useState(null);
  const toast = useToast();

  useEffect(() => {
    if (open && !detail) {
      api.get(`/consultants/${c.id}`).then(setDetail).catch((e) => toast(e.message, 'error'));
    }
  }, [open]);

  const download = async (craId, kind, nom) => {
    try {
      await downloadFile(`/consultants/${c.id}/cra/${craId}/${kind}`, nom || kind);
    } catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-3 cursor-pointer" onClick={onToggle}>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-heading font-semibold text-slate2-900">{c.prenom} {c.nom}</h3>
            <span className="tech-tag bg-slate2-100 text-slate2-500 flex items-center gap-1"><Mail size={11} /> {c.email}</span>
          </div>
          <p className="text-sm text-slate2-500 mt-1">
            {c.mission || <span className="italic text-slate2-400">Mission non renseignée</span>}
            {c.entreprise_nom ? ` — ${c.entreprise_nom}` : ''}
          </p>
        </div>
        <button className="btn btn-ghost shrink-0">{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
      </div>

      {open && (
        <div className="mt-4 pt-4 border-t border-slate2-100">
          {!detail && <Loading label="Chargement..." />}
          {detail && detail.cra.length === 0 && <p className="text-sm text-slate2-400">Aucun dépôt de CRA pour le moment.</p>}
          {detail && detail.cra.length > 0 && (
            <div className="space-y-2">
              {detail.cra.map((cra) => (
                <div key={cra.id} className="flex items-center justify-between text-sm py-1.5 border-b border-slate2-50 last:border-0 flex-wrap gap-2">
                  <span className="text-slate2-700">{cra.mois.slice(0, 7)}</span>
                  <span className={`tech-tag ${STATUT_BADGE[cra.statut] || STATUT_BADGE.en_attente}`}>{cra.statut}</span>
                  <div className="flex gap-2">
                    {cra.fichier_cra_signe_nom && (
                      <button className="btn btn-ghost" onClick={() => download(cra.id, 'cra-signe', cra.fichier_cra_signe_nom)}>
                        <Download size={13} /> CRA signé
                      </button>
                    )}
                    {cra.fichier_facture_nom && (
                      <button className="btn btn-ghost" onClick={() => download(cra.id, 'facture', cra.fichier_facture_nom)}>
                        <Download size={13} /> Facture
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CreateModal({ open, onClose, onCreated }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => { if (open) setForm(EMPTY); }, [open]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.prenom.trim() || !form.nom.trim() || !form.email.trim()) {
      return toast('Prénom, nom et e-mail sont requis.', 'error');
    }
    setSaving(true);
    try {
      const created = await api.post('/consultants', form);
      if (created.inviteError) {
        toast(`Consultant créé, mais l'invitation par e-mail a échoué : ${created.inviteError}`, 'error');
      } else {
        toast(`Consultant créé. Un e-mail d'invitation a été envoyé à ${form.email}.`, 'success');
      }
      onCreated();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Nouveau consultant">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Prénom" required><input className="input" value={form.prenom} onChange={set('prenom')} /></Field>
        <Field label="Nom" required><input className="input" value={form.nom} onChange={set('nom')} /></Field>
      </div>
      <Field label="E-mail" required hint="Le consultant recevra une invitation à cette adresse pour définir son mot de passe.">
        <input className="input" type="email" value={form.email} onChange={set('email')} />
      </Field>
      <Field label="Client (entreprise)">
        <EntrepriseCombo value={form.entreprise_id} onChange={(id) => setForm((f) => ({ ...f, entreprise_id: id }))} />
      </Field>
      <Field label="Mission"><input className="input" value={form.mission} onChange={set('mission')} placeholder="Ex. Ingénieur DevSecOps" /></Field>
      <Field label="Date de début de mission">
        <input className="input" type="date" value={form.date_debut_mission} onChange={set('date_debut_mission')} />
      </Field>
      <div className="flex justify-end gap-2 mt-4">
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" disabled={saving} onClick={submit}>{saving ? 'Création...' : 'Créer et inviter'}</button>
      </div>
    </Modal>
  );
}
