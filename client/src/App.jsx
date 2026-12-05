import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import Sidebar from './components/Sidebar';
import MobileNav from './components/MobileNav';
import GlobalSearch from './components/GlobalSearch';
import Dashboard from './pages/Dashboard';
import ClientsList from './pages/Clients/ClientsList';
import ContactDetail from './pages/Clients/ContactDetail';
import EntrepriseDetail from './pages/Clients/EntrepriseDetail';
import CandidatsList from './pages/Candidats/CandidatsList';
import CandidatDetail from './pages/Candidats/CandidatDetail';
import BesoinsList from './pages/Besoins/BesoinsList';
import BesoinDetail from './pages/Besoins/BesoinDetail';
import Echanges from './pages/Echanges';
import Priorisation from './pages/Priorisation';
import EmailTemplates from './pages/EmailTemplates';
import Parametres from './pages/Parametres';
import Leads from './pages/Leads';
import Briefs from './pages/Briefs';
import BesoinsScrappes from './pages/BesoinsScrappes';
import Login from './pages/Login';
import ResetPassword from './pages/ResetPassword';
import ConsultantsList from './pages/Consultants/ConsultantsList';
import ConsultantPortal from './pages/ConsultantPortal';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { usePickLists } from './lib/PickListsContext';
import { Loading } from './components/ui';

function RequireAuth({ children }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loading label="Vérification de la session..." /></div>;
  if (!session) return <Navigate to="/login" state={{ from: location }} replace />;
  return children;
}

function AppShell() {
  const { signOut } = useAuth();
  const { loaded, reload } = usePickLists();
  useEffect(() => {
    // Le premier chargement des listes de statuts (au démarrage de l'app, avant
    // connexion) échoue volontairement (401, voir api.js) : on le relance ici,
    // une fois qu'on est certain d'être authentifié.
    if (!loaded) reload();
  }, [loaded, reload]);
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex-1 min-w-0">
        <header
          className="sticky top-0 z-40 bg-white/80 backdrop-blur border-b border-slate2-100 px-4 md:px-8 py-3 flex items-center justify-between gap-3 md:gap-6"
          style={{ paddingTop: 'calc(0.75rem + env(safe-area-inset-top))' }}
        >
          <GlobalSearch />
          <button onClick={signOut} className="btn btn-ghost shrink-0 px-2 md:px-4" title="Se déconnecter">
            <LogOut size={15} /> <span className="hidden md:inline">Déconnexion</span>
          </button>
        </header>
        <main className="p-4 md:p-8 pb-24 md:pb-8 max-w-[1600px] mx-auto">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/clients" element={<ClientsList />} />
            <Route path="/clients/entreprise/:id" element={<EntrepriseDetail />} />
            <Route path="/clients/contact/:id" element={<ContactDetail />} />
            <Route path="/candidats" element={<CandidatsList />} />
            <Route path="/candidats/:id" element={<CandidatDetail />} />
            <Route path="/besoins" element={<BesoinsList />} />
            <Route path="/besoins/:id" element={<BesoinDetail />} />
            <Route path="/echanges" element={<Echanges />} />
            <Route path="/priorisation" element={<Priorisation />} />
            <Route path="/leads" element={<Leads />} />
            <Route path="/briefs" element={<Briefs />} />
            <Route path="/besoins-scrappes" element={<BesoinsScrappes />} />
            <Route path="/modeles-email" element={<EmailTemplates />} />
            <Route path="/consultants" element={<ConsultantsList />} />
            <Route path="/parametres" element={<Parametres />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}

// Aiguillage par rôle : un compte consultant (role='consultant' dans
// app_metadata — infalsifiable côté client, défini uniquement par le serveur
// à la cr\:�F���GR6��FR��vff�6�R���2�6�FV&"�v��&�6V&6�搢��V7V�R&�WFRF֖��6WV�6���'F��&W7G&V��BW7B���L:��VV��RVR6��@����uU$�f�<:�R�6R�vW7BRwV�6��f�'BBv��FW&f6R(	B�g&�R&�FV7F���W7@���<;GL:�6W'fWW"�&WV�&TF֖��&WV�&T6��7V�F�B�f��"6W'fW"�2��gV�7F���&��U&�WFW"����6��7B�6W76�����W6TWF�����6��7B&��R�6W76�����W6W#����WFFF��&��S���b�&��R���v6��7V�F�Br���&WGW&����&�WFW3��&�WFRF��"�"V�V�V�C׳�6��7V�F�E�'F��������&�WFW3����Т&WGW&��6�V���㰧Р�W��'BFVfV�BgV�7F�������&WGW&����WF�&�f�FW#��&�WFW3��&�WFRF��"���v��"V�V�V�C׳���v��������&�WFRF��"�&W6WB�77v�&B"V�V�V�C׳�&WV�&TWF���&W6WE77v�&B����&WV�&TWF������&�WFP�F��"� �V�V�V�Cװ��&WV�&TWF���&��U&�WFW"����&WV�&TWF��Т����&�WFW3���WF�&�f�FW#�����
