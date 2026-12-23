#!/usr/bin/env node
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { requireAuth, requireAdmin } = require('./server/middleware/auth');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true }));

// ---- Vérification de configuration au démarrage ----
const REQUIRED_ENV = ['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length) {
  console.error(`ATTENTION : variables d'environnement manquantes : ${missingEnv.join(', ')}`);
  console.error('L\'application ne pourra pas fonctionner correctement tant qu\'elles ne sont pas configurées.');
}

// ---- Contrôle de santé (public — ne renvoie aucune donnée, utilisé par l'hébergeur) ----
app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// ---- Callback OAuth Gmail (public) ----
// Google redirige ici après l'écran de consentement : requête de navigation
// directe du navigateur, sans jeton Supabase possible. Doit donc être montée
// AVANT requireAuth ; sa propre protection (paramètre "state") est gérée
// dans le fichier lui-même. Ne renvoie jamais de donnée sensible (redirection).
app.use('/api/gmail', require('./server/routes/gmailPublic'));

// ---- Extension navigateur "Import LinkedIn" (public vis-à-vis de Supabase) ----
// Authentifiée par un jeton d'accès personnel dédié (Paramètres > Extension
// LinkedIn), pas par une session Supabase — l'extension tourne dans le
// navigateur de l'utilisateur, potentiellement sans session CRM active.
// Montée AVANT requireAuth pour ne jamais exiger un jeton Supabase ici ;
// sa propre protection (requireApiToken) est gérée dans le fichier lui-même.
app.use('/api/extension', require('./server/routes/extension'));

// ---- Page utilitaire ponctuelle : import CV en masse ----
// Formulaire HTML autonome (pas de session serveur) qui s'appuie sur la
// session Supabase déjà ouverte dans le navigateur (lue côté client) pour
// appeler /api/candidats/bulk-import-cv. À retirer une fois l'import terminé.
app.use('/admin-cv-import', require('./server/routes/adminImportPage'));

// ---- Toutes les routes API suivantes exigent une session Supabase Auth valide ----
app.use('/api', requireAuth);

// ---- Portail consultant (accès restreint) ----
// Monté AVANT requireAdmin : un compte consultant (role='consultant' dans
// app_metadata) n'a accès qu'à ces routes — son propre profil, le modèle de
// CRA et le dépôt de son CRA signé / sa facture — jamais au reste du CRM.
// La route elle-même est protégée par requireConsultant (voir le fichier).
app.use('/api/mon-espace', require('./server/routes/consultantPortal'));

// ---- Tout ce qui suit est réservé aux comptes admin (staff Neogia) ----
// Un compte consultant reçoit 403 sur chacune de ces routes, quelle que soit
// l'URL appelée depuis le navigateur : le contrôle est fait ici, côté
// serveur, pas seulement masqué dans l'interface.
app.use('/api', requireAdmin);

app.use('/api/consultants', require('./server/routes/consultantsAdmin'));
app.use('/api/projets', require('./server/routes/projets'));
app.use('/api/entreprises', require('./server/routes/entreprises'));
app.use('/api/contacts', require('./server/routes/contacts'));
app.use('/api', require('./server/routes/echanges')); // /api/contacts/:id/echanges, /api/echanges/:id
app.use('/api', require('./server/routes/emailSend')); // /api/contacts/:id/send-email
app.use('/api/technologies', require('./server/routes/technologies'));
app.use('/api/picklists', require('./server/routes/picklists'));
app.use('/api/candidats', require('./server/routes/candidats'));
app.use('/api/besoins', require('./server/routes/besoins'));
app.use('/api/positionnements', require('./server/routes/positionnements'));
app.use('/api/dashboard', require('./server/routes/dashboard'));
app.use('/api/search', require('./server/routes/search'));
app.use('/api/export', require('./server/routes/exportRoutes'));
app.use('/api/import', require('./server/routes/importRoutes'));
app.use('/api/backup', require('./server/routes/backupRoutes'));
app.use('/api/gmail', require('./server/routes/gmail'));
app.use('/api/priorisation', require('./server/routes/priorisation'));
app.use('/api/email-templates', require('./server/routes/emailTemplates'));
app.use('/api/settings', require('./server/routes/settings'));
app.use('/api/leads', require('./server/routes/leads'));
app.use('/api/annonces', require('./server/routes/annonces'));

// ---- Frontend statique (build Vite) ----
// Le frontend applique lui-même sa propre protection (redirection vers /login
// si aucune session Supabase valide) ; les données, elles, restent de toute
// façon inaccessibles tant que l'API n'a pas reçu de jeton valide ci-dessus.
const CLIENT_DIST = path.join(__dirname, 'public');
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

// ---- Gestion des erreurs ----
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Erreur serveur' });
});

app.listen(PORT, () => {
  console.log(`\nNeogia CRM démarré : http://localhost:${PORT}\n`);
});
