// Projets (missions démarrées) rattachés à un consultant — un consultant peut
// avoir plusieurs projets dans le temps (un par mission : ex. "Rafik —
// Primonial" puis "Rafik — BNP"). Chaque projet porte les données de
// facturation (prix de vente / prix d'achat), une durée validée (constatée à
// date) et une durée prévisionnelle (estimée par le client, ex. 1 an) servant
// au calcul de rentabilité, ainsi que les documents contractuels de la
// mission (stockage privé, voir server/storage.js).
const express = require('express');
const multer = require('multer');
const { dbGet, dbAll, dbRun } = require('../../db/pg');
const { uploadProjetDocument, downloadProjetDocument, deleteProjetDocument } = require('../storage');

const router = express.Router();

// Un champ numérique laissé vide arrive du formulaire comme '' (chaîne vide) :
// Postgres rejette '' pour une colonne real/numeric (cf. server/routes/candidats.js).
function numOrNull(v) {
  if (v === '' || v === undefined || v === null) return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

async function attachExtras(p) {
  if (!p) return p;
  p.documents = await dbAll(
    'SELECT id, projet_id, original_name, mime, size, uploaded_at FROM projet_documents WHERE projet_id = ? ORDER BY uploaded_at DESC',
    [p.id],
  );
  return p;
}

const SELECT_BASE = `
  SELECT pr.*,
    c.prenom AS consultant_prenom, c.nom AS consultant_nom, c.email AS consultant_email,
    e.nom AS entreprise_nom,
    rc.prenom AS responsable_prenom, rc.nom AS responsable_nom
  FROM projets pr
  LEFT JOIN consultants c ON c.id = pr.consultant_id
  LEFT JOIN entreprises e ON e.id = pr.entreprise_id
  LEFT JOIN contacts rc ON rc.id = pr.responsable_contact_id
`;

router.get('/', async (req, res, next) => {
  try {
    const rows = await dbAll(`${SELECT_BASE} ORDER BY pr.created_at DESC`);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const p = await dbGet(`${SELECT_BASE} WHERE pr.id = ?`, [req.params.id]);
    if (!p) return res.status(404).json({ error: 'Projet introuvable.' });
    res.json(await attachExtras(p));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  const b = req.body || {};
  if (!b.consultant_id) return res.status(400).json({ error: 'Merci de sélectionner un consultant.' });
  if (!b.intitule || !b.intitule.trim()) return res.status(400).json({ error: 'Merci de renseigner un intitulé de projet.' });
  try {
    const row = await dbGet(`
      INSERT INTO projets (
        consultant_id, entreprise_id, intitule, responsable_contact_id, prix_vente, prix_achat,
        duree_validee_valeur, duree_validee_unite, duree_previsionnelle_valeur, duree_previsionnelle_unite,
        date_debut, statut, notes, created_at, updated_at
      ) VALUES (
        @consultant_id, @entreprise_id, @intitule, @responsable_contact_id, @prix_vente, @prix_achat,
        @duree_validee_valeur, @duree_validee_unite, @duree_previsionnelle_valeur, @duree_previsionnelle_unite,
        @date_debut, @statut, @notes, now(), now()
      ) RETURNING id
    `, {
      consultant_id: b.consultant_id,
      entreprise_id: b.entreprise_id || null,
      intitule: b.intitule.trim(),
      responsable_contact_id: b.responsable_contact_id || null,
      prix_vente: numOrNull(b.prix_vente),
      prix_achat: numOrNull(b.prix_achat),
      duree_validee_valeur: numOrNull(b.duree_validee_valeur),
      duree_validee_unite: b.duree_validee_unite || 'mois',
      duree_previsionnelle_valeur: numOrNull(b.duree_previsionnelle_valeur),
      duree_previsionnelle_unite: b.duree_previsionnelle_unite || 'mois',
      date_debut: b.date_debut || null,
      statut: b.statut || 'en_cours',
      notes: b.notes || null,
    });
    const created = await dbGet(`${SELECT_BASE} WHERE pr.id = ?`, [row.id]);
    res.status(201).json(await attachExtras(created));
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  const b = req.body || {};
  if (!b.intitule || !b.intitule.trim()) return res.status(400).json({ error: 'Merci de renseigner un intitulé de projet.' });
  try {
    const existing = await dbGet('SELECT id FROM projets WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Projet introuvable.' });
    await dbRun(`
      UPDATE projets SET
        consultant_id = @consultant_id, entreprise_id = @entreprise_id, intitule = @intitule,
        responsable_contact_id = @responsable_contact_id,
        prix_vente = @prix_vente, prix_achat = @prix_achat,
        duree_validee_valeur = @duree_validee_valeur, duree_validee_unite = @duree_validee_unite,
        duree_previsionnelle_valeur = @duree_previsionnelle_valeur, duree_previsionnelle_unite = @duree_previsionnelle_unite,
        date_debut = @date_debut, statut = @statut, notes = @notes, updated_at = now()
      WHERE id = @id
    `, {
      id: req.params.id,
      consultant_id: b.consultant_id,
      entreprise_id: b.entreprise_id || null,
      intitule: b.intitule.trim(),
      responsable_contact_id: b.responsable_contact_id || null,
      prix_vente: numOrNull(b.prix_vente),
      prix_achat: numOrNull(b.prix_achat),
      duree_validee_valeur: numOrNull(b.duree_validee_valeur),
      duree_validee_unite: b.duree_validee_unite || 'mois',
      duree_previsionnelle_valeur: numOrNull(b.duree_previsionnelle_valeur),
      duree_previsionnelle_unite: b.duree_previsionnelle_unite || 'mois',
      date_debut: b.date_debut || null,
      statut: b.statut || 'en_cours',
      notes: b.notes || null,
    });
    const updated = await dbGet(`${SELECT_BASE} WHERE pr.id = ?`, [req.params.id]);
    res.json(await attachExtras(updated));
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const existing = await dbGet('SELECT id FROM projets WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Projet introuvable.' });
    const docs = await dbAll('SELECT storage_path FROM projet_documents WHERE projet_id = ?', [req.params.id]);
    for (const doc of docs) {
      try { await deleteProjetDocument(doc.storage_path); } catch (e) { console.error(e); }
    }
    await dbRun('DELETE FROM projets WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---- Documents contractuels ----

router.post('/:id/documents', upload.array('documents', 10), async (req, res, next) => {
  try {
    const projet = await dbGet('SELECT id FROM projets WHERE id = ?', [req.params.id]);
    if (!projet) return res.status(404).json({ error: 'Projet introuvable.' });
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const created = [];
    for (const file of files) {
      const storagePath = await uploadProjetDocument(projet.id, file.buffer, file.mimetype, file.originalname);
      const row = await dbGet(`
        INSERT INTO projet_documents (projet_id, storage_path, original_name, mime, size, uploaded_at)
        VALUES (?, ?, ?, ?, ?, now()) RETURNING id
      `, [projet.id, storagePath, file.originalname, file.mimetype, file.size]);
      created.push(await dbGet(
        'SELECT id, projet_id, original_name, mime, size, uploaded_at FROM projet_documents WHERE id = ?',
        [row.id],
      ));
    }
    res.status(201).json(created);
  } catch (err) { next(err); }
});

router.get('/:id/documents/:docId/download', async (req, res, next) => {
  try {
    const doc = await dbGet('SELECT * FROM projet_documents WHERE id = ? AND projet_id = ?', [req.params.docId, req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Document introuvable.' });
    const buffer = await downloadProjetDocument(doc.storage_path);
    res.setHeader('Content-Type', doc.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.original_name || 'document')}"`);
    res.send(buffer);
  } catch (err) { next(err); }
});

router.delete('/:id/documents/:docId', async (req, res, next) => {
  try {
    const doc = await dbGet('SELECT * FROM projet_documents WHERE id = ? AND projet_id = ?', [req.params.docId, req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Document introuvable.' });
    await deleteProjetDocument(doc.storage_path);
    await dbRun('DELETE FROM projet_documents WHERE id = ?', [doc.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
