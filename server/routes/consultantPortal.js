// Portail restreint pour les comptes consultants — monté après requireAuth
// mais AVANT requireAdmin dans server.js, et protégé par son propre
// requireConsultant : un consultant n'a accès qu'à ces routes, jamais au
// reste de l'API (entreprises, contacts, besoins, etc.), même en changeant
// l'URL depuis le navigateur, puisque le contrôle est fait côté serveur sur
// chaque requête à partir du rôle porté par son jeton Supabase, pas par le
// frontend.
const express = require('express');
const multer = require('multer');
const { dbGet, dbAll, dbRun } = require('../../db/pg');
const { uploadCraFile, downloadCraFile } = require('../storage');
const { buildCraWorkbook } = require('../craTemplate');
const gmailService = require('../services/gmail');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const APP_URL = process.env.APP_PUBLIC_URL || 'https://neogia-crm-app-production.up.railway.app';

// Résout le consultant propriétaire de la session en cours. Le consultant_id
// présent dans le jeton (app_metadata, défini par l'admin à la création,
// infalsifiable) est recoupé avec la ligne `consultants` correspondante par
// sécurité, pas uniquement pris tel quel.
async function currentConsultant(req) {
  const claimedId = req.user.app_metadata && req.user.app_metadata.consultant_id;
  if (!claimedId) return null;
  const c = await dbGet(`
    SELECT c.*, e.nom as entreprise_nom FROM consultants c LEFT JOIN entreprises e ON e.id = c.entreprise_id
    WHERE c.id = ? AND c.auth_user_id = ?
  `, [claimedId, req.user.id]);
  return c || null;
}

function normalizeMois(input) {
  // Accepte 'YYYY-MM' ou 'YYYY-MM-DD' et renvoie toujours le 1er du mois.
  const m = String(input || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-01`;
}

// Prévient l'adresse Neogia connectée (compte Gmail admin) d'un événement du
// portail consultant. Best effort : une notification qui échoue (Gmail non
// connecté, token expiré...) ne doit JAMAIS faire échouer le dépôt ou la
// connexion du consultant — l'erreur est seulement journalisée.
async function notifyAdmin(subject, lines) {
  try {
    const connection = await gmailService.getConnection();
    if (!connection) return;
    await gmailService.sendMessage({
      to: connection.email,
      subject,
      body: lines.filter(Boolean).join('\n'),
    });
  } catch (err) {
    console.error('Notification e-mail (portail consultant) non envoyée :', err.message);
  }
}

router.get('/profil', async (req, res, next) => {
  try {
    const consultant = await currentConsultant(req);
    if (!consultant) return res.status(404).json({ error: 'Profil consultant introuvable.' });

    // Première connexion détectée au premier chargement du profil après
    // activation du compte (définition du mot de passe via le lien
    // d'invitation) : on le marque une seule fois (clause WHERE atomique,
    // sûre même en cas de double appel concurrent) et on notifie Neogia.
    if (!consultant.activated_at) {
      const result = await dbRun(
        'UPDATE consultants SET activated_at = now(), updated_at = now() WHERE id = ? AND activated_at IS NULL',
        [consultant.id],
      );
      if (result.rowCount > 0) {
        consultant.activated_at = new Date().toISOString();
        notifyAdmin(
          `[Neogia CRM] ${consultant.prenom} ${consultant.nom} a activé son accès consultant`,
          [
            `${consultant.prenom} ${consultant.nom} (${consultant.email}) vient d'activer son accès et de se connecter pour la première fois à son espace consultant.`,
            consultant.mission ? `Mission : ${consultant.mission}` : null,
            consultant.entreprise_nom ? `Client : ${consultant.entreprise_nom}` : null,
            '',
            `Voir sa fiche : ${APP_URL}/consultants`,
          ],
        );
      }
    }

    res.json(consultant);
  } catch (err) { next(err); }
});

router.get('/cra', async (req, res, next) => {
  try {
    const consultant = await currentConsultant(req);
    if (!consultant) return res.status(404).json({ error: 'Profil consultant introuvable.' });
    const rows = await dbAll(`
      SELECT id, mois, statut, fichier_cra_signe_nom, fichier_facture_nom, date_depot_cra, date_depot_facture
      FROM cra_mensuels WHERE consultant_id = ? ORDER BY mois DESC
    `, [consultant.id]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/cra/template', async (req, res, next) => {
  try {
    const consultant = await currentConsultant(req);
    if (!consultant) return res.status(404).json({ error: 'Profil consultant introuvable.' });
    const mois = normalizeMois(req.query.mois) || normalizeMois(new Date().toISOString());
    const wb = await buildCraWorkbook({ consultant, mois });
    const filename = `CRA_${consultant.nom}_${mois.slice(0, 7)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) { next(err); }
});

async function ensureCraRow(consultantId, mois) {
  let row = await dbGet('SELECT * FROM cra_mensuels WHERE consultant_id = ? AND mois = ?', [consultantId, mois]);
  if (!row) {
    row = await dbGet(`
      INSERT INTO cra_mensuels (consultant_id, mois, statut, created_at, updated_at)
      VALUES (@consultant_id, @mois, 'en_attente', now(), now()) RETURNING *
    `, { consultant_id: consultantId, mois });
  }
  return row;
}

router.post('/cra/:mois/cra-signe', upload.single('fichier'), async (req, res, next) => {
  try {
    const consultant = await currentConsultant(req);
    if (!consultant) return res.status(404).json({ error: 'Profil consultant introuvable.' });
    const mois = normalizeMois(req.params.mois);
    if (!mois) return res.status(400).json({ error: 'Mois invalide (format attendu AAAA-MM).' });
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const cra = await ensureCraRow(consultant.id, mois);
    const objectPath = await uploadCraFile(consultant.id, 'cra-signe', req.file.buffer, req.file.mimetype, req.file.originalname);
    const newStatut = cra.fichier_facture_path ? 'complet' : 'cra_depose';
    await dbRun(`
      UPDATE cra_mensuels SET fichier_cra_signe_path = ?, fichier_cra_signe_nom = ?, date_depot_cra = now(), statut = ?, updated_at = now()
      WHERE id = ?
    `, [objectPath, req.file.originalname, newStatut, cra.id]);
    notifyAdmin(
      `[Neogia CRM] CRA signé déposé — ${consultant.prenom} ${consultant.nom} (${mois.slice(0, 7)})`,
      [
        `${consultant.prenom} ${consultant.nom} vient de déposer son CRA signé pour ${mois.slice(0, 7)}.`,
        consultant.entreprise_nom ? `Client : ${consultant.entreprise_nom}` : null,
        `Fichier : ${req.file.originalname}`,
        '',
        `Voir et télécharger : ${APP_URL}/consultants`,
      ],
    );
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/cra/:mois/facture', upload.single('fichier'), async (req, res, next) => {
  try {
    const consultant = await currentConsultant(req);
    if (!consultant) return res.status(404).json({ error: 'Profil consultant introuvable.' });
    const mois = normalizeMois(req.params.mois);
    if (!mois) return res.status(400).json({ error: 'Mois invalide (format attendu AAAA-MM).' });
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const cra = await ensureCraRow(consultant.id, mois);
    const objectPath = await uploadCraFile(consultant.id, 'facture', req.file.buffer, req.file.mimetype, req.file.originalname);
    const newStatut = cra.fichier_cra_signe_path ? 'complet' : 'facture_deposee';
    await dbRun(`
      UPDATE cra_mensuels SET fichier_facture_path = ?, fichier_facture_nom = ?, date_depot_facture = now(), statut = ?, updated_at = now()
      WHERE id = ?
    `, [objectPath, req.file.originalname, newStatut, cra.id]);
    notifyAdmin(
      `[Neogia CRM] Facture déposée — ${consultant.prenom} ${consultant.nom} (${mois.slice(0, 7)})`,
      [
        `${consultant.prenom} ${consultant.nom} vient de déposer sa facture pour ${mois.slice(0, 7)}.`,
        consultant.entreprise_nom ? `Client : ${consultant.entreprise_nom}` : null,
        `Fichier : ${req.file.originalname}`,
        '',
        `Voir et télécharger : ${APP_URL}/consultants`,
      ],
    );
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/cra/:mois/:kind(cra-signe|facture)', async (req, res, next) => {
  try {
    const consultant = await currentConsultant(req);
    if (!consultant) return res.status(404).json({ error: 'Profil consultant introuvable.' });
    const mois = normalizeMois(req.params.mois);
    const cra = await dbGet('SELECT * FROM cra_mensuels WHERE consultant_id = ? AND mois = ?', [consultant.id, mois]);
    if (!cra) return res.status(404).json({ error: 'Aucun dépôt pour ce mois.' });
    const isSigne = req.params.kind === 'cra-signe';
    const objectPath = isSigne ? cra.fichier_cra_signe_path : cra.fichier_facture_path;
    const originalName = isSigne ? cra.fichier_cra_signe_nom : cra.fichier_facture_nom;
    if (!objectPath) return res.status(404).json({ error: 'Aucun fichier déposé.' });
    const buffer = await downloadCraFile(objectPath);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(originalName || 'fichier')}"`);
    res.send(buffer);
  } catch (err) { next(err); }
});

module.exports = router;
