// Budget — onglet Opérations, recherche, fiche, sélection, tags
'use strict';

// ---------- Opérations ----------
function dessinerOperations(d, k) {
  dessinerBarreFiltres();
  const actif = nbFiltres(F) > 0;
  let liste = k.ops;
  let titreFiltre = '';
  if (actif) {
    liste = F.cats.length === 1 && F.cats[0] === 'differe' && k.cartesSansDetail ? k.debitsCartes : liste.filter((o) => passeFiltres(o, F));
    const total = liste.reduce((t, o) => t + o.montant, 0);
    dernierResultat = { ops: liste, nom: `budget-${d.mois}` };
    titreFiltre = `<p class="filtre-actif"><span>${liste.length} opération${liste.length > 1 ? 's' : ''} · <b>${fmtSigne(total)}</b></span>
      <button data-exporter="1">Exporter</button></p>`;
  }
  const entrees = k.ops.filter((o) => o.montant > 0).reduce((s, o) => s + o.montant, 0);
  const sorties = k.ops.filter((o) => o.montant < 0).reduce((s, o) => s + o.montant, 0);
  $('entrees').textContent = fmt(entrees);
  $('sorties').textContent = fmt(-sorties);
  $('ecart').textContent = fmtSigne(entrees + sorties);
  $('ecart').className = entrees + sorties < 0 ? 'negatif' : 'positif';

  let html = titreFiltre + aVenirCategorie(d), jourCourant = null;
  opsAffichees.clear();
  for (const o of liste) {
    if (o.date !== jourCourant) { jourCourant = o.date; html += `<h3 class="jour">${nomJour(o.date)}</h3>`; }
    html += htmlOp(o, d);
  }
  $('operations').innerHTML = html || `<p class="vide">${F.aClasser ? 'Tout est classé ✓' : 'Aucune opération.'}</p>`;
}

// Une ligne d'opération (liste du mois et résultats de recherche).
const opsAffichees = new Map();
function htmlOp(o, d, avecDate = false) {
  opsAffichees.set(o.id, o);
  const etiquette = o.epargne ? 'Épargne' : o.projetNom ? `Projet · ${o.projetNom}` : o.cat ? nomCategorie(d, o.cat) : 'À classer';
  const nomCompte = d.comptes.length > 1 ? d.comptes.find((c) => c.id === o.compte)?.nom : null;
  const detail = [avecDate ? new Date(`${o.date}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : null,
    o.contrepartie && o.contrepartie !== o.libelle ? o.contrepartie : null,
    o.carte ? nomCarte(d, o.carte) : nomCompte].filter(Boolean).join(' · ');
  const choisie = selection?.has(o.id);
  if (choisie) selection.set(o.id, o);
  return `<button class="op ${o.statut === 'PDNG' ? 'encours' : o.statut === 'AVNR' ? 'adebiter' : ''} ${choisie ? 'choisie' : ''}" data-op="${echapper(o.id)}"${selection ? ` aria-pressed="${!!choisie}"` : ''}>
    <span class="libelle">${echapper(o.libelle)}</span>
    <span class="montant ${o.montant > 0 ? 'positif' : ''}">${fmtSigne(o.montant)}</span>
    ${o.commentaire ? `<span class="note">${echapper(o.commentaire)}</span>` : ''}
    ${o.tagsListe?.length ? `<span class="tags-op">${o.tagsListe.map((t) => `<i>${echapper(t)}</i>`).join('')}</span>` : ''}
    <span class="puce-cat ${!o.cat && !o.projetNom && !o.epargne ? 'vide' : ''} ${o.categorie || (o.projet && o.projet !== '') ? 'manuel' : ''}">${echapper(etiquette)}</span>
    ${detail ? `<small>${echapper(detail)}</small>` : ''}</button>`;
}

// ---------- filtres combinables ----------
// Entre sections : ET (catégorie ET période ET tag) ; dans une section : OU (Courses OU Shopping).
const filtresVides = () => ({ periode: '', du: '', au: '', aClasser: false, sens: '', cats: [], projet: '', projets: [], tags: [], cartes: [] });
let F = filtresVides();
let dernierResultat = null;
function filtrer(partiel = {}) { F = { ...filtresVides(), ...partiel }; }
const nbFiltres = (f) => (f.periode ? 1 : 0) + (f.aClasser ? 1 : 0) + (f.sens ? 1 : 0) + f.cats.length
  + (f.projet === 'h' || f.projet === 'd' ? 1 : 0) + f.projets.length + f.tags.length + f.cartes.length;
function passeFiltres(o, f) {
  if (f.aClasser && (o.cat || o.projet || o.epargne)) return false;
  if (f.sens === 'dep' && o.montant >= 0) return false;
  if (f.sens === 'rec' && o.montant <= 0) return false;
  // Une catégorie seule exclut les dépenses de projet (comme dans les budgets) ; avec un filtre projet, non.
  const avecProjets = f.projet === 'd' || f.projet === 'p';
  if (f.cats.length && !f.cats.some((c) => o.cat === c && (avecProjets || !o.projet) && (c === 'revenus' || !o.epargne))) return false;
  if (f.projet === 'h' && o.projet) return false;
  if (f.projet === 'd' && !o.projet) return false;
  if (f.projet === 'p' && !f.projets.includes(o.projet)) return false;
  if (f.tags.length && !f.tags.some((t) => (o.tagsListe || []).includes(t))) return false;
  if (f.cartes.length && !f.cartes.some((k) => o.carte === k.slice(2) && (k[0] !== 'k' || o.statut === 'AVNR'))) return false;
  return true;
}
// Compatibilité : les raccourcis des autres pages (« À classer », carte à débiter…).
function choisirFiltre(cle) {
  if (!cle) filtrer();
  else if (cle === 'a') filtrer({ aClasser: true });
  else if (cle === 'h' || cle === 'd') filtrer({ projet: cle });
  else if (cle.startsWith('p:')) filtrer({ projet: 'p', projets: [cle.slice(2)] });
  else if (cle.startsWith('k:') || cle.startsWith('m:')) filtrer({ cartes: [cle] });
  else filtrer({ cats: [cle.slice(2)] });
  rechercher();
  dessiner();
}

const PERIODES = [['', 'Automatique'], ['mois', 'Ce mois-ci'], ['mois-1', 'Le mois dernier'], ['3m', '3 derniers mois'],
  ['12m', '12 derniers mois'], ['annee', 'Cette année'], ['tout', 'Tout l’historique'], ['dates', 'Dates précises']];
const finDuMois = (m) => `${m}-${String(joursDansMois(m)).padStart(2, '0')}`;
// Dates couvertes ; null = la vue par mois (avec ses flèches).
function plageDates(f, texte) {
  const m0 = moisCourant(), auj = aujourdhui();
  switch (f.periode) {
    case 'mois': return [`${m0}-01`, finDuMois(m0)];
    case 'mois-1': { const m = decalerMois(m0, -1); return [`${m}-01`, finDuMois(m)]; }
    case '3m': return [`${decalerMois(m0, -2)}-01`, auj];
    case '12m': return [`${decalerMois(m0, -11)}-01`, auj];
    case 'annee': return [`${m0.slice(0, 4)}-01-01`, auj];
    case 'tout': return [`${donnees?.premierMois || decalerMois(m0, -12)}-01`, '9999-12-31'];
    case 'dates': return [f.du || `${donnees?.premierMois || '2000-01'}-01`, f.au || '9999-12-31'];
    default:
      if (texte || f.cartes.some((k) => k[0] === 'k')) return [`${decalerMois(m0, -11)}-01`, '9999-12-31'];
      return null;
  }
}
function nomPeriode(f, plage) {
  if (f.periode === 'dates') return `du ${f.du ? dateCourteJ(f.du) : 'début'} au ${f.au ? dateCourteJ(f.au) : 'aujourd’hui'}`;
  if (f.periode) return PERIODES.find(([v]) => v === f.periode)[1].toLowerCase();
  return plage ? 'sur 12 mois' : '';
}
// Mois à charger depuis le serveur pour couvrir la plage (le serveur garde tout).
const moisDepuis = (plage) => (plage ? plage[0].slice(0, 7) : null);

// Recherche texte : « -mot » exclut, un nombre cherche un montant.
function lireRecherche() {
  const mots = normaliser($('recherche').value).split(' ').filter(Boolean);
  const exclus = mots.filter((m) => /^-[^\d\s]/.test(m) && m.length > 1).map((m) => m.slice(1));
  const q = mots.filter((m) => !(/^-[^\d\s]/.test(m) && m.length > 1)).join(' ');
  return { q, exclus, plage: plageMontant(q), texte: $('recherche').value.trim() };
}
function passeTexte(o, r) {
  const texte = normaliser(`${o.libelle} ${o.contrepartie || ''} ${o.commentaire || ''} ${(o.tagsListe || []).join(' ')}`);
  if (r.exclus.some((m) => texte.includes(m))) return false;
  if (!r.q) return true;
  // Un nombre seul cherche un montant, jamais un bout de libellé (numéros de carte, dates…).
  if (r.plage) return Math.abs(o.montant) >= r.plage[0] && Math.abs(o.montant) <= r.plage[1];
  return texte.includes(r.q);
}
// Opérations retenues par des filtres (et la recherche), sur l'historique chargé.
function resultatsPour(f, r) {
  const plage = plageDates(f, r.texte);
  if (!plage) return calcul ? calcul.ops.filter((o) => passeFiltres(o, f) && passeTexte(o, r)) : [];
  if (!historique) return [];
  return opsHistorique().filter((o) => o.date >= plage[0] && o.date <= plage[1] && passeFiltres(o, f) && passeTexte(o, r));
}

// Barre sous la recherche : bouton Filtres et filtres actifs, chacun retirable.
function etiquettesFiltres(f) {
  const d = donnees, l = [];
  if (f.periode) l.push(['periode', '', f.periode === 'dates' ? nomPeriode(f) : PERIODES.find(([v]) => v === f.periode)[1]]);
  if (f.aClasser) l.push(['aClasser', '', 'À classer']);
  if (f.sens) l.push(['sens', '', f.sens === 'dep' ? 'Dépenses' : 'Rentrées']);
  for (const c of f.cats) l.push(['cats', c, nomCategorie(d, c)]);
  if (f.projet === 'h') l.push(['projet', '', 'Hors projets']);
  if (f.projet === 'd') l.push(['projet', '', 'Dans un projet']);
  for (const p of f.projets) l.push(['projets', p, `Projet · ${d.projets.find((x) => x.id === p)?.nom || '?'}`]);
  for (const t of f.tags) l.push(['tags', t, t]);
  for (const k of f.cartes) l.push(['cartes', k, `${nomCarte(d, k.slice(2))} · ${k[0] === 'k' ? 'à débiter' : 'achats'}`]);
  return l;
}
function dessinerBarreFiltres() {
  const n = nbFiltres(F);
  $('btn-filtres').innerHTML = `Filtres${n ? ` <b>${n}</b>` : ''}`;
  $('btn-filtres').classList.toggle('actif', n > 0);
  const aClasser = calcul?.aClasser || 0;
  $('puces-filtre').innerHTML = etiquettesFiltres(F).map(([type, val, nom]) =>
    `<button data-retirer="${type}" data-val="${echapper(val)}" aria-label="Retirer le filtre ${echapper(nom)}">${echapper(nom)} <span aria-hidden="true">×</span></button>`).join('')
    + (n > 1 ? '<button class="plus-puces" data-retirer="tout">Tout effacer</button>' : '')
    + (!n && aClasser ? `<button class="alerte-puce" data-raccourci="a">À classer · ${aClasser}</button>` : '');
}
$('puces-filtre').addEventListener('click', (e) => {
  const rac = e.target.closest('[data-raccourci]');
  if (rac) { choisirFiltre(rac.dataset.raccourci); return; }
  const b = e.target.closest('[data-retirer]');
  if (!b) return;
  const { retirer: type, val } = b.dataset;
  if (type === 'tout') filtrer();
  else if (Array.isArray(F[type])) { F[type] = F[type].filter((x) => x !== val); if (type === 'projets' && !F.projets.length) F.projet = ''; }
  else if (type === 'periode') { F.periode = ''; F.du = ''; F.au = ''; }
  else F[type] = typeof F[type] === 'boolean' ? false : '';
  rechercher();
  dessiner();
});

// ---------- page des filtres ----------
let brouillon = null;
$('btn-filtres').addEventListener('click', async () => {
  brouillon = JSON.parse(JSON.stringify(F));
  dessinerFiltres();
  $('dlg-filtres').showModal();
  try { await chargerHistorique(); dessinerFiltres(); } catch { /* hors ligne : filtres du mois seulement */ }
});
function dessinerFiltres() {
  const d = donnees, B = brouillon;
  const puce = (attr, val, texte, actif) => `<button type="button" data-${attr}="${echapper(val)}" class="${actif ? 'actif' : ''}" aria-pressed="${actif}">${echapper(texte)}</button>`;
  const section = (titre, contenu) => (contenu ? `<section class="section-filtre"><h3>${titre}</h3><div class="puces petites">${contenu}</div></section>` : '');
  const min = `${d.premierMois || moisCourant()}-01`;
  const cartesConnues = [...new Set([...(historique?.operations || []).map((o) => o.carte), ...(d.encours || []).map((e) => e.carte)].filter(Boolean))];
  const projets = [...d.projets].sort((a, b) => (a.archive - b.archive) || b.debut.localeCompare(a.debut));
  $('filtres-corps').innerHTML =
    section('Période', PERIODES.map(([v, t]) => puce('periode', v, t, B.periode === v)).join(''))
    + (B.periode === 'dates' ? `<div class="deux dates-filtre"><div><label for="f-du">Du</label><input id="f-du" type="date" min="${min}" value="${B.du}"></div>
        <div><label for="f-au">Au</label><input id="f-au" type="date" min="${min}" value="${B.au}"></div></div>` : '')
    + (B.periode === '' ? '<p class="discret-texte aide-filtre">Automatique : le mois affiché, ou les 12 derniers mois pendant une recherche.</p>' : '')
    + section('À classer', puce('aclasser', '1', 'Seulement les opérations à classer', B.aClasser))
    + section('Sens', [['', 'Tout'], ['dep', 'Dépenses'], ['rec', 'Rentrées']].map(([v, t]) => puce('sens', v, t, B.sens === v)).join(''))
    + section('Catégories', d.categories.map((c) => puce('cat', c.id, c.nom, B.cats.includes(c.id))).join(''))
    + section('Projets', [['', 'Tous'], ['h', 'Hors projets'], ['d', 'Dans un projet']].map(([v, t]) => puce('projet', v, t, B.projet === v && !B.projets.length)).join('')
      + projets.map((p) => puce('projetid', p.id, p.nom + (p.archive ? ' (archivé)' : ''), B.projets.includes(p.id))).join(''))
    + section('Tags', historique ? tousLesTags().slice(0, 40).map((t) => puce('tag', t, t, B.tags.includes(t))).join('') : '')
    + section('Cartes', cartesConnues.map((c) => puce('carte', `m:${c}`, `${nomCarte(d, c)} · achats`, B.cartes.includes(`m:${c}`))
      + puce('carte', `k:${c}`, `${nomCarte(d, c)} · à débiter`, B.cartes.includes(`k:${c}`))).join(''));
  majCompteFiltres();
}
function majCompteFiltres() {
  const r = lireRecherche();
  const plage = plageDates(brouillon, r.texte);
  const depuis = moisDepuis(plage);
  if (plage && (!historique || (depuis < historique.depuis && historique.depuis > (donnees.premierMois || '')))) {
    $('btn-filtres-appliquer').textContent = 'Voir les opérations';
    chargerHistorique(depuis).then(() => { if ($('dlg-filtres').open) majCompteFiltres(); }).catch(() => {});
    return;
  }
  const n = resultatsPour(brouillon, r).length;
  $('btn-filtres-appliquer').textContent = n ? `Voir ${n} opération${n > 1 ? 's' : ''}` : 'Aucune opération';
}
$('filtres-corps').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const B = brouillon, ds = b.dataset;
  const basculer = (liste, v) => (liste.includes(v) ? liste.filter((x) => x !== v) : [...liste, v]);
  if ('periode' in ds) B.periode = ds.periode;
  else if ('aclasser' in ds) B.aClasser = !B.aClasser;
  else if ('sens' in ds) B.sens = ds.sens;
  else if ('cat' in ds) B.cats = basculer(B.cats, ds.cat);
  else if ('projet' in ds) { B.projet = ds.projet; B.projets = []; }
  else if ('projetid' in ds) { B.projets = basculer(B.projets, ds.projetid); B.projet = B.projets.length ? 'p' : ''; }
  else if ('tag' in ds) B.tags = basculer(B.tags, ds.tag);
  else if ('carte' in ds) B.cartes = basculer(B.cartes, ds.carte);
  else return;
  dessinerFiltres();
});
$('filtres-corps').addEventListener('change', (e) => {
  if (e.target.id === 'f-du') brouillon.du = e.target.value;
  if (e.target.id === 'f-au') brouillon.au = e.target.value;
  majCompteFiltres();
});
$('btn-filtres-reset').addEventListener('click', () => { brouillon = filtresVides(); dessinerFiltres(); });
$('dlg-filtres').addEventListener('close', () => {
  if ($('dlg-filtres').returnValue !== 'appliquer') return;
  F = brouillon;
  if (F.periode === 'dates' && F.du && F.au && F.du > F.au) [F.du, F.au] = [F.au, F.du];
  rechercher();
  dessiner();
});

$('operations').addEventListener('click', (e) => {
  if (e.target.closest('[data-exporter]')) { exporterResultat(); return; }
  const b = e.target.closest('[data-op]');
  if (b) clicOperation(b);
});

// ---------- sélection et actions en masse ----------
// selection : null hors mode sélection, sinon identifiant → opération.
let selection = null, appuiLong = null, clicIgnore = false;
function clicOperation(b) {
  if (clicIgnore) { clicIgnore = false; return; }
  if (selection) basculerSelection(b);
  else ouvrirFiche(opsAffichees.get(b.dataset.op));
}
function entrerSelection() {
  selection = new Map();
  document.body.classList.add('en-selection');
  $('barre-selection').hidden = false;
  $('btn-selection').textContent = 'Terminer';
  $('btn-selection').setAttribute('aria-pressed', 'true');
  document.querySelectorAll('#page-operations [data-op]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
  majResumeSelection();
}
function quitterSelection() {
  if (!selection) return;
  selection = null;
  document.body.classList.remove('en-selection');
  $('barre-selection').hidden = true;
  $('btn-selection').textContent = 'Sélectionner';
  $('btn-selection').setAttribute('aria-pressed', 'false');
  document.querySelectorAll('#page-operations [data-op]').forEach((x) => { x.classList.remove('choisie'); x.removeAttribute('aria-pressed'); });
}
function basculerSelection(b) {
  const id = b.dataset.op, o = opsAffichees.get(id);
  if (!o) return;
  if (selection.has(id)) selection.delete(id); else selection.set(id, o);
  b.classList.toggle('choisie', selection.has(id));
  b.setAttribute('aria-pressed', String(selection.has(id)));
  majResumeSelection();
}
const opsVisibles = () => [...document.querySelectorAll('#page-operations [data-op]')].filter((x) => x.offsetParent).map((x) => x.dataset.op);
function majResumeSelection() {
  const n = selection.size;
  const total = [...selection.values()].reduce((t, o) => t + o.montant, 0);
  $('sel-resume').innerHTML = n ? `<b>${n}</b> sélectionnée${n > 1 ? 's' : ''} · ${fmtSigne(total)}` : 'Touche les opérations à modifier';
  const visibles = opsVisibles();
  $('sel-tout').textContent = visibles.length && visibles.every((id) => selection.has(id)) ? 'Tout désélectionner' : 'Tout sélectionner';
  document.querySelectorAll('[data-masse]').forEach((x) => { x.disabled = !n; });
}
$('btn-selection').addEventListener('click', () => (selection ? quitterSelection() : entrerSelection()));
$('sel-fermer').addEventListener('click', quitterSelection);
$('sel-tout').addEventListener('click', () => {
  const visibles = opsVisibles();
  const tout = visibles.every((id) => selection.has(id));
  for (const id of visibles) { if (tout) selection.delete(id); else selection.set(id, opsAffichees.get(id)); }
  document.querySelectorAll('#page-operations [data-op]').forEach((x) => { x.classList.toggle('choisie', selection.has(x.dataset.op)); x.setAttribute('aria-pressed', String(selection.has(x.dataset.op))); });
  majResumeSelection();
});
// Appui long sur une opération : passe en mode sélection avec elle.
$('page-operations').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-op]');
  if (!b || selection) return;
  clearTimeout(appuiLong);
  appuiLong = setTimeout(() => { entrerSelection(); basculerSelection(b); clicIgnore = true; navigator.vibrate?.(20); }, 550);
});
for (const ev of ['pointerup', 'pointercancel', 'pointermove']) {
  $('page-operations').addEventListener(ev, (e) => { if (ev !== 'pointermove' || Math.abs(e.movementY) + Math.abs(e.movementX) > 4) clearTimeout(appuiLong); });
}
$('page-operations').addEventListener('contextmenu', (e) => { if (e.target.closest('[data-op]')) e.preventDefault(); });

let masseAction = null, masseChoix = null;
const TITRES_MASSE = { categorie: 'Ranger dans une catégorie', projet: 'Rattacher à un projet', ajouterTag: 'Ajouter un tag', retirerTag: 'Retirer un tag', note: 'Commentaire' };
$('barre-selection').addEventListener('click', (e) => {
  const b = e.target.closest('[data-masse]');
  if (b && selection?.size) ouvrirMasse(b.dataset.masse);
});
function ouvrirMasse(action) {
  const d = donnees;
  const ops = [...selection.values()];
  masseAction = action;
  masseChoix = null;
  $('masse-titre').textContent = TITRES_MASSE[action];
  $('masse-sous-titre').textContent = `${ops.length} opération${ops.length > 1 ? 's' : ''} · ${fmtSigne(ops.reduce((t, o) => t + o.montant, 0))}`;
  $('masse-ok').hidden = false;
  let html = '';
  if (action === 'categorie') {
    html = `<div class="puces" role="radiogroup" aria-label="Catégorie">${d.categories.map((c) => `<button type="button" role="radio" aria-checked="false" data-choix="${echapper(c.id)}">${echapper(c.nom)}</button>`).join('')}
      <button type="button" role="radio" aria-checked="false" data-choix="">Automatique (règles)</button></div>
      <p class="discret-texte">« Automatique » efface le choix fait à la main : les règles de classement s’appliquent de nouveau.</p>`;
  } else if (action === 'projet') {
    html = `<label for="masse-projet">Projet</label><select id="masse-projet"><option value="">Aucun projet (retirer)</option>
      ${d.projets.filter((p) => !p.archive).map((p) => `<option value="${echapper(p.id)}">${echapper(p.nom)}</option>`).join('')}</select>
      <p class="discret-texte">Une dépense rattachée à un projet sort des budgets du mois : elle est financée par le livret.</p>`;
  } else if (action === 'ajouterTag') {
    const connus = tousLesTags().slice(0, 10);
    html = `<label for="masse-tag">Tag</label><input id="masse-tag" placeholder="#paris" autocapitalize="none" autocomplete="off" list="tags-connus">
      ${connus.length ? `<div class="puces petites suggestions">${connus.map((t) => `<button type="button" data-remplir="${echapper(t)}">${echapper(t)}</button>`).join('')}</div>` : ''}`;
  } else if (action === 'retirerTag') {
    const compte = {};
    for (const o of ops) for (const t of String(o.tags || '').split(' ').filter(Boolean)) compte[t] = (compte[t] || 0) + 1;
    const liste = Object.entries(compte).sort((a, b) => b[1] - a[1]);
    html = liste.length
      ? `<div class="puces" role="radiogroup" aria-label="Tag à retirer">${liste.map(([t, n]) => `<button type="button" role="radio" aria-checked="false" data-choix="${echapper(t)}">${echapper(t)} <small>${n}</small></button>`).join('')}</div>`
      : '<p class="vide">Aucune de ces opérations n’a de tag posé à la main.</p>';
    html += '<p class="discret-texte">Les tags venus d’un commentaire ou d’une règle se retirent là où ils sont écrits.</p>';
    $('masse-ok').hidden = !liste.length;
  } else if (action === 'note') {
    const notes = [...new Set(ops.map((o) => o.note || ''))];
    html = `<label for="masse-note">Commentaire</label><input id="masse-note" maxlength="200" value="${notes.length === 1 ? echapper(notes[0]) : ''}" placeholder="ex. Week-end à Paris">
      <p class="discret-texte">Remplace le commentaire saisi sur ces opérations. Laisse vide pour l’effacer.</p>`;
  }
  $('masse-contenu').innerHTML = html;
  $('dlg-masse').showModal();
}
$('masse-contenu').addEventListener('click', (e) => {
  const c = e.target.closest('[data-choix]');
  if (c) {
    masseChoix = c.dataset.choix;
    $('masse-contenu').querySelectorAll('[data-choix]').forEach((x) => x.setAttribute('aria-checked', String(x === c)));
  }
  const r = e.target.closest('[data-remplir]');
  if (r) $('masse-tag').value = r.dataset.remplir;
});
$('form-masse').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'ok') return;
  const manque = ['categorie', 'retirerTag'].includes(masseAction) ? masseChoix === null
    : masseAction === 'ajouterTag' ? !nettoyerTag($('masse-tag').value) : false;
  if (manque) { e.preventDefault(); alert(masseAction === 'ajouterTag' ? 'Écris le tag à ajouter.' : 'Choisis d’abord une option.'); }
});
$('dlg-masse').addEventListener('close', async () => {
  if ($('dlg-masse').returnValue !== 'ok' || !selection?.size) return;
  const corps = { ids: [...selection.keys()] };
  if (masseAction === 'categorie') corps.categorie = masseChoix || null;
  if (masseAction === 'projet') corps.projet = $('masse-projet').value;
  if (masseAction === 'ajouterTag') corps.ajouterTag = nettoyerTag($('masse-tag').value);
  if (masseAction === 'retirerTag') corps.retirerTag = masseChoix;
  if (masseAction === 'note') corps.note = $('masse-note').value.trim();
  try {
    await api('/api/operations/masse', { method: 'POST', body: JSON.stringify(corps) });
    const n = corps.ids.length;
    quitterSelection();
    await charger();
    annoncer(`${n} opération${n > 1 ? 's' : ''} modifiée${n > 1 ? 's' : ''} ✓`);
  } catch (err) { alert(err.message); }
});
let minuterieAnnonce = null;
function annoncer(texte) {
  $('annonce').textContent = texte;
  $('annonce').hidden = false;
  clearTimeout(minuterieAnnonce);
  minuterieAnnonce = setTimeout(() => { $('annonce').hidden = true; }, 2600);
}

// ---------- fiche d'une opération ----------
let ficheOp = null, ficheCat = null, ficheTagsInitiaux = [];
const tagsAjoutesFiche = () => String(ficheOp?.tags || '').split(' ').filter((t) => t && !ficheTagsInitiaux.includes(t));
function ouvrirFiche(o) {
  if (!o) return;
  const d = donnees;
  ficheOp = o;
  ficheCat = o.cat;
  $('fiche-date').textContent = nomJour(o.date);
  $('fiche-libelle').textContent = o.libelle;
  $('fiche-montant').textContent = fmtSigne(o.montant);
  $('fiche-montant').className = `fiche-montant ${o.montant > 0 ? 'positif' : ''}`;
  $('fiche-compte').textContent = [o.contrepartie, o.carte ? nomCarte(d, o.carte) : null, d.comptes.find((c) => c.id === o.compte)?.nom,
    o.statut === 'PDNG' ? 'en cours' : o.statut === 'AVNR' ? 'pas encore débité' : null].filter(Boolean).join(' · ');
  $('fiche-categories').innerHTML = d.categories.map((c) => `<button type="button" role="radio" aria-checked="${c.id === ficheCat}" data-c="${echapper(c.id)}">${echapper(c.nom)}</button>`).join('');
  $('fiche-regle').hidden = true;
  $('fiche-motif').value = motifPropose(o);
  $('fiche-note').value = o.commentaire || '';
  $('fiche-tag-nouveau').value = '';
  ficheTagsInitiaux = String(o.tags || '').split(' ').filter(Boolean);
  $('fiche-toujours').checked = true;
  $('fiche-regle-tags').checked = false;
  dessinerTagsFiche();
  if (!historique) chargerHistorique().then(majSuggestionsTags).catch(() => {});
  $('fiche-montant-seul').checked = false;
  $('fiche-montant-seul-texte').textContent = `Seulement pour ce montant (${fmt(Math.abs(o.montant))})`;
  majFicheRecurrente();
  const projets = d.projets.filter((p) => !p.archive || p.id === o.projet);
  $('fiche-projet').innerHTML = `<option value="">Aucun</option>` + projets.map((p) => `<option value="${echapper(p.id)}">${echapper(p.nom)}</option>`).join('');
  $('fiche-projet').value = o.projet || '';
  // Projet, récurrence et détail technique : repliés, sauf si l'opération est dans un projet.
  const projetActuel = d.projets.find((p) => p.id === o.projet);
  $('fiche-options').open = !!projetActuel;
  $('fiche-options-resume').textContent = projetActuel ? `Projet : ${projetActuel.nom}` : 'Projet, opération récurrente…';
  $('fiche-technique').hidden = !moi?.admin;
  $('fiche-technique').open = false;
  $('fiche-brut').textContent = 'Chargement…';
  $('fiche').showModal();
}
$('fiche-technique').addEventListener('toggle', async () => {
  if (!$('fiche-technique').open || !ficheOp) return;
  try {
    const { brut } = await api(`/api/operations/${encodeURIComponent(ficheOp.id)}`);
    $('fiche-brut').textContent = JSON.stringify(brut, null, 2);
  } catch (e) { $('fiche-brut').textContent = e.message; }
});
$('fiche-categories').addEventListener('click', (e) => {
  const b = e.target.closest('[data-c]');
  if (!b) return;
  ficheCat = b.dataset.c;
  $('fiche-categories').querySelectorAll('[data-c]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.c === ficheCat)));
  majBlocRegle();
});
$('fiche-note').addEventListener('input', majBlocRegle);
function majBlocRegle() {
  if (!ficheOp) return;
  const cat = ficheCat !== ficheOp.cat;
  const note = $('fiche-note').value.trim() !== (ficheOp.commentaire || '');
  const tags = tagsAjoutesFiche();
  $('fiche-regle').hidden = !(cat || note || tags.length) || !$('fiche-motif').value;
  $('ligne-toujours').hidden = !(cat || note);
  // Le tag n'entre dans la règle que si on le demande : un #paris ne doit pas suivre le commerçant pour toujours.
  $('ligne-regle-tags').hidden = !tags.length;
  $('fiche-regle-tags-texte').textContent = `Taguer aussi ${tags.join(' ')} toutes les opérations contenant :`;
  $('fiche-toujours-texte').textContent = cat && note ? 'Même catégorie et même commentaire pour les opérations contenant :'
    : cat ? 'Toujours classer ainsi les opérations contenant :' : 'Ajouter ce commentaire aux opérations contenant :';
}
$('fiche').addEventListener('close', async () => {
  if ($('fiche').returnValue !== 'ok' || !ficheOp) {
    if (ficheOp && tagsAjoutesFiche().length) charger({ garderHistorique: true });
    return;
  }
  const o = ficheOp;
  const corps = {};
  if (ficheCat !== o.cat) corps.categorie = ficheCat;
  const projet = $('fiche-projet').value;
  if (projet !== (o.projet || '')) corps.projet = projet || (o.projet ? '' : null);
  const note = $('fiche-note').value.trim();
  const noteChange = note !== (o.commentaire || '');
  if (noteChange) corps.note = note;
  try {
    const avecClassement = !$('ligne-toujours').hidden && $('fiche-toujours').checked;
    const avecTags = !$('ligne-regle-tags').hidden && $('fiche-regle-tags').checked;
    const regle = !$('fiche-regle').hidden && (avecClassement || avecTags) && $('fiche-motif').value.trim().length >= 3;
    if (regle) {
      const r = { motif: $('fiche-motif').value };
      if ($('fiche-montant-seul').checked) r.montant = Math.abs(o.montant);
      if (avecClassement && 'categorie' in corps) r.categorie = ficheCat;
      if (avecClassement && noteChange) r.note = note;
      if (avecTags) r.tags = tagsAjoutesFiche().join(' ');
      await api('/api/regles', { method: 'POST', body: JSON.stringify(r) });
      // Le choix est aussi gardé sur l'opération elle-même : elle reste classée même si
      // le motif est modifié ensuite.
    }
    if (Object.keys(corps).length) await api(`/api/operations/${encodeURIComponent(o.id)}`, { method: 'PATCH', body: JSON.stringify(corps) });
    await charger();
  } catch (e) {
    alert(e.message);
  }
});

// ---------- navigation ----------
document.querySelectorAll('.onglets button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.page === 'plus') { $('dlg-plus').showModal(); return; }
  if (b.dataset.page === 'operations') filtrer();
  if (b.dataset.page === 'comptes') fermerReleve();
  afficherPage(b.dataset.page);
}));
$('dlg-plus').addEventListener('close', () => {
  const v = $('dlg-plus').returnValue;
  if (v === 'guide') ouvrirGuide();
  else if (v) afficherPage(v);
});
function afficherPage(nom) {
  if (nom !== 'operations') quitterSelection();
  const onglet = ['graphiques', 'reglages'].includes(nom) ? 'plus' : nom;
  document.querySelectorAll('.onglets button').forEach((b) => b.classList.toggle('actif', b.dataset.page === onglet));
  for (const p of ['comptes', 'accueil', 'operations', 'projets', 'graphiques', 'reglages']) $(`page-${p}`).hidden = nom !== p;
  if (nom === 'comptes') dessinerComptes();
  scrollTo(0, 0);
  if (nom === 'operations' && donnees?.categories) dessinerOperations(donnees, calcul);
  if (nom === 'reglages') { if (rubriqueOuverte && !arguments[1]) fermerRubrique(); dessinerReglages(); }
  if (nom === 'graphiques') dessinerGraphiques();
  if (nom === 'projets') dessinerPageProjets();
}

// ---------- historique (12 mois) : recherche et graphiques ----------
let historique = null, historiqueEnCours = null;
// Par défaut les 12 derniers mois ; plus ancien à la demande (le serveur garde tout).
async function chargerHistorique(depuis = null) {
  const defaut = decalerMois(moisCourant(), -12);
  for (let i = 0; i < 3; i++) {
    if (historique && (!depuis || historique.depuis <= depuis)) return historique;
    if (!historiqueEnCours) {
      const voulu = [depuis || defaut, defaut, historique?.depuis || defaut].sort()[0];
      historiqueEnCours = api(`/api/historique?depuis=${voulu}`).then((r) => { historique = r; return r; })
        .finally(() => { historiqueEnCours = null; });
    }
    await historiqueEnCours;
    if (depuis && historique && historique.depuis > depuis && historique.depuis <= (donnees?.premierMois || '')) return historique;
  }
  return historique;
}
// Ajoute catégorie, projet et commentaire calculés à une opération de l'historique.
function enrichir(o, d) {
  const epargne = typeCompte(d, o.compte) === 'epargne';
  const projet = o.projet ? d.projets.find((p) => p.id === o.projet) : null;
  const commentaire = noteDe(o);
  return { ...o, cat: epargne ? null : categorieDe(o, d), projetNom: projet?.nom || null, epargne, commentaire, tagsListe: tagsDe(o, commentaire) };
}
function opsHistorique() {
  const d = donnees;
  preparerRegles(d);
  return historique.operations.map((o) => enrichir(o, d));
}
function rafraichirVuesHistorique() {
  if (rechercheActive()) rechercher();
  if (!$('page-graphiques').hidden) dessinerGraphiques();
  dessinerPrevision();
}

// --- Recherche ---
const rechercheActive = () => !!plageDates(F, $('recherche').value.trim());
let minuterieRecherche = null;
$('recherche').addEventListener('input', () => { clearTimeout(minuterieRecherche); minuterieRecherche = setTimeout(rechercher, 200); });

async function rechercher() {
  const r = lireRecherche();
  const plage = plageDates(F, r.texte);
  dessinerBarreFiltres();
  $('resultats').hidden = !plage;
  $('vue-mois').hidden = !!plage;
  if (!plage) return;
  $('resultats-resume').textContent = 'Recherche…';
  try { await chargerHistorique(moisDepuis(plage)); } catch (e) { $('resultats-resume').textContent = e.message; return; }
  const d = donnees;
  const res = resultatsPour(F, r);
  const total = res.reduce((t, o) => t + o.montant, 0);
  dernierResultat = { ops: res, nom: `budget-${plage[0].slice(0, 7)}${plage[1] < '9999' && plage[1].slice(0, 7) !== plage[0].slice(0, 7) ? `_${plage[1].slice(0, 7)}` : ''}` };
  const periode = nomPeriode(F, plage);
  $('resultats-resume').innerHTML = res.length
    ? `<span>${r.plage ? `Montant ${r.plage[0] === r.plage[1] ? fmt(r.plage[0]) : `de ${fmt(r.plage[0])} à ${fmt(r.plage[1])}`} · ` : ''}${res.length} opération${res.length > 1 ? 's' : ''}${periode ? ` ${echapper(periode)}` : ''}${r.exclus.length ? ` · sauf ${r.exclus.map((m) => `« ${echapper(m.toLowerCase())} »`).join(', ')}` : ''} · total <b>${fmtSigne(total)}</b></span>
      <button class="lien-export" data-exporter="1">Exporter (CSV)</button>`
    : 'Aucune opération ne correspond.';
  opsAffichees.clear();
  let html = '', moisCourantRes = null;
  const parMois = {};
  for (const o of res) parMois[o.date.slice(0, 7)] = (parMois[o.date.slice(0, 7)] || 0) + o.montant;
  for (const o of res.slice(0, 400)) {
    const m = o.date.slice(0, 7);
    if (m !== moisCourantRes) { moisCourantRes = m; html += `<h3 class="mois-resultat">${nomMois(m)}<span>${fmtSigne(parMois[m])}</span></h3>`; }
    html += htmlOp(o, d, true);
  }
  if (res.length > 400) html += '<p class="vide">Seules les 400 plus récentes sont affichées (l’export contient tout) : précise la recherche.</p>';
  $('resultats-liste').innerHTML = html;
}
$('resultats-resume').addEventListener('click', (e) => { if (e.target.closest('[data-exporter]')) exporterResultat(); });
function exporterResultat() {
  if (!dernierResultat?.ops.length) return;
  exporterCsv([...dernierResultat.ops].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)), `${dernierResultat.nom}.csv`);
}
$('resultats-liste').addEventListener('click', (e) => {
  const b = e.target.closest('[data-op]');
  if (b) clicOperation(b);
});

// ---------- tags ----------
function tousLesTags() {
  if (!historique) return [];
  const compte = {};
  for (const o of opsHistorique()) for (const t of o.tagsListe) compte[t] = (compte[t] || 0) + 1;
  return Object.entries(compte).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}
function dessinerTagsFiche() {
  const o = ficheOp;
  const propres = String(o.tags || '').split(' ').filter(Boolean);
  const duneRegle = [...new Set(tagsRegleDe(o))].filter((t) => !propres.includes(t));
  const duCommentaire = (o.tagsListe || []).filter((t) => !propres.includes(t) && !duneRegle.includes(t));
  $('fiche-tags').innerHTML = propres.map((t) => `<button type="button" data-retirer-tag="${echapper(t)}" aria-label="Retirer ${echapper(t)}">${echapper(t)} ×</button>`).join('')
    + duneRegle.map((t) => `<span class="tag-commentaire" title="Vient d’une règle : modifie ou supprime la règle dans Réglages">${echapper(t)} <small>règle</small></span>`).join('')
    + duCommentaire.map((t) => `<span class="tag-commentaire" title="Vient du commentaire">${echapper(t)} <small>commentaire</small></span>`).join('')
    || '<span class="discret-texte">Aucun tag.</span>';
  majSuggestionsTags();
}
// Suggestions : tags déjà utilisés, filtrés par ce qui est en cours de saisie ; même liste pour
// l'autocomplétion du téléphone (datalist).
function majSuggestionsTags() {
  const tous = tousLesTags();
  $('tags-connus').innerHTML = tous.map((t) => `<option value="${echapper(t)}"></option>`).join('');
  if (!ficheOp) return;
  const propres = String(ficheOp.tags || '').split(' ').filter(Boolean);
  const saisie = nettoyerTag($('fiche-tag-nouveau').value).slice(1);
  const suggestions = tous.filter((t) => !propres.includes(t) && (!saisie || t.slice(1).includes(saisie))).slice(0, 8);
  $('fiche-tags-suggestions').innerHTML = suggestions.map((t) => `<button type="button" data-ajouter-tag="${echapper(t)}">+ ${echapper(t)}</button>`).join('')
    || (saisie ? `<span class="discret-texte">Nouveau tag : #${echapper(saisie)}</span>` : '');
}
$('fiche-tag-nouveau').addEventListener('input', majSuggestionsTags);
$('tag-periode-nom').addEventListener('focus', majSuggestionsTags);
async function enregistrerTagsFiche(liste) {
  const o = ficheOp;
  o.tags = liste.join(' ');
  try {
    await api(`/api/operations/${encodeURIComponent(o.id)}`, { method: 'PATCH', body: JSON.stringify({ tags: o.tags }) });
    o.tagsListe = tagsDe(o, o.commentaire);
    const h = historique?.operations.find((x) => x.id === o.id);
    if (h) h.tags = o.tags;
    dessinerTagsFiche();
    majBlocRegle();
  } catch (e) { alert(e.message); }
}
const tagsPropres = () => String(ficheOp.tags || '').split(' ').filter(Boolean);
$('btn-fiche-tag').addEventListener('click', () => {
  const t = nettoyerTag($('fiche-tag-nouveau').value);
  if (!t) return;
  $('fiche-tag-nouveau').value = '';
  enregistrerTagsFiche([...new Set([...tagsPropres(), t])]);
});
$('fiche-tag-nouveau').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('btn-fiche-tag').click(); } });
$('fiche-tags').addEventListener('click', (e) => {
  const b = e.target.closest('[data-retirer-tag]');
  if (b) enregistrerTagsFiche(tagsPropres().filter((t) => t !== b.dataset.retirerTag));
});
$('fiche-tags-suggestions').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ajouter-tag]');
  if (!b) return;
  $('fiche-tag-nouveau').value = '';
  enregistrerTagsFiche([...new Set([...tagsPropres(), b.dataset.ajouterTag])]);
});

// Totaux par tag (12 mois), avec la répartition par catégorie.
function dessinerTags(ops) {
  const d = donnees;
  const parTag = {};
  for (const o of ops) {
    for (const t of o.tagsListe || []) {
      const x = (parTag[t] ??= { tag: t, total: 0, n: 0, debut: o.date, fin: o.date, cats: {} });
      x.total -= o.montant; x.n++;
      if (o.date < x.debut) x.debut = o.date;
      if (o.date > x.fin) x.fin = o.date;
      const c = o.projet ? `Projet · ${o.projetNom}` : o.cat ? nomCategorie(d, o.cat) : 'À classer';
      x.cats[c] = (x.cats[c] || 0) - o.montant;
    }
  }
  const liste = Object.values(parTag).sort((a, b) => b.fin.localeCompare(a.fin));
  const periode = (x) => (x.debut === x.fin ? dateCourteJ(x.debut) : `${dateCourteJ(x.debut)} → ${dateCourteJ(x.fin)}`);
  $('liste-tags').innerHTML = liste.map((x) => `<li><button data-tag="${echapper(x.tag)}">
      <span class="tag-haut"><b>${echapper(x.tag)}</b><b>${fmt(x.total)}</b></span>
      <small>${Object.entries(x.cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${echapper(c)} ${fmtCourt(v)}`).join(' · ')}</small>
      <small>${x.n} opération${x.n > 1 ? 's' : ''} · ${periode(x)}</small></button></li>`).join('')
    || '<li class="vide">Aucun tag pour l’instant. Ajoute-en depuis la fiche d’une opération, ou tague une période ci-dessous.</li>';
}
$('liste-tags').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tag]');
  if (!b) return;
  filtrer({ tags: [b.dataset.tag], periode: '12m' });
  $('recherche').value = '';
  afficherPage('operations');
  rechercher();
});
$('form-tag-periode').addEventListener('submit', async (e) => {
  e.preventDefault();
  const tag = nettoyerTag($('tag-periode-nom').value);
  if (!tag) return;
  try {
    const r = await api('/api/tags', { method: 'POST', body: JSON.stringify({ tag, du: $('tag-periode-du').value, au: $('tag-periode-au').value, carte: $('tag-periode-carte').checked }) });
    alert(`${r.nombre} opération${r.nombre > 1 ? 's' : ''} taguée${r.nombre > 1 ? 's' : ''} ${tag}.`);
    $('form-tag-periode').reset();
    await charger();
    dessinerGraphiques();
  } catch (err) { alert(err.message); }
});
