// Budget — onglet Pilotage : prévision, trésorerie, atterrissage
'use strict';

// ---------- Aujourd'hui ----------
function dessinerAccueil(d, k) {
  // Le grand chiffre = ce qui reste pour le quotidien (les enveloppes), le seul poste
  // sur lequel on agit au jour le jour. Les charges fixes et le total passent en dessous.
  const reste = k.totalBudget - k.totalDepense;
  const fixes = k.cats.filter((c) => c.type === 'fixe');
  const fixesBudget = fixes.reduce((t, c) => t + c.budget, 0);
  const fixesPasses = fixes.reduce((t, c) => t + Math.max(c.depense, 0), 0);
  const fixesAVenir = fixes.reduce((t, c) => t + Math.max(c.budget - c.depense, 0), 0);
  const fixesDepasses = fixes.reduce((t, c) => t + Math.max(c.depense - c.budget, 0), 0);
  // Le quotidien ne dépend que des enveloppes (dépenses courantes), moins les opérations pas encore
  // classées. Un dépassement de charge fixe est affiché sur la ligne des charges fixes, pas ici.
  const libre = k.cats.filter((c) => c.type === 'enveloppe').reduce((t, c) => t + c.budget - c.depense, 0)
    - Math.max(k.depenseAClasser || 0, 0);
  const noms = k.cats.filter((c) => c.type === 'enveloppe').map((c) => c.nom.toLowerCase());
  const liste = noms.length > 1 ? `${noms.slice(0, -1).join(', ')}, ${noms[noms.length - 1]}` : noms[0] || '';
  const depasse = libre < 0;
  const quand = k.titre ? ` prévu le ${k.titre.replace(/^Reste prévu le /, '')}` : '';
  $('reste-titre').textContent = depasse ? `Quotidien${quand} : dépassé de` : k.passe ? 'Quotidien : reste du mois' : `Reste pour le quotidien${quand}`;
  $('reste').textContent = fmt(Math.abs(libre));
  $('reste').classList.toggle('negatif', depasse);
  const aClasser = Math.max(k.depenseAClasser || 0, 0);
  $('reste-detail').textContent = [liste, aClasser ? `dont ${fmt(aClasser)} à classer` : ''].filter(Boolean).join(' · ');
  const lignes = [];
  if (depasse && k.enCours && !k.titre) lignes.push('Chaque dépense d’ici la fin du mois creuse le dépassement.');
  if (fixesBudget) lignes.push(`Charges fixes : ${fmt(fixesPasses)} passées sur ${fmt(fixesBudget)}${fixesAVenir ? ` · ${fmt(fixesAVenir)} encore à venir` : ''}`
    + `${fixesDepasses ? ` · dépassées de ${fmt(fixesDepasses)} (${fixes.filter((c) => c.depense > c.budget).map((c) => c.nom).join(', ')})` : fixesAVenir ? '' : ' ✓'}`);
  lignes.push(`Budget du mois : ${fmt(k.totalDepense)} dépensés sur ${fmt(k.totalBudget)}${k.enCours && !k.titre ? ` · jour ${k.jour}/${k.nbJours}` : ''}${k.titre ? ' · projection au rythme habituel' : ''}`);
  $('par-jour').innerHTML = lignes.map((l) => `<span>${echapper(l)}</span>`).join('');
  $('par-jour').classList.remove('negatif');

  $('lien-a-classer').hidden = !k.aClasser;
  $('lien-a-classer').textContent = `${k.aClasser} opération${k.aClasser > 1 ? 's' : ''} à classer ›`;

  // Anneaux des enveloppes : rempli = dépensé, repère = rythme attendu à cette date.
  const env = k.cats.filter((c) => c.type === 'enveloppe');
  $('anneaux').innerHTML = env.map((c) => {
    const attendu = Math.round(c.budget * k.fraction);
    const ecart = attendu - c.depense;
    const etat = c.depense > c.budget ? 'depasse' : c.depense > attendu ? 'avance' : 'ok';
    // Un seul message, le plus utile au moment d'acheter : ce qui reste, et par jour.
    const resteC = c.budget - c.depense;
    const message = c.budget === 0 ? 'Sans budget'
      : etat === 'depasse' ? `Dépassé de ${fmt(-resteC)}`
      : k.enCours && !k.titre && k.joursRestants > 1 ? `Reste ${fmt(resteC)} · ${fmt(resteC / k.joursRestants)}/jour`
      : `Reste ${fmt(resteC)}`;
    return `<button class="anneau ${etat}" data-cat="${echapper(c.id)}">
      ${svgAnneau(c.budget ? c.depense / c.budget : 0, k.enCours ? k.fraction : null)}
      <span class="anneau-pct">${c.budget ? Math.round((c.depense / c.budget) * 100) : 0} %</span>
      <span class="anneau-nom">${echapper(c.nom)}</span>
      <span class="anneau-montant">${fmt(c.depense)} / ${fmt(c.budget)}</span>
      <span class="anneau-etat">${message}</span></button>`;
  }).join('') || '<p class="vide">Aucune enveloppe : ajoute-en dans Réglages.</p>';

  $('fixes').innerHTML = k.cats.filter((c) => c.type === 'fixe').map((c) => barre(c.nom, c.depense, c.budget,
    c.depense >= c.budget * 0.98 ? 'Passé ✓' : `Reste ${fmt(c.budget - c.depense)}`, c.id)).join('');

  // Projets en cours et à venir (non archivés), face au solde du livret projets.
  const projets = d.projets.filter((p) => !p.archive && p.fin >= decalerMois(d.mois, -1));
  $('section-projets').hidden = !projets.length && !d.livret;
  const plan = planProjets(d);
  // Une seule ligne sur l'accueil : le détail est dans l'onglet Projets. Rouge si le plan coince.
  $('resume-livret').classList.toggle('alerte-projets', !!plan.premierNegatif);
  $('resume-livret').innerHTML = `<span>Livret projets${d.livret?.solde != null ? ` : <b>${fmt(d.livret.solde)}</b>` : ''}</span>
    <span>${resumePlan(plan)} ›</span>`;

  const suivi = k.cats.filter((c) => c.type === 'suivi' && c.depense);
  if (k.depenseAClasser > 0) suivi.unshift({ id: '__aclasser', nom: 'À classer (compté dans le reste)', depense: k.depenseAClasser });
  if (k.cartesSansDetail) suivi.unshift({ id: 'differe', nom: 'Cartes, détail non transmis par la banque', depense: k.cartesSansDetail });
  if (k.revenus) suivi.push({ id: 'revenus', nom: 'Revenus du mois', depense: -k.revenus, revenu: true });
  $('section-suivi').hidden = !suivi.length;
  $('suivi').innerHTML = suivi.map((c) => `<li><button data-cat="${echapper(c.id)}"><span>${echapper(c.nom)}</span>
    <b class="${c.revenu ? 'positif' : ''}">${fmt(Math.abs(c.depense))}</b></button></li>`).join('');

  // Comptes
  const visibles = d.comptes.filter((c) => !c.masque);
  $('dispo').textContent = visibles.length ? fmt(k.courant - k.encours) : '–';
  $('dispo-detail').textContent = !visibles.length ? '' : k.encours
    ? `solde ${fmt(k.courant)} − cartes à débiter ${fmt(k.encours)}`
    : 'sur les comptes courants';
  const ordre = { courant: 0, carte: 0, epargne: 2 };
  const lignesCartes = Object.entries(k.encoursParCarte).filter(([, v]) => v).map(([carte, v]) =>
    `<li class="cliquable" data-carte-ops="${echapper(carte)}"><span class="nom">${echapper(nomCarte(d, carte))}<small>paiements à débiter (débit différé) ›</small></span>
      <span class="montant">−${fmt(v)}</span></li>`);
  $('comptes').innerHTML = visibles.length
    ? [...visibles].sort((a, b) => ordre[a.type] - ordre[b.type]).map((c) => {
      const detail = c.type === 'epargne' ? 'épargne' : c.banque;
      return `<li><span class="nom">${echapper(c.nom)}<small>${echapper(detail)}${c.iban ? ` · ${echapper(c.iban)}` : ''}</small></span>
        <span class="montant ${c.solde < 0 ? 'negatif' : ''}">${c.solde == null ? '–' : fmt(c.solde)}</span></li>`;
    }).concat(lignesCartes).join('')
    : `<li class="vide">${moi?.admin ? 'Aucun compte : connecte ta banque dans Réglages.' : 'Aucun compte connecté pour l’instant.'}</li>`;
}

function svgAnneau(part, repere) {
  const r = 30, c = 2 * Math.PI * r;
  const p = Math.min(Math.max(part, 0), 1);
  // Au-delà de 100 % : un second tour, plus foncé, se superpose au premier (jusqu'à 200 %),
  // avec une « tête » cerclée pour qu'on voie où il s'arrête. Au-delà de 200 %, un 3e tour.
  const tours = [];
  for (let t = 1; t < 3 && part > t; t++) {
    const q = Math.min(part - t, 1);
    const a = q * 2 * Math.PI - Math.PI / 2;
    tours.push(`<circle class="tour tour${t + 1}" cx="36" cy="36" r="${r}" stroke-dasharray="${(q * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 36 36)"/>
      <circle class="tete" cx="${(36 + r * Math.cos(a)).toFixed(1)}" cy="${(36 + r * Math.sin(a)).toFixed(1)}" r="4.5"/>`);
  }
  let marque = '';
  if (repere != null) {
    const a = repere * 2 * Math.PI - Math.PI / 2;
    const [x1, y1, x2, y2] = [36 + 24 * Math.cos(a), 36 + 24 * Math.sin(a), 36 + 36 * Math.cos(a), 36 + 36 * Math.sin(a)];
    marque = `<line class="repere" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }
  return `<svg viewBox="0 0 72 72" aria-hidden="true"><circle class="piste" cx="36" cy="36" r="${r}"/>
    <circle class="rempli ${tours.length ? 'sous-tour' : ''}" cx="36" cy="36" r="${r}" stroke-dasharray="${(p * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 36 36)"/>${tours.join('')}${marque}</svg>`;
}

function barre(nom, depense, budget, detail, cat) {
  const part = budget ? Math.min(Math.max(depense / budget, 0), 1) : 0;
  const etat = depense > budget ? 'depasse' : '';
  const attr = cat ? ` data-cat="${echapper(cat)}"` : '';
  return `<li><button${attr} class="${etat}"><span class="barre-haut"><span>${echapper(nom)}</span><b>${fmt(depense)} <small>/ ${fmt(budget)}</small></b></span>
    <span class="jauge"><i style="width:${(part * 100).toFixed(1)}%"></i></span><small>${echapper(detail)}</small></button></li>`;
}

const moisCourt = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
const periode = (p) => (p.debut === p.fin ? moisCourt(p.debut) : `${moisCourt(p.debut)} → ${moisCourt(p.fin)}`);

// Toucher une enveloppe ou une ligne : voir ses opérations.
let filtreCat = null;
$('page-accueil').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  if (b.dataset.cat === '__aclasser') { filtre = 'aclasser'; afficherPage('operations'); return; }
  filtreCat = b.dataset.cat;
  filtre = 'categorie';
  afficherPage('operations');
});
$('lien-a-classer').addEventListener('click', () => { filtre = 'aclasser'; afficherPage('operations'); });

function dessinerAlertes(d) {
  const alertes = [];
  const dans = (iso) => Math.round((Date.parse(iso) - Date.now()) / 86400000);
  for (const c of d.connexions) {
    if (c.statut !== 'active') {
      alertes.push({ grave: true, texte: `L’accès à ${c.banque} a expiré : les opérations ne se mettent plus à jour.`, banque: c });
    } else if (c.expire && dans(c.expire) <= 14) {
      alertes.push({ texte: `L’accès à ${c.banque} expire dans ${Math.max(dans(c.expire), 0)} jour(s).`, banque: c });
    }
  }
  if (d.synchro?.erreurs?.length) alertes.push({ texte: `Dernière synchro incomplète : ${d.synchro.erreurs.join(' · ')}` });
  $('alertes').innerHTML = alertes.map((a, i) => `<div class="alerte ${a.grave ? 'grave' : ''}">${echapper(a.texte)}
    ${a.banque && moi?.admin ? ` <button data-renouveler="${i}">Renouveler</button>` : a.banque ? ' Préviens l’administrateur.' : ''}</div>`).join('');
  $('alertes').querySelectorAll('[data-renouveler]').forEach((b) => b.addEventListener('click', () => renouveler(alertes[b.dataset.renouveler].banque)));
}

function depuis(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 2) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return `le ${new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
}

document.querySelectorAll('.mois-prec').forEach((b) => b.addEventListener('click', () => changerMois(-1)));
document.querySelectorAll('.mois-suiv').forEach((b) => b.addEventListener('click', () => changerMois(1)));
function changerMois(n) {
  mois = decalerMois(mois, n);
  const cache = lire(`etat:${mois}`);
  if (cache?.categories) { donnees = cache; dessiner(); }
  else $('operations').innerHTML = '<p class="vide">Chargement…</p>';
  charger({ garderHistorique: true });
}

$('btn-sync').addEventListener('click', async () => {
  const b = $('btn-sync');
  if (b.classList.contains('tourne')) return;
  b.classList.add('tourne');
  statut('Synchronisation avec la banque…');
  try {
    const r = await api('/api/sync', { method: 'POST' });
    statut(r.deja ? 'Déjà à jour.' : r.erreurs.length ? `Synchro incomplète : ${r.erreurs.join(' · ')}` : `Synchro terminée : ${r.comptes} compte(s).`);
    await charger();
  } catch (e) {
    if (e instanceof NonActive) return afficherActivation(null);
    statut(`Synchro impossible : ${e.message}`);
  } finally {
    b.classList.remove('tourne');
  }
});

// ---------- prévision du solde ----------



// Solde de fin de journée, reconstitué à rebours depuis le solde actuel.
function soldesPasses(depuisIso) {
  const d = donnees;
  const courants = d.comptes.filter((c) => !c.masque && c.type !== 'epargne');
  const ids = new Set(courants.map((c) => c.id));
  let solde = courants.reduce((t, c) => t + (c.solde || 0), 0);
  const mouvements = {};
  for (const o of historique.operations) {
    if (ids.has(o.compte) && o.statut === 'BOOK') mouvements[o.date_compta] = (mouvements[o.date_compta] || 0) + o.montant;
  }
  const jours = [];
  for (let j = new Date(); isoLocal(j) >= depuisIso; j.setDate(j.getDate() - 1)) {
    const iso = isoLocal(j);
    jours.push([iso, solde]);
    solde -= mouvements[iso] || 0;
  }
  return jours.reverse();
}

let prevision = null;
function calculerPrevision() {
  const d = donnees;
  const ops = opsHistorique();
  const auj = aujourdhui();
  const m0 = moisCourant(), m1 = decalerMois(m0, 1);
  // Jusqu'au 10 du mois suivant, et au moins 6 semaines (pour avancer semaine par semaine).
  const dans6 = (() => { const j = new Date(`${auj}T12:00:00`); j.setDate(j.getDate() + 42); return isoLocal(j); })();
  const horizon = dans6 > `${m1}-10` ? dans6 : `${m1}-10`;
  const nb = joursDansMois(m0);
  const evenements = [];
  const ignores = new Set(d.prevision?.ignores || []);

  // 1. Opérations récurrentes (salaires, prêt, énergie, école…)
  const modifs = d.prevision?.modifs || {};
  // Récurrences déclarées à la main : elles remplacent la détection automatique pour le même libellé.
  const perso = d.prevision?.recurrentes || [];
  const basesPerso = new Set(perso.map((r) => r.base));
  const courantsIds = new Set(d.comptes.filter((c) => !c.masque && c.type !== 'epargne').map((c) => c.id));
  const recurrences = detecterRecurrences(ops, d).filter((r) => !basesPerso.has(r.cle));
  for (const p of perso) {
    const tolerance = Math.max(100, Math.abs(p.montant) * 0.05);
    const ceMois = ops.filter((o) => courantsIds.has(o.compte) && !o.carte && (o.date_compta || o.date).startsWith(m0)
      && cleRecurrence(o) === p.base && Math.abs(o.montant - p.montant) <= tolerance).reduce((t, o) => t + o.montant, 0);
    const frequence = p.frequence || 'mensuel';
    // Pour un rythme régulier : la dernière opération correspondante donne le point de départ.
    const derniere = ops.filter((o) => courantsIds.has(o.compte) && !o.carte && cleRecurrence(o) === p.base && Math.abs(o.montant - p.montant) <= tolerance)
      .map((o) => o.date_compta || o.date).sort().pop() || p.depuis || auj;
    recurrences.push({ cle: `p:${p.id}`, libelle: p.libelle, montant: p.montant, jour: p.jour, ceMois, perso: p,
      frequence, periode: RYTHMES[frequence][0], derniere,
      cat: categorieDe({ libelle: p.libelle, contrepartie: null, montant: p.montant, categorie: null }, d) });
  }
  for (const detecte of recurrences) {
    if (ignores.has(detecte.cle)) continue;
    const m = modifs[detecte.cle];
    const r = { ...detecte, ...(m || {}), detecte, modifie: !!m };
    if (r.periode) {
      // Rythme régulier : de période en période depuis la dernière opération.
      // Une échéance déjà dépassée (pas encore passée en banque) est prévue pour demain.
      for (let k = 1; k < 60; k++) {
        const date = plusJours(r.derniere, r.periode * k);
        if (date > horizon) break;
        if (date <= auj) {
          if (plusJours(date, r.periode) > auj) evenements.push({ date: lendemain(auj), libelle: r.libelle, montant: r.montant, cle: r.cle, retard: true, recurrence: r, cat: r.cat });
          continue;
        }
        evenements.push({ date, libelle: r.libelle, montant: r.montant, cle: r.cle, recurrence: r, cat: r.cat });
      }
      continue;
    }
    if (!r.ceMois) {
      let date = dateDuMois(m0, r.jour);
      const retard = date <= auj;
      if (retard) date = lendemain(auj);
      evenements.push({ date, libelle: r.libelle, montant: r.montant, cle: r.cle, retard, recurrence: r, cat: r.cat });
    }
    for (const m of [m1, decalerMois(m0, 2)]) {
      const date = dateDuMois(m, r.jour);
      if (date <= horizon) evenements.push({ date, libelle: r.libelle, montant: r.montant, cle: r.cle, recurrence: r, cat: r.cat });
    }
  }

  // 2. Cartes à débit différé. Le relevé ne suit pas le mois civil : il s'arrête à une date fixe
  //    (l'« arrêté ») et tout ce qui est acheté ensuite part au prélèvement suivant.
  //    On déduit de l'historique le jour du prélèvement et le jour de l'arrêté.
  const cartesDebitees = ops.filter((o) => o.carte && o.statut === 'BOOK' && o.date_compta && o.date_compta !== o.date && !o.epargne);
  const jourCarte = cartesDebitees.length ? Math.round(mediane(cartesDebitees.map((o) => Number(o.date_compta.slice(8, 10))))) : 5;
  let jourArrete = null;   // null = fin du mois
  const prelevements = [...new Set(cartesDebitees.map((o) => o.date_compta))].filter((p) => p <= auj).sort();
  if (prelevements.length) {
    // L'achat le plus tardif couvert par le dernier prélèvement donne le jour de l'arrêté
    // (à un ou deux jours près ; tout près de la fin du mois, on retient la fin du mois).
    const dernier = prelevements[prelevements.length - 1];
    const d = cartesDebitees.filter((o) => o.date_compta === dernier).reduce((m, o) => (o.date > m ? o.date : m), '');
    const j = Number(d.slice(8, 10));
    jourArrete = j >= joursDansMois(d.slice(0, 7)) - 1 ? null : j;
  }
  const arreteAvant = (datePrelevement) => {   // arrêté du relevé prélevé à cette date : le mois précédent
    const m = decalerMois(datePrelevement.slice(0, 7), -1);
    return dateDuMois(m, jourArrete || 31);
  };
  // Rythme des cartes : moyenne par jour sur les 90 derniers jours (ou depuis le début de l'historique).
  const debut90 = (() => { const j = new Date(`${auj}T12:00:00`); j.setDate(j.getDate() - 90); return isoLocal(j); })();
  const achats90 = ops.filter((o) => o.carte && !o.epargne && o.montant < 0 && o.date > debut90 && o.date <= auj);
  const premierAchat = achats90.reduce((m, o) => (o.date < m ? o.date : m), auj);
  const joursObserves = Math.max(30, Math.round((Date.parse(auj) - Date.parse(premierAchat)) / 86400000));
  const parJour = achats90.reduce((t, o) => t + o.montant, 0) / joursObserves;
  const aDebiter = ops.filter((o) => o.statut === 'AVNR' && !o.epargne);
  const nbJoursEntre = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
  let datePrel = dateDuMois(m0, jourCarte) > auj ? dateDuMois(m0, jourCarte) : dateDuMois(m1, jourCarte);
  let arretePrecedent = null;
  for (let k = 0; k < 3 && datePrel <= horizon; k++) {
    const arrete = arreteAvant(datePrel);
    const achats = aDebiter.filter((o) => o.date <= arrete && (!arretePrecedent || o.date > arretePrecedent));
    const deja = achats.reduce((t, o) => t + o.montant, 0);
    const restants = nbJoursEntre(arretePrecedent && arretePrecedent > auj ? arretePrecedent : auj, arrete);
    const estime = Math.round(parJour * restants);
    if (deja || estime) {
      const fin = new Date(`${arrete}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
      evenements.push({
        date: datePrel, carte: true, montant: deja + estime,
        libelle: `Prélèvement des cartes (achats jusqu’au ${fin}${estime ? `, dont ${fmt(-estime)} estimés` : ''})`,
      });
    }
    arretePrecedent = arrete;
    const suivant = decalerMois(datePrel.slice(0, 7), 1);
    datePrel = dateDuMois(suivant, jourCarte);
  }

  // 3. Opérations prévues à la main
  for (const a of d.prevision?.ajouts || []) if (a.date > auj && a.date <= horizon) evenements.push({ ...a, ajout: true });

  evenements.sort((a, b) => a.date.localeCompare(b.date));
  // Courbe : réel du 1er à aujourd'hui, puis prévu jusqu'à l'horizon.
  const reel = soldesPasses(`${m0}-01`);
  let solde = reel.length ? reel[reel.length - 1][1] : 0;
  const prevu = [[auj, solde]];
  let bas = { solde, date: auj }, fin = null;
  for (let j = lendemain(auj); j <= horizon; j = lendemain(j)) {
    for (const e of evenements) if (e.date === j) solde += e.montant;
    prevu.push([j, solde]);
    if (solde < bas.solde) bas = { solde, date: j };
    if (j === `${m0}-${String(nb).padStart(2, '0')}`) fin = solde;
  }
  if (fin === null) fin = prevu[prevu.length - 1][1];
  return { reel, prevu, evenements, bas, fin, horizon };
}

async function dessinerPrevision() {
  if (!donnees?.comptes?.length) return;
  try { await chargerHistorique(); } catch { return; }
  if (typeof Chart === 'undefined') { setTimeout(dessinerPrevision, 200); return; }
  prevision = calculerPrevision();
  const p = prevision;
  $('prev-fin').textContent = fmt(p.fin);
  $('prev-fin').classList.toggle('negatif', p.fin < 0);
  $('prev-bas').textContent = fmt(p.bas.solde);
  $('prev-bas').classList.toggle('negatif', p.bas.solde < 0);
  $('prev-bas-date').textContent = `le ${new Date(`${p.bas.date}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
  majTresorerie(p);
  const labels = [...p.reel.map(([j]) => j), ...p.prevu.slice(1).map(([j]) => j)];
  const nReel = p.reel.length;
  const s1 = couleur('--serie-1');
  const o = optionsCommunes();
  o.scales.x.ticks.callback = function (v) { const j = this.getLabelForValue(v); return j.endsWith('-01') || j.endsWith('-15') ? `${Number(j.slice(8))} ${moisCourtNom(j.slice(0, 7))}` : null; };
  o.scales.x.ticks.autoSkip = false;
  o.scales.y.grid.color = (c) => (c.tick.value === 0 ? couleur('--encre-2') : couleur('--filet'));
  o.plugins.tooltip.callbacks.title = (items) => new Date(`${items[0].label}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
  o.plugins.tooltip.filter = (item) => item.raw !== null && !(item.datasetIndex === 1 && item.dataIndex === nReel - 1);
  graphique('g-prevision', {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Solde réel', data: labels.map((_, i) => (i < nReel ? p.reel[i][1] / 100 : null)), borderColor: s1, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0 },
        { label: 'Prévu', data: labels.map((_, i) => (i >= nReel - 1 ? p.prevu[i - nReel + 1][1] / 100 : null)), borderColor: s1, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0 },
      ],
    },
    options: o,
  });
  majCurseur();
  majLigneAtterrissage();
  $('a-venir-titre').textContent = `À venir d’ici le ${Number(p.horizon.slice(8))} ${nomMois(p.horizon.slice(0, 7)).split(' ')[0]} (${p.evenements.length})`;
  $('a-venir').innerHTML = p.evenements.map((e, i) => `<li><button data-prevu="${i}">
      <span class="quand">${new Date(`${e.date}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
      <span class="quoi">${echapper(e.libelle)}${e.recurrence?.periode ? ` <small>(${nomRythme(e.recurrence.frequence)})</small>` : ''}${e.recurrence?.modifie ? ' <small>(modifiée)</small>' : ''}${e.retard ? ' <small>(habituellement plus tôt)</small>' : ''}</span>
      <b class="${e.montant > 0 ? 'positif' : ''}">${fmtSigne(e.montant)}</b></button></li>`).join('') || '<li class="vide">Rien de prévu.</li>';
}

async function enregistrerPrevision(modif) {
  const pr = { ignores: [...(donnees.prevision?.ignores || [])], ajouts: [...(donnees.prevision?.ajouts || [])], modifs: { ...(donnees.prevision?.modifs || {}) },
    recurrentes: [...(donnees.prevision?.recurrentes || [])] };
  modif(pr);
  try { await api('/api/prevision', { method: 'PUT', body: JSON.stringify(pr) }); await charger({ garderHistorique: true }); } catch (e) { alert(e.message); }
}
$('a-venir').addEventListener('click', (e) => {
  const b = e.target.closest('[data-prevu]');
  if (!b || !prevision) return;
  const ev = prevision.evenements[b.dataset.prevu];
  if (ev.carte) { alert('Le prélèvement des cartes est calculé à partir des paiements à débiter : il ne peut pas être ignoré.'); return; }
  if (ev.ajout) {
    if (confirm(`Supprimer « ${ev.libelle} » des opérations prévues ?`)) enregistrerPrevision((pr) => { pr.ajouts = pr.ajouts.filter((a) => a.id !== ev.id); });
  } else if (ev.recurrence) {
    ouvrirRecurrence(ev.recurrence);
  }
});

let recurrenceOuverte = null;
function ouvrirRecurrence(r) {
  recurrenceOuverte = r;
  $('rec-libelle').textContent = r.libelle;
  $('rec-habitude').textContent = r.periode
    ? `${r.perso ? 'Déclarée' : 'Détectée'} : ${fmtSigne(r.detecte.montant)} ${nomRythme(r.frequence)} (dernière le ${dateCourteJ(r.derniere)}).`
    : `${r.perso ? 'Déclarée' : 'Détectée'} : ${fmtSigne(r.detecte.montant)} vers le ${r.detecte.jour} du mois${r.detecte.montant > 0 ? ' (rentrée d’argent)' : ''}.`;
  $('rec-jour').closest('div').hidden = !!r.periode;
  $('rec-jour').required = !r.periode;
  $('rec-montant').value = (Math.abs(r.montant) / 100).toFixed(2);
  $('rec-jour').value = r.jour;
  $('rec-retablir').hidden = !r.modifie;
  $('dlg-recurrente').showModal();
}
$('dlg-recurrente').addEventListener('close', () => {
  const r = recurrenceOuverte;
  const choix = $('dlg-recurrente').returnValue;
  if (!r || choix === 'annuler' || !choix) return;
  if (choix === 'ignorer') {
    if (confirm(`Ne plus prévoir « ${r.libelle} » ?`)) {
      enregistrerPrevision((pr) => {
        if (r.perso) pr.recurrentes = pr.recurrentes.filter((x) => x.id !== r.perso.id); else pr.ignores.push(r.cle);
        delete pr.modifs[r.cle];
      });
    }
  } else if (choix === 'retablir') {
    enregistrerPrevision((pr) => { delete pr.modifs[r.cle]; });
  } else {
    const signe = r.detecte.montant > 0 ? 1 : -1;
    const montant = signe * Math.abs(enCentimesSaisis($('rec-montant').value));
    const jour = Math.min(31, Math.max(1, Math.round(Number($('rec-jour').value) || r.jour)));
    enregistrerPrevision((pr) => { pr.modifs[r.cle] = { montant, jour }; });
  }
});
let sensPrevu = -1;
$('btn-ajout-prevu').addEventListener('click', () => {
  $('form-prevu').reset();
  sensPrevu = -1;
  document.querySelectorAll('[data-sens]').forEach((x) => { x.classList.toggle('actif', x.dataset.sens === '-1'); x.setAttribute('aria-checked', String(x.dataset.sens === '-1')); });
  $('prevu-date').min = lendemain(aujourdhui());
  $('prevu-date').value = lendemain(aujourdhui());
  $('dlg-prevu').showModal();
});
document.querySelectorAll('[data-sens]').forEach((b) => b.addEventListener('click', () => {
  sensPrevu = Number(b.dataset.sens);
  document.querySelectorAll('[data-sens]').forEach((x) => { x.classList.toggle('actif', x === b); x.setAttribute('aria-checked', String(x === b)); });
}));
$('dlg-prevu').addEventListener('close', () => {
  if ($('dlg-prevu').returnValue !== 'ok') return;
  const montant = enCentimesSaisis($('prevu-montant').value) * sensPrevu;
  const a = { id: crypto.randomUUID?.() || String(Date.now()), date: $('prevu-date').value, libelle: $('prevu-libelle').value.trim(), montant };
  enregistrerPrevision((pr) => { pr.ajouts.push(a); });
});

// ---------- analyse avec Claude ----------
// Résumé texte des comptes, sans IBAN ni noms, à coller dans l'app Claude.
async function texteAnalyse() {
  await chargerHistorique();
  const d = donnees;
  const nbMois = Number($('analyse-periode').value);
  const questions = [...document.querySelectorAll('.analyse-q:checked')].map((c) => c.value);
  const m0 = moisCourant();
  const moisL = Array.from({ length: nbMois }, (_, i) => decalerMois(m0, i - nbMois + 1));
  const ops = opsHistorique().filter((o) => !o.epargne && o.date >= `${moisL[0]}-01`);
  const types = Object.fromEntries(d.categories.map((c) => [c.id, c.type]));
  const e = (c) => (c / 100).toFixed(2).replace('.', ',');

  // Anonymisation : noms des titulaires (tirés des noms de comptes et des cartes) remplacés.
  const mots = new Set();
  for (const c of d.comptes) for (const m of normaliser(c.nom).split(/[^A-Z]+/)) if (m.length >= 3 && !['MME', 'MLLE', 'COMPTE', 'JOINT', 'LIVRET'].includes(m)) mots.add(m);
  for (const n of Object.values(d.nomsCartes || {})) for (const m of normaliser(n).split(/[^A-Z]+/)) if (m.length >= 3) mots.add(m);
  const anonyme = (t) => { let x = normaliser(t); for (const m of mots) x = x.replace(new RegExp(`\\b${m}\\b`, 'g'), '[NOM]'); return x; };
  const cartes = Object.keys(d.nomsCartes || {}).concat(d.cartes || []).filter((v, i, a) => a.indexOf(v) === i).sort();
  const carteAnonyme = (c) => (c ? `carte ${String.fromCharCode(65 + Math.max(cartes.indexOf(c), 0))}` : '');
  const nomCat = (o) => (o.projet ? `Projet : ${o.projetNom}` : o.cat ? nomCategorie(d, o.cat) : 'À classer');

  const L = [];
  L.push('# Budget familial : données pour analyse', '');
  L.push('Contexte : un foyer (deux adultes), comptes à la Caisse d’Épargne. Les deux cartes bancaires sont à débit différé : les achats carte d’un mois sont prélevés un par un vers le 5 du mois suivant. Les opérations sont datées du jour de l’achat. Montants en euros, négatifs = dépenses.');
  L.push(`Période : ${nomMois(moisL[0])} à ${nomMois(m0)}. Le mois en cours est incomplet (jour ${Number(aujourdhui().slice(8))} sur ${joursDansMois(m0)}).`, '');
  L.push('## Budgets mensuels', 'Catégorie | Type | Budget mensuel');
  const libType = { fixe: 'charge fixe', enveloppe: 'dépense courante', suivi: 'sans budget', hors: 'hors budget (revenus, virements…)' };
  for (const c of d.categories) L.push(`${c.nom} | ${libType[c.type]} | ${c.budget ? e(c.budget) : '-'}`);
  if (d.projets.length) {
    L.push('', '## Projets (budget sur une période, hors budgets du mois)', 'Projet | Budget | Période | Dépensé');
    for (const p of d.projets.filter((x) => !x.archive)) L.push(`${p.nom} | ${e(p.budget)} | ${p.debut} à ${p.fin} | ${e(p.depense)}`);
  }
  L.push('', '## Dépenses par catégorie et par mois');
  const lignesCat = [...d.categories.map((c) => c.nom), 'À classer', 'Projets'];
  L.push(`Catégorie | ${moisL.join(' | ')}`);
  for (const nom of lignesCat) {
    const v = moisL.map((m) => ops.filter((o) => o.date.startsWith(m) && (nom === 'Projets' ? o.projet : !o.projet && nomCat(o) === nom)).reduce((t, o) => t + o.montant, 0));
    if (v.some((x) => x)) L.push(`${nom} | ${v.map(e).join(' | ')}`);
  }
  if (prevision) {
    L.push('', '## Prévision du solde des comptes courants');
    L.push(`Solde aujourd’hui : ${e(prevision.reel[prevision.reel.length - 1]?.[1] || 0)}. Fin du mois prévue : ${e(prevision.fin)}. Point bas prévu : ${e(prevision.bas.solde)} le ${prevision.bas.date}.`);
    L.push('Opérations attendues :');
    for (const ev of prevision.evenements) L.push(`- ${ev.date} | ${anonyme(ev.libelle)} | ${e(ev.montant)}`);
  }
  if (nbMois <= 3) {
    L.push('', '## Opérations', 'Date | Libellé | Montant | Catégorie | Commentaire | Carte');
    for (const o of ops) {
      if (types[o.cat] === 'hors' && o.cat !== 'revenus') continue;
      L.push(`${o.date} | ${anonyme(o.libelle)} | ${e(o.montant)} | ${nomCat(o)} | ${o.commentaire ? anonyme(o.commentaire) : ''} | ${carteAnonyme(o.carte)}`);
    }
  } else {
    // 12 mois : principaux commerçants et grosses dépenses, pour rester lisible.
    const parCle = {};
    for (const o of ops) {
      if (o.montant >= 0 || (o.cat && types[o.cat] === 'hors')) continue;
      const k = cleRecurrence(o).slice(1) || anonyme(o.libelle);
      const x = (parCle[k] ??= { total: 0, n: 0, cat: nomCat(o) });
      x.total -= o.montant; x.n++;
    }
    L.push('', '## Principaux commerçants et prélèvements (12 mois)', 'Libellé | Total | Nombre | Catégorie');
    for (const [k, x] of Object.entries(parCle).sort((a, b) => b[1].total - a[1].total).slice(0, 60)) L.push(`${anonyme(k)} | ${e(x.total)} | ${x.n} | ${x.cat}`);
    L.push('', '## Dépenses de plus de 200 €', 'Date | Libellé | Montant | Catégorie | Commentaire');
    for (const o of ops.filter((x) => x.montant <= -20000 && !(x.cat && types[x.cat] === 'hors'))) L.push(`${o.date} | ${anonyme(o.libelle)} | ${e(o.montant)} | ${nomCat(o)} | ${o.commentaire ? anonyme(o.commentaire) : ''}`);
  }
  const Q = {
    evitables: 'Repère les dépenses dont on aurait pu se passer (achats impulsifs, petits montants répétés, livraisons, doublons), avec les opérations concernées et l’économie possible par mois.',
    abonnements: 'Liste les abonnements, frais bancaires et prélèvements réguliers, leur coût annuel, et ceux qui méritent d’être renégociés ou résiliés.',
    budgets: 'Compare les dépenses réelles aux budgets et propose des montants plus réalistes, catégorie par catégorie.',
    tresorerie: 'Explique comment éviter le découvert compte tenu du débit différé des cartes et de la prévision (dates, montants, réserve à garder).',
    projets: 'Dis-moi si les projets sont finançables avec ce rythme de dépenses, et comment les provisionner chaque mois.',
  };
  L.push('', '## Ce que j’attends de toi');
  for (const q of questions) L.push(`- ${Q[q]}`);
  L.push('- Réponds en français, de façon concrète et chiffrée, en citant les opérations. Termine par les 3 actions les plus utiles. Pose-moi des questions si une donnée n’est pas claire.');
  return L.join('\n');
}
let texteAnalyseCache = '';
async function preparerAnalyse() {
  $('analyse-taille').textContent = 'Préparation…';
  try {
    texteAnalyseCache = await texteAnalyse();
    $('analyse-taille').textContent = `Texte prêt : ${texteAnalyseCache.split('\n').length} lignes, ${Math.round(texteAnalyseCache.length / 1000)} 000 caractères environ.`;
  } catch (e) { $('analyse-taille').textContent = e.message; }
}
$('btn-analyse').addEventListener('click', () => { $('dlg-analyse').showModal(); preparerAnalyse(); });
$('analyse-periode').addEventListener('change', preparerAnalyse);
document.querySelectorAll('.analyse-q').forEach((c) => c.addEventListener('change', preparerAnalyse));
$('btn-analyse-copier').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(texteAnalyseCache); $('analyse-taille').textContent = 'Copié ✓ Colle-le dans une nouvelle conversation Claude.'; }
  catch { $('analyse-taille').textContent = 'Copie impossible sur cet appareil : utilise « Envoyer à Claude ».'; }
});
$('btn-analyse-partager').addEventListener('click', async () => {
  if (navigator.share) {
    try { await navigator.share({ text: texteAnalyseCache }); } catch { /* partage annulé */ }
  } else {
    $('btn-analyse-copier').click();
    window.open('https://claude.ai/new', '_blank');
  }
});

// ---------- déclarer une opération récurrente depuis sa fiche ----------
function recurrentePersoDe(o) {
  const base = cleRecurrence(o);
  return (donnees.prevision?.recurrentes || []).find((r) => r.base === base && Math.abs(r.montant - o.montant) <= Math.max(100, Math.abs(r.montant) * 0.05));
}
function majFicheRecurrente() {
  const o = ficheOp;
  const possible = o && !o.carte && !o.epargne && o.statut !== 'AVNR';
  $('fiche-prevision').hidden = !possible;
  if (!possible) return;
  const r = recurrentePersoDe(o);
  const jour = Number(o.date.slice(8, 10));
  $('fiche-frequence').hidden = !!r;
  if (!r) $('fiche-frequence').value = 'mensuel';
  const libelleBouton = () => ($('fiche-frequence').value === 'mensuel' ? `Prévoir chaque mois, le ${jour}` : `Prévoir ${nomRythme($('fiche-frequence').value)}`);
  $('btn-fiche-recurrente').textContent = r ? 'Ne plus prévoir' : libelleBouton();
  $('fiche-frequence').onchange = () => { $('btn-fiche-recurrente').textContent = libelleBouton(); };
  $('fiche-recurrente-etat').textContent = !r ? ''
    : (r.frequence || 'mensuel') === 'mensuel' ? `Prévue le ${r.jour} de chaque mois (${fmtSigne(r.montant)}). Modifiable depuis la prévision.`
    : `Prévue ${nomRythme(r.frequence)} (${fmtSigne(r.montant)}). Modifiable depuis la prévision.`;
}
$('btn-fiche-recurrente').addEventListener('click', async () => {
  const o = ficheOp;
  if (!o) return;
  const r = recurrentePersoDe(o);
  await enregistrerPrevision((pr) => {
    if (r) pr.recurrentes = pr.recurrentes.filter((x) => x.id !== r.id);
    else pr.recurrentes.push({ id: crypto.randomUUID?.() || String(Date.now()), base: cleRecurrence(o), libelle: o.libelle, montant: o.montant,
      jour: Number(o.date.slice(8, 10)), frequence: $('fiche-frequence').value, depuis: o.date });
  });
  majFicheRecurrente();
});

// ---------- curseur dans le temps : avancer semaine par semaine ----------
// Montre l'état prévu à une date future : solde, enveloppes au rythme actuel, charges fixes passées.
let semaines = 0;
const dateLongue = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dateCourteJ = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

function projeter(D) {
  const d = donnees, k = calcul, p = prevision;
  const auj = aujourdhui(), m0 = moisCourant(), mD = D.slice(0, 7);
  const ecoules = Math.max(k.jour, 1);
  const joursAvant = Math.round((Date.parse(D) - Date.parse(auj)) / 86400000);
  const jourD = Number(D.slice(8, 10)), nbD = joursDansMois(mD);
  // Rythme de chaque enveloppe : mélange du rythme du mois en cours et de la moyenne des
  // 3 derniers mois complets. Le mois en cours pèse d'autant plus que le mois avance.
  const ops = opsHistorique();
  const prec = [1, 2, 3].map((n) => decalerMois(m0, -n));
  const moisAvecDonnees = prec.filter((m) => ops.some((o) => o.date.startsWith(m)));
  const poids = moisAvecDonnees.length ? k.jour / k.nbJours : 1;
  const rythmeDe = (c) => {
    const actuel = c.depense / ecoules;
    if (poids >= 1) return actuel;
    const total = ops.filter((o) => !o.projet && !o.epargne && o.cat === c.id && moisAvecDonnees.includes(o.date.slice(0, 7)))
      .reduce((t, o) => t - o.montant, 0);
    const habituel = total / moisAvecDonnees.reduce((t, m) => t + joursDansMois(m), 0);
    return poids * actuel + (1 - poids) * habituel;
  };
  const cats = k.cats.map((c) => {
    let depense;
    // Opérations prévues de cette catégorie, entre aujourd'hui (ou le 1er du mois de D) et D.
    const prevues = p.evenements.filter((e) => e.cat === c.id && e.date <= D && (mD === m0 ? e.date > auj : e.date >= `${mD}-01`))
      .reduce((t, e) => t - e.montant, 0);
    if (c.type === 'enveloppe') {
      const rythme = rythmeDe(c);
      depense = mD === m0 ? c.depense + rythme * joursAvant : rythme * jourD;
    } else if (c.type === 'fixe') {
      depense = (mD === m0 ? c.depense : 0) + prevues;
    } else {
      depense = mD === m0 ? c.depense : 0;
    }
    return { ...c, depense: Math.round(depense) };
  });
  const budgetes = cats.filter((c) => c.type === 'fixe' || c.type === 'enveloppe');
  const totalDepense = budgetes.reduce((t, c) => t + Math.max(c.depense, 0), 0) + (mD === m0 ? Math.max(k.depenseAClasser, 0) : 0);
  const resteEnveloppes = cats.filter((c) => c.type === 'enveloppe').reduce((t, c) => t + Math.max(c.budget - c.depense, 0), 0);
  return {
    ...k, cats, totalDepense, resteEnveloppes, enCours: true, passe: false,
    jour: jourD, nbJours: nbD, fraction: jourD / nbD, joursRestants: nbD - jourD + 1, aClasser: 0, depenseAClasser: 0,
    titre: `Reste prévu le ${dateCourteJ(D)}`, mois: mD,
  };
}

function majCurseur() {
  const enCours = donnees?.mois === moisCourant() && prevision;
  $('curseur').hidden = !enCours;
  if (!enCours) { semaines = 0; document.body.classList.remove('projection'); $('cur-info').hidden = true; return; }
  const auj = aujourdhui();
  const max = Math.floor((Date.parse(prevision.horizon) - Date.parse(auj)) / (7 * 86400000));
  semaines = Math.min(semaines, max);
  $('cur-prec').disabled = semaines <= 0;
  $('cur-auj').hidden = semaines <= 0;
  $('cur-suiv').disabled = semaines >= max;
  const D = plusJours(auj, 7 * semaines);
  document.body.classList.toggle('projection', semaines > 0);
  $('cur-info').hidden = semaines === 0;
  if (semaines === 0) {
    $('cur-nom').textContent = 'Aujourd’hui';
    dessinerAccueil(donnees, calcul);
    document.querySelectorAll('#page-accueil .mois-nom').forEach((e) => { e.textContent = nomMois(donnees.mois); });
    $('prev-fin-titre').textContent = 'Fin du mois';
    $('prev-fin').textContent = fmt(prevision.fin);
    $('prev-fin').classList.toggle('negatif', prevision.fin < 0);
    marquerDate(null);
    return;
  }
  $('cur-nom').textContent = `Dans ${semaines} semaine${semaines > 1 ? 's' : ''} · ${dateCourteJ(D)}`;
  const kp = projeter(D);
  dessinerAccueil(donnees, kp);
  document.querySelectorAll('#page-accueil .mois-nom').forEach((e) => { e.textContent = nomMois(kp.mois); });
  const point = prevision.prevu.find(([j]) => j === D);
  const solde = point ? point[1] : prevision.fin;
  const avant = prevision.evenements.filter((e) => e.date > auj && e.date <= D);
  $('cur-info').innerHTML = `Projection au <b>${dateLongue(D)}</b> : solde prévu <b class="${solde < 0 ? 'negatif' : ''}">${fmt(solde)}</b>, `
    + `après ${avant.length} opération${avant.length > 1 ? 's' : ''} prévue${avant.length > 1 ? 's' : ''}. `
    + 'Dépenses courantes au rythme du mois mêlé à celui des 3 derniers mois. <button id="cur-retour">Revenir à aujourd’hui</button>';
  $('cur-retour').addEventListener('click', () => { semaines = 0; majCurseur(); });
  $('prev-fin-titre').textContent = `Le ${dateCourteJ(D)}`;
  $('prev-fin').textContent = fmt(solde);
  $('prev-fin').classList.toggle('negatif', solde < 0);
  marquerDate(D);
}
$('cur-prec').addEventListener('click', () => { semaines = Math.max(0, semaines - 1); majCurseur(); });
$('cur-suiv').addEventListener('click', () => { semaines++; majCurseur(); });

// Trait vertical sur la courbe de prévision, à la date du curseur.
let dateMarquee = null;
function marquerDate(D) {
  dateMarquee = D;
  graphs['g-prevision']?.update('none');
}
const pluginMarque = {
  id: 'marque',
  afterDatasetsDraw(chart) {
    if (chart.canvas.id !== 'g-prevision' || !dateMarquee) return;
    const i = chart.data.labels.indexOf(dateMarquee);
    if (i < 0) return;
    const x = chart.scales.x.getPixelForValue(i);
    const { top, bottom } = chart.chartArea;
    const c = chart.ctx;
    c.save(); c.strokeStyle = couleur('--encre'); c.lineWidth = 1.5; c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(x, top); c.lineTo(x, bottom); c.stroke(); c.restore();
  },
};
(function enregistrerPlugin() { if (typeof Chart === 'undefined') { setTimeout(enregistrerPlugin, 200); return; } Chart.register(pluginMarque); })();

// ---------- retour à aujourd'hui (curseur) ----------
$('cur-auj').addEventListener('click', () => { semaines = 0; majCurseur(); });

// ---------- atterrissage du mois (résultat : revenus du mois − dépenses du mois) ----------
// Les achats carte comptent le mois de l'achat ; l'épargne programmée compte comme une dépense ;
// les projets (financés par le livret) et les virements internes sont à part.
// Pour le mois en cours : pré-clôture, avec les rentrées et dépenses encore attendues.
function atterrissage(m) {
  const d = donnees;
  const ops = opsHistorique().filter((o) => !o.epargne && !o.projet);
  const types = Object.fromEntries(d.categories.map((c) => [c.id, c.type]));
  const duMois = ops.filter((o) => o.date.startsWith(m));
  const revenus = duMois.filter((o) => o.cat === 'revenus').reduce((t, o) => t + o.montant, 0);
  const depenses = -duMois.filter((o) => o.cat !== 'revenus' && (!o.cat || types[o.cat] !== 'hors')).reduce((t, o) => t + o.montant, 0);

  // Revenus exceptionnels : rentrées ponctuelles (≥ 300 €) ou surplus d'une rentrée habituelle (13e mois…).
  const parCle = {};
  for (const o of ops.filter((x) => x.cat === 'revenus' && x.montant > 0)) {
    const k = cleRecurrence(o), mo = o.date.slice(0, 7);
    ((parCle[k] ??= {})[mo] ??= 0);
    parCle[k][mo] += o.montant;
  }
  let exceptionnel = 0;
  for (const parMois of Object.values(parCle)) {
    const v = parMois[m];
    if (!v) continue;
    const valeurs = Object.values(parMois);
    if (valeurs.length <= 2) { if (v >= 30000) exceptionnel += v; continue; }
    const surplus = v - mediane(valeurs);
    if (surplus >= 30000) exceptionnel += surplus;
  }

  let revenusAttendus = 0, depensesAVenir = 0, fixesAVenir = 0, quotidienAVenir = 0;
  const prevu = m === moisCourant();
  if (prevu && prevision && calcul && donnees.mois === m) {
    const auj = aujourdhui(), fin = `${m}-${String(joursDansMois(m)).padStart(2, '0')}`;
    for (const e of prevision.evenements) {
      if (e.carte || e.date <= auj || e.date > fin || e.recurrence?.projet) continue;
      if (e.montant > 0) { if (!e.cat || e.cat === 'revenus') revenusAttendus += e.montant; continue; }
      if (e.cat && (types[e.cat] === 'hors' || types[e.cat] === 'enveloppe')) continue;
      fixesAVenir -= e.montant;
    }
    const proj = projeter(fin);
    for (const c of proj.cats) {
      if (c.type !== 'enveloppe') continue;
      const actuel = calcul.cats.find((x) => x.id === c.id)?.depense || 0;
      quotidienAVenir += Math.max(c.depense - actuel, 0);
    }
    depensesAVenir = fixesAVenir + quotidienAVenir;
  }
  const resultat = revenus + revenusAttendus - depenses - depensesAVenir;
  return { mois: m, revenus, revenusAttendus, exceptionnel, depenses, depensesAVenir, fixesAVenir, quotidienAVenir, resultat, prevu };
}

const moisNom = (m) => nomMois(m).split(' ')[0];
const deMois = (m) => (/^[aeiouyàâéèêîôû]/i.test(moisNom(m)) ? `d’${moisNom(m)}` : `de ${moisNom(m)}`);
function texteAtterrissage(a) {
  return `${a.prevu ? `Atterrissage ${deMois(a.mois)} prévu` : `Clôture ${deMois(a.mois)}`} : ${fmtSigne(a.resultat)}`;
}

let moisAtterrissage = null;
function dessinerDetailAtterrissage(a) {
  const ex = a.exceptionnel ? ` <small>dont ${fmt(a.exceptionnel)} exceptionnels</small>` : '';
  $('atterrissage-detail').innerHTML = `
    <div class="att-titre">${a.prevu ? `${nomMois(a.mois)} · pré-clôture` : `${nomMois(a.mois)} · clôture`}</div>
    <div class="att-ligne"><span>Revenus du mois${ex}${a.revenusAttendus ? `<small>dont ${fmt(a.revenusAttendus)} encore attendus</small>` : ''}</span><b>${fmt(a.revenus + a.revenusAttendus)}</b></div>
    <div class="att-ligne"><span>Dépenses du mois<small>épargne programmée comprise${a.depensesAVenir ? ` · dont ${fmt(a.depensesAVenir)} encore à venir (${[a.fixesAVenir ? `${fmt(a.fixesAVenir)} de prélèvements` : '', a.quotidienAVenir ? `${fmt(a.quotidienAVenir)} de quotidien au rythme habituel` : ''].filter(Boolean).join(', ')})` : ''}</small></span><b>−${fmt(a.depenses + a.depensesAVenir)}</b></div>
    <div class="att-ligne att-total ${a.resultat < 0 ? 'negatif' : 'positif'}"><span>${a.resultat >= 0 ? 'Ce que le mois laisse' : 'Ce que le mois coûte'}</span><b>${fmtSigne(a.resultat)}</b></div>
    ${a.exceptionnel ? `<div class="att-ligne att-hors"><span>Hors revenus exceptionnels</span><b class="${a.resultat - a.exceptionnel < 0 ? 'negatif' : ''}">${fmtSigne(a.resultat - a.exceptionnel)}</b></div>` : ''}`;
}

function dessinerAtterrissages(moisL) {
  const liste = moisL.map(atterrissage).filter((a, i) => i > 0 || a.revenus || a.depenses);   // premier mois souvent incomplet
  if (!moisAtterrissage || !liste.some((a) => a.mois === moisAtterrissage)) moisAtterrissage = liste[liste.length - 1]?.mois;
  const choisi = liste.find((a) => a.mois === moisAtterrissage);
  if (choisi) dessinerDetailAtterrissage(choisi);
  const s1 = couleur('--serie-1'), s2 = couleur('--serie-2'), s3 = couleur('--serie-3');
  $('legende-atterrissage').innerHTML = `<span><i style="background:${s1}"></i>Mois positif</span><span><i style="background:${s2}"></i>Mois négatif</span><span><i style="background:${s3}"></i>Revenus exceptionnels</span><span>* mois en cours, prévu</span>`;
  const base = liste.map((a) => (a.resultat - Math.min(a.exceptionnel, Math.max(a.resultat, 0))) / 100);
  const exc = liste.map((a) => Math.min(a.exceptionnel, Math.max(a.resultat, 0)) / 100);
  graphique('g-atterrissage', {
    type: 'bar',
    data: {
      labels: liste.map((a) => `${moisCourtNom(a.mois)}${a.prevu ? '*' : ''}`),
      datasets: [
        { label: 'Atterrissage', data: base, backgroundColor: liste.map((a, i) => (base[i] < 0 ? s2 : s1) + (a.prevu ? '99' : '')),
          borderRadius: 4, borderSkipped: false, maxBarThickness: 22, stack: 's' },
        { label: 'dont revenus exceptionnels', data: exc, backgroundColor: s3, borderRadius: 4, borderSkipped: 'bottom', maxBarThickness: 22, stack: 's' },
      ],
    },
    options: (() => {
      const o = optionsCommunes();
      o.scales.x.stacked = true; o.scales.y.stacked = true;
      o.scales.y.grid.color = (c) => (c.tick.value === 0 ? couleur('--encre-2') : couleur('--filet'));
      o.plugins.tooltip.callbacks.title = (items) => texteAtterrissage(liste[items[0].dataIndex]);
      o.onClick = (_e, el) => { if (!el.length) return; moisAtterrissage = liste[el[0].index].mois; dessinerDetailAtterrissage(liste[el[0].index]); };
      return o;
    })(),
  });
  tableau('t-atterrissage', ['Mois', 'Revenus', 'dont exceptionnels', 'Dépenses', 'Atterrissage'],
    liste.map((a) => [`${nomMois(a.mois)}${a.prevu ? ' (prévu)' : ''}`, fmt(a.revenus + a.revenusAttendus), fmt(a.exceptionnel), fmt(a.depenses + a.depensesAVenir), fmtSigne(a.resultat)]));
}

// Ligne de conclusion en bas de l'accueil, pour le mois affiché.
async function majLigneAtterrissage() {
  const d = donnees;
  if (!d?.comptes?.length) { $('ligne-atterrissage').hidden = true; return; }
  try { await chargerHistorique(); } catch { return; }
  if (d.mois === moisCourant() && !prevision) return;   // attend la prévision
  const a = atterrissage(d.mois);
  if (!a.revenus && !a.depenses) { $('ligne-atterrissage').hidden = true; return; }
  $('ligne-atterrissage').hidden = false;
  $('ligne-atterrissage').classList.toggle('negatif-bord', a.resultat < 0);
  $('ligne-atterrissage').innerHTML = `<span>${texteAtterrissage(a).replace(/ : .*/, '')}</span>
    <b class="${a.resultat < 0 ? 'negatif' : 'positif'}">${fmtSigne(a.resultat)}</b>
    <small>${a.exceptionnel ? `dont ${fmt(a.exceptionnel)} de revenus exceptionnels · ` : ''}revenus − dépenses du mois, épargne comprise ›</small>`;
}
$('ligne-atterrissage').addEventListener('click', () => {
  moisAtterrissage = donnees.mois;
  if (!moisPeriode().includes(donnees.mois)) { grFin = donnees.mois; ecrire('gr-fin', grFin); }
  afficherPage('graphiques');
});

// Cartes de l'accueil : voir les paiements à débiter.
$('comptes').addEventListener('click', (e) => {
  const li = e.target.closest('[data-carte-ops]');
  if (!li) return;
  afficherPage('operations');
  choisirFiltre(`k:${li.dataset.carteOps}`);
});

// Opérations prévues d'ici la fin du mois pour la catégorie filtrée (mois en cours).
let aVenirAffiches = [];
function aVenirCategorie(d) {
  aVenirAffiches = [];
  if (filtre !== 'categorie' || d.mois !== moisCourant() || !prevision) return '';
  const auj = aujourdhui(), fin = `${d.mois}-${String(joursDansMois(d.mois)).padStart(2, '0')}`;
  aVenirAffiches = prevision.evenements.filter((e) => e.cat === filtreCat && !e.carte && e.date > auj && e.date <= fin);
  if (!aVenirAffiches.length) return '';
  const cat = d.categories.find((c) => c.id === filtreCat);
  const passe = calcul?.cats.find((c) => c.id === filtreCat)?.depense || 0;
  const prevu = passe - aVenirAffiches.reduce((t, e) => t + e.montant, 0);
  const lignes = aVenirAffiches.map((e, i) => `<li><button data-a-venir="${i}">
      <span class="quand">${dateCourteJ(e.date)}</span>
      <span class="quoi">${echapper(e.libelle)}${e.recurrence?.periode ? ` <small>(${nomRythme(e.recurrence.frequence)})</small>` : ''}</span>
      <b class="${e.montant > 0 ? 'positif' : ''}">${fmtSigne(e.montant)}</b></button></li>`).join('');
  const bilan = cat?.budget
    ? `Prévu en fin de mois : <b class="${prevu > cat.budget ? 'negatif' : ''}">${fmt(prevu)}</b> / ${fmt(cat.budget)}${prevu > cat.budget ? ' : budget trop juste' : ''}`
    : `Prévu en fin de mois : <b>${fmt(prevu)}</b>`;
  return `<div class="a-venir-cat"><h3 class="jour">À venir ce mois-ci</h3><ul class="lignes a-venir-liste">${lignes}</ul><p class="a-venir-bilan">${bilan}</p>
    <h3 class="jour">Déjà passé</h3></div>`;
}
$('operations').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a-venir]');
  if (!b) return;
  const ev = aVenirAffiches[b.dataset.aVenir];
  if (ev?.recurrence) ouvrirRecurrence(ev.recurrence);
});

// ---------- niveau de trésorerie ----------
// Compare la prévision du compte joint au coussin de sécurité et au découvert autorisé,
// et dit quoi faire : combien il faudrait, et avant quand.
// decouvert : null tant qu'il n'est pas réglé (on ne sait pas), 0 = aucun découvert autorisé.
const seuils = () => ({ coussin: donnees?.tresorerie?.coussin || 0, decouvert: donnees?.tresorerie?.decouvert ?? null, objectif: donnees?.tresorerie?.objectif ?? null });
function majTresorerie(p) {
  const { coussin, decouvert } = seuils();
  const serie = p.prevu;
  const bas = p.bas.solde;
  const quand = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const sousZero = serie.filter(([, s]) => s < 0).length;
  const nomCoussin = coussin ? `ton coussin de ${fmt(coussin)}` : 'zéro';
  let niveau, texte;
  if (decouvert != null && bas < -decouvert) {
    const j = serie.find(([, s]) => s < -decouvert)[0];
    niveau = 'rouge';
    texte = decouvert
      ? `<b>Au-delà du découvert autorisé</b> à partir du ${quand(j)} (jusqu’à ${fmt(bas)} le ${quand(p.bas.date)}). `
        + `Il faudra <b>${fmt(-decouvert - bas)}</b> sur le compte avant le ${quand(j)} pour rester dans l’autorisation de ${fmt(decouvert)}.`
      : `<b>Sous zéro sans découvert autorisé</b> à partir du ${quand(j)} (jusqu’à ${fmt(bas)}). Il faudra <b>${fmt(-bas)}</b> sur le compte avant le ${quand(j)}.`;
  } else if (bas < coussin) {
    const j = serie.find(([, s]) => s < coussin)[0];
    niveau = bas < 0 ? 'orange' : 'jaune';
    texte = `<b>Sous ${nomCoussin}</b> à partir du ${quand(j)}${decouvert && bas < 0 ? `, dans le découvert autorisé (${fmt(decouvert)})` : ''}`
      + `${sousZero ? ` : ${sousZero} jour${sousZero > 1 ? 's' : ''} sous zéro prévus` : ''}. `
      + `Pour l’éviter : <b>${fmt(coussin - bas)}</b> avant le ${quand(j)}.`;
  } else {
    niveau = 'vert';
    texte = `<b>Trésorerie OK</b> jusqu’au ${quand(p.horizon)} : au plus bas ${fmt(bas - coussin)} au-dessus de ${nomCoussin}.`;
  }
  $('tresorerie').hidden = false;
  $('tresorerie').className = `tresorerie niveau-${niveau}`;
  $('tresorerie').innerHTML = texte;
  majObjectifCreux(p);
  majConseil();
  $('prev-bas').classList.toggle('negatif', bas < coussin);
}

// Creux de chaque mois : solde le plus bas atteint, et jours sous zéro.
function dessinerCreux(moisL) {
  const d = donnees;
  if (!d.comptes?.length) return;
  const { coussin, decouvert } = seuils();
  const jours = soldesPasses(`${moisL[0]}-01`);
  // Seulement à partir du premier mois qui a des opérations (avant, le solde reconstitué n'a pas de sens).
  const premier = historique.operations.reduce((min, o) => (o.date_compta < min ? o.date_compta : min), '9999').slice(0, 7);
  const lignes = moisL.filter((m) => m >= premier).map((m) => {
    const duMois = jours.filter(([j]) => j.startsWith(m));
    if (!duMois.length) return null;
    const min = duMois.reduce((a, b) => (b[1] < a[1] ? b : a));
    return { mois: m, min: min[1], date: min[0], sousZero: duMois.filter(([, s]) => s < 0).length, encours: m === moisCourant() };
  }).filter(Boolean);
  const s1 = couleur('--serie-1'), s2 = couleur('--serie-2'), encre2 = couleur('--encre-2');
  $('legende-creux').innerHTML = `<span><i style="background:${s1}"></i>Au-dessus de ${coussin ? 'ton coussin' : 'zéro'}</span>`
    + `<span><i style="background:${s2}"></i>En dessous</span>${decouvert ? '<span><i class="trait"></i>Découvert autorisé</span>' : ''}`
    + `${seuils().objectif != null ? '<span><i class="trait-objectif"></i>Objectif</span>' : ''}`;
  if (!lignes.length) return;
  graphique('g-creux', {
    type: 'bar',
    data: {
      labels: lignes.map((l) => `${moisCourtNom(l.mois)}${l.encours ? '*' : ''}`),
      datasets: [
        { label: 'Solde le plus bas', data: lignes.map((l) => l.min / 100), backgroundColor: lignes.map((l) => (l.min < coussin ? s2 : s1)),
          borderRadius: 4, borderSkipped: false, maxBarThickness: 22 },
        ...(seuils().objectif != null ? [{ type: 'line', label: 'Objectif de creux', data: lignes.map(() => seuils().objectif / 100), borderColor: couleur('--positif'),
          borderWidth: 2, pointRadius: 0, pointHitRadius: 0 }] : []),
        ...(decouvert ? [{ type: 'line', label: 'Découvert autorisé', data: lignes.map(() => -decouvert / 100), borderColor: encre2, borderWidth: 1.5,
          borderDash: [5, 4], pointRadius: 0, pointHitRadius: 0 }] : []),
      ],
    },
    options: (() => {
      const o = optionsCommunes();
      o.scales.y.grid.color = (c) => (c.tick.value === 0 ? couleur('--encre-2') : couleur('--filet'));
      o.plugins.tooltip.callbacks.afterBody = (items) => {
        const l = lignes[items[0].dataIndex];
        return l ? `le ${dateCourteJ(l.date)} · ${l.sousZero} jour(s) sous zéro` : '';
      };
      return o;
    })(),
  });
  tableau('t-creux', ['Mois', 'Solde le plus bas', 'Le', 'Jours sous zéro'],
    lignes.map((l) => [`${nomMois(l.mois)}${l.encours ? ' (en cours)' : ''}`, fmt(l.min), dateCourteJ(l.date), String(l.sousZero)]));
}

// Réglages : coussin et découvert autorisé
function dessinerReglagesTresorerie() {
  const { coussin, decouvert } = seuils();
  $('treso-coussin').value = Math.round(coussin / 100);
  $('treso-decouvert').value = decouvert == null ? '' : Math.round(decouvert / 100);
  const { objectif } = seuils();
  $('treso-objectif').value = objectif == null ? '' : Math.round(objectif / 100);
}
$('btn-treso').addEventListener('click', async () => {
  try {
    await api('/api/tresorerie', { method: 'PUT', body: JSON.stringify({ coussin: enCentimesSaisis($('treso-coussin').value),
      decouvert: $('treso-decouvert').value === '' ? null : enCentimesSaisis($('treso-decouvert').value),
      objectif: $('treso-objectif').value === '' ? null : enCentimesSaisis($('treso-objectif').value) }) });
    await charger({ garderHistorique: true });
    statut('Trésorerie enregistrée ✓');
  } catch (e) { alert(e.message); }
});

// ---------- objectif de creux ----------
// Le creux du mois précédent (réel) et le prochain creux prévu, face à l'objectif.
let creuxMoisDernier = null;
function majObjectifCreux(p) {
  const { objectif } = seuils();
  $('objectif-creux').hidden = objectif == null;
  if (objectif == null) return;
  const mPrec = decalerMois(moisCourant(), -1);
  const jours = soldesPasses(`${mPrec}-01`).filter(([j]) => j.startsWith(mPrec));
  creuxMoisDernier = jours.length ? jours.reduce((a, b) => (b[1] < a[1] ? b : a))[1] : null;
  const ecart = p.bas.solde - objectif;
  const atteint = ecart >= 0;
  $('objectif-creux').className = `objectif-creux ${atteint ? 'atteint' : ''}`;
  $('objectif-creux').innerHTML = `<b>Objectif de creux : ${fmt(objectif)}</b> · prochain creux prévu ${fmt(p.bas.solde)} le ${dateCourteJ(p.bas.date)} : `
    + (atteint ? `<b class="positif">objectif tenu ✓</b> (${fmt(ecart)} de marge)` : `encore <b>${fmt(-ecart)}</b> à trouver`)
    + (creuxMoisDernier != null ? `<br><small>Creux ${deMois(mPrec)} : ${fmt(creuxMoisDernier)}${p.bas.solde > creuxMoisDernier ? ` · le prochain sera ${fmt(p.bas.solde - creuxMoisDernier)} plus haut 👍` : ''}</small>` : '');
}

// ---------- conseil du jour ----------
// Un message court tiré des chiffres : encouragement quand ça va, conseil concret quand ça dérape.
// Un message différent chaque jour ; masquable pour la journée.
function conseilsPossibles() {
  const d = donnees, k = calcul;
  if (!d || !k || d.mois !== moisCourant()) return [];
  const bravo = [], conseils = [];
  const jourSemaine = new Date().getDay();
  for (const c of k.cats.filter((x) => x.type === 'enveloppe' && x.budget)) {
    const attendu = Math.round(c.budget * k.fraction);
    const ecart = attendu - c.depense;
    if (c.depense > c.budget) conseils.push(`${c.nom} a dépassé son budget de ${fmt(c.depense - c.budget)}. D’ici la fin du mois, chaque achat évité dans ${c.nom.toLowerCase()} réduit directement le dépassement.`);
    else if (ecart > c.budget * 0.08) bravo.push(`${c.nom} : ${fmt(ecart)} de marge sur le rythme du mois. Bien joué, continue comme ça !`);
    else if (ecart < -c.budget * 0.08) conseils.push(`${c.nom} va plus vite que prévu (${fmt(-ecart)} d’avance sur le rythme). Cette semaine, la règle des 48 h avant tout achat plaisir peut aider.`);
  }
  if (prevision && creuxMoisDernier != null && prevision.bas.solde > creuxMoisDernier + 10000) {
    bravo.push(`Le prochain creux prévu est ${fmt(prevision.bas.solde - creuxMoisDernier)} plus haut que celui du mois dernier. C’est exactement comme ça que le découvert se résorbe. Bravo !`);
  }
  const { objectif } = seuils();
  if (prevision && objectif != null && prevision.bas.solde >= objectif) bravo.push(`Objectif de creux tenu ce mois-ci 🎉 Quand ce sera confirmé, tu pourras viser 500 € plus haut.`);
  if ((d.livret || d.projets.some((p) => !p.archive)) && (ageLivret() == null || ageLivret() > 7)) {
    conseils.unshift(ageLivret() == null
      ? 'Le solde du livret projets n’a jamais été saisi : fais-le depuis la page Comptes, ça prend 10 secondes.'
      : `Le solde du livret projets date de ${ageLivret()} jours : pense à le mettre à jour (page Comptes), ça prend 10 secondes.`);
  }
  if (k.aClasser >= 5) conseils.push(`${k.aClasser} opérations attendent d’être classées. Deux minutes ce soir, et les chiffres seront justes.`);
  if (jourSemaine === 0) conseils.push('C’est dimanche : 10 minutes pour classer, regarder les anneaux et le message de trésorerie. Le rituel compte plus que la volonté.');
  if (k.jour <= 3) conseils.push(`Nouveau mois : prenez 20 minutes à deux pour lire la clôture ${deMois(decalerMois(d.mois, -1))} (en bas de l’écran) et décider de ce qui part au livret.`);
  const shopping = k.cats.find((c) => c.id === 'shopping');
  if (shopping && shopping.budget && shopping.depense > shopping.budget * k.fraction && k.jour >= 10) conseils.push('Les restos du midi pèsent souvent lourd dans Shopping. Une soirée de batch cooking par semaine, et c’est autant de gagné.');
  if (!bravo.length && !conseils.length) bravo.push('Tout est dans les clous aujourd’hui. Un coup d’œil par jour suffit, profite de ta journée !');
  return [...bravo, ...conseils];
}
function majConseil() {
  const liste = conseilsPossibles();
  const aujourd = aujourdhui();
  if (!liste.length || lire('conseil-masque') === aujourd) { $('conseil').hidden = true; return; }
  // Un message par jour : on tourne dans la liste, en commençant par les encouragements.
  const n = Math.floor(Date.parse(aujourd) / 86400000);
  $('conseil-texte').textContent = liste[n % liste.length];
  $('conseil').hidden = false;
}
$('conseil-fermer').addEventListener('click', () => { ecrire('conseil-masque', aujourdhui()); $('conseil').hidden = true; });
