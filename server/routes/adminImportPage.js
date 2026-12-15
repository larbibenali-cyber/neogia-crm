// Page utilitaire ponctuelle (pas liée au SPA React) pour importer en masse
// les CV d'un dossier local vers /api/candidats/bulk-import-cv. Ne montre ni
// ne stocke aucune donnée côté serveur : elle lit simplement le jeton de la
// session Supabase déjà ouverte dans le navigateur (localStorage, même
// origine que l'app) pour autoriser l'appel API, exactement comme le ferait
// l'app elle-même. À retirer une fois l'import terminé.
const express = require('express');
const router = express.Router();

router.get('/', (req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(\`<!doctype html>
<html><head><meta charset="utf-8"><title>Import CV - outil ponctuel</title></head>
<body style="font-family: sans-serif; max-width: 640px; margin: 40px auto; padding: 0 16px;">
  <h2>Import CV en masse (outil ponctuel)</h2>
  <p>Sélectionnez le dossier d'un lot (<code>CV_import\\\\batch_XX</code>) — tous les PDF qu'il contient seront envoyés. Nécessite d'être connecté au CRM dans un autre onglet de ce même navigateur.</p>
  <input type="file" id="files" webkitdirectory directory multiple />
  <button id="go">Importer</button>
  <pre id="out" style="white-space: pre-wrap; background:#f4f4f4; padding:10px; margin-top:20px; max-height: 60vh; overflow:auto;"></pre>
  <script>
    function getToken() {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
          try {
            const v = JSON.parse(localStorage.getItem(k));
            if (v && v.access_token) return v.access_token;
          } catch (e) {}
        }
      }
      return null;
    }
    document.getElementById('go').addEventListener('click', async () => {
      const out = document.getElementById('out');
      const token = getToken();
      if (!token) { out.textContent = 'Session introuvable : ouvrez le CRM (neogia-crm-app-production.up.railway.app) dans un autre onglet de ce navigateur, connectez-vous, puis rechargez cette page.'; return; }
      const allFiles = Array.from(document.getElementById('files').files);
      const files = allFiles.filter(function (f) { return /\\.pdf$/i.test(f.name); });
      if (!files.length) { out.textContent = 'Aucun fichier PDF trouvé dans le dossier sélectionné (' + allFiles.length + ' fichier(s) au total).'; return; }
      if (files.length > 30) { out.textContent = 'Trop de fichiers (' + files.length + ', max 30 par lot).'; return; }
      out.textContent = 'Envoi de ' + files.length + ' fichier(s) PDF...';
      const fd = new FormData();
      for (const f of files) fd.append('files', f);
      try {
        const resp = await fetch('/api/candidats/bulk-import-cv', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token },
          body: fd,
        });
        const json = await resp.json();
        out.textContent = 'Statut HTTP ' + resp.status + '\\n' + JSON.stringify(json, null, 2);
      } catch (e) {
        out.textContent = 'Erreur réseau : ' + e.message;
      }
    });
  </script>
</body></html>\`);
});

module.exports = router;
