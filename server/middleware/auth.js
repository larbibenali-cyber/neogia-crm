// Vérifie que chaque requête API porte une session Supabase Auth valide.
// La clé service_role n'est utilisée que côté serveur (jamais exposée au
// navigateur) : elle sert uniquement à vérifier les jetons envoyés par le
// frontend et à administrer le stockage des CV.
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('ERREUR : SUPABASE_URL et/ou SUPABASE_SERVICE_ROLE_KEY sont absents des variables d\'environnement.');
}

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentification requise.' });
  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data || !data.user) {
      return res.status(401).json({ error: 'Session invalide ou expirée. Merci de vous reconnecter.' });
    }
    req.user = data.user;
    next();
  } catch (err) {
    console.error('Erreur de vérification de session :', err);
    res.status(401).json({ error: 'Authentification impossible.' });
  }
}

// Rôle porté par le compte authentifié. Stocké côté serveur uniquement dans
// `app_metadata` (jamais `user_metadata`, modifiable par l'utilisateur
// lui-même) : il est donc infalsifiable par le client. Les comptes créés
// avant l'introduction de ce champ n'ont pas de rôle défini — on les traite
// comme des comptes admin (comportement historique inchangé) ; seul un rôle
// explicitement égal à 'consultant' restreint l'accès.
function requireAdmin(req, res, next) {
  const role = req.user && req.user.app_metadata && req.user.app_metadata.role;
  if (role === 'consultant') {
    return res.status(403).json({ error: "Accès refusé : ce compte ne permet pas d'accéder à cette fonctionnalité." });
  }
  next();
}

function requireConsultant(req, res, next) {
  const role = req.user && req.user.app_metadata && req.user.app_metadata.role;
  if (role !== 'consultant') {
    return res.status(403).json({ error: 'Accès réservé aux comptes consultants.' });
  }
  next();
}

module.exports = { requireAuth, requireAdmin, requireConsultant, supabaseAdmin };
