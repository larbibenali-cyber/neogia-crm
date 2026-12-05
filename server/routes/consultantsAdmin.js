// Administration des accès consultants (réservé aux comptes admin — voir
// requireAdmin dans server.js). Un consultant n'a JAMAIS accès à ces routes :
// il ne peut gérer que ses propres CRA/factures via consultantPortal.js.
//
// La création d'un consultant provisionne aussi son compte Supabase Auth
// (rôle 'consultant' dans app_metadata, infalsifiable côté client) via un
// e-mail d'invitation envoyé par Supabase — son mot de passe n'est jamais vu
// ni défini par ce serveur ni par Claude : le consultant le choisit lui-même
// en suivant le lien reçu par e-mail (même page que la réinitialisation de
// mot de passe existante, /reset-password).
const express = require('express');
const { dbGet, dbAll, dbRun } = require('../../db/pg');
const { supabaseAdmin } = require('../middleware/auth');
const { downloadCraFile } = require('../storage');

const router = express.Router();

// Domaine public de l'application (utilisé uniquement pour construire le lien
// de l'e-mail d'invitation envoyé par Supabase — aucune donnée sensible).
const APP_URL = process.env.APP_PUBLIC_URL || 'https://neogia-crm-app-production.up.railway.app';

async function attachExtras(c) {
  if (!c) return c;
  c.cra = await dbAll(`
    SELECT id, mois, statut, fichier_cra_signe_nom, fichier_facture_nom, date_depot_cra, date_depot_facture
    FROM cra_mensuels WHERE consultant_id = ? ORDER BY mois DESC
  `, [c.id]);
  return c;
}

router.get('/', async (req, res, next) => {
  try {
    const rows = await dbAll(`
      SELECT c.id, c.prenom, c.nom, c.email, c.mission, c.date_debut_mission, c.statut, c.created_at,
        e.nom as entreprise_nom, e.id as entreprise_id
      FROM consultants c LEFT JOIN entreprises e ON e.id = c.entreprise_id
      ORDER BY c.created_at DESC
    `);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const c = await dbGet(`
      SELECT c.*, e.nom as entreprise_nom FROM consultants c LEFT JOIN entreprises e ON e.id = c.entreprise_id WHERE c.id = ?
    `, [req.params.id]);
    if (!c) return res.status(404).json({ error: 'Consultant introuvable.' });
    res.json(await attachExtras(c));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  const b = req.body || {};
  if (!b.email || !b.nom || !b.prenom) {
    return res.status(400).json({ error: 'Email, nom et prénom sont requis.' });
  }
  try {
    const existing = await dbGet('SELECT id FROM consultants WHERE lower(email) = lower(?)', [b.email]);
    if (existing) return res.status(409).json({ error: 'Un consultant avec cet e-mail existe déjà.' });

    const row = await dbGet(`
      INSERT INTO consultants (prenom, nom, email, entreprise_id, mission, date_debut_mission, statut, created_at, updated_at)
      VALUES (@prenom, @nom, @email, @entreprise_id, @mission, @date_debut_mission, 'actif', now(), now()) RETURNING id
    `, {
      prenom: b.prenom,
      nom: b.nom,
      email: b.email,
      entreprise_id: b.entreprise_id || null,
      mission: b.mission || null,
      date_debut_mission: b.date_debut_mission || null,
    });
    const consultantId = row.id;

    // Provisionnement du compte Supabase Auth : invitation par e-mail (le
    // consultant choisit lui-même son mot de passe en suivant le lien reçu).
    let authUserId = null;
    let inviteError = null;
    try {
      const { data: inviteData, error: err1 } = await supabaseAdmin.auth.admin.inviteUserByEmail(b.email, {
        data: { prenom: b.prenom, nom: b.nom },
        redirectTo: `${APP_URL}/reset-password`,
      });
      if (err1) throw err1;
      authUserId = inviteData.user.id;
      const { error: err2 } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
        app_metadata: { role: 'consultant', consultant_id: consultantId },
      });
      if (err2) throw err2;
      await dbRun('UPDATE consultants SET auth_user_id = ? WHERE id = ?', [authUserId, consultantId]);
    } catch (err) {
      inviteError = err.message || "Échec de l'envoi de l'invitation.";
    }

    const created = await dbGet(`
      SELECT c.*, e.nom as entreprise_nom FROM consultants c LEFT JOIN entreprises e ON e.id = c.entreprise_id WHERE c.id = ?
    `, [consultantId]);
    res.status(201).json({ ...created, inviteError });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  const b = req.body || {};
  try {
    const existing = await dbGet('SELECT id FROM consultants WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Consultant introuvable.' });
    await dbRun(`
      UPDATE consultants SET
        prenom = @prenom, nom = @nom, entreprise_id = @entreprise_id, mission = @mission,
        date_debut_mission = @date_debut_mission, statut = @statut, updated_at = now()
      WHERE id = @id
    `, {
      id: req.params.id,
      prenom: b.prenom,
      nom: b.nom,
      entreprise_id: b.entreprise_id || null,
      mission: b.mission || null,
      date_debut_mission: b.date_debut_mission || null,
      statut: b.statut || 'actif',
    });
    const updated = await dbGet(`
      SELECT c.*, e.nom as entreprise_nom FROM consultants c LEFT JOIN entreprises e ON e.id = c.entreprise_id WHERE c.id = ?
    `, [req.params.id]);
    res.json(updated);
  } catch (err) { next(err); }
});

// Téléchargement (côté admin) d'un CRA signé ou d'une facture déposés par un consultant.
router.get('/:id/cra/:craId/:kind(cra-signe|facture)', async (req, res, next) => {
  try {
    const cra = await dbGet('SELECT * FROM cra_mensuels WHERE id = ? AND consultant_id = ?', [req.params.craId, req.params.id]);
    if (!cra) return res.status(404).json({ error: 'Dépôt introuvable.' });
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
