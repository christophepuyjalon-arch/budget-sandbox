// Budget — onglet Pilotage : prévision, trésorerie, atterrissage
'use strict';

function barre(nom, depense, budget, detail, cat) {
  const part = budget ? Math.min(Math.max(depense / budget, 0), 1) : 0;
  const etat = depense > budget ? 'depasse' : '';
  const attr = cat ? ` data-cat="${echapper(cat)}"` : '';
  return `<li><button${attr} class="${etat}"><span class="barre-haut"><span>${echapper(nom)}</span><b>${fmt(depense)} <small>/ ${fmt(budget)}</small></b></span>
    <span class="jauge"><i style="width:${(part * 100).toFixed(1)}%"></i></span><small>${echapper(detail)}</small></button></li>`;
}

const moisCourt = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
const periode = (p) => (p.debut === p.fin ? moisCourt(p.debut) : `${moisCourt(p.debut)} → ${moisCourt(p.fin)}`);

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
  // Jusqu'au repère (le 10 qui vient), et au moins 6 semaines.
  const cible = dateCible();
  const dans6 = plusJours(auj, 42);
  const horizon = [dans6, `${m1}-10`, cible].sort().pop();
  const nb = joursDansMois(m0);
  const evenements = [];
  const dejaRecues = [];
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
    const habitude = habitudeDuJour(p.jour);
    const pareilles = ops.filter((o) => courantsIds.has(o.compte) && !o.carte && cleRecurrence(o) === p.base && Math.abs(o.montant - p.montant) <= tolerance);
    const ceMois = pareilles.filter((o) => moisNominal(o.date_compta || o.date, habitude) === m0).reduce((t, o) => t + o.montant, 0);
    const enAvance = pareilles.filter((o) => moisNominal(o.date_compta || o.date, habitude) === m1);
    const avance = enAvance.reduce((t, o) => t + o.montant, 0);
    const avanceDate = enAvance.length ? enAvance[enAvance.length - 1].date_compta || enAvance[enAvance.length - 1].date : null;
    const frequence = p.frequence || 'mensuel';
    // Pour un rythme régulier : la dernière opération correspondante donne le point de départ.
    const derniere = ops.filter((o) => courantsIds.has(o.compte) && !o.carte && cleRecurrence(o) === p.base && Math.abs(o.montant - p.montant) <= tolerance)
      .map((o) => o.date_compta || o.date).sort().pop() || p.depuis || auj;
    recurrences.push({ cle: `p:${p.id}`, libelle: p.libelle, montant: p.montant, jour: p.jour, ceMois, avance, avanceDate, perso: p,
      frequence, periode: RYTHMES[frequence][0], derniere,
      cat: categorieDe({ libelle: p.libelle, contrepartie: null, montant: p.montant, categorie: null }, d) });
  }
  // Exceptions d'une seule échéance (clé : récurrence + date prévue) : sautée, autre montant, autre date.
  const exceptions = d.prevision?.exceptions || {};
  const exceptionsPrises = new Set();
  const pousser = (r, nominale, date = nominale, retard = false) => {
    const fenetre = Math.min(10, FENETRE_POINTAGE[r.frequence || 'mensuel'] || 10);
    const trouvee = trouverException(exceptions, [r.cle, r.echeance?.base, r.perso && `p:${r.perso.id}`].filter(Boolean), nominale, fenetre, exceptionsPrises);
    const x = trouvee?.x;
    const dt = x?.date ? (x.date > auj ? x.date : lendemain(auj)) : date;
    if (dt > horizon && !x?.saute) return;
    evenements.push({ date: x?.saute ? date : dt, nominale, libelle: r.libelle, montant: x?.saute ? 0 : x?.montant ?? r.montant,
      cle: r.cle, retard: retard && !x?.date, recurrence: r, cat: r.cat, exception: x || null, exceptionCle: trouvee?.cle || null, saute: !!x?.saute });
  };
  // Échéancier figé : seules les échéances choisies comptent ; celles déjà passées en banque
  // (à quelques jours près, en avance ou en retard) ne sont plus prévues.
  const echeancier = d.prevision?.echeancier || null;
  const effectives = [];
  let suggestions = [];
  if (echeancier) {
    const reelles = ops.filter((o) => courantsIds.has(o.compte) && !o.carte && o.statut === 'BOOK' && (o.date_compta || o.date) <= auj);
    for (const x of pointerEcheances(echeancier, reelles, auj, horizon)) {
      const e = x.e;
      const r = { cle: `e:${e.id}`, libelle: e.libelle, montant: e.montant, jour: e.jour, frequence: e.frequence || 'mensuel', echeance: e,
        detecte: { montant: e.montant, jour: e.jour }, cat: categorieDe({ libelle: e.libelle, contrepartie: null, montant: e.montant, categorie: null }, d) };
      if (x.op) {
        if (x.nominale > auj) dejaRecues.push({ libelle: e.libelle, montant: x.op.montant, date: x.op.date_compta || x.op.date, prevue: x.nominale });
        continue;
      }
      pousser(r, x.nominale, x.nominale <= auj ? lendemain(auj) : x.nominale, x.nominale <= auj);
    }
    // Ce que la détection voit revenir et qui n'est pas dans l'échéancier : des suggestions, sans effet sur la prévision.
    const bases = new Set(echeancier.map((e) => e.base));
    const refuses = new Set(d.prevision?.refuses || []);
    suggestions = recurrences.filter((r) => !bases.has(r.cle) && !refuses.has(r.cle));
  }
  for (const detecte of (echeancier ? [] : recurrences)) {
    if (ignores.has(detecte.cle)) continue;
    const m = modifs[detecte.cle];
    const r = { ...detecte, ...(m || {}), detecte, modifie: !!m };
    effectives.push(r);
    if (r.periode) {
      // Rythme régulier : de période en période depuis la dernière opération.
      // Une échéance déjà dépassée (pas encore passée en banque) est prévue pour demain.
      for (let k = 1; k < 60; k++) {
        const date = plusJours(r.derniere, r.periode * k);
        if (date > horizon) break;
        if (date <= auj) {
          if (plusJours(date, r.periode) > auj) pousser(r, date, lendemain(auj), true);
          continue;
        }
        pousser(r, date);
      }
      continue;
    }
    if (!r.ceMois) {
      const nominale = dateDuMois(m0, r.jour);
      pousser(r, nominale, nominale <= auj ? lendemain(auj) : nominale, nominale <= auj);
    }
    // Déjà versée en avance (salaire de fin de mois arrivé avant) : pas recomptée le mois prochain.
    if (r.avance) dejaRecues.push({ libelle: r.libelle, montant: r.avance, date: r.avanceDate, prevue: dateDuMois(m1, r.jour) });
    for (const m of [m1, decalerMois(m0, 2)]) {
      if (m === m1 && r.avance) continue;
      const date = dateDuMois(m, r.jour);
      if (date <= horizon) pousser(r, date);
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
  const parJourEstime = achats90.reduce((t, o) => t + o.montant, 0) / joursObserves;
  // Montant mensuel des cartes validé à la main : il remplace le rythme observé.
  const parJour = d.prevision?.carte ? -d.prevision.carte / 30.44 : parJourEstime;
  const aDebiter = ops.filter((o) => o.statut === 'AVNR' && !o.epargne);
  const nbJoursEntre = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
  let datePrel = dateDuMois(m0, jourCarte) > auj ? dateDuMois(m0, jourCarte) : dateDuMois(m1, jourCarte);
  let arretePrecedent = null;
  const cartes = [];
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
    cartes.push({ datePrel, arrete, deja, estime });
    arretePrecedent = arrete;
    const suivant = decalerMois(datePrel.slice(0, 7), 1);
    datePrel = dateDuMois(suivant, jourCarte);
  }

  // 3. Opérations prévues à la main
  for (const a of d.prevision?.ajouts || []) if (a.date > auj && a.date <= horizon) evenements.push({ ...a, ajout: true });

  evenements.sort((a, b) => a.date.localeCompare(b.date));
  // Courbe : réel du 1er à aujourd'hui, puis prévu jusqu'à l'horizon.
  const debutCourbe = [`${m0}-01`, plusJours(auj, -21)].sort()[0];
  const reel = soldesPasses(debutCourbe);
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
  return { reel, prevu, evenements, bas, fin, horizon, cible, cartes, parJour, parJourEstime, dejaRecues, echeancier, effectives, suggestions };
}

// Le repère : le jour du mois à regarder (le 10 par défaut, réglable sur chaque téléphone).
// C'est le prochain : le 20 décembre, on regarde le 10 janvier.
const jourCible = () => Math.min(28, Math.max(1, Math.round(Number(lire('jour-cible')) || 10)));
function dateCible() {
  const auj = aujourdhui();
  const c = dateDuMois(moisCourant(), jourCible());
  return c > auj ? c : dateDuMois(decalerMois(moisCourant(), 1), jourCible());
}

// La photo : solde au repère, creux d'ici là, marge face à l'objectif (et au découvert).
function capPilotage(p) {
  const auj = aujourdhui();
  const fenetre = p.prevu.filter(([j]) => j <= p.cible);
  const soldeCible = fenetre[fenetre.length - 1][1];
  const [dateBas, bas] = fenetre.reduce((a, b) => (b[1] < a[1] ? b : a));
  const { decouvert, objectif } = seuils();
  const plancher = decouvert != null ? -decouvert : null;
  const reference = objectif ?? plancher ?? 0;
  const nomReference = objectif != null ? 'ton objectif' : plancher != null ? 'le découvert autorisé' : 'zéro';
  const marge = bas - reference;
  const niveau = plancher != null && bas < plancher ? 'rouge' : marge < 0 ? 'orange' : 'vert';
  const passage = marge < 0 ? fenetre.find(([, v]) => v < reference)[0] : null;
  // Cartes : un achat avant l'arrêté tombe au prochain prélèvement ; après, au suivant.
  const prochaine = p.cartes.find((c) => c.datePrel > auj);
  const suivante = prochaine && p.cartes[p.cartes.indexOf(prochaine) + 1];
  let cartes = null, cartesComptent = true;
  if (prochaine && prochaine.datePrel <= p.cible) {
    if (prochaine.arrete >= auj) {
      cartes = `Les achats carte jusqu’au ${dateJourMois(prochaine.arrete)} seront prélevés le ${dateJourMois(prochaine.datePrel)} : ils pèsent sur ce creux.`
        + (suivante ? ` Ensuite, ils tomberont le ${dateJourMois(suivante.datePrel)}.` : '');
    } else {
      cartesComptent = false;
      cartes = `L’arrêté des cartes est passé : les achats carte faits maintenant seront prélevés `
        + `${suivante ? `le ${dateJourMois(suivante.datePrel)}` : 'plus tard'}, après le ${dateJourMois(p.cible)}.`;
    }
  } else if (prochaine) {
    cartesComptent = false;
    cartes = `Les achats carte faits maintenant seront prélevés le ${dateJourMois(prochaine.datePrel)}, après le ${dateJourMois(p.cible)}.`;
  }
  return { auj, soldeCible, bas, dateBas, decouvert, objectif, plancher, reference, nomReference, marge, niveau, passage, cartes, cartesComptent };
}

async function dessinerPrevision() {
  if (!donnees?.comptes?.length) return;
  try { await chargerHistorique(); } catch { return; }
  if (typeof Chart === 'undefined') { setTimeout(dessinerPrevision, 200); return; }
  prevision = calculerPrevision();
  const p = prevision;
  const c = capPilotage(p);
  $('cap').className = `cap niveau-${c.niveau}`;
  $('cap-titre').textContent = `Le ${dateLongue(p.cible)}, tu seras à`;
  $('cap-solde').textContent = fmt(c.soldeCible);
  $('cap-solde').classList.toggle('negatif', c.soldeCible < 0);
  const reperes = [c.objectif != null ? `objectif ${fmt(c.objectif)}` : '', c.plancher != null ? `découvert ${fmt(c.plancher)}` : ''].filter(Boolean);
  const distance = c.plancher == null ? ''
    : c.bas < c.plancher ? ` · <b class="negatif">${fmt(c.plancher - c.bas)} au-delà du découvert autorisé</b>`
    : ` · à ${fmt(c.bas - c.plancher)} du découvert`;
  $('cap-creux').innerHTML = `Creux : <b class="${c.bas < 0 ? 'negatif' : ''}">${fmt(c.bas)}</b> ${c.dateBas === c.auj ? 'aujourd’hui' : `le ${dateJourMois(c.dateBas)}`}`
    + `${distance}${reperes.length ? `<br><small>${reperes.join(' · ')}</small>` : ''}`;
  const jusque = `d’ici le ${dateJourMois(p.cible)}`;
  $('cap-marge').innerHTML = c.marge >= 0
    ? (c.cartesComptent
      ? `Tu peux encore dépenser <b>${fmt(c.marge)}</b> ${jusque}, en plus du rythme habituel, sans passer sous ${c.nomReference}.`
      : `Marge : <b>${fmt(c.marge)}</b> au-dessus de ${c.nomReference} ${jusque}.`)
    : `Il manque <b>${fmt(-c.marge)}</b> pour rester au-dessus de ${c.nomReference} : à trouver avant le ${dateJourMois(c.passage)} `
      + `(virement du livret, ou dépenses reportées).`;
  $('cap-cartes').hidden = !c.cartes;
  $('cap-cartes').textContent = c.cartes || '';
  $('btn-jour-cible').textContent = `Repère : le ${jourCible()} du mois · changer`;

  // Courbe : réel des 3 dernières semaines, puis prévu jusqu'à une semaine après le repère.
  const finCourbe = [plusJours(p.cible, 7), p.horizon].sort()[0];
  const prevu = p.prevu.filter(([j]) => j <= finCourbe);
  const labels = [...p.reel.map(([j]) => j), ...prevu.slice(1).map(([j]) => j)];
  const nReel = p.reel.length;
  const s1 = couleur('--serie-1');
  const o = optionsCommunes();
  o.scales.x.ticks.callback = function (v) { const j = this.getLabelForValue(v); return j.endsWith('-01') || j.endsWith('-10') || j.endsWith('-20') ? `${Number(j.slice(8))} ${moisCourtNom(j.slice(0, 7))}` : null; };
  o.scales.x.ticks.autoSkip = false;
  o.scales.y.grid.color = (g) => (g.tick.value === 0 ? couleur('--encre-2') : couleur('--filet'));
  o.plugins.tooltip.callbacks.title = (items) => new Date(`${items[0].label}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
  o.plugins.tooltip.filter = (item) => item.raw !== null && item.datasetIndex < 2 && !(item.datasetIndex === 1 && item.dataIndex === nReel - 1);
  const plat = (v) => labels.map(() => v / 100);
  graphique('g-prevision', {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Solde réel', data: labels.map((_, i) => (i < nReel ? p.reel[i][1] / 100 : null)), borderColor: s1, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0 },
        { label: 'Prévu', data: labels.map((_, i) => (i >= nReel - 1 ? prevu[i - nReel + 1][1] / 100 : null)), borderColor: s1, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0 },
        ...(c.objectif != null ? [{ label: 'Objectif', data: plat(c.objectif), borderColor: couleur('--positif'), borderWidth: 1.5, pointRadius: 0, pointHitRadius: 0 }] : []),
        ...(c.plancher != null ? [{ label: 'Découvert', data: plat(c.plancher), borderColor: couleur('--alerte'), borderWidth: 1.5, borderDash: [2, 3], pointRadius: 0, pointHitRadius: 0 }] : []),
      ],
    },
    options: o,
  });
  marquerDate(p.cible);
  $('legende-prevision').innerHTML = '<span><i class="ligne-pleine"></i>Solde réel</span><span><i class="ligne-tirets"></i>Prévu</span>'
    + `${c.objectif != null ? '<span><i class="trait-objectif"></i>Objectif</span>' : ''}${c.plancher != null ? '<span><i class="trait-decouvert"></i>Découvert</span>' : ''}`
    + `<span><i class="trait-repere"></i>Le ${jourCible()}</span>`;

  dessinerCalendrier(p, c);
  dessinerChrono(p);
  majBoutonEcheancier(p);
  if ($('dlg-echeancier').open) dessinerEcheancier();
  majCreuxMoisDernier();
  majConseil();
  majLigneAtterrissage();
}

// D'ici le repère, en paquets : avant le salaire, le salaire, la vague qui suit.
function ligneEvenement(e) {
  const i = prevision.evenements.indexOf(e);
  const note = e.saute ? 'pas cette fois' : e.exception ? 'modifiée cette fois' : e.recurrence?.modifie ? 'modifiée' : e.retard ? 'habituellement plus tôt' : '';
  return `<li class="${e.saute ? 'saute' : ''}"><button data-prevu="${i}">
      <span class="quand">${dateCourteJ(e.date)}</span>
      <span class="quoi">${echapper(e.libelle)}${e.recurrence?.periode ? ` <small>(${nomRythme(e.recurrence.frequence)})</small>` : ''}${note ? ` <small>(${note})</small>` : ''}</span>
      <b class="${e.montant > 0 ? 'positif' : ''}">${e.saute ? fmtSigne(e.recurrence.montant) : fmtSigne(e.montant)}</b></button></li>`;
}
function dessinerChrono(p) {
  const auj = aujourdhui();
  const ev = p.evenements.filter((e) => e.date > auj && e.date <= p.cible);
  const salaires = ev.filter((e) => e.montant >= 50000 && !e.saute);
  const paquets = [];
  if (salaires.length) {
    const premier = salaires[0].date, dernier = salaires[salaires.length - 1].date;
    const pluriel = salaires.length > 1;
    paquets.push([`D’ici ${pluriel ? 'les salaires' : 'le salaire'}`, ev.filter((e) => e.date < premier)]);
    paquets.push([pluriel ? 'Les salaires' : 'Le salaire', ev.filter((e) => e.date >= premier && e.date <= dernier)]);
    paquets.push([`Après ${pluriel ? 'les salaires' : 'le salaire'} : la vague`, ev.filter((e) => e.date > dernier)]);
  } else {
    paquets.push([`D’ici le ${dateJourMois(p.cible)}`, ev]);
  }
  const depart = p.prevu[0][1];
  const arrivee = p.prevu.find(([j]) => j === p.cible)?.[1] ?? depart;
  $('chrono-titre').textContent = `D’ici le ${dateJourMois(p.cible)}`;
  $('chrono').innerHTML = `<div class="chrono-borne"><span>Aujourd’hui</span><b class="${depart < 0 ? 'negatif' : ''}">${fmt(depart)}</b></div>`
    + paquets.filter(([, l]) => l.length).map(([titre, l]) => {
      const total = l.reduce((t, e) => t + e.montant, 0);
      return `<section class="chrono-paquet"><h4><span>${titre}</span><b class="${total > 0 ? 'positif' : ''}">${fmtSigne(total)}</b></h4>
        <ul class="lignes a-venir-liste">${l.map(ligneEvenement).join('')}</ul></section>`;
    }).join('')
    + (ev.length ? '' : '<p class="vide">Rien de prévu d’ici là.</p>')
    + p.dejaRecues.filter((x) => x.prevue <= p.cible).map((x) => `<p class="deja-recue">${`✓ ${echapper(x.libelle)} : ${fmtSigne(x.montant)} déjà ${x.montant > 0 ? 'reçus' : 'passés'} le ${dateCourteJ(x.date)}, pas recomptés le ${dateCourteJ(x.prevue)}`.replace(/\.$/, '')}.</p>`).join('')
    + `<div class="chrono-borne"><span>Le ${dateJourMois(p.cible)}</span><b class="${arrivee < 0 ? 'negatif' : ''}">${fmt(arrivee)}</b></div>`;
  const plusLoin = p.evenements.filter((e) => e.date > p.cible);
  $('a-venir-bloc').hidden = !plusLoin.length;
  $('a-venir-titre').textContent = `Plus loin, jusqu’au ${dateJourMois(p.horizon)} (${plusLoin.length})`;
  $('a-venir').innerHTML = plusLoin.map(ligneEvenement).join('');
}

// ---------- calendrier du solde ----------
// Chaque case : le solde du soir (réel pour les jours passés, prévu ensuite), en couleur selon l'objectif.
// Toucher un jour affiche ses opérations ; celles à venir se corrigent comme dans la liste.
let jourChoisi = null;
let joursCalendrier = [];
function niveauSolde(s, c) {
  const reference = c.objectif ?? c.plancher ?? 0;
  if (c.plancher != null && s < c.plancher) return 'rouge';
  if (s < reference) return 'orange';
  if (s < Math.max(reference + 50000, 0)) return 'jaune';   // vert : positif et nettement au-dessus de la référence
  return 'vert';
}
function montantCourt(c) {
  const e = c / 100;
  return Math.abs(e) >= 1000 ? `${(e / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k` : Math.round(e).toLocaleString('fr-FR');
}
function dessinerCalendrier(p, c) {
  const auj = aujourdhui();
  const soldes = Object.fromEntries([...p.reel, ...p.prevu]);
  const dernier = p.prevu[p.prevu.length - 1][0];
  const fin = [[p.cible, plusJours(auj, 27)].sort().pop(), dernier].sort()[0];
  const courants = new Set(donnees.comptes.filter((x) => !x.masque && x.type !== 'epargne').map((x) => x.id));
  const mouvementsPasses = {};
  for (const o of historique.operations) {
    if (courants.has(o.compte) && o.statut === 'BOOK' && o.date_compta >= plusJours(auj, -14) && o.date_compta <= auj) (mouvementsPasses[o.date_compta] ??= []).push(o);
  }
  // Du lundi de la semaine dernière au dimanche qui suit la fin.
  const lundi = (iso) => { const x = new Date(`${iso}T12:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return isoLocal(x); };
  const debut = lundi(plusJours(auj, -6));
  const dimanche = plusJours(lundi(fin), 6);
  joursCalendrier = [];
  let bas = null;
  for (let j = debut; j <= dimanche; j = lendemain(j)) {
    const solde = soldes[j];
    const ops = j <= auj ? (mouvementsPasses[j] || []) : p.evenements.filter((e) => e.date === j);
    const d = { j, solde, ops, dedans: solde != null && j <= fin };
    joursCalendrier.push(d);
    if (d.dedans && j >= auj && (!bas || solde < bas.solde)) bas = d;
  }
  if (!joursCalendrier.some((d) => d.j === jourChoisi && d.dedans)) jourChoisi = bas?.j || auj;
  const nomsMois = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
  const jourLong = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('calendrier').innerHTML = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<span class="cal-tete" aria-hidden="true">${x}</span>`).join('')
    + joursCalendrier.map((d) => {
      if (!d.dedans) return '<span class="cal-vide"></span>';
      const n = Number(d.j.slice(8));
      const classes = [`n-${niveauSolde(d.solde, c)}`, d.j < auj ? 'passe' : '', d.j === auj ? 'auj' : '', d === bas ? 'bas' : '', d.j === p.cible ? 'repere' : '', d.j === jourChoisi ? 'choisi' : ''].filter(Boolean).join(' ');
      const nb = d.ops.filter((e) => !e.saute).length;
      const label = `${jourLong(d.j)}, solde ${d.j <= auj ? '' : 'prévu '}${fmt(d.solde)}${nb ? `, ${nb} mouvement${nb > 1 ? 's' : ''}` : ''}${d === bas ? ', point bas' : ''}${d.j === p.cible ? ', repère' : ''}`;
      return `<button class="cal-case ${classes}" data-jour="${d.j}" aria-label="${echapper(label)}" aria-pressed="${d.j === jourChoisi}">
        <small>${n === 1 || d.j === debut ? `${n} ${nomsMois(d.j)}` : n}</small><b>${montantCourt(d.solde)}</b><i aria-hidden="true">${'•'.repeat(Math.min(nb, 3))}</i></button>`;
    }).join('');
  $('legende-cal').innerHTML = `<span class="n-vert">confortable</span><span class="n-jaune">${c.objectif != null || c.plancher != null ? `au-dessus ${c.objectif != null ? 'de l’objectif' : 'du découvert'}` : 'proche de zéro'}</span>`
    + `${c.objectif != null ? '<span class="n-orange">sous l’objectif</span>' : ''}${c.plancher != null ? '<span class="n-rouge">au-delà du découvert</span>' : ''}`
    + `<span class="cle-bas">point bas</span><span class="cle-repere">le ${jourCible()}</span>`;
  dessinerJourChoisi(p, c, bas);
}
function dessinerJourChoisi(p, c, bas) {
  const auj = aujourdhui();
  const d = joursCalendrier.find((x) => x.j === jourChoisi);
  if (!d) { $('jour-detail').innerHTML = ''; return; }
  const titre = new Date(`${d.j}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const marques = [d.j === auj ? 'aujourd’hui' : '', d === bas ? 'point bas' : '', d.j === p.cible ? 'repère' : ''].filter(Boolean);
  const lignes = d.j <= auj
    ? d.ops.map((o) => `<li><div class="ligne-passee"><span class="quoi">${echapper(o.libelle)}</span><b class="${o.montant > 0 ? 'positif' : ''}">${fmtSigne(o.montant)}</b></div></li>`).join('')
    : d.ops.map(ligneEvenement).join('');
  $('jour-detail').innerHTML = `<h4><span>${titre}${marques.length ? ` <small>· ${marques.join(' · ')}</small>` : ''}</span>`
    + `<b class="${d.solde < 0 ? 'negatif' : ''}">${fmt(d.solde)}</b></h4>`
    + `<p class="discret-texte">${d.j < auj ? 'Solde réel du soir.' : d.j === auj ? 'Solde actuel.' : 'Solde prévu le soir.'}</p>`
    + (lignes ? `<ul class="lignes a-venir-liste">${lignes}</ul>` : '<p class="vide">Aucun mouvement ce jour-là.</p>');
}
$('calendrier').addEventListener('click', (e) => {
  const b = e.target.closest('[data-jour]');
  if (!b || !prevision) return;
  jourChoisi = b.dataset.jour;
  document.querySelectorAll('#calendrier .cal-case').forEach((x) => { const oui = x.dataset.jour === jourChoisi; x.classList.toggle('choisi', oui); x.setAttribute('aria-pressed', oui); });
  const c = capPilotage(prevision);
  const bas = joursCalendrier.find((x) => x.j === document.querySelector('#calendrier .cal-case.bas')?.dataset.jour);
  dessinerJourChoisi(prevision, c, bas);
});

$('btn-jour-cible').addEventListener('click', () => {
  const r = prompt('Quel jour du mois regarder ? (1 à 28)\nEn général, le lendemain du prélèvement des cartes.', String(jourCible()));
  if (r == null) return;
  const n = Math.round(Number(r));
  if (!(n >= 1 && n <= 28)) { alert('Choisis un jour entre 1 et 28.'); return; }
  ecrire('jour-cible', n);
  dessinerPrevision();
});

async function enregistrerPrevision(modif) {
  const pr = { ignores: [...(donnees.prevision?.ignores || [])], ajouts: [...(donnees.prevision?.ajouts || [])], modifs: { ...(donnees.prevision?.modifs || {}) },
    recurrentes: [...(donnees.prevision?.recurrentes || [])], exceptions: { ...(donnees.prevision?.exceptions || {}) },
    echeancier: donnees.prevision?.echeancier ? donnees.prevision.echeancier.map((e) => ({ ...e })) : null,
    refuses: [...(donnees.prevision?.refuses || [])], carte: donnees.prevision?.carte ?? null };
  modif(pr);
  try { await api('/api/prevision', { method: 'PUT', body: JSON.stringify(pr) }); await charger({ garderHistorique: true }); } catch (e) { alert(e.message); }
}
$('section-prevision').addEventListener('click', (e) => {
  const b = e.target.closest('[data-prevu]');
  if (!b || !prevision) return;
  const ev = prevision.evenements[b.dataset.prevu];
  if (ev.carte) { alert('Le prélèvement des cartes est calculé à partir des paiements à débiter : il ne peut pas être ignoré.'); return; }
  if (ev.ajout) {
    if (confirm(`Supprimer « ${ev.libelle} » des opérations prévues ?`)) enregistrerPrevision((pr) => { pr.ajouts = pr.ajouts.filter((a) => a.id !== ev.id); });
  } else if (ev.recurrence) {
    ouvrirRecurrence(ev.recurrence, ev);
  }
});

let recurrenceOuverte = null, echeanceOuverte = null;
function choisirPortee(portee) {
  document.querySelectorAll('[data-portee]').forEach((x) => { x.classList.toggle('actif', x.dataset.portee === portee); x.setAttribute('aria-checked', String(x.dataset.portee === portee)); });
  $('rec-fois').hidden = portee !== 'fois';
  $('rec-toutes').hidden = portee !== 'toutes';
}
document.querySelectorAll('[data-portee]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.portee === 'toutes' && recurrenceOuverte?.echeance) {
    $('dlg-recurrente').close('annuler');
    ouvrirEcheance(recurrenceOuverte.echeance);
    return;
  }
  choisirPortee(b.dataset.portee);
}));
function ouvrirRecurrence(r, ev = null) {
  recurrenceOuverte = r;
  echeanceOuverte = ev?.nominale ? ev : null;
  $('rec-libelle').textContent = r.libelle;
  $('rec-habitude').textContent = r.periode
    ? `${r.perso ? 'Déclarée' : 'Détectée'} : ${fmtSigne(r.detecte.montant)} ${nomRythme(r.frequence)} (dernière le ${dateCourteJ(r.derniere)}).`
    : `${r.perso ? 'Déclarée' : 'Détectée'} : ${fmtSigne(r.detecte.montant)} vers le ${r.detecte.jour} du mois${r.detecte.montant > 0 ? ' (rentrée d’argent)' : ''}.`;
  $('rec-jour').closest('div').hidden = !!r.periode;
  $('rec-montant').value = (Math.abs(r.montant) / 100).toFixed(2);
  $('rec-jour').value = r.jour;
  $('rec-retablir').hidden = !r.modifie;
  const e = echeanceOuverte;
  $('rec-portee').hidden = !e;
  if (e) {
    $('rec-type').textContent = `Échéance du ${dateLongue(e.nominale)}`;
    $('rec-portee-fois').textContent = `Le ${dateCourteJ(e.nominale)} seulement`;
    $('rec-f-montant').value = (Math.abs(e.saute ? r.montant : e.montant) / 100).toFixed(2);
    $('rec-f-date').value = e.date;
    $('rec-f-date').min = lendemain(aujourdhui());
    $('rec-f-saute').hidden = e.saute;
    $('rec-f-retablir').hidden = !e.exception;
  } else {
    $('rec-type').textContent = 'Opération qui revient';
  }
  choisirPortee(e ? 'fois' : 'toutes');
  $('dlg-recurrente').showModal();
}
$('dlg-recurrente').addEventListener('close', () => {
  const r = recurrenceOuverte, e = echeanceOuverte;
  const choix = $('dlg-recurrente').returnValue;
  if (!r || choix === 'annuler' || !choix) return;
  const signe = r.detecte.montant > 0 ? 1 : -1;
  if (choix.startsWith('fois-') && e) {
    const cle = `${r.cle}|${e.nominale}`;
    // L'exception trouvée peut porter un ancien nom ou une date voisine : on la remplace par la clé exacte.
    const oublierAncienne = (pr) => { if (e.exceptionCle) delete pr.exceptions[e.exceptionCle]; };
    if (choix === 'fois-saute') return enregistrerPrevision((pr) => { oublierAncienne(pr); pr.exceptions[cle] = { saute: true }; });
    if (choix === 'fois-retablir') return enregistrerPrevision((pr) => { oublierAncienne(pr); delete pr.exceptions[cle]; });
    const montant = signe * Math.abs(enCentimesSaisis($('rec-f-montant').value));
    const date = $('rec-f-date').value;
    const x = {};
    if (montant && montant !== r.montant) x.montant = montant;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date !== e.nominale) x.date = date;
    return enregistrerPrevision((pr) => { oublierAncienne(pr); if (Object.keys(x).length) pr.exceptions[cle] = x; else delete pr.exceptions[cle]; });
  }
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
    const montant = signe * Math.abs(enCentimesSaisis($('rec-montant').value));
    if (!montant) { alert('Indique un montant.'); return; }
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
  const ech = donnees.prevision?.echeancier;
  if (ech) return ech.find((e) => e.base === base && Math.abs(e.montant - o.montant) <= Math.abs(e.montant) * 0.5) || null;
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
  if (donnees.prevision?.echeancier) {
    $('fiche-recurrente-etat').textContent = r ? `Dans l’échéancier : ${quandEcheance(r)} (${fmtSigne(r.montant)}).` : '';
    return;
  }
  $('fiche-recurrente-etat').textContent = !r ? ''
    : (r.frequence || 'mensuel') === 'mensuel' ? `Prévue le ${r.jour} de chaque mois (${fmtSigne(r.montant)}). Modifiable depuis la prévision.`
    : `Prévue ${nomRythme(r.frequence)} (${fmtSigne(r.montant)}). Modifiable depuis la prévision.`;
}
$('btn-fiche-recurrente').addEventListener('click', async () => {
  const o = ficheOp;
  if (!o) return;
  const r = recurrentePersoDe(o);
  if (donnees.prevision?.echeancier) {
    const freq = $('fiche-frequence').value === '4sem' ? 'mensuel' : $('fiche-frequence').value;
    await enregistrerPrevision((pr) => {
      if (r) pr.echeancier = pr.echeancier.filter((e) => e.id !== r.id);
      else pr.echeancier.push({ id: crypto.randomUUID?.() || String(Date.now()), base: cleRecurrence(o), libelle: o.libelle, montant: o.montant,
        jour: Number((o.date_compta || o.date).slice(8, 10)), frequence: freq, depuis: o.date_compta || o.date });
    });
    majFicheRecurrente();
    return;
  }
  await enregistrerPrevision((pr) => {
    if (r) pr.recurrentes = pr.recurrentes.filter((x) => x.id !== r.id);
    else pr.recurrentes.push({ id: crypto.randomUUID?.() || String(Date.now()), base: cleRecurrence(o), libelle: o.libelle, montant: o.montant,
      jour: Number(o.date.slice(8, 10)), frequence: $('fiche-frequence').value, depuis: o.date });
  });
  majFicheRecurrente();
});

const dateLongue = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dateCourteJ = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dateJourMois = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

// Trait vertical sur la courbe de prévision, à la date du repère.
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

// Dépenses du mois projetées à la date D (pour l'atterrissage) : enveloppes au rythme du mois
// mêlé à celui des 3 derniers mois, charges fixes selon la prévision.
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

// ---------- atterrissage du mois (résultat : revenus du mois − dépenses du mois) ----------
// Les achats carte comptent le mois de l'achat ; l'épargne programmée compte comme une dépense ;
// les projets (financés par le livret) et les virements internes sont à part.
// Pour le mois en cours : pré-clôture, avec les rentrées et dépenses encore attendues.
function atterrissage(m) {
  const d = donnees;
  const tout = opsHistorique().filter((o) => !o.epargne);
  const ops = tout.filter((o) => !o.projet);
  // À part : les dépenses de projets payées depuis les comptes courants (remboursements déduits).
  let projets = -tout.filter((o) => o.projet && o.date.startsWith(m)).reduce((t, o) => t + o.montant, 0);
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

  let projetsPrevus = 0;
  let revenusAttendus = 0, depensesAVenir = 0, fixesAVenir = 0, quotidienAVenir = 0;
  const prevu = m === moisCourant();
  if (prevu && prevision && calcul && donnees.mois === m) {
    const auj = aujourdhui(), fin = `${m}-${String(joursDansMois(m)).padStart(2, '0')}`;
    for (const e of prevision.evenements) {
      if (e.carte || e.date <= auj || e.date > fin) continue;
      if (e.recurrence?.projet) { projets -= e.montant; projetsPrevus -= e.montant; continue; }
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
  return { mois: m, revenus, revenusAttendus, exceptionnel, depenses, depensesAVenir, fixesAVenir, quotidienAVenir, resultat, prevu, projets, projetsPrevus, avecProjets: resultat - projets };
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
    ${a.projets ? `<div class="att-ligne att-hors"><span>Projets ce mois-ci<small>payés depuis les comptes courants${a.projetsPrevus ? `, dont ${fmt(a.projetsPrevus)} prévus` : ''}</small></span><b>${fmtSigne(-a.projets)}</b></div>
    <div class="att-ligne att-hors"><span>Avec les projets</span><b class="${a.avecProjets < 0 ? 'negatif' : ''}">${fmtSigne(a.avecProjets)}</b></div>` : ''}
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
  tableau('t-atterrissage', ['Mois', 'Revenus', 'dont exceptionnels', 'Dépenses', 'Atterrissage', 'Projets', 'Avec les projets'],
    liste.map((a) => [`${nomMois(a.mois)}${a.prevu ? ' (prévu)' : ''}`, fmt(a.revenus + a.revenusAttendus), fmt(a.exceptionnel), fmt(a.depenses + a.depensesAVenir), fmtSigne(a.resultat), fmtSigne(-a.projets), fmtSigne(a.avecProjets)]));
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
    <small>${a.exceptionnel ? `dont ${fmt(a.exceptionnel)} de revenus exceptionnels · ` : ''}${a.projets ? `avec les projets (${fmtSigne(-a.projets)}) : <b class="${a.avecProjets < 0 ? 'negatif' : ''}">${fmtSigne(a.avecProjets)}</b> · ` : ''}revenus − dépenses du mois, épargne comprise ›</small>`;
}
$('ligne-atterrissage').addEventListener('click', () => {
  moisAtterrissage = donnees.mois;
  if (!moisPeriode().includes(donnees.mois)) { grFin = donnees.mois; ecrire('gr-fin', grFin); }
  afficherPage('graphiques');
});

// Opérations prévues d'ici la fin du mois pour la catégorie filtrée (mois en cours).
let aVenirAffiches = [];
function aVenirCategorie(d) {
  aVenirAffiches = [];
  if (F.cats.length !== 1 || nbFiltres(F) !== 1 || d.mois !== moisCourant() || !prevision) return '';
  const filtreCat = F.cats[0];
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
  if (ev?.recurrence) ouvrirRecurrence(ev.recurrence, ev);
});

// ---------- niveau de trésorerie ----------
// Compare la prévision du compte joint au coussin de sécurité et au découvert autorisé,
// et dit quoi faire : combien il faudrait, et avant quand.
// decouvert : null tant qu'il n'est pas réglé (on ne sait pas), 0 = aucun découvert autorisé.
const seuils = () => ({ coussin: donnees?.tresorerie?.coussin || 0, decouvert: donnees?.tresorerie?.decouvert ?? null, objectif: donnees?.tresorerie?.objectif ?? null });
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

// ---------- creux du mois dernier (pour les encouragements) ----------
let creuxMoisDernier = null;
function majCreuxMoisDernier() {
  const mPrec = decalerMois(moisCourant(), -1);
  const jours = soldesPasses(`${mPrec}-01`).filter(([j]) => j.startsWith(mPrec));
  creuxMoisDernier = jours.length ? jours.reduce((a, b) => (b[1] < a[1] ? b : a))[1] : null;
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
  if (jourSemaine === 0) conseils.push('C’est dimanche : 10 minutes pour classer et regarder le Pilotage : où en sera le compte le 10 ? Le rituel compte plus que la volonté.');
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


// ---------- échéancier ----------
// Ce que l'on fige soi-même : les échéances qui reviennent. La détection ne fait que suggérer.
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
$('eche-mois').innerHTML = NOMS_MOIS.map((n, i) => `<option value="${i + 1}">${n}</option>`).join('');
const nomMoisAnnee = (m) => `${NOMS_MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
function quandEcheance(e) {
  const f = e.frequence || 'mensuel';
  if (f === 'annuel') return `le ${e.jour} ${NOMS_MOIS[e.mois - 1]}`;
  if (f === 'hebdo' || f === 'quinzaine') return nomRythme(f);
  return `le ${e.jour} de chaque mois`;
}
function majBoutonEcheancier(p) {
  const b = $('btn-echeancier');
  if (!p.echeancier) {
    b.innerHTML = '<span>Prévision automatique</span><small>Fige-la toi-même : je pré-remplis ton échéancier avec ce qui est prévu aujourd’hui ›</small>';
    b.classList.add('a-creer');
    return;
  }
  b.classList.remove('a-creer');
  const n = p.echeancier.length, sg = p.suggestions.length;
  b.innerHTML = `<span>Mon échéancier</span><small>${n} échéance${n > 1 ? 's' : ''}${sg ? ` · <b>${sg} suggestion${sg > 1 ? 's' : ''}</b>` : ''} ›</small>`;
}
$('btn-echeancier').addEventListener('click', async () => {
  if (!prevision) return;
  if (!prevision.echeancier) {
    const n = prevision.effectives.length;
    if (!confirm(`Créer ton échéancier avec les ${n} opérations prévues aujourd’hui ?\n\nEnsuite, seules les lignes de ton échéancier compteront : tu les corriges, tu en ajoutes, tu en retires. Ce que l’appli détecte de nouveau te sera seulement suggéré.`)) return;
    const liste = prevision.effectives.map((r) => ({
      id: crypto.randomUUID?.() || String(Math.random()).slice(2), base: r.perso?.base || r.cle, libelle: r.libelle, montant: r.montant, jour: r.jour,
      frequence: ['hebdo', 'quinzaine'].includes(r.frequence) ? r.frequence : 'mensuel', ...(r.derniere ? { depuis: r.derniere } : {}),
    }));
    // Les exceptions déjà saisies (« pas cette fois », autre montant) suivent leur échéance sous son nouveau nom.
    const anciens = Object.fromEntries(prevision.effectives.map((r, i) => [r.cle, `e:${liste[i].id}`]));
    await enregistrerPrevision((pr) => {
      pr.echeancier = liste; pr.recurrentes = [];
      for (const [cle, x] of Object.entries(pr.exceptions)) {
        const i = cle.lastIndexOf('|'), nouveau = anciens[cle.slice(0, i)];
        if (nouveau) { delete pr.exceptions[cle]; pr.exceptions[`${nouveau}|${cle.slice(i + 1)}`] = x; }
      }
    });
  }
  dessinerEcheancier();
  $('dlg-echeancier').showModal();
});

function dessinerEcheancier() {
  const p = prevision, ech = donnees.prevision?.echeancier || [];
  const tri = (a, b) => (a.frequence === 'annuel') - (b.frequence === 'annuel') || a.jour - b.jour;
  const groupes = [['Revenus', ech.filter((e) => e.montant > 0).sort(tri)], ['Dépenses', ech.filter((e) => e.montant < 0).sort(tri)]];
  const revenus = ech.filter((e) => e.montant > 0).reduce((t, e) => t + parMoisEcheance(e), 0);
  const depenses = ech.filter((e) => e.montant < 0).reduce((t, e) => t + parMoisEcheance(e), 0);
  const carte = donnees.prevision?.carte ?? Math.round(-(p?.parJourEstime || 0) * 30.44);
  const reste = revenus + depenses - carte;
  $('ech-resume').innerHTML = `<div><span>Revenus / mois</span><b class="positif">${fmt(revenus)}</b></div>
    <div><span>Échéances / mois</span><b>${fmt(-depenses)}</b></div>
    <div><span>Cartes / mois</span><b>${fmt(carte)}</b></div>
    <div class="ech-reste"><span>Reste chaque mois</span><b class="${reste < 0 ? 'negatif' : 'positif'}">${fmtSigne(Math.round(reste))}</b></div>`;
  $('ech-liste').innerHTML = groupes.filter(([, l]) => l.length).map(([titre, l]) => `<h3 class="titre-section">${titre}</h3>
    <ul class="lignes a-venir-liste">${l.map((e) => `<li><button type="button" data-ech="${echapper(e.id)}">
      <span class="quand">${e.frequence === 'annuel' ? `${e.jour} ${NOMS_MOIS[e.mois - 1].slice(0, 4)}.` : e.frequence === 'hebdo' || e.frequence === 'quinzaine' ? (e.frequence === 'hebdo' ? 'semaine' : '2 sem.') : `le ${e.jour}`}</span>
      <span class="quoi">${echapper(e.libelle)}${e.frequence === 'annuel' ? ' <small>(par an)</small>' : ''}${e.fin ? ` <small>(jusqu’en ${nomMoisAnnee(e.fin)})</small>` : ''}</span>
      <b class="${e.montant > 0 ? 'positif' : ''}">${fmtSigne(e.montant)}</b></button></li>`).join('')}</ul>`).join('')
    || '<p class="vide">Aucune échéance pour l’instant.</p>';
  // Cartes : estimation proposée, montant validé à la main.
  const estime = Math.round(-(p?.parJourEstime || 0) * 30.44 / 1000) * 1000;
  const valide = donnees.prevision?.carte;
  $('ech-carte').innerHTML = `<h3 class="titre-section">Cartes à débit différé</h3>`
    + (valide
      ? `<p>Achats retenus : <b>${fmt(valide)} par mois</b>. Rythme des 3 derniers mois : environ ${fmt(estime)}.</p>
        <div class="deux"><button type="button" class="secondaire" data-carte="changer">Changer</button><button type="button" class="secondaire" data-carte="auto">Suivre le rythme observé</button></div>`
      : `<p>Les achats à venir sont estimés au rythme des 3 derniers mois : environ <b>${fmt(estime)} par mois</b>. Valide ce montant ou fixe le tien.</p>
        <div class="deux"><button type="button" class="principal" data-carte="valider">Valider ${fmt(estime)}</button><button type="button" class="secondaire" data-carte="changer">Autre montant</button></div>`)
    + '<p class="discret-texte">Les achats déjà faits sont toujours comptés au centime ; ce montant sert seulement pour ceux d’ici l’arrêté du relevé.</p>';
  $('ech-carte').dataset.estime = estime;
  const sg = p?.suggestions || [];
  $('ech-suggestions').innerHTML = sg.length ? `<h3 class="titre-section">Suggestions</h3>
    <p class="discret-texte">Ces opérations semblent revenir. Elles ne comptent pas tant que tu ne les ajoutes pas.</p>
    <ul class="suggestions-ech">${sg.map((r, i) => `<li><span><b>${echapper(r.libelle)}</b><small>${fmtSigne(r.montant)} · ${r.periode ? nomRythme(r.frequence) : `vers le ${r.jour} de chaque mois`}</small></span>
      <button type="button" class="secondaire" data-sugg="${i}" data-faire="non">Non</button><button type="button" class="principal" data-sugg="${i}" data-faire="oui">Ajouter</button></li>`).join('')}</ul>` : '';
}
$('dlg-echeancier').addEventListener('click', async (ev) => {
  const ligne = ev.target.closest('[data-ech]');
  if (ligne) { ouvrirEcheance(donnees.prevision.echeancier.find((e) => e.id === ligne.dataset.ech)); return; }
  const c = ev.target.closest('[data-carte]');
  if (c) {
    if (c.dataset.carte === 'auto') return enregistrerPrevision((pr) => { pr.carte = null; });
    let montant = Number($('ech-carte').dataset.estime);
    if (c.dataset.carte === 'changer') {
      const r = prompt('Achats carte par mois (€) :', String(Math.round((donnees.prevision?.carte || montant) / 100)));
      if (r == null) return;
      montant = enCentimesSaisis(r);
      if (!(montant > 0)) { alert('Indique un montant.'); return; }
    }
    return enregistrerPrevision((pr) => { pr.carte = Math.abs(montant); });
  }
  const sgb = ev.target.closest('[data-sugg]');
  if (sgb) {
    const r = prevision.suggestions[sgb.dataset.sugg];
    if (sgb.dataset.faire === 'non') return enregistrerPrevision((pr) => { pr.refuses.push(r.cle); });
    return enregistrerPrevision((pr) => {
      pr.echeancier.push({ id: crypto.randomUUID?.() || String(Date.now()), base: r.cle, libelle: r.libelle, montant: r.montant, jour: r.jour,
        frequence: ['hebdo', 'quinzaine'].includes(r.frequence) ? r.frequence : 'mensuel', ...(r.derniere ? { depuis: r.derniere } : {}) });
    });
  }
});
$('btn-ech-ajout').addEventListener('click', () => ouvrirEcheance(null));

let echeanceEditee = null;
function majChampsEcheance() {
  const f = $('eche-frequence').value;
  const regulier = f === 'hebdo' || f === 'quinzaine';
  $('eche-ligne-jour').hidden = regulier;
  $('eche-ligne-depuis').hidden = !regulier;
  $('eche-ligne-mois').hidden = f !== 'annuel';
}
$('eche-frequence').addEventListener('change', majChampsEcheance);
function ouvrirEcheance(e) {
  echeanceEditee = e;
  $('eche-titre').textContent = e ? 'Échéance' : 'Nouvelle échéance';
  $('eche-libelle').value = e?.libelle || '';
  $('eche-montant').value = e ? (Math.abs(e.montant) / 100).toFixed(2) : '';
  $('eche-sens').value = e && e.montant > 0 ? '1' : '-1';
  $('eche-frequence').value = e?.frequence || 'mensuel';
  $('eche-jour').value = e?.jour || '';
  $('eche-mois').value = String(e?.mois || new Date().getMonth() + 1);
  const prochaine = e && prevision?.evenements.find((x) => x.recurrence?.echeance?.id === e.id);
  $('eche-depuis').value = prochaine?.date || e?.depuis || lendemain(aujourdhui());
  $('eche-fin').value = e?.fin || '';
  $('eche-supprimer').hidden = !e;
  // Dernier passage en banque avec ce libellé : sinon, elle ne pourra pas être cochée toute seule.
  const vues = e ? opsHistorique().filter((o) => !o.carte && o.statut === 'BOOK' && cleRecurrence(o) === e.base).sort((a, b) => (a.date_compta || a.date).localeCompare(b.date_compta || b.date)) : [];
  const der = vues[vues.length - 1];
  $('eche-pointage').textContent = !e ? 'Astuce : créée depuis une opération (fiche › Projet, opération récurrente…), une échéance est reconnue toute seule quand elle passe en banque.'
    : der ? `Dernier passage en banque : ${dateCourteJ(der.date_compta || der.date)}, ${fmtSigne(der.montant)}.`
    : 'Jamais vue en banque sous ce libellé : elle ne sera pas cochée toute seule. Utilise « Pas cette fois » quand elle sera passée.';
  majChampsEcheance();
  $('dlg-echeance').showModal();
}
$('dlg-echeance').addEventListener('close', () => {
  const choix = $('dlg-echeance').returnValue, e = echeanceEditee;
  if (choix === 'supprimer' && e) {
    if (confirm(`Retirer « ${e.libelle} » de l’échéancier ?`)) enregistrerPrevision((pr) => { pr.echeancier = pr.echeancier.filter((x) => x.id !== e.id); });
    return;
  }
  if (choix !== 'ok') return;
  const libelle = $('eche-libelle').value.trim();
  const montant = Number($('eche-sens').value) * Math.abs(enCentimesSaisis($('eche-montant').value));
  const frequence = $('eche-frequence').value;
  const jour = frequence === 'hebdo' || frequence === 'quinzaine' ? Number($('eche-depuis').value.slice(8, 10)) || 1 : Math.round(Number($('eche-jour').value));
  if (!libelle || !montant || !(jour >= 1 && jour <= 31)) { alert('Indique un libellé, un montant et un jour (1 à 31).'); $('dlg-echeance').showModal(); return; }
  const n = { id: e?.id || crypto.randomUUID?.() || String(Date.now()), base: e?.base || cleRecurrence({ libelle, montant }), libelle, montant, jour, frequence,
    ...(frequence === 'annuel' ? { mois: Number($('eche-mois').value) } : {}),
    ...($('eche-fin').value ? { fin: $('eche-fin').value } : {}),
    ...(frequence === 'hebdo' || frequence === 'quinzaine' ? { depuis: $('eche-depuis').value || lendemain(aujourdhui()) } : e?.depuis ? { depuis: e.depuis } : {}) };
  enregistrerPrevision((pr) => { pr.echeancier = e ? pr.echeancier.map((x) => (x.id === e.id ? n : x)) : [...pr.echeancier, n]; });
});
