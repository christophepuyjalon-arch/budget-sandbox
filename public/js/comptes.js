// Budget — onglet Comptes
'use strict';

// ---------- page Comptes : les budgets présentés comme des comptes ----------
// Chaque compte est « rechargé » de son budget le 1er du mois et baisse à chaque dépense.
function comptesVirtuels(d, k) {
  const env = k.cats.filter((c) => c.type === 'enveloppe');
  const fixes = k.cats.filter((c) => c.type === 'fixe');
  const aClasser = Math.max(k.depenseAClasser || 0, 0);
  // Une catégorie sans budget et sans aucune opération ce mois-ci n'apporte rien : elle est masquée.
  const sous = (l) => l.filter((c) => c.budget || c.depense).map((c) => ({ cle: `c:${c.id}`, nom: c.nom, solde: c.budget - c.depense, budget: c.budget }));
  const quotidien = { cle: 'quotidien', nom: 'Quotidien', budget: env.reduce((t, c) => t + c.budget, 0), sous: sous(env) };
  if (aClasser) quotidien.sous.push({ cle: 'aclasser', nom: 'À classer', solde: -aClasser, budget: 0 });
  quotidien.solde = quotidien.sous.reduce((t, c) => t + c.solde, 0);
  const chargesFixes = { cle: 'fixes', nom: 'Charges fixes', budget: fixes.reduce((t, c) => t + c.budget, 0), sous: sous(fixes) };
  chargesFixes.solde = chargesFixes.sous.reduce((t, c) => t + c.solde, 0);
  const pm = projetsDuMois(d, k);
  const projets = { cle: 'projets-mois', nom: 'Projets', budget: pm.reduce((t, c) => t + c.budget, 0), sous: pm, depart: 'Prévu' };
  projets.solde = pm.reduce((t, c) => t + c.solde, 0);
  return [quotidien, chargesFixes, projets].filter((c) => c.budget || c.sous.length);
}
function projetsDuMois(d, k) {
  return d.projets.map((p) => {
    // Un projet clôturé garde son budget sur les mois où il a eu lieu ; il ne compte plus pour les mois à venir.
    const prevu = p.archive && d.mois > moisCourant() ? 0 : prevuProjetMois(p, d.mois);
    const depense = -k.ops.filter((o) => o.projet === p.id).reduce((t, o) => t + o.montant, 0);
    return { cle: `pm:${p.id}`, nom: p.nom, budget: prevu, solde: prevu - depense, depart: `Prévu en ${moisNom(d.mois)}` };
  }).filter((c) => c.budget || c.solde);
}
function ligneCompte(c, principal) {
  return `<button class="compte-v ${principal ? 'principal' : ''}" data-compte-v="${echapper(c.cle)}">
    <span>${echapper(c.nom)}</span><b class="${c.solde < 0 ? 'negatif' : ''}">${fmt(c.solde)}</b></button>`;
}
function dessinerComptes() {
  const d = donnees, k = calcul;
  if (!d?.categories || !k || $('page-comptes').hidden) return;
  const virtuels = comptesVirtuels(d, k);
  let html = virtuels.map((c, i) => `<section class="bloc-compte">
      ${ligneCompte(c, true)}
      ${c.sous.map((s) => ligneCompte(s, false)).join('')}
      ${i === 0 && d.mois === moisCourant() && k.joursRestants > 1 && c.solde > 0 ? `<small class="compte-note">soit ${fmt(c.solde / k.joursRestants)} par jour jusqu’à la fin du mois</small>` : ''}
      ${c.cle === 'projets-mois' ? `<small class="compte-note lien-plan">Prévu ce mois-ci · reste sur l’ensemble des projets : ${fmt(sousComptesProjets(d).reduce((t, x) => t + x.solde, 0))} ›</small>` : ''}
    </section>`).join('');
  // Pour la couverture du livret : ce qui reste à dépenser sur l'ensemble des projets.
  const sousProjets = sousComptesProjets(d);
  // À la banque (mois en cours) : compte joint, cartes, disponible, puis le livret réel
  // (saisi à la main) et la couverture des projets.
  const courants = d.comptes.filter((c) => !c.masque && c.type !== 'epargne');
  const avecLivret = d.livret?.solde != null || d.projets.some((p) => !p.archive);
  if (d.mois === moisCourant() && (courants.length || avecLivret)) {
    let livret = '';
    if (avecLivret) {
      const vieux = ageLivret() == null || ageLivret() > 7;
      const reserve = sousProjets.reduce((t, c) => t + Math.max(c.solde, 0), 0);
      const marge = d.livret?.solde != null ? d.livret.solde - reserve : null;
      livret = `<button class="compte-v principal" data-compte-v="livret"><span>Livret projets</span><b>${d.livret?.solde != null ? fmt(d.livret.solde) : '?'}</b></button>
        <div class="livret-maj"><small class="${vieux ? 'attention' : ''}">${texteAgeLivret()}</small>
          <button id="btn-maj-livret" class="${vieux ? 'principal' : 'secondaire'}">Mettre à jour le solde</button></div>
        <button class="compte-v total-reel lien-plan"><span>Couverture des projets</span>
          <b class="${marge == null ? '' : marge < 0 ? 'negatif' : 'positif'}">${marge == null ? '?' : marge < 0 ? `il manque ${fmt(-marge)}` : `marge ${fmt(marge)}`}</b></button>
        <small class="compte-note lien-plan">${resumePlan(planProjets(d))} ›</small>`;
    }
    html += `<section class="bloc-compte reel"><span class="etiquette-reel">À la banque</span>
      ${courants.map((c) => `<button class="compte-v principal" data-compte-v="banque"><span>${echapper(c.nom)}</span><b class="${c.solde < 0 ? 'negatif' : ''}">${c.solde == null ? '–' : fmt(c.solde)}</b></button>`).join('')}
      ${Object.entries(k.encoursParCarte).filter(([, v]) => v).map(([carte, v]) => `<button class="compte-v" data-compte-v="carte:${echapper(carte)}"><span>${echapper(nomCarte(d, carte))} · à débiter</span><b>−${fmt(v)}</b></button>`).join('')}
      ${k.encours ? `<div class="compte-v total-reel"><span>Disponible</span><b class="${k.courant - k.encours < 0 ? 'negatif' : ''}">${fmt(k.courant - k.encours)}</b></div>` : ''}
      ${livret}
    </section>`;
  }
  $('liste-comptes-virtuels').innerHTML = html;
  $('comptes-a-classer').hidden = !k.aClasser;
  $('comptes-a-classer').textContent = `${k.aClasser} opération${k.aClasser > 1 ? 's' : ''} à classer ›`;
  if (compteOuvert) ouvrirReleve(compteOuvert);
}
$('comptes-a-classer').addEventListener('click', () => { filtrer({ aClasser: true }); afficherPage('operations'); });

// Relevé d'un compte : solde de départ (budget du mois), puis chaque opération avec le solde après.
let compteOuvert = null;
function opsDuCompte(cle, d, k) {
  const types = Object.fromEntries(d.categories.map((c) => [c.id, c.type]));
  const dans = (o) => !o.projet && !o.epargne;
  if (cle === 'quotidien') return k.ops.filter((o) => dans(o) && (o.cat ? types[o.cat] === 'enveloppe' : true));
  if (cle === 'fixes') return k.ops.filter((o) => dans(o) && o.cat && types[o.cat] === 'fixe');
  if (cle === 'aclasser') return k.ops.filter((o) => dans(o) && !o.cat);
  if (cle.startsWith('c:')) return k.ops.filter((o) => dans(o) && o.cat === cle.slice(2));
  if (cle === 'projets-mois') return k.ops.filter((o) => o.projet && !o.epargne);
  if (cle.startsWith('pm:')) return k.ops.filter((o) => o.projet === cle.slice(3));
  return [];
}
function ouvrirReleve(cle) {
  const d = donnees, k = calcul;
  if (cle === 'livret') { ouvrirReleveLivret(); return; }
  if (cle.startsWith('p:')) { ouvrirReleveProjet(cle.slice(2)); return; }
  if (cle === 'projets') { ouvrirReleveProjet('*'); return; }
  if (cle === 'banque') { filtrer(); afficherPage('operations'); return; }
  if (cle.startsWith('carte:')) { afficherPage('operations'); choisirFiltre(`k:${cle.slice(6)}`); return; }
  const tous = comptesVirtuels(d, k).flatMap((c) => [c, ...c.sous]);
  const compte = tous.find((c) => c.cle === cle);
  if (!compte) { fermerReleve(); return; }
  compteOuvert = cle;
  const ops = [...opsDuCompte(cle, d, k)].sort((a, b) => a.date.localeCompare(b.date) || String(a.vu).localeCompare(String(b.vu)));
  let solde = compte.budget;
  const lignes = [];
  opsAffichees.clear();
  for (const o of ops) {
    solde += o.montant;
    lignes.push({ o, solde });
    opsAffichees.set(o.id, o);
  }
  $('releve-nom').textContent = compte.nom;
  $('releve-solde').textContent = fmt(compte.solde);
  $('releve-solde').className = compte.solde < 0 ? 'negatif' : '';
  $('releve-mois').textContent = nomMois(d.mois);
  const debut = compte.budget ? `<div class="ligne-releve depart"><span class="r-date">1er</span><span class="r-lib">${compte.depart ? (compte.depart === 'Prévu' ? `Prévu ${deMois(d.mois)}` : compte.depart) : `Budget ${deMois(d.mois)}`}</span>
      <span class="r-montant positif">+${fmt(compte.budget)}</span><span class="r-solde">${fmt(compte.budget)}</span></div>` : '';
  $('releve-lignes').innerHTML = `<div class="ligne-releve entete-releve"><span></span><span></span><span>Montant</span><span>Solde</span></div>`
    + [...lignes].reverse().map(({ o, solde: s }) => `<button class="ligne-releve" data-op="${echapper(o.id)}">
      <span class="r-date">${dateCourteJ(o.date)}</span>
      <span class="r-lib">${echapper(o.libelle)}${o.statut === 'AVNR' ? ' <small>à débiter</small>' : ''}${cle === 'quotidien' || cle === 'fixes' ? `<small>${echapper(o.cat ? nomCategorie(d, o.cat) : 'À classer')}</small>` : ''}${o.commentaire ? `<small class="r-note">${echapper(o.commentaire)}</small>` : ''}</span>
      <span class="r-montant ${o.montant > 0 ? 'positif' : ''}">${fmtSigne(o.montant)}</span>
      <span class="r-solde ${s < 0 ? 'negatif' : ''}">${fmt(s)}</span></button>`).join('')
    + debut + (lignes.length ? '' : '<p class="vide">Aucune opération ce mois-ci.</p>')
    + (cle.startsWith('pm:') ? `<button class="secondaire" data-projet-entier="${echapper(cle.slice(3))}">Tout le projet (depuis le début) ›</button>` : '')
    + (cle === 'projets-mois' ? '<button class="secondaire" id="btn-plan-releve">Tous les projets et le plan ›</button>' : '');
  $('vue-comptes').hidden = true;
  $('vue-releve').hidden = false;
}
// Sous-comptes du livret : un par projet en cours ou à venir (budget − dépensé),
// puis ce qui n'est affecté à aucun projet (solde du livret − soldes des projets).
function sousComptesProjets(d) {
  const projets = d.projets.filter((p) => !p.archive).sort((a, b) => a.debut.localeCompare(b.debut));
  return projets.map((p) => ({ cle: `p:${p.id}`, nom: p.nom, solde: p.budget - p.depense, budget: p.budget }));
}

// Relevé d'un projet (sur tout l'historique) : budget, puis chaque dépense avec le solde après.
async function ouvrirReleveProjet(id) {
  const d = donnees;
  // « * » : tous les projets en cours ou à venir, réunis.
  const actifs = d.projets.filter((x) => !x.archive);
  const p = id === '*'
    ? { nom: 'Projets', budget: actifs.reduce((t, x) => t + x.budget, 0), depense: actifs.reduce((t, x) => t + x.depense, 0),
        debut: actifs.reduce((m, x) => (x.debut < m ? x.debut : m), '9999-12'), fin: actifs.reduce((m, x) => (x.fin > m ? x.fin : m), '0000-00') }
    : d.projets.find((x) => x.id === id);
  if (!p || (id === '*' && !actifs.length)) return;
  compteOuvert = id === '*' ? 'projets' : `p:${id}`;
  try { await chargerHistorique(); } catch { /* hors ligne : liste vide */ }
  const ids = new Set(id === '*' ? actifs.map((x) => x.id) : [id]);
  const ops = (historique ? opsHistorique() : []).filter((o) => ids.has(o.projet)).sort((a, b) => a.date.localeCompare(b.date));
  let solde = p.budget;
  opsAffichees.clear();
  const lignes = ops.map((o) => { solde += o.montant; opsAffichees.set(o.id, o); return { o, solde }; });
  $('releve-nom').textContent = p.nom;
  $('releve-solde').textContent = fmt(p.budget - p.depense);
  $('releve-solde').className = p.budget - p.depense < 0 ? 'negatif' : '';
  $('releve-mois').textContent = `${id === '*' ? `${actifs.length} projets` : 'Projet'} · ${periode(p)} · budget ${fmt(p.budget)}`;
  $('releve-lignes').innerHTML = `<div class="ligne-releve entete-releve"><span></span><span></span><span>Montant</span><span>Solde</span></div>`
    + [...lignes].reverse().map(({ o, solde: s }) => `<button class="ligne-releve" data-op="${echapper(o.id)}">
      <span class="r-date">${dateCourteJ(o.date)}</span>
      <span class="r-lib">${echapper(o.libelle)}${id === '*' ? `<small>${echapper(o.projetNom || '')}</small>` : ''}${o.commentaire ? `<small class="r-note">${echapper(o.commentaire)}</small>` : ''}</span>
      <span class="r-montant ${o.montant > 0 ? 'positif' : ''}">${fmtSigne(o.montant)}</span>
      <span class="r-solde ${s < 0 ? 'negatif' : ''}">${fmt(s)}</span></button>`).join('')
    + `<div class="ligne-releve depart"><span class="r-date">${moisCourtNom(p.debut)}</span><span class="r-lib">${id === '*' ? 'Budgets des projets' : 'Budget du projet'}</span>
      <span class="r-montant positif">+${fmt(p.budget)}</span><span class="r-solde">${fmt(p.budget)}</span></div>`
    + (lignes.length ? '' : '<p class="vide">Aucune dépense rattachée pour l’instant. Rattache une dépense depuis sa fiche (champ Projet).</p>')
    + '<button class="secondaire" id="btn-plan-releve">Voir le plan des projets ›</button>';
  $('vue-comptes').hidden = true;
  $('vue-releve').hidden = false;
}

function ouvrirReleveLivret() {
  const d = donnees;
  compteOuvert = 'livret';
  const hist = [...(d.livret?.historique || (d.livret?.solde != null ? [{ date: d.livret.date, solde: d.livret.solde }] : []))];
  $('releve-nom').textContent = 'Livret projets';
  $('releve-solde').textContent = d.livret?.solde != null ? fmt(d.livret.solde) : '?';
  $('releve-solde').className = '';
  $('releve-mois').textContent = `${texteAgeLivret()} · saisi à la main`;
  const lignes = hist.map((h, i) => ({ ...h, variation: i ? h.solde - hist[i - 1].solde : null })).reverse();
  $('releve-lignes').innerHTML = `<button class="principal" id="btn-maj-livret-releve">Mettre à jour le solde</button>
    <div class="ligne-releve entete-releve"><span></span><span></span><span>Variation</span><span>Solde</span></div>`
    + lignes.map((l) => `<div class="ligne-releve"><span class="r-date">${dateCourteJ(l.date)}</span><span class="r-lib">Solde saisi</span>
      <span class="r-montant ${l.variation > 0 ? 'positif' : ''}">${l.variation == null ? '' : fmtSigne(l.variation)}</span>
      <span class="r-solde">${fmt(l.solde)}</span></div>`).join('')
    + (lignes.length ? '' : '<p class="vide">Aucune saisie pour l’instant.</p>')
    + '<button class="secondaire" id="btn-plan-releve">Voir le plan des projets ›</button>';
  $('vue-comptes').hidden = true;
  $('vue-releve').hidden = false;
}
$('releve-lignes').addEventListener('click', (e) => {
  const pe = e.target.closest('[data-projet-entier]');
  if (pe) { ouvrirReleveProjet(pe.dataset.projetEntier); return; }
  if (e.target.closest('#btn-maj-livret-releve')) saisirLivret();
  if (e.target.closest('#btn-plan-releve')) afficherPage('projets');
});
function fermerReleve() {
  compteOuvert = null;
  $('vue-releve').hidden = true;
  $('vue-comptes').hidden = false;
}
$('liste-comptes-virtuels').addEventListener('click', (e) => {
  const b = e.target.closest('[data-compte-v]');
  if (!b) return;
  ouvrirReleve(b.dataset.compteV);
  scrollTo(0, 0);
});
$('liste-comptes-virtuels').addEventListener('click', (e) => {
  if (e.target.closest('#btn-maj-livret')) { saisirLivret(); return; }
  if (e.target.closest('.lien-plan')) afficherPage('projets');
});
$('releve-retour').addEventListener('click', fermerReleve);
$('releve-lignes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-op]');
  if (b) ouvrirFiche(opsAffichees.get(b.dataset.op));
});

// Revenir au mois en cours (Comptes, Pilotage, Opérations)
document.querySelectorAll('.mois-courant-btn').forEach((b) => b.addEventListener('click', () => {
  mois = moisCourant();
  const cache = lire(`etat:${mois}`);
  if (cache?.categories) { donnees = cache; dessiner(); }
  charger({ garderHistorique: true });
}));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
