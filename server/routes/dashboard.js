const express = require('express');
const { dbGet, dbAll } = require('../../db/pg');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const totalEntreprises = (await dbGet('SELECT COUNT(*) c FROM entreprises WHERE archived = false')).c;
    const totalContacts = (await dbGet('SELECT COUNT(*) c FROM contacts WHERE archived = false')).c;
    const totalCandidats = (await dbGet('SELECT COUNT(*) c FROM candidats WHERE archived = false')).c;
    const besoinsOuverts = (await dbGet(`
      SELECT COUNT(*) c FROM besoins WHERE archived = false AND statut_synthese IN ('À venir', 'Besoin détecté')
    `)).c;

    const today = new Date().toISOString().slice(0, 10);
    const in14 = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 10);

    // Besoins « détectés » (statut_synthese = 'Besoin détecté'), triés par degré d'urgence
    // décroissant (urgente > haute > normale > basse) puis par date de démarrage —
    // affichés sur le tableau de bord avec les plus urgents en premier.
    const besoinsEnCours = await dbAll(`
      SELECT b.*, e.nom as entreprise_nom,
        (SELECT COUNT(*)::int FROM positionnements p WHERE p.besoin_id = b.id) AS nb_candidats
      FROM besoins b JOIN entreprises e ON e.id = b.entreprise_id
      WHERE b.archived = false AND b.statut_synthese = 'Besoin détecté'
      ORDER BY
        CASE b.priorite WHEN 'urgente' THEN 4 WHEN 'haute' THEN 3 WHEN 'normale' THEN 2 WHEN 'basse' THEN 1 ELSE 0 END DESC,
        b.date_demarrage ASC NULLS LAST,
        b.date_identification ASC NULLS LAST
      LIMIT 15
    `);

    const derniersEchanges = await dbAll(`
      SELECT ech.*, c.nom as contact_nom, c.prenom as contact_prenom, e.nom as entreprise_nom
      FROM echanges ech JOIN contacts c ON c.id = ech.contact_id JOIN entreprises e ON e.id = ech.entreprise_id
      ORDER BY (ech.date_echange IS NULL) ASC, COALESCE(ech.date_echange, ech.created_at::text) DESC LIMIT 8
    `);

    const dernieresFiches = await dbAll(`
      SELECT c.id, c.nom, c.prenom, c.created_at, e.nom as entreprise_nom FROM contacts c
      JOIN entreprises e ON e.id = c.entreprise_id ORDER BY c.created_at DESC LIMIT 8
    `);

    // Regroupement par statut normalisé (À venir / Besoin détecté / Perdu / Gagné / Clôturé) —
    // distinct du pick-list interne `statut`, aligné sur le statut réel importé des besoins.
    const besoinsParStatutRows = await dbAll(`
      SELECT statut_synthese AS groupe, COUNT(*)::int n FROM besoins WHERE archived = false GROUP BY statut_synthese
    `);
    const ordreGroupes = ['Besoin détecté', 'À venir', 'Gagné', 'Perdu', 'Clôturé'];
    const besoinsParStatut = ordreGroupes
      .map((g) => ({ groupe: g, n: besoinsParStatutRows.find((r) => r.groupe === g)?.n || 0 }))
      .filter((r) => r.n > 0);

    // "Besoins prioritaires" — un besoin apparaît une seule fois, classé sur le premier
    // critère qu'il remplit dans l'ordre : 1) besoin détecté, 2) échéance proche (<=14j),
    // 3) sans candidat positionné, 4) en attente de retour client, 5) à venir.
    const besoinsPrioritaires = await dbAll(`
      WITH b AS (
        SELECT bb.id, bb.titre, bb.reference, bb.statut, bb.statut_synthese, bb.date_demarrage, bb.date_limite_reponse,
          bb.date_identification, bb.priorite, e.id AS entreprise_id, e.nom AS entreprise_nom,
          (SELECT COUNT(*)::int FROM positionnements p WHERE p.besoin_id = bb.id) AS nb_candidats,
          EXISTS (
            SELECT 1 FROM positionnements p WHERE p.besoin_id = bb.id
              AND p.statut IN ('cv_envoye', 'en_attente_retour', 'entretien_planifie', 'entretien_realise')
          ) AS attente_retour
        FROM besoins bb JOIN entreprises e ON e.id = bb.entreprise_id
        WHERE bb.archived = false AND bb.statut_synthese IN ('À venir', 'Besoin détecté')
      )
      SELECT *,
        CASE
          WHEN statut_synthese = 'Besoin détecté' THEN 1
          WHEN (date_demarrage IS NOT NULL AND date_demarrage BETWEEN @today AND @in14)
            OR (date_limite_reponse IS NOT NULL AND date_limite_reponse BETWEEN @today AND @in14) THEN 2
          WHEN nb_candidats = 0 THEN 3
          WHEN attente_retour THEN 4
          ELSE 5
        END AS priorite_rang,
        CASE
          WHEN statut_synthese = 'Besoin détecté' THEN 'Besoin détecté'
          WHEN (date_demarrage IS NOT NULL AND date_demarrage BETWEEN @today AND @in14)
            OR (date_limite_reponse IS NOT NULL AND date_limite_reponse BETWEEN @today AND @in14) THEN 'Échéance proche'
          WHEN nb_candidats = 0 THEN 'Sans candidat positionné'
          WHEN attente_retour THEN 'En attente de retour client'
          ELSE 'Besoin à venir'
        END AS priorite_motif,
        COALESCE(date_demarrage, date_limite_reponse, date_identification) AS date_cle
      FROM b
      ORDER BY priorite_rang ASC, date_cle ASC NULLS LAST
      LIMIT 10
    `, { today, in14 });

    const candidatsPositionnesRecemment = await dbAll(`
      SELECT p.*, c.nom as candidat_nom, c.prenom as candidat_prenom, b.titre as besoin_titre, ent.nom as entreprise_nom
      FROM positionnements p JOIN candidats c ON c.id = p.candidat_id JOIN besoins b ON b.id = p.besoin_id JOIN entreprises ent ON ent.id = b.entreprise_id
      ORDER BY p.date_positionnement DESC LIMIT 8
    `);

    const relancesEnRetard = await dbAll(`
      SELECT ech.*, c.nom as contact_nom, c.prenom as contact_prenom, e.nom as entreprise_nom
      FROM echanges ech JOIN contacts c ON c.id = ech.contact_id JOIN entreprises e ON e.id = ech.entreprise_id
      WHERE ech.date_relance IS NOT NULL AND ech.date_relance <= @today
      ORDER BY ech.date_relance ASC LIMIT 10
    `, { today });

    const besoinsSansCandidat = await dbAll(`
      SELECT b.id, b.titre, b.reference, e.nom as entreprise_nom FROM besoins b
      JOIN entreprises e ON e.id = b.entreprise_id
      WHERE b.archived = false AND b.statut_synthese IN ('À venir', 'Besoin détecté')
        AND NOT EXISTS (SELECT 1 FROM positionnements p WHERE p.besoin_id = b.id)
      LIMIT 10
    `);

    const candidatsProchainementDisponibles = await dbAll(`
      SELECT id, nom, prenom, disponibilite_date, metier FROM candidats
      WHERE archived = false AND statut = 'prochainement_disponible' ORDER BY disponibilite_date ASC LIMIT 10
    `);

    const fichesIncompletes = (await dbGet(`SELECT COUNT(*) c FROM contacts WHERE incomplete = true AND archived = false`)).c;

    // Activité du mois en cours (depuis le 1er du mois) — alimente le diagramme en
    // bâtons du tableau de bord : besoins détectés, candidats positionnés, entretiens
    // réalisés. Les entretiens sont comptés via l'historique des positionnements
    // (positionnement_etapes.statut_apres), qui trace automatiquement tout changement
    // de statut, qu'il vienne du flux « Entretien planifié/réalisé » ou d'une mise à
    // jour manuelle.
    //
    // On récupère ici les LIGNES détaillées (pas seulement le compte) pour permettre
    // au diagramme du tableau de bord d'être cliquable : cliquer sur une barre ouvre
    // la liste exacte des éléments qui la composent, chacun cliquable vers sa fiche
    // complète. Le compte affiché (`activite_mois`) et la liste de détail
    // (`activite_mois_details`) proviennent de la même requête, donc toujours cohérents.
    // NB : contrairement aux deux autres barres (candidats positionnés / entretiens
    // réalisés), ce n'est PAS borné au mois en cours. On veut le même nombre que les
    // autres widgets « Besoins détectés » du tableau de bord (liste du haut, « Besoins
    // par statut ») : le total des besoins actuellement au statut « Besoin détecté ».
    // Filtrer uniquement sur la date de création (b.created_at >= @monthStart) causait
    // deux problèmes : un besoin créé ce mois-ci mais depuis passé « Perdu »/« Gagné »
    // restait compté ici (d'où un besoin affiché comme « détecté » alors qu'il est
    // perdu), et un besoin toujours « Besoin détecté » mais créé avant le 1er du mois
    // n'était lui pas compté — d'où un total différent de celui affiché ailleurs.
    const besoinsDetectesMoisRows = await dbAll(`
      SELECT b.id, b.titre, b.reference, e.nom AS entreprise_nom
      FROM besoins b JOIN entreprises e ON e.id = b.entreprise_id
      WHERE b.archived = false AND b.statut_synthese = 'Besoin détecté'
      ORDER BY b.date_identification DESC NULLS LAST, b.created_at DESC
    `);

    const candidatsPositionnesMoisRows = await dbAll(`
      SELECT p.id, p.besoin_id, p.candidat_id, c.nom AS candidat_nom, c.prenom AS candidat_prenom, b.titre AS besoin_titre
      FROM positionnements p JOIN candidats c ON c.id = p.candidat_id JOIN besoins b ON b.id = p.besoin_id
      WHERE p.created_at >= @monthStart
      ORDER BY p.created_at DESC
    `, { monthStart });

    const entretiensRealisesMoisRows = await dbAll(`
      SELECT * FROM (
        SELECT DISTINCT ON (pe.positionnement_id) pe.positionnement_id, p.besoin_id, p.candidat_id,
          c.nom AS candidat_nom, c.prenom AS candidat_prenom, b.titre AS besoin_titre, pe.date_etape
        FROM positionnement_etapes pe
        JOIN positionnements p ON p.id = pe.positionnement_id
        JOIN candidats c ON c.id = p.candidat_id
        JOIN besoins b ON b.id = p.besoin_id
        WHERE pe.statut_apres = 'entretien_realise' AND pe.date_etape >= @monthStart
        ORDER BY pe.positionnement_id, pe.date_etape DESC
      ) sub
      ORDER BY date_etape DESC
    `, { monthStart });

    // Entretiens « planifiés » à venir/passés CE MOIS-CI — contrairement aux deux
    // requêtes précédentes (qui filtrent sur la date de l'ACTION en base), on filtre
    // ici sur p.date_entretien, la date de l'entretien elle-même renseignée dans la
    // fenêtre « Entretien planifié » : c'est cette date-là que l'on veut voir remonter
    // dans le diagramme, pas la date à laquelle le statut a été changé.
    const entretiensPlanifiesMoisRows = await dbAll(`
      SELECT p.id AS positionnement_id, p.besoin_id, p.candidat_id, c.nom AS candidat_nom, c.prenom AS candidat_prenom,
        b.titre AS besoin_titre, p.date_entretien, p.heure_entretien
      FROM positionnements p
      JOIN candidats c ON c.id = p.candidat_id
      JOIN besoins b ON b.id = p.besoin_id
      WHERE p.statut = 'entretien_planifie' AND p.date_entretien IS NOT NULL
        AND p.date_entretien >= @monthStart AND p.date_entretien < @monthEnd
      ORDER BY p.date_entretien ASC, p.heure_entretien ASC NULLS LAST
    `, { monthStart, monthEnd });

    // RDV pris (échanges de type « rendez_vous » ou « déjeuner » — un déjeuner
    // client est compté comme un RDV) CE MOIS-CI, sur la base de
    // date_rdv — la date du RDV lui-même, saisie dans la fenêtre dédiée qui
    // s'ouvre au choix du type « Rendez-vous » — et NON date_echange, qui reste
    // la date à laquelle CET échange (l'appel, l'e-mail annonçant le RDV) a
    // réellement eu lieu. Séparer les deux évite qu'un RDV prévu plus tard ne
    // fasse apparaître l'échange lui-même comme daté dans le futur dans le
    // journal des échanges. Alimente le diagramme dédié « RDV pris » du
    // tableau de bord (distinct du diagramme « Activité du mois »).
    const rdvPrisMoisRows = await dbAll(`
      SELECT ech.id, ech.date_echange, ech.date_rdv, ech.heure_rdv, ech.statut_rdv, ech.objet, ech.compte_rendu, ech.contact_id,
        c.nom AS contact_nom, c.prenom AS contact_prenom, e.nom AS entreprise_nom
      FROM echanges ech
      JOIN contacts c ON c.id = ech.contact_id
      JOIN entreprises e ON e.id = ech.entreprise_id
      WHERE ech.type IN ('rendez_vous', 'dejeuner') AND ech.date_rdv IS NOT NULL
        AND ech.date_rdv >= @monthStart AND ech.date_rdv < @monthEnd
      ORDER BY ech.date_rdv ASC, ech.heure_rdv ASC NULLS LAST
    `, { monthStart, monthEnd });

    // Total « RDV pris » depuis le tout début (tous statuts confondus, y
    // compris les annulés — un RDV annulé a bien été pris à un moment donné).
    // C'est ce chiffre-là qui est affiché sur la carte du tableau de bord ;
    // le détail par semaine (rdvParSemaine, plus bas) reste lui limité aux 8
    // dernières semaines pour la comparaison hebdomadaire.
    const rdvPrisTotalRow = await dbGet(`
      SELECT COUNT(*) c FROM echanges WHERE type IN ('rendez_vous', 'dejeuner') AND date_rdv IS NOT NULL
    `);

    // RDV « réalisés » — sous-ensemble des RDV pris du mois dont le statut a été
    // positionné sur 'realise' depuis la liste "RDV pris" du tableau de bord, une
    // fois le rendez-vous passé. Volontairement distinct du total "RDV pris" : un
    // RDV pris n'est pas automatiquement réalisé (annulation client, etc.).
    const rdvRealisesMoisRows = rdvPrisMoisRows.filter((r) => r.statut_rdv === 'realise');

    // Comparaison « RDV pris » semaine après semaine, sur les 8 dernières
    // semaines (lundi -> dimanche, semaine courante incluse) : c'est ce qui
    // alimente les diagrammes affichés quand on entre dans le widget « RDV
    // pris » du tableau de bord. On calcule les bornes de semaines en JS (plus
    // simple et plus sûr que de manipuler date_trunc('week', ...) sur des
    // dates stockées en TEXT), puis on répartit en mêmoire les échanges
    // récupérés sur la période totale — ce qui permet aussi de faire
    // apparaître les semaines à 0 RDV (indispensable pour une vraie
    // comparaison semaine après semaine).
    const WEEKS_BACK = 8;
    const mondayOf = (d) => {
      const date = new Date(d);
      const day = date.getDay(); // 0=dimanche, 1=lundi, ...
      const diff = day === 0 ? -6 : 1 - day;
      date.setDate(date.getDate() + diff);
      date.setHours(0, 0, 0, 0);
      return date;
    };
    const currentMonday = mondayOf(now);
    const weekStarts = Array.from({ length: WEEKS_BACK }, (_, i) => {
      const d = new Date(currentMonday);
      d.setDate(d.getDate() - (WEEKS_BACK - 1 - i) * 7);
      return d.toISOString().slice(0, 10);
    });
    const rangeStart = weekStarts[0];

    const rdvPourSemainesRows = await dbAll(`
      SELECT date_rdv, statut_rdv FROM echanges
      WHERE type IN ('rendez_vous', 'dejeuner') AND date_rdv IS NOT NULL AND date_rdv >= @rangeStart
    `, { rangeStart });

    const rdvParSemaine = weekStarts.map((ws) => {
      const weDate = new Date(`${ws}T00:00:00`);
      weDate.setDate(weDate.getDate() + 7);
      const we = weDate.toISOString().slice(0, 10);
      const n = rdvPourSemainesRows.filter((r) => r.date_rdv >= ws && r.date_rdv < we).length;
      return { semaine_debut: ws, n };
    });

    // Même comparaison hebdomadaire, restreinte aux RDV marqués « réalisé » —
    // alimente le diagramme du widget "RDV réalisés" du tableau de bord.
    const rdvRealisesRowsSemaines = rdvPourSemainesRows.filter((r) => r.statut_rdv === 'realise');
    const rdvRealisesParSemaine = weekStarts.map((ws) => {
      const weDate = new Date(`${ws}T00:00:00`);
      weDate.setDate(weDate.getDate() + 7);
      const we = weDate.toISOString().slice(0, 10);
      const n = rdvRealisesRowsSemaines.filter((r) => r.date_rdv >= ws && r.date_rdv < we).length;
      return { semaine_debut: ws, n };
    });

    res.json({
      totaux: { entreprises: totalEntreprises, contacts: totalContacts, candidats: totalCandidats, besoins_ouverts: besoinsOuverts },
      besoins_en_cours: besoinsEnCours,
      derniers_echanges: derniersEchanges,
      dernieres_fiches: dernieresFiches,
      besoins_par_statut: besoinsParStatut,
      besoins_prioritaires: besoinsPrioritaires,
      candidats_positionnes_recemment: candidatsPositionnesRecemment,
      alertes: {
        relances_en_retard: relancesEnRetard,
        besoins_sans_candidat: besoinsSansCandidat,
        candidats_prochainement_disponibles: candidatsProchainementDisponibles,
        fiches_incompletes: fichesIncompletes,
      },
      activite_mois: {
        besoins_detectes: besoinsDetectesMoisRows.length,
        candidats_positionnes: candidatsPositionnesMoisRows.length,
        entretiens_realises: entretiensRealisesMoisRows.length,
        entretiens_planifies: entretiensPlanifiesMoisRows.length,
      },
      activite_mois_details: {
        besoins_detectes: besoinsDetectesMoisRows,
        candidats_positionnes: candidatsPositionnesMoisRows,
        entretiens_realises: entretiensRealisesMoisRows,
        entretiens_planifies: entretiensPlanifiesMoisRows,
      },
      rdv_pris: {
        total: rdvPrisTotalRow.c,
        mois: rdvPrisMoisRows.length,
        mois_details: rdvPrisMoisRows,
        par_semaine: rdvParSemaine,
      },
      rdv_realises: {
        mois: rdvRealisesMoisRows.length,
        mois_details: rdvRealisesMoisRows,
        par_semaine: rdvRealisesParSemaine,
      },
    });
  } catch (err) { next(err); }
});

module.exports = router;
