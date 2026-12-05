import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Download, UploadCloud, FileSpreadsheet, FileCheck2, CheckCircle2, Clock } from 'lucide-react';
import logo from '../assets/neogia-logo.png';
import { api, downloadFile } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { Loading } from '../components/ui';

function currentMois() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const STATUT_LABELS = {
  en_attente: { label: 'En attente', icon: Clock, cls: 'bg-slate2-100 text-slate2-500' },
  cra_depose: { label: 'CRA déposé', icon: Clock, cls: 'bg-amber-50 text-amber-600' },
  facture_deposee: { label: 'Facture déposée', icon: Clock, cls: 'bg-amber-50 text-amber-600' },
  complet: { label: 'Complet', icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-600' },
};

// Portail minimal réservé aux comptes consultants (role='consultant'), monté
// par App.jsx à la place de l'application complète — aucune autre route,
// aucun accès à la Sidebar/au reste du CRM, pour un compte de ce type.
export default function ConsultantPortal() {
  const { signOut } = useAuth();
  const toast = useToast();
  const [profil, setProfil] = useState(null);
  const [historique, setHistorique] = useState(null);
  const [mois, setMois] = useState(currentMois());
  const [uploadingCra, setUploadingCra] = useState(false);
  const [uploadingFacture, setUploadingFacture] = useState(false);
  const craInputRef = useRef(null);
  const factureInputRef = useRef(null);

  const load = () => {
    api.get('/mon-espace/profil').then(setProfil).catch((e) => toast(e.message, 'error'));
    api.get('/mon-espace/cra').then(setHistorique).catch(() => setHistorique([]));
  };
  useEffect(() => { load(); }, []);

  const downloadTemplate = async () => {
    try {
      await downloadFile(`/mon-espace/cra/template?mois=${mois}`, `CRA_${mois}.xlsx`);
    } catch (err) { toast(err.message, 'error'); }
  };

  const upload = async (kind, file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('fichier', file);
    const setBusy = kind === 'cra-signe' ? setUploadingCra : setUploadingFacture;
    setBusy(true);
    try {
      await api.post(`/mon-espace/cra/${mois}/${kind}`, fd);
      toast(kind === 'cra-signe' ? 'CRA signé déposé avec succès.' : 'Facture déposée avec succès.', 'success');
      load();
    } catch (err) {
      toast(err.message, 'error');
    } finally { setBusy(false); }
  };

  const moisActuel = historique && historique.find((h) => h.mois.slice(0, 7) === mois);

  return (
    <div className="min-h-screen bg-slate2-50">
      <header className="bg-white border-b border-slate2-100 px-4 md:px-8 py-4 flex items-center justify-between">
        <img src={logo} alt="Neogia" className="h-8 w-auto" />
        <button onClick={signOut} className="btn btn-ghost" title="Se déconnecter">
          <LogOut size={15} /> <span className="hidden md:inline">Déconnexion</span>
        </button>
      </header>

      <main className="p-4 md:p-8 max-w-3xl mx-auto space-y-5">
        {!profil && <Loading label="Chargement de votre espace..." />}
        {profil && (
          <>
            <div className="card p-5">
              <h1 className="text-xl font-heading font-semibold text-slate2-900">
                Bonjour {profil.prenom} {profil.nom}
              </h1>
              <p className="text-sm text-slate2-500 mt-1">
                {profil.mission || 'Mission'}{profil.entreprise_nom ? ` — ${profil.entreprise_nom}` : ''}
              </p>
            </div>

            <div className="card p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="font-heading font-semibold text-slate2-900">Compte-rendu d'activité (CRA)</h2>
                <input
                  type="month"
                  className="input w-auto"
                  value={mois}
                  onChange={(e) => setMois(e.target.value)}
                />
              </div>
              <p className="text-sm text-slate2-500">
                1. Téléchargez le modèle, complétez-le. 2. Faites-le signer par le client. 3. Déposez ici le CRA signé et votre facture du mois.
              </p>

              <button className="btn btn-secondary w-full md:w-auto" onClick={downloadTemplate}>
                <Download size={14} /> Télécharger le modèle CRA ({mois})
              </button>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="border border-dashed border-slate2-200 rounded-xl p-4 text-center">
                  <FileSpreadsheet size={22} className="mx-auto text-brand mb-2" />
                  <p className="text-sm font-medium text-slate2-700 mb-2">CRA signé</p>
                  {moisActuel?.fichier_cra_signe_nom && (
                    <p className="text-xs text-emerald-600 mb-2 truncate" title={moisActuel.fichier_cra_signe_nom}>
                      ✓ {moisActuel.fichier_cra_signe_nom}
                    </p>
                  )}
                  <input
                    ref={craInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => upload('cra-signe', e.target.files[0])}
                  />
                  <button className="btn btn-ghost" disabled={uploadingCra} onClick={() => craInputRef.current.click()}>
                    <UploadCloud size={14} /> {uploadingCra ? 'Envoi...' : (moisActuel?.fichier_cra_signe_nom ? 'Remplacer' : 'Déposer')}
                  </button>
                </div>
                <div className="border border-dashed border-slate2-200 rounded-xl p-4 text-center">
                  <FileCheck2 size={22} className="mx-auto text-brand mb-2" />
                  <p className="text-sm font-medium text-slate2-700 mb-2">Facture</p>
                  {moisActuel?.fichier_facture_nom && (
                    <p className="text-xs text-emerald-600 mb-2 truncate" title={moisActuel.fichier_facture_nom}>
                      ✓ {moisActuel.fichier_facture_nom}
                    </p>
                  )}
                  <input
                    ref={factureInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => upload('facture', e.target.files[0])}
                  />
                  <button className="btn btn-ghost" disabled={uploadingFacture} onClick={() => factureInputRef.current.click()}>
                    <UploadCloud size={14} /> {uploadingFacture ? 'Envoi...' : (moisActuel?.fichier_facture_nom ? 'Remplacer' : 'Déposer')}
                  </button>
                </div>
              </div>
            </div>

            <div className="card p-5">
              <h2 className="font-heading font-semibold text-slate2-900 mb-3">Historique</h2>
              {historique && historique.length === 0 && <p className="text-sm text-slate2-400">Aucun dépôt pour le moment.</p>}
              {historique && historique.length > 0 && (
                <div className="space-y-2">
                  {historique.map((h) => {
                    const s = STATUT_LABELS[h.statut] || STATUT_LABELS.en_attente;
                    const Icon = s.icon;
                    return (
                      <div key={h.id} className="flex items-center justify-between text-sm py-1.5 border-b border-slate2-50 last:border-0">
                        <span className="text-slate2-700">{h.mois.slice(0, 7)}</span>
                        <span className={`tech-tag flex items-center gap-1 ${s.cls}`}>
                          <Icon size={12} /> {s.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
