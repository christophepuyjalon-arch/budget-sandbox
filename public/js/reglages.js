// Budget — réglages, guide, export
'use strict';

// ---------- réglages ----------
const TYPES = [['enveloppe', 'Dépense courante'], ['fixe', 'Charge fixe'], ['suivi', 'Sans budget'], ['hors', 'Hors budget']];
const enEuros = (c) => (c ? String(Math.round(c / 100)) : '0');
const enCentimesSaisis = (v) => Math.round(Number(String(v).replace(',', '.')) * 100) || 0;

async function dessinerReglages() {
  const d = donnees || { connexions: [], comptes: [], categories: [], regles: [], projets: [] };
  if (moi?.admin) dessinerSauvegardes();
  dessinerSommaire(d);

  // Règles personnelles
  const perso = (d.regles || []).filter((r) => r.source === 'perso');
  $('liste-regles').innerHTML = perso.map((r) => `<li><div>${echapper(r.motif)}<small>${r.montant ? `${fmt(r.montant)} seulement · ` : ''}${[r.categorie ? `→ ${echapper(nomCategorie(d, r.categorie))}` : '', r.note ? `« ${echapper(r.note)} »` : '', r.tags ? echapper(r.tags) : ''].filter(Boolean).join(' · ')}</small></div>
    <button class="action danger" data-regle="${echapper(r.id)}">Supprimer</button></li>`).join('') || '<li class="vide">Aucune règle personnelle pour l’instant.</li>';

  if (!moi?.admin) return;
  if (!$('liste-categories').dataset.modifie) dessinerCategories(d);
  dessinerReglagesTresorerie();

  // Comptes
  $('liste-comptes').innerHTML = d.comptes.map((c) => `<li class="compte-reglage" data-compte="${echapper(c.id)}"><div>
      <input class="compte-nom" value="${echapper(c.nom)}" aria-label="Nom du compte" maxlength="40">
      <small>${echapper(c.banque)}${c.iban ? ` · ${echapper(c.iban)}` : ''}${c.solde != null ? ` · solde ${fmt(c.solde)} (type ${echapper(c.solde_type || '?')}${c.solde_date ? `, ${echapper(c.solde_date)}` : ''})` : ''}</small>
      <div class="deux">
        <select class="compte-type" aria-label="Type">${[['courant', 'Compte courant'], ['epargne', 'Épargne']]
          .map(([v, t]) => `<option value="${v}" ${c.type === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </div>
      <label class="case"><input type="checkbox" class="compte-masque" ${c.masque ? 'checked' : ''}> Masquer ce compte</label>
    </div></li>`).join('') || '<li class="vide">Aucun compte.</li>';

  // Cartes (repérées par la fin de leur numéro dans les libellés)
  $('liste-cartes').innerHTML = (d.cartes || []).map((c) => `<li><div class="ligne-carte">
      <span>Carte …${echapper(c)}</span>
      <input data-carte="${echapper(c)}" value="${echapper(d.nomsCartes?.[c] || '')}" placeholder="Prénom" maxlength="30" aria-label="Titulaire de la carte …${echapper(c)}">
    </div></li>`).join('') || '<li class="vide">Aucun paiement par carte pour l’instant.</li>';

  // Banque
  $('connexions').innerHTML = d.connexions.map((c) => {
    const n = d.comptes.filter((x) => x.connexion === c.id).length;
    const etat = c.statut === 'active' ? (c.expire ? `accès valable jusqu’au ${dateCourte(c.expire)}` : 'accès actif') : 'accès expiré';
    return `<li><div>${echapper(c.banque)}<small>${n} compte(s) · ${etat}</small></div>
      <span><button class="action" data-renouveler="${echapper(c.id)}">Renouveler</button>
      <button class="action danger" data-retirer="${echapper(c.id)}">Retirer</button></span></li>`;
  }).join('') || '<li class="vide">Aucune banque connectée.</li>';

  try {
    const { appareils } = await api('/api/appareils');
    $('appareils').innerHTML = appareils.map((a) => `<li><div>${echapper(a.nom)}${a.moi ? ' (ce téléphone)' : ''}
      <small>${a.admin ? 'administrateur · ' : ''}vu ${depuis(a.vu)}</small></div>
      ${a.moi ? '' : `<button class="action danger" data-appareil="${echapper(a.id)}">Retirer</button>`}</li>`).join('');
    if (!rubriqueOuverte) dessinerSommaire(d);
  } catch (e) {
    $('appareils').innerHTML = `<li class="vide">${echapper(e.message)}</li>`;
  }
}

$('liste-regles').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-regle]');
  if (!b) return;
  await api(`/api/regles/${encodeURIComponent(b.dataset.regle)}`, { method: 'DELETE' }).catch((err) => alert(err.message));
  await charger();
});

// Budgets (catégories)
function dessinerCategories(d) {
  delete $('liste-categories').dataset.modifie;
  $('liste-categories').innerHTML = d.categories.map((c) => ligneCategorie(c)).join('');
  majTotalBudget();
}
// Total du budget mensuel pendant la saisie, comparé aux revenus moyens des 3 derniers mois complets.
let revenusMoyens = null;
function majTotalBudget() {
  const lignes = [...document.querySelectorAll('.ligne-categorie')].map((l) => ({
    type: l.querySelector('.cat-type').value, budget: enCentimesSaisis(l.querySelector('.cat-budget').value),
  }));
  const somme = (t) => lignes.filter((l) => l.type === t).reduce((s, l) => s + l.budget, 0);
  const fixes = somme('fixe'), courantes = somme('enveloppe'), total = fixes + courantes;
  let html = `<div class="total-ligne"><span>Total du budget mensuel</span><b>${fmt(total)}</b></div>
    <small>charges fixes ${fmt(fixes)} + dépenses courantes ${fmt(courantes)}</small>`;
  if (revenusMoyens) {
    const reste = revenusMoyens - total;
    html += `<div class="total-ligne"><span>Revenus moyens (3 derniers mois)</span><b>${fmt(revenusMoyens)}</b></div>
      <div class="total-ligne"><span>Reste pour les projets et l’épargne</span><b class="${reste < 0 ? 'negatif' : 'positif'}">${fmtSigne(reste)}</b></div>
      <small>soit ${fmtSigne(reste * 12)} par an, à comparer aux budgets de vos projets</small>`;
  }
  $('total-budget').innerHTML = html;
  if (revenusMoyens === null) {
    revenusMoyens = 0;
    chargerHistorique().then(() => {
      const m0 = moisCourant();
      const prec = [1, 2, 3].map((n) => decalerMois(m0, -n));
      const ops = opsHistorique().filter((o) => o.cat === 'revenus' && !o.projet && !o.epargne && prec.includes(o.date.slice(0, 7)));
      const mois = prec.filter((m) => ops.some((o) => o.date.startsWith(m)));
      revenusMoyens = mois.length ? Math.round(ops.reduce((t, o) => t + o.montant, 0) / mois.length) : 0;
      if (revenusMoyens) majTotalBudget();
    }).catch(() => {});
  }
}
function ligneCategorie(c) {
  return `<div class="ligne-categorie" data-id="${echapper(c.id || '')}">
    <input class="cat-nom" value="${echapper(c.nom)}" aria-label="Nom" maxlength="40" placeholder="Nom">
    <div class="deux">
      <select class="cat-type" aria-label="Type">${TYPES.map(([v, t]) => `<option value="${v}" ${c.type === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <label class="cat-budget-l"><input class="cat-budget" type="number" inputmode="decimal" min="0" step="1" value="${enEuros(c.budget)}" aria-label="Budget mensuel en euros"> €/mois</label>
    </div>
    <button type="button" class="action danger cat-suppr">Supprimer</button></div>`;
}
$('liste-categories').addEventListener('input', () => { $('liste-categories').dataset.modifie = '1'; majTotalBudget(); });
$('liste-categories').addEventListener('change', majTotalBudget);
$('liste-categories').addEventListener('click', (e) => {
  if (!e.target.classList.contains('cat-suppr')) return;
  const ligne = e.target.closest('.ligne-categorie');
  if (!confirm(`Supprimer « ${ligne.querySelector('.cat-nom').value} » ? Ses opérations repasseront « à classer ».`)) return;
  ligne.remove();
  $('liste-categories').dataset.modifie = '1';
  majTotalBudget();
});
$('btn-ajout-categorie').addEventListener('click', () => {
  $('liste-categories').insertAdjacentHTML('beforeend', ligneCategorie({ nom: '', type: 'enveloppe', budget: 0 }));
  $('liste-categories').dataset.modifie = '1';
  $('liste-categories').lastElementChild.querySelector('.cat-nom').focus();
});
$('btn-enregistrer-categories').addEventListener('click', async () => {
  const categories = [...document.querySelectorAll('.ligne-categorie')].map((l) => ({
    id: l.dataset.id || undefined,
    nom: l.querySelector('.cat-nom').value.trim(),
    type: l.querySelector('.cat-type').value,
    budget: enCentimesSaisis(l.querySelector('.cat-budget').value),
  })).filter((c) => c.nom);
  try {
    await api('/api/categories', { method: 'PUT', body: JSON.stringify({ categories }) });
    delete $('liste-categories').dataset.modifie;
    await charger();
    dessinerCategories(donnees);
    statut('Budgets enregistrés ✓');
  } catch (e) { alert(e.message); }
});

// Comptes : enregistrement à chaque modification
$('liste-comptes').addEventListener('change', async (e) => {
  const li = e.target.closest('[data-compte]');
  if (!li) return;
  const type = li.querySelector('.compte-type').value;
  try {
    await api(`/api/comptes/${encodeURIComponent(li.dataset.compte)}`, {
      method: 'PATCH',
      body: JSON.stringify({ type, masque: li.querySelector('.compte-masque').checked, nom: li.querySelector('.compte-nom').value }),
    });
    await charger();
  } catch (err) { alert(err.message); }
});

$('liste-cartes').addEventListener('change', async () => {
  const noms = Object.fromEntries([...document.querySelectorAll('[data-carte]')].map((i) => [i.dataset.carte, i.value]));
  try { await api('/api/cartes', { method: 'PUT', body: JSON.stringify({ noms }) }); await charger(); } catch (e) { alert(e.message); }
});

// Banque
$('connexions').addEventListener('click', async (e) => {
  const d = donnees;
  const ren = e.target.closest('[data-renouveler]');
  if (ren) return renouveler(d.connexions.find((c) => c.id === ren.dataset.renouveler));
  const ret = e.target.closest('[data-retirer]');
  if (!ret || !confirm('Retirer cette banque ? Budget ne la consultera plus. Ses comptes et tout l’historique des opérations sont conservés ; une nouvelle connexion à la même banque les reprendra.')) return;
  await api(`/api/connexions/${encodeURIComponent(ret.dataset.retirer)}`, { method: 'DELETE' }).catch((err) => alert(err.message));
  await charger();
});
$('appareils').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-appareil]');
  if (!b || !confirm('Retirer l’accès de ce téléphone ?')) return;
  await api(`/api/appareils/${encodeURIComponent(b.dataset.appareil)}`, { method: 'DELETE' }).catch((err) => alert(err.message));
  dessinerReglages();
});

let banques = null;
$('btn-connecter').addEventListener('click', async () => {
  $('choix-banque').hidden = false;
  $('btn-connecter').hidden = true;
  $('cherche-banque').focus();
  await chargerBanques();
});
async function chargerBanques() {
  $('banques').innerHTML = '<li class="vide">Chargement de la liste…</li>';
  try {
    banques = (await api(`/api/banques?pays=${$('pays-banque').value}`)).banques;
    listerBanques();
  } catch (e) {
    $('banques').innerHTML = `<li class="vide">${echapper(e.message)}</li>`;
  }
}
const sansAccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function listerBanques() {
  if (!banques) return;
  const q = sansAccent($('cherche-banque').value.trim());
  const liste = banques.filter((b) => !q || sansAccent(b.nom).includes(q)).slice(0, 60);
  $('banques').innerHTML = liste.map((b) => `<li><button data-i="${banques.indexOf(b)}">${b.logo ? `<img src="${echapper(b.logo)}" alt="" loading="lazy">` : ''}${echapper(b.nom)}</button></li>`).join('')
    || '<li class="vide">Aucune banque ne correspond.</li>';
}
$('banques').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) connecter(banques[b.dataset.i]); });
$('cherche-banque').addEventListener('input', listerBanques);
$('pays-banque').addEventListener('change', chargerBanques);

async function connecter(banque) {
  statut('Ouverture de la banque…');
  try {
    const { url } = await api('/api/banque/connecter', { method: 'POST', body: JSON.stringify(banque) });
    location.href = url;
  } catch (e) {
    alert(`Connexion impossible : ${e.message}`);
  }
}

async function renouveler(connexion) {
  try {
    const liste = banques || (await api(`/api/banques?pays=${encodeURIComponent(connexion.pays || 'FR')}`)).banques;
    const b = liste.find((x) => x.nom === connexion.banque) || { nom: connexion.banque, pays: connexion.pays };
    await connecter(b);
  } catch (e) {
    alert(`Renouvellement impossible : ${e.message}`);
  }
}

// Invitations
let lienInvitation = null;
$('form-invitation').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await api('/api/invitations', { method: 'POST', body: JSON.stringify({ nom: $('nom-invite').value }) });
    lienInvitation = r.lien;
    const qr = qrcode(0, 'M');
    qr.addData(r.lien);
    qr.make();
    $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    $('code-invitation').textContent = r.code;
    $('expire-invitation').textContent = `Valable jusqu’au ${new Date(r.expire).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.`;
    $('invitation').hidden = false;
    dessinerReglages();
  } catch (err) {
    alert(err.message);
  }
});
$('btn-partager').addEventListener('click', async () => {
  if (!lienInvitation) return;
  const texte = `Voici ton accès à Budget. Ouvre ce lien sur ton téléphone (dans Safari sur iPhone) : ${lienInvitation}`;
  if (navigator.share) {
    await navigator.share({ title: 'Budget', text: texte }).catch(() => {});
  } else {
    await navigator.clipboard?.writeText(lienInvitation).catch(() => {});
    alert('Lien copié.');
  }
});

$('btn-deconnexion').addEventListener('click', async () => {
  if (!confirm('Désactiver ce téléphone ? Il faudra un nouveau code pour y revenir.')) return;
  await api('/api/deconnexion', { method: 'POST' }).catch(() => {});
  try { localStorage.clear(); } catch { /* rien */ }
  location.href = '/';
});

// ---------- guide rapide (l'essentiel pour suivre le budget, sans les réglages) ----------
const GUIDE = [
  ['👋', 'Bienvenue dans Budget', 'Les opérations du compte joint et des deux cartes arrivent toutes seules, deux fois par jour. Il n’y a rien à saisir. Ce guide te montre où regarder.'],
  ['🏦', 'Les comptes', 'Chaque budget est présenté comme un compte. Le 1er du mois, le compte <b>Quotidien</b> (courses, shopping) est rechargé avec son budget, puis il baisse à chaque achat. S’il passe <b class="negatif">en rouge</b>, le budget du mois est dépassé. Même principe pour les charges fixes.'],
  ['🧾', 'Le relevé', 'Touche un compte pour voir son relevé, comme à la banque : chaque dépense, et le solde après chacune. Touche une opération pour la classer ou la commenter.'],
  ['🧭', 'Le pilotage', 'Fin de mois, le salaire tombe et le compte paraît confortable… mais le crédit, les factures et les cartes arrivent juste derrière. L’onglet <b>Pilotage</b> répond à une seule question : <b>comment je serai au 10 ?</b> Le <b>calendrier</b> montre le solde de chaque soir en couleur (vert : tranquille, orange : sous l’objectif, rouge : au-delà du découvert) ; touche un jour pour voir ce qui passe. Il donne le solde prévu, le creux d’ici là, et <b>ce que tu peux encore dépenser</b> sans passer sous ton objectif. En dessous : tout ce qui va passer. Touche une ligne pour la changer « cette fois seulement » ; <b>Mon échéancier</b> rassemble ce qui revient chaque mois, et c’est toi qui décides de ce qu’il contient.'],
  ['🧳', 'Les projets', 'Les grosses dépenses prévues (vacances, cadeaux de Noël, impôts…) ont leur propre budget, financé par le <b>livret projets</b> : elles ne comptent pas dans le quotidien. Sur la page Comptes, chaque projet a son solde (budget moins dépensé). L’onglet <b>Projets</b> montre le plan mois par mois et le bilan de chaque projet.'],
  ['🏷️', 'Classer une opération', 'Onglet <b>Opérations</b>, puis « À classer ». Touche une opération et choisis sa catégorie. Ajoute un commentaire ou un <b>#tag</b> (#paris, #noel…) pour regrouper des dépenses de plusieurs catégories. Coche « Faire de même… » pour que l’app s’en souvienne. Pour une dépense de projet : « Projet, opération récurrente… » en bas de la fiche.'],
  ['🔎', 'Chercher et filtrer', 'La recherche trouve un mot, un <b>montant</b> (« 45 » : de 45 à 45,99 €) ou un <b>#tag</b> ; un <b>moins</b> exclut (« #italie -airbnb »). Le bouton <b>Filtres</b> combine période (mois, 12 mois, dates précises, tout l’historique), catégories, projets, tags, sens et cartes. Le total s’affiche en haut, et « Exporter » donne un fichier pour Excel.'],
  ['☑️', 'Plusieurs à la fois', '<b>Appui long</b> sur une opération (ou « Sélectionner ») : coche-en plusieurs, ou « Tout sélectionner » après une recherche, puis range-les d’un coup dans une catégorie, un projet, ou ajoute-leur un tag.'],
  ['✅', 'C’est tout !', 'Les montants des budgets et des projets, ainsi que les réglages, sont gérés par l’administrateur. Pour revoir ce guide : le bouton <b>?</b> en haut de la page Comptes.'],
];
let etapeGuide = 0;
function ouvrirGuide() {
  etapeGuide = 0;
  afficherEtapeGuide();
  if (!$('dlg-guide').open) $('dlg-guide').showModal();
}
function afficherEtapeGuide() {
  const [icone, titre, texte] = GUIDE[etapeGuide];
  $('guide-etapes').innerHTML = `<div class="guide-icone" aria-hidden="true">${icone}</div><h2>${titre}</h2><p>${texte}</p>`;
  $('guide-points').innerHTML = GUIDE.map((_, i) => `<i class="${i === etapeGuide ? 'actif' : ''}"></i>`).join('');
  $('guide-prec').style.visibility = etapeGuide ? 'visible' : 'hidden';
  $('guide-suiv').textContent = etapeGuide === GUIDE.length - 1 ? 'Compris' : 'Suivant';
}
$('guide-prec').addEventListener('click', () => { etapeGuide = Math.max(0, etapeGuide - 1); afficherEtapeGuide(); });
$('guide-suiv').addEventListener('click', () => {
  if (etapeGuide < GUIDE.length - 1) { etapeGuide++; afficherEtapeGuide(); return; }
  $('dlg-guide').close();
});
$('dlg-guide').addEventListener('close', () => ecrire('guide-vu', true));
$('btn-guide').addEventListener('click', ouvrirGuide);
$('btn-guide-reglages').addEventListener('click', ouvrirGuide);

// ---------- export CSV ----------
// Depuis les résultats de l'onglet Opérations (filtres et recherche) : un fichier pour Excel ou Claude.
const champCsv = (v) => { const t = v == null ? '' : String(v); return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const montantCsv = (c) => (c / 100).toFixed(2).replace('.', ',');
async function exporterCsv(ops, nom) {
  const d = donnees;
  const types = Object.fromEntries(TYPES);
  const comptes = Object.fromEntries(d.comptes.map((c) => [c.id, c.nom]));
  const entetes = ['Date', 'Date de débit', 'Mois', 'Libellé', 'Contrepartie', 'Montant', 'Catégorie', 'Type de catégorie', 'Projet', 'Tags', 'Commentaire', 'Carte', 'Compte', 'Statut'];
  const lignes = ops.map((o) => {
    const c = d.categories.find((x) => x.id === o.cat);
    return [o.date, o.date_compta || o.date, o.date.slice(0, 7), o.libelle, o.contrepartie, montantCsv(o.montant),
      o.epargne ? 'Épargne' : c?.nom || 'À classer', o.epargne ? '' : types[c?.type] || '', o.projetNom || '', (o.tagsListe || []).join(' '), o.commentaire || '',
      o.carte ? nomCarte(d, o.carte) : '', comptes[o.compte] || '', o.statut === 'AVNR' ? 'Carte, pas encore débitée' : o.statut === 'PDNG' ? 'En cours' : 'Débitée'];
  });
  // Point-virgule et virgule décimale : ce qu'Excel attend en français. BOM pour les accents.
  const csv = '\ufeff' + [entetes, ...lignes].map((l) => l.map(champCsv).join(';')).join('\r\n');
  const fichier = new File([csv], nom, { type: 'text/csv' });
  // iPhone : la feuille de partage (Fichiers, Mail, Claude…) ; ailleurs, un téléchargement.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (ios && navigator.canShare?.({ files: [fichier] })) {
    try { await navigator.share({ files: [fichier], title: nom }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(fichier);
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  statut(`Export : ${ops.length} opération${ops.length > 1 ? 's' : ''}`);
}

// ---------- sauvegarde ----------
const nomSauvegarde = (s) => (s.id === 'avant-restauration' ? 'Juste avant la dernière restauration' : `Sauvegarde de ${nomMois(s.id)}`);
async function dessinerSauvegardes() {
  try {
    const { sauvegardes } = await api('/api/sauvegardes');
    $('liste-sauvegardes').innerHTML = sauvegardes.map((s) => `<li><div>${echapper(nomSauvegarde(s))}<small>${dateCourte(s.date)} · ${Math.max(1, Math.round(s.taille / 1024))} Ko</small></div>
      <span><a class="action" href="/api/sauvegarde?id=${encodeURIComponent(s.id)}" download>Télécharger</a>
      <button class="action" data-restaurer="${echapper(s.id)}">Restaurer</button></span></li>`).join('')
      || '<li class="vide">La première sauvegarde automatique sera faite à la prochaine synchronisation.</li>';
  } catch (e) { $('liste-sauvegardes').innerHTML = `<li class="vide">${echapper(e.message)}</li>`; }
}
$('btn-sauvegarde').addEventListener('click', () => { location.href = '/api/sauvegarde'; });
async function restaurerSauvegarde(corps, nom) {
  if (!confirm(`Restaurer ${nom} ?\n\nCatégories, budgets, règles, projets et livret reviennent à leur état de ce moment-là. L’état actuel est gardé à part, au cas où.`)) return;
  try {
    const r = await api('/api/restaurer', { method: 'POST', body: JSON.stringify(corps) });
    alert(`Restauré : ${r.categories} catégories, ${r.regles} règles, ${r.projets} projets, ${r.operations} opérations classées à la main.`);
    await charger();
    dessinerReglages();
  } catch (e) { alert(e.message); }
}
$('liste-sauvegardes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-restaurer]');
  if (b) restaurerSauvegarde({ id: b.dataset.restaurer }, `la ${nomSauvegarde({ id: b.dataset.restaurer }).toLowerCase()}`);
});
$('fichier-restauration').addEventListener('change', async () => {
  const f = $('fichier-restauration').files[0];
  $('fichier-restauration').value = '';
  if (!f) return;
  let s;
  try { s = JSON.parse(await f.text()); } catch { alert('Ce fichier n’est pas une sauvegarde de Budget.'); return; }
  restaurerSauvegarde({ sauvegarde: s }, `la sauvegarde du ${s.date ? dateCourte(s.date) : '?'}`);
});


// ---------- sommaire des réglages ----------
// Un bouton par rubrique, avec un résumé ; la rubrique s'ouvre seule, « ‹ Réglages » (ou le retour du téléphone) revient au sommaire.
const RUBRIQUES = [
  ['Budget', [['bloc-budgets', '💶', 'Budgets du mois'], ['bloc-tresorerie', '🛟', 'Trésorerie'], ['bloc-regles', '🏷️', 'Règles de classement']]],
  ['Banque et comptes', [['bloc-banque', '🏦', 'Banque'], ['bloc-comptes', '💳', 'Comptes et cartes']]],
  ['Famille et données', [['bloc-famille', '👨‍👩‍👧', 'Famille'], ['bloc-sauvegarde', '💾', 'Sauvegarde'], ['bloc-telephone', '📱', 'Ce téléphone']]],
];
function resumeRubrique(id, d) {
  const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  switch (id) {
    case 'bloc-budgets': {
      const b = d.categories.filter((c) => c.type === 'fixe' || c.type === 'enveloppe');
      return `${fmt(b.reduce((t, c) => t + (c.budget || 0), 0))} par mois · ${pluriel(b.length, 'catégorie')}`;
    }
    case 'bloc-tresorerie': {
      const t = d.tresorerie || {};
      return [t.objectif != null ? `objectif de creux ${fmt(t.objectif)}` : '', t.decouvert != null ? `découvert ${fmt(t.decouvert)}` : ''].filter(Boolean).join(' · ') || 'Coussin, découvert, objectif de creux';
    }
    case 'bloc-regles': { const n = (d.regles || []).filter((r) => r.source === 'perso').length; return n ? `${n} règle${n > 1 ? 's' : ''} personnelle${n > 1 ? 's' : ''}` : 'Aucune règle personnelle'; }
    case 'bloc-banque': return d.connexions.map((c) => `${c.banque} · ${c.statut !== 'active' ? 'accès expiré' : c.expire ? `accès jusqu’au ${dateCourte(c.expire)}` : 'connectée'}`).join(' · ') || 'Aucune banque connectée';
    case 'bloc-comptes': return `${pluriel(d.comptes.filter((c) => !c.masque).length, 'compte')}${(d.cartes || []).length ? ` · ${pluriel(d.cartes.length, 'carte')}` : ''}`;
    case 'bloc-famille': { const n = document.querySelectorAll('#appareils li:not(.vide)').length; return n ? pluriel(n, 'téléphone') : 'Inviter un téléphone'; }
    case 'bloc-sauvegarde': return 'Automatique chaque mois · télécharger, restaurer';
    case 'bloc-telephone': return `${moi?.nom ? `${moi.nom} · ` : ''}version ${VERSION_APP}`;
    default: return '';
  }
}
function dessinerSommaire(d) {
  $('sommaire-reglages').innerHTML = RUBRIQUES.map(([titre, l]) => {
    const visibles = l.filter(([id]) => !$(id).hidden);
    return visibles.length ? `<h3 class="titre-section">${titre}</h3><div class="sommaire-groupe">${visibles.map(([id, icone, nom]) =>
      `<button data-rubrique="${id}"><span class="icone" aria-hidden="true">${icone}</span><span class="texte"><b>${nom}</b><small>${echapper(resumeRubrique(id, d))}</small></span><span class="fleche-droite" aria-hidden="true">›</span></button>`).join('')}</div>` : '';
  }).join('');
}
let rubriqueOuverte = null;
function ouvrirRubrique(id, historiser = true) {
  rubriqueOuverte = id;
  const page = $('page-reglages');
  page.classList.add('sous-page');
  document.querySelectorAll('#page-reglages > .bloc').forEach((b) => b.classList.toggle('actif', b.id === id));
  const nom = RUBRIQUES.flatMap(([, l]) => l).find(([x]) => x === id)?.[2] || 'Réglages';
  $('titre-reglages').textContent = nom;
  $('retour-reglages').hidden = false;
  window.scrollTo(0, 0);
  if (historiser) history.pushState({ rubrique: id }, '');
}
function fermerRubrique() {
  rubriqueOuverte = null;
  $('page-reglages').classList.remove('sous-page');
  $('titre-reglages').textContent = 'Réglages';
  $('retour-reglages').hidden = true;
  if (donnees) dessinerSommaire(donnees);
  window.scrollTo(0, 0);
}
$('sommaire-reglages').addEventListener('click', (e) => { const b = e.target.closest('[data-rubrique]'); if (b) ouvrirRubrique(b.dataset.rubrique); });
$('retour-reglages').addEventListener('click', () => { if (history.state?.rubrique) history.back(); else fermerRubrique(); });
window.addEventListener('popstate', () => { if (rubriqueOuverte) fermerRubrique(); });
