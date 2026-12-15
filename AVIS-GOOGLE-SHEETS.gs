/**
 * ARABICA — Avis clients en ligne (partagés entre tous les visiteurs)
 * --------------------------------------------------------------------
 * Gratuit, sans serveur, sans clé API : les avis sont enregistrés dans
 * une feuille Google Sheets qui appartient au restaurant.
 *
 * INSTALLATION (5 minutes, une seule fois) :
 * 1. Sur le compte Google du restaurant, créez une feuille Google Sheets
 *    nommée « ARABICA — Avis ».
 * 2. Menu Extensions → Apps Script. Effacez le code et collez tout ce fichier.
 * 3. Cliquez sur Enregistrer, puis Déployer → Nouveau déploiement.
 *    - Type : Application Web
 *    - Exécuter en tant que : Moi
 *    - Qui a accès : Tout le monde
 *    Cliquez sur Déployer et autorisez l'accès demandé par Google.
 * 4. Copiez l'URL qui se termine par /exec.
 * 5. Dans index.html, cherchez  avisApiUrl: ""  et collez l'URL entre les guillemets.
 *
 * MODÉRATION : dans l'onglet « Avis », écrivez NON dans la colonne « visible »
 * pour masquer un avis, ou supprimez simplement la ligne.
 * Pour valider chaque avis avant publication, mettez MODERATION = true ci-dessous :
 * les nouveaux avis arriveront avec « NON » et vous écrirez OUI pour les publier.
 */
const MODERATION = false;
const ONGLET = "Avis";
const MAX_AFFICHES = 100;

function feuille_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(ONGLET);
  if (!s) {
    s = ss.insertSheet(ONGLET);
    s.appendRow(["date", "nom", "note", "texte", "visible"]);
    s.setFrozenRows(1);
  }
  return s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Empêche l'exécution de formules saisies par un visiteur (=, +, -, @)
function propre_(v, max) {
  let s = String(v || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function doGet() {
  const lignes = feuille_().getDataRange().getValues().slice(1);
  const avis = lignes
    .filter(r => String(r[4]).trim().toUpperCase() === "OUI")
    .map(r => ({ date: r[0], nom: String(r[1]).replace(/^'/, ""), note: Number(r[2]) || 5, texte: String(r[3]).replace(/^'/, "") }))
    .reverse()
    .slice(0, MAX_AFFICHES);
  return json_({ ok: true, avis: avis });
}

function doPost(e) {
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (d.website) return json_({ ok: false });                       // piège anti-robots
    const nom = propre_(d.nom, 60), texte = propre_(d.texte, 400);
    const note = Math.max(1, Math.min(5, Math.round(Number(d.note) || 0)));
    if (nom.length < 2 || texte.length < 5 || !note) return json_({ ok: false, erreur: "champs" });

    // Limites anti-spam : doublons et volume par heure
    const cache = CacheService.getScriptCache();
    const empreinte = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, nom + "|" + texte));
    if (cache.get(empreinte)) return json_({ ok: false, erreur: "doublon" });
    const n = Number(cache.get("volume") || 0);
    if (n > 60) return json_({ ok: false, erreur: "limite" });
    cache.put(empreinte, "1", 21600); cache.put("volume", String(n + 1), 3600);

    const verrou = LockService.getScriptLock(); verrou.waitLock(5000);
    feuille_().appendRow([new Date(), nom, note, texte, MODERATION ? "NON" : "OUI"]);
    verrou.releaseLock();
    return json_({ ok: true, publie: !MODERATION });
  } catch (err) {
    return json_({ ok: false, erreur: String(err) });
  }
}
