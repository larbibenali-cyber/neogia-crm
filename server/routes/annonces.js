// Agent « Besoins scrappés » : annonces Data/IA lues sur les job boards
// (Free-Work, Monster, Indeed…) et client final probable de chaque annonce.
//
// L'agent tourne dans Claude (skill « attribution-annonces ») et écrit
// directement dans `annonces_scrapees` et `client_perimetres`. Cette route
// relit, permet de confirmer / corriger / écarter une attribution et de gérer
// les périmètres clients qui servent au calcul des probabilités.
const express = require('express');
const { dbGet, dbAll, dbRun } = require('../../db/pg');
const { paginate } = require('../utils');

const router = express.Router();

// « CDI via ESN » : poste en CDI (ou CDD) proposé par un cabinet pour un client,
// sans option freelance / régie / portage. Gardé pour le signal client, mais en
// second plan : affiché après les missions et exclu des besoins à 70 %+.
const CDI_SEUL = (t = 'a') => `(COALESCE(${t}.type_contrat,'') ~* '\\mcd[id]\\M' AND COALESCE(${t}.type_contrat,'') !~* 'freelance|ind[ée]pendant|portage|r[ée]gie')`;

// ---------------------------------------------------------------- statistiques

router.get('/stats', async (req, res, next) => {
  try {
    const row = await dbGet(`
      SELECT
        (SELECT COUNT(*)::int FROM annonces_scrapees WHERE statut = 'a_traiter') AS a_traiter,
        (SELECT COUNT(*)::int FROM annonces_scrapees WHERE created_at > now() - interval '7 days') AS semaine,
        (SELECT COUNT(*)::int FROM annonces_scrapees a WHERE statut = 'a_traiter' AND (client_nomme OR confiance >= 70) AND NOT ${CDI_SEUL()}) AS fortes,
        (SELECT COUNT(*)::int FROM client_perimetres WHERE NOT archived) AS perimetres,
        (SELECT COUNT(*)::int FROM client_perimetres WHERE NOT archived AND NOT valide) AS perimetres_a_valider
    `);
    res.json(row);
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- annonces

router.get('/', async (req, res, next) => {
  try {
    const { vue = 'a_traiter', search, site, force, acces, tri = 'date' } = req.query;
    const { page, pageSize, offset } = paginate(req.query);
    const where = [];
    const params = {};
    // « Confirmées » : client confirmé par Larbi (ancien statut « confirmee » ou
    // confirmation gardée dans la liste à traiter).
    if (vue === 'confirmees') where.push(`(a.statut = 'confirmee' OR (a.statut = 'a_traiter' AND (a.client_confirme_nom IS NOT NULL OR a.entreprise_confirmee_id IS NOT NULL)))`);
    else if (vue === 'ecartees') where.push(`a.statut = 'ecartee'`);
    else if (vue !== 'toutes') where.push(`a.statut = 'a_traiter'`);
    if (site) { where.push(`a.site = @site`); params.site = site; }
    if (force === 'fortes') where.push(`(a.client_nomme OR a.confiance >= 70) AND NOT ${CDI_SEUL()}`);
    else if (force === 'cdi') where.push(CDI_SEUL());
    else if (force === 'missions') where.push(`NOT ${CDI_SEUL()}`);
    else if (force === 'cites') where.push(`a.client_nomme`);
    else if (force === 'deduits') where.push(`NOT a.client_nomme`);
    // Accès référencement effectif : le choix manuel sur la fiche entreprise
    // l'emporte, sinon l'estimation de l'agent sur l'annonce, sinon celle de la fiche.
    const ACCES = `(CASE WHEN e.acces_referencement_manuel THEN e.acces_referencement ELSE COALESCE(a.acces, e.acces_referencement) END)`;
    if (acces === 'facile' || acces === 'moyen' || acces === 'difficile') { where.push(`${ACCES} = @acces`); params.acces = acces; }
    else if (acces === 'accessibles') where.push(`${ACCES} IN ('facile','moyen')`);
    else if (acces === 'non_evalue') where.push(`${ACCES} IS NULL`);
    if (search) {
      where.push(`(a.titre ILIKE @s OR a.intermediaire ILIKE @s OR a.extrait ILIKE @s OR a.description_complete ILIKE @s OR e.nom ILIKE @s OR a.hypotheses::text ILIKE @s)`);
      params.s = `%${search}%`;
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const from = `FROM annonces_scrapees a
      LEFT JOIN entreprises e ON e.id = a.entreprise_id
      LEFT JOIN entreprises ec ON ec.id = a.entreprise_confirmee_id`;
    const total = (await dbGet(`SELECT COUNT(*)::int c ${from} ${w}`, params)).c;
    const results = await dbAll(`
      SELECT a.*, e.nom AS entreprise_nom, ec.nom AS entreprise_confirmee_nom,
        ${CDI_SEUL()} AS cdi_esn,
        ${ACCES} AS acces_effectif,
        CASE WHEN e.acces_referencement_manuel THEN e.acces_referencement_raison ELSE COALESCE(a.acces_raison, e.acces_referencement_raison) END AS acces_raison_effective,
        COALESCE(e.acces_referencement_manuel, false) AS acces_manuel,
        CASE WHEN e.acces_referencement_manuel THEN 'manuel'
             WHEN a.acces IS NOT NULL THEN 'agent'
             WHEN e.acces_referencement IS NOT NULL THEN 'fiche' END AS acces_origine,
        -- Preuves recalculées à chaque affichage pour argumenter le niveau d'accès :
        -- combien de cabinets relaient des besoins de ce client (= il accepte la
        -- sous-traitance), et quelle relation Neogia a déjà avec lui dans le CRM.
        (SELECT json_build_object('n', COUNT(DISTINCT x.intermediaire), 'annonces', COUNT(*),
                  'noms', (array_agg(DISTINCT x.intermediaire))[1:6])
           FROM annonces_scrapees x
          WHERE x.created_at > now() - interval '60 days' AND x.intermediaire IS NOT NULL
            AND ((a.entreprise_id IS NOT NULL AND x.entreprise_id = a.entreprise_id)
              OR (a.entreprise_id IS NULL AND lower(x.hypotheses->0->>'entreprise_nom') = lower(a.hypotheses->0->>'entreprise_nom')))
        ) AS acces_cabinets,
        CASE WHEN a.entreprise_id IS NOT NULL THEN json_build_object(
          'statut', e.statut,
          'contacts', (SELECT COUNT(*) FROM contacts c WHERE c.entreprise_id = a.entreprise_id AND NOT c.archived),
          'echanges', (SELECT COUNT(*) FROM echanges h WHERE h.entreprise_id = a.entreprise_id),
          'dernier_echange', (SELECT MAX(h.date_echange) FROM echanges h WHERE h.entreprise_id = a.entreprise_id)
        ) END AS acces_relation
      ${from} ${w}
      ORDER BY ${tri === 'acces' ? '' : 'COALESCE(a.date_publication, a.created_at::date) DESC,'}
        ${CDI_SEUL()} ASC,
        CASE ${ACCES} WHEN 'facile' THEN 0 WHEN 'moyen' THEN 1 WHEN 'difficile' THEN 3 ELSE 2 END,
        a.client_nomme DESC, COALESCE(a.confiance, 0) DESC, COALESCE(a.date_publication, a.created_at::date) DESC, a.id DESC
      LIMIT @limit OFFSET @offset
    `, { ...params, limit: pageSize, offset });
    const sites = await dbAll(`SELECT site, COUNT(*)::int n FROM annonces_scrapees GROUP BY site ORDER BY n DESC`);
    res.json({ results, total, page, pageSize, sites });
  } catch (e) { next(e); }
});

async function getAnnonce(id) {
  return dbGet(`SELECT id FROM annonces_scrapees WHERE id = ?`, [id]);
}

// Confirme le client réel (une des hypothèses ou une autre entreprise du CRM).
// L'annonce RESTE dans « À traiter » avec un badge « Client confirmé » : la
// confirmation ne la range plus. Si le client n'est pas dans le CRM, on garde
// seulement son nom ; la fiche entreprise ne se crée que sur demande
// (bouton « Créer la fiche » → route /:id/creer-fiche).
function normalizeNom(nom) {
  return String(nom || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, '');
}

const nomCourt = (nomBrut) => {
  const complet = String(nomBrut || '').trim();
  // « WTW (Willis Towers Watson France) » -> « WTW »
  return complet.replace(/\s*\(.*\)\s*$/, '').trim() || complet;
};

async function trouverEntreprise(nomBrut) {
  const complet = String(nomBrut || '').trim();
  for (const n of [nomCourt(complet), complet]) {
    if (!n) continue;
    const e = await dbGet(
      `SELECT id, nom FROM entreprises WHERE archived = false AND (nom_normalise = @norm OR nom ILIKE @nom) ORDER BY id LIMIT 1`,
      { norm: normalizeNom(n), nom: n },
    );
    if (e) return e;
  }
  return null;
}

router.post('/:id/confirmer', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!(await getAnnonce(id))) return res.status(404).json({ error: 'Annonce introuvable' });
    let entrepriseId = Number(req.body?.entreprise_id) || null;
    let nom = req.body?.entreprise_nom ? String(req.body.entreprise_nom).trim() : null;
    if (entrepriseId) {
      const e = await dbGet(`SELECT id, nom FROM entreprises WHERE id = ?`, [entrepriseId]);
      if (!e) return res.status(400).json({ error: 'Entreprise introuvable' });
      nom = e.nom;
    } else if (nom) {
      const e = await trouverEntreprise(nom);
      if (e) { entrepriseId = e.id; nom = e.nom; }
    }
    if (!entrepriseId && !nom) return res.status(400).json({ error: 'Choisissez le client concerné.' });
    await dbRun(`UPDATE annonces_scrapees SET statut = 'a_traiter', client_confirme_nom = @nom,
                 entreprise_confirmee_id = @e, entreprise_id = COALESCE(@e, entreprise_id), updated_at = now()
                 WHERE id = @id`, { nom, e: entrepriseId, id });
    res.json({ ok: true, entreprise_id: entrepriseId, entreprise_nom: nom, dans_crm: !!entrepriseId });
  } catch (e) { next(e); }
});

// Crée (ou retrouve) la fiche entreprise du client confirmé, à la demande.
router.post('/:id/creer-fiche', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const a = await dbGet(`SELECT id, client_confirme_nom, hypotheses FROM annonces_scrapees WHERE id = ?`, [id]);
    if (!a) return res.status(404).json({ error: 'Annonce introuvable' });
    const brut = a.client_confirme_nom || (Array.isArray(a.hypotheses) && a.hypotheses[0]?.entreprise_nom);
    if (!brut) return res.status(400).json({ error: 'Aucun client à créer.' });
    let e = await trouverEntreprise(brut);
    let cree = false;
    if (!e) {
      const court = nomCourt(brut);
      e = await dbGet(
        `INSERT INTO entreprises (nom, nom_normalise, statut, source_import, created_at, updated_at)
         VALUES (@nom, @norm, 'prospect', 'Besoins scrappés', now(), now()) RETURNING id, nom`,
        { nom: court, norm: normalizeNom(court) },
      );
      cree = true;
    }
    await dbRun(`UPDATE annonces_scrapees SET entreprise_confirmee_id = @e, entreprise_id = @e,
                 client_confirme_nom = @nom, updated_at = now() WHERE id = @id`, { e: e.id, nom: e.nom, id });
    res.json({ ok: true, entreprise_id: e.id, entreprise_nom: e.nom, entreprise_cree: cree });
  } catch (e) { next(e); }
});

router.post('/:id/ecarter', async (req, res, next) => {
  try {
    if (!(await getAnnonce(req.params.id))) return res.status(404).json({ error: 'Annonce introuvable' });
    await dbRun(`UPDATE annonces_scrapees SET statut = 'ecartee', updated_at = now() WHERE id = ?`, [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.post('/:id/restaurer', async (req, res, next) => {
  try {
    if (!(await getAnnonce(req.params.id))) return res.status(404).json({ error: 'Annonce introuvable' });
    await dbRun(`UPDATE annonces_scrapees SET statut = 'a_traiter', entreprise_confirmee_id = NULL, client_confirme_nom = NULL, updated_at = now() WHERE id = ?`, [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------- périmètres clients

const toArray = (v) => {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
};

router.get('/perimetres', async (req, res, next) => {
  try {
    const { search, vue = 'actifs', entreprise_id } = req.query;
    const where = ['NOT p.archived'];
    const params = {};
    if (vue === 'a_valider') where.push('NOT p.valide');
    if (entreprise_id) { where.push('p.entreprise_id = @eid'); params.eid = entreprise_id; }
    if (search) {
      where.push(`(e.nom ILIKE @s OR p.nom_equipe ILIKE @s OR p.direction ILIKE @s OR array_to_string(p.alias || p.technologies || p.mots_cles || p.sites, ' ') ILIKE @s)`);
      params.s = `%${search}%`;
    }
    const results = await dbAll(`
      SELECT p.*, e.nom AS entreprise_nom
      FROM client_perimetres p JOIN entreprises e ON e.id = p.entreprise_id
      WHERE ${where.join(' AND ')}
      ORDER BY e.nom, p.nom_equipe
      LIMIT 500
    `, params);
    res.json({ results });
  } catch (e) { next(e); }
});

function perimetreParams(body) {
  return {
    nom_equipe: String(body.nom_equipe || '').trim(),
    alias: toArray(body.alias),
    direction: body.direction ? String(body.direction).trim() : null,
    sites: toArray(body.sites),
    technologies: toArray(body.technologies),
    mots_cles: toArray(body.mots_cles),
    description: body.description ? String(body.description).trim() : null,
  };
}

router.post('/perimetres', async (req, res, next) => {
  try {
    const p = perimetreParams(req.body || {});
    const eid = Number(req.body?.entreprise_id);
    if (!eid || !p.nom_equipe) return res.status(400).json({ error: 'Entreprise et nom d\'équipe obligatoires.' });
    const row = await dbGet(`
      INSERT INTO client_perimetres (entreprise_id, nom_equipe, alias, direction, sites, technologies, mots_cles, description, source, valide)
      VALUES (@eid, @nom_equipe, @alias, @direction, @sites, @technologies, @mots_cles, @description, 'Larbi', true)
      RETURNING id
    `, { eid, ...p });
    res.json(row);
  } catch (e) { next(e); }
});

router.put('/perimetres/:id', async (req, res, next) => {
  try {
    const p = perimetreParams(req.body || {});
    if (!p.nom_equipe) return res.status(400).json({ error: 'Nom d\'équipe obligatoire.' });
    const r = await dbGet(`
      UPDATE client_perimetres SET nom_equipe = @nom_equipe, alias = @alias, direction = @direction, sites = @sites,
        technologies = @technologies, mots_cles = @mots_cles, description = @description, valide = true, updated_at = now()
      WHERE id = @id AND NOT archived RETURNING id
    `, { id: req.params.id, ...p });
    if (!r) return res.status(404).json({ error: 'Périmètre introuvable' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.post('/perimetres/:id/valider', async (req, res, next) => {
  try {
    await dbRun(`UPDATE client_perimetres SET valide = true, updated_at = now() WHERE id = ?`, [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.delete('/perimetres/:id', async (req, res, next) => {
  try {
    await dbRun(`UPDATE client_perimetres SET archived = true, updated_at = now() WHERE id = ?`, [req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
