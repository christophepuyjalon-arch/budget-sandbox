// Budget — démarrage, activation, chargement
'use strict';

// ---------- démarrage ----------
async function demarrer() {
  const params = new URLSearchParams(location.search);
  const messageBanque = params.get('banque') === 'ok'
    ? `Banque connectée ✓${params.get('message') ? ` (${params.get('message')})` : ''}`
    : params.get('banque') === 'erreur' ? `Connexion à la banque impossible : ${params.get('message') || 'raison inconnue'}` : null;
  const codeInvitation = location.pathname.startsWith('/i/') ? decodeURIComponent(location.pathname.slice(3)) : null;
  if (messageBanque || codeInvitation) history.replaceState(null, '', '/');

  try {
    moi = (await api('/api/moi')).moi;
  } catch (e) {
    if (e instanceof NonActive) return afficherActivation(codeInvitation);
    // Hors ligne : on montre les dernières données connues.
    moi = lire('moi');
    if (!moi) return afficherActivation(codeInvitation);
  }
  ecrire('moi', moi);
  afficherApp();
  if (messageBanque) statut(messageBanque);
  if (params.get('banque') === 'erreur') afficherPage('reglages');
}

// ---------- activation ----------
function afficherActivation(code) {
  $('app').hidden = true;
  $('installer').hidden = true;
  $('activation').hidden = false;
  $('act-invitation').hidden = !code;
  if (code) $('code').value = code;
}

async function activerAvec(code, nom) {
  $('erreur-activation').textContent = '';
  try {
    const r = await api('/api/activer', { method: 'POST', body: JSON.stringify({ code, nom }) });
    moi = r.moi;
    ecrire('moi', moi);
    if (estInstallee()) afficherApp();
    else afficherGuideInstallation();
  } catch (e) {
    $('erreur-activation').textContent = e.message;
  }
}

$('btn-activer-invitation').addEventListener('click', () => activerAvec($('code').value, ''));
$('form-activation').addEventListener('submit', (e) => {
  e.preventDefault();
  activerAvec($('code').value, $('nom-appareil').value);
});

function afficherGuideInstallation() {
  $('activation').hidden = true;
  $('installer').hidden = false;
  const ios = estIOS();
  $('guide-ios').hidden = !ios;
  $('guide-android').hidden = ios;
  $('btn-installer').hidden = !invitationInstall;
  $('guide-android-menu').hidden = !!invitationInstall;
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  invitationInstall = e;
  if (!$('installer').hidden) { $('btn-installer').hidden = false; $('guide-android-menu').hidden = true; }
});
$('btn-installer').addEventListener('click', async () => {
  if (!invitationInstall) return;
  invitationInstall.prompt();
  await invitationInstall.userChoice.catch(() => null);
  invitationInstall = null;
  afficherApp();
});
$('btn-continuer').addEventListener('click', () => afficherApp());

// ---------- application ----------
function afficherApp() {
  $('activation').hidden = true;
  $('installer').hidden = true;
  $('app').hidden = false;
  $('moi-nom').textContent = moi ? `Activé au nom de ${moi.nom}${moi.admin ? ' (administrateur)' : ''}. Version ${VERSION_APP}.` : '';
  for (const id of ['bloc-banque', 'bloc-famille', 'bloc-budgets', 'bloc-comptes', 'bloc-tresorerie', 'bloc-sauvegarde']) $(id).hidden = !moi?.admin;
  const cache = lire(`etat:${mois}`);
  if (cache?.categories) { donnees = cache; dessiner(); }
  charger();
  // Guide rapide : ouvert tout seul la première fois sur les téléphones invités.
  if (moi && !moi.admin && !lire('guide-vu')) setTimeout(() => ouvrirGuide(), 600);
}

async function charger({ garderHistorique = false } = {}) {
  try {
    donnees = await api(`/api/etat?mois=${mois}`);
    ecrire(`etat:${mois}`, donnees);
    if (!garderHistorique) historique = null;   // une modification a pu changer le classement
    dessiner();
    rafraichirVuesHistorique();
  } catch (e) {
    if (e instanceof NonActive) return afficherActivation(null);
    statut(donnees ? 'Hors ligne : dernières données connues.' : e.message);
  }
}

let calcul = null;
function dessiner() {
  const d = donnees;
  if (!d?.categories) return;
  calcul = calculer(d);
  if (!$('statut').textContent || $('statut').dataset.auto) statut(d.synchro ? `Mis à jour ${depuis(d.synchro.date)}` : '', true);
  dessinerAlertes(d);
  document.querySelectorAll('.mois-nom').forEach((e) => { e.textContent = nomMois(d.mois); });
  document.querySelectorAll('.mois-prec').forEach((b) => { b.disabled = d.mois <= d.premierMois; });
  document.querySelectorAll('.mois-suiv').forEach((b) => { b.disabled = d.mois >= moisCourant(); });
  dessinerAccueil(d, calcul);
  dessinerOperations(d, calcul);
  $('section-prevision').hidden = d.mois !== moisCourant() || !d.comptes.length;
  document.querySelectorAll('.mois-courant-btn').forEach((b) => { b.hidden = d.mois === moisCourant(); });
  dessinerComptes();
  majConseil();
  if (!$('page-projets').hidden) dessinerPageProjets();
  if (d.mois !== moisCourant()) majLigneAtterrissage();
  if (d.mois === moisCourant()) dessinerPrevision();
  if (!$('page-reglages').hidden) dessinerReglages();
}
