// Budget — onglet Graphiques
'use strict';

// --- Graphiques ---
const graphs = {};
// Catégories cochées dans « Catégories dans le temps » (4 au plus), « __projets » = tous les projets.
let catsGraph = lire('gr-cats') || ['courses', 'shopping'];
const MAX_CATS_GRAPH = 4;
const seriesGraph = () => ['--serie-1', '--serie-2', '--serie-3', '--serie-4'].map(couleur);
const couleur = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const eurosCourts = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmtCourt = (c) => eurosCourts.format(c / 100);
const moisCourtNom = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');

function listeMois(depuis) {
  const l = [];
  for (let m = depuis; m <= moisCourant(); m = decalerMois(m, 1)) l.push(m);
  return l.slice(-12);
}
function tableau(id, entetes, lignes) {
  $(id).innerHTML = `<table><thead><tr>${entetes.map((e) => `<th>${echapper(e)}</th>`).join('')}</tr></thead><tbody>${
    lignes.map((l) => `<tr>${l.map((c) => `<td>${echapper(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function optionsCommunes(extra = {}) {
  const encre2 = couleur('--encre-2'), filet = couleur('--filet');
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (c) => `${c.dataset.label} : ${fmt(c.raw * 100)}` } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: encre2, maxRotation: 0, autoSkipPadding: 8 }, border: { color: filet } },
      y: { grid: { color: filet }, border: { display: false }, ticks: { color: encre2, callback: (v) => eurosCourts.format(v), maxTicksLimit: 5 } },
    },
    ...extra,
  };
}
function graphique(id, config) {
  graphs[id]?.destroy();
  graphs[id] = new Chart($(id), config);
}

async function dessinerGraphiques() {
  if (!donnees?.categories) return;
  if (typeof Chart === 'undefined') { setTimeout(dessinerGraphiques, 200); return; }
  $('graph-statut').textContent = historique ? '' : 'Chargement de l’historique…';
  try { await chargerHistorique(); } catch (e) { $('graph-statut').textContent = e.message; return; }
  $('graph-statut').textContent = '';
  const d = donnees;
  const ops = opsHistorique().filter((o) => !o.epargne);
  const types = Object.fromEntries(d.categories.map((c) => [c.id, c.type]));
  const moisL = moisPeriode();
  majPeriodeGraph(moisL);
  const s1 = couleur('--serie-1'), s2 = couleur('--serie-2'), s3 = couleur('--serie-3'), surface = couleur('--surface'), encre2 = couleur('--encre-2');
  const budgetMensuel = d.categories.filter((c) => c.type === 'fixe' || c.type === 'enveloppe').reduce((t, c) => t + c.budget, 0);
  dessinerAtterrissages(moisL);
  dessinerCreux(moisL);
  dessinerGraphLivret(moisL);

  // 1. Dépenses par mois : budget du mois / autres dépenses / projets
  const parMois = Object.fromEntries(moisL.map((m) => [m, { budget: 0, autres: 0, projets: 0 }]));
  for (const o of ops) {
    const b = parMois[o.date.slice(0, 7)];
    if (!b) continue;
    if (o.projet) { b.projets -= o.montant; continue; }
    const t = o.cat ? types[o.cat] : 'aclasser';
    if (t === 'hors') continue;
    if (t === 'suivi') b.autres -= o.montant;
    else b.budget -= o.montant;
  }
  const series = [['Budget du mois', 'budget', s1], ['Autres dépenses', 'autres', s2], ['Projets', 'projets', s3]];
  $('legende-mois').innerHTML = series.map(([n, , c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')
    + '<span><i class="trait"></i>Budget mensuel</span>';
  graphique('g-mois', {
    type: 'bar',
    data: {
      labels: moisL.map(moisCourtNom),
      datasets: [
        ...series.map(([n, k, c]) => ({ label: n, data: moisL.map((m) => Math.max(parMois[m][k], 0) / 100), backgroundColor: c,
          borderColor: surface, borderWidth: { top: 2 }, borderSkipped: 'bottom', borderRadius: 4, maxBarThickness: 22, stack: 's' })),
        { type: 'line', label: 'Budget mensuel', data: moisL.map(() => budgetMensuel / 100), borderColor: encre2, borderWidth: 1.5,
          borderDash: [5, 4], pointRadius: 0, pointHitRadius: 0 },
      ],
    },
    options: optionsCommunes({ scales: { ...optionsCommunes().scales, x: { ...optionsCommunes().scales.x, stacked: true }, y: { ...optionsCommunes().scales.y, stacked: true } } }),
  });
  tableau('t-mois', ['Mois', 'Budget du mois', 'Autres', 'Projets', 'Total'],
    moisL.map((m) => { const b = parMois[m]; return [nomMois(m), fmt(b.budget), fmt(b.autres), fmt(b.projets), fmt(b.budget + b.autres + b.projets)]; }));

  // 2. Projets par mois : les 4 plus gros projets de la période, le reste dans « Autres projets ».
  dessinerProjetsParMois(ops, moisL);

  // 3. Catégories dans le temps : jusqu'à 4 catégories empilées, budget cumulé en pointillé.
  const choix = [...d.categories.filter((c) => c.type !== 'hors').map((c) => ({ id: c.id, nom: c.nom, budget: c.type === 'fixe' || c.type === 'enveloppe' ? c.budget : 0 })),
    { id: '__projets', nom: 'Projets (tous)', budget: 0 }];
  catsGraph = catsGraph.filter((id) => choix.some((c) => c.id === id));
  if (!catsGraph.length && choix.length) catsGraph = [choix[0].id];
  const couleurs = seriesGraph();
  const coulCat = Object.fromEntries(catsGraph.map((id, i) => [id, couleurs[i]]));
  $('choix-cat-graph').innerHTML = choix.map((c) => {
    const on = catsGraph.includes(c.id);
    return `<button type="button" role="checkbox" aria-checked="${on}" data-g="${echapper(c.id)}">${on ? `<i class="pastille" style="background:${coulCat[c.id]}"></i>` : ''}${echapper(c.nom)}</button>`;
  }).join('');
  const choisies = catsGraph.map((id) => choix.find((c) => c.id === id));
  const valeursCat = Object.fromEntries(choisies.map((c) => [c.id, moisL.map((m) => ops.filter((o) => o.date.startsWith(m)
    && (c.id === '__projets' ? !!o.projet : !o.projet && o.cat === c.id)).reduce((t, o) => t - o.montant, 0))]));
  const budgetCumule = choisies.reduce((t, c) => t + c.budget, 0);
  $('legende-cat').innerHTML = choisies.map((c) => `<span><i style="background:${coulCat[c.id]}"></i>${echapper(c.nom)}</span>`).join('')
    + (budgetCumule ? `<span><i class="trait"></i>Budget ${fmtCourt(budgetCumule)}</span>` : '');
  const empile = (o) => { o.scales.x.stacked = true; o.scales.y.stacked = true; return o; };
  graphique('g-cat', {
    type: 'bar',
    data: {
      labels: moisL.map(moisCourtNom),
      datasets: [
        ...choisies.map((c) => ({ label: c.nom, data: valeursCat[c.id].map((v) => Math.max(v, 0) / 100), backgroundColor: coulCat[c.id],
          borderColor: surface, borderWidth: { top: 2 }, borderSkipped: 'bottom', borderRadius: 4, maxBarThickness: 22, stack: 's' })),
        ...(budgetCumule ? [{ type: 'line', label: 'Budget', data: moisL.map(() => budgetCumule / 100), borderColor: encre2, borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, pointHitRadius: 0 }] : []),
      ],
    },
    options: empile(optionsCommunes()),
  });
  const totalMois = moisL.map((_, i) => choisies.reduce((t, c) => t + valeursCat[c.id][i], 0));
  const complets = moisL.map((m, i) => i).filter((i) => moisL[i] !== moisCourant() && totalMois[i]);
  const moyenneDe = (l) => (complets.length ? complets.reduce((t, i) => t + l[i], 0) / complets.length : 0);
  $('g-cat').setAttribute('aria-label', `${choisies.map((c) => c.nom).join(', ')} par mois, moyenne ${fmt(moyenneDe(totalMois))}`);
  tableau('t-cat', ['Mois', ...choisies.map((c) => c.nom), ...(choisies.length > 1 ? ['Total'] : [])],
    moisL.map((m, i) => [nomMois(m), ...choisies.map((c) => fmt(valeursCat[c.id][i])), ...(choisies.length > 1 ? [fmt(totalMois[i])] : [])])
      .concat([['Moyenne (mois complets)', ...choisies.map((c) => fmt(moyenneDe(valeursCat[c.id]))), ...(choisies.length > 1 ? [fmt(moyenneDe(totalMois))] : [])]]));

  // 4. Budget et réalisé du mois affiché : réalisé en barre pleine sur fond de budget.
  // Sur plusieurs mois : réalisé moyen par mois (mois complets ; le mois en cours seulement s'il est seul).
  const avecDonnees = (m) => ops.some((o) => o.date.startsWith(m));
  const moisMoy = moisL.length > 1 ? moisL.filter((m) => m !== moisCourant() && avecDonnees(m)) : moisL;
  const nbMoy = Math.max(moisMoy.length, 1);
  $('titre-repartition').textContent = moisL.length > 1
    ? `Budget et réalisé : moyenne par mois (${texteMois(moisMoy)})`
    : `Budget et réalisé : ${nomMois(moisL[0])}`;
  const reel = {};
  for (const o of ops) {
    if (!moisMoy.includes(o.date.slice(0, 7)) || o.projet) continue;
    const cle = o.cat || '__aclasser';
    if (o.cat && types[o.cat] === 'hors') continue;
    reel[cle] = (reel[cle] || 0) - o.montant / nbMoy;
  }
  const lignesRep = [
    ...d.categories.filter((c) => c.type !== 'hors').map((c) => ({ nom: c.nom, budget: c.type === 'fixe' || c.type === 'enveloppe' ? c.budget : 0, reel: Math.max(reel[c.id] || 0, 0) })),
    { nom: 'À classer', budget: 0, reel: Math.max(reel.__aclasser || 0, 0) },
  ].filter((l) => l.budget || l.reel).sort((a, b) => (b.budget - a.budget) || (b.reel - a.reel));
  const filet = couleur('--filet');
  $('legende-repartition').innerHTML = `<span><i style="background:${filet}"></i>Budget</span><span><i style="background:${s1}"></i>Réalisé</span><span><i style="background:${s2}"></i>Au-delà du budget</span>`;
  $('cadre-repartition').style.height = `${Math.max(120, lignesRep.length * 36 + 30)}px`;
  graphique('g-repartition', {
    type: 'bar',
    data: {
      labels: lignesRep.map((l) => l.nom),
      datasets: [
        { label: 'Réalisé', data: lignesRep.map((l) => l.reel / 100), backgroundColor: lignesRep.map((l) => (l.budget && l.reel > l.budget ? s2 : s1)),
          borderRadius: 3, borderSkipped: false, barPercentage: 0.45, categoryPercentage: 1, grouped: false, order: 1 },
        { label: 'Budget', data: lignesRep.map((l) => l.budget / 100), backgroundColor: filet,
          borderRadius: 3, borderSkipped: false, barPercentage: 0.85, categoryPercentage: 1, grouped: false, order: 2 },
      ],
    },
    options: (() => { const o = optionsCommunes({ indexAxis: 'y' }); o.interaction = { mode: 'index', axis: 'y', intersect: false };
      o.scales = { x: { ...o.scales.y, grid: { color: couleur('--filet') } }, y: { grid: { display: false }, border: { display: false }, ticks: { color: couleur('--encre'), autoSkip: false,
        callback(v) { const n = this.getLabelForValue(v); return n.length > 20 ? `${n.slice(0, 19)}…` : n; } } } };
      o.plugins.tooltip.callbacks.title = (items) => items[0].label;
      o.plugins.tooltip.callbacks.label = (c) => (c.dataset.label === 'Budget' && !c.raw ? 'Sans budget' : `${c.dataset.label} : ${fmt(c.raw * 100)}`);
      return o; })(),
  });
  tableau('t-repartition', ['Catégorie', 'Budget', 'Réalisé', 'Écart'], lignesRep.map((l) => [l.nom, l.budget ? fmt(l.budget) : '–', fmt(l.reel), l.budget ? fmtSigne(l.budget - l.reel) : '–']));

  // Tags
  dessinerTags(ops.filter((o) => moisL.includes(o.date.slice(0, 7))));

  // 4. Solde du compte, reconstitué à rebours depuis le solde actuel
  const courants = d.comptes.filter((c) => !c.masque && c.type !== 'epargne');
  let solde = courants.reduce((t, c) => t + (c.solde || 0), 0);
  const ids = new Set(courants.map((c) => c.id));
  const mouvements = {};
  for (const o of historique.operations) {
    if (!ids.has(o.compte) || o.statut !== 'BOOK') continue;
    mouvements[o.date_compta] = (mouvements[o.date_compta] || 0) + o.montant;
  }
  const jours = [];
  const finPeriode = `${moisL[moisL.length - 1]}-${String(joursDansMois(moisL[moisL.length - 1])).padStart(2, '0')}`;
  const debut = new Date(`${moisL[0]}-01T12:00:00`);
  const fin = new Date(); 
  for (let j = new Date(fin); j >= debut; j.setDate(j.getDate() - 1)) {
    const iso = isoLocal(j);
    if (iso <= finPeriode) jours.push([iso, solde]);
    solde -= mouvements[iso] || 0;   // solde de la veille au soir
  }
  jours.reverse();
  graphique('g-solde', {
    type: 'line',
    data: { labels: jours.map(([j]) => j), datasets: [{ label: 'Solde', data: jours.map(([, v]) => v / 100), borderColor: s1, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0, fill: false }] },
    options: (() => {
      const o = optionsCommunes();
      // Un mois sur deux sur un écran de téléphone, pour que les noms ne se chevauchent pas.
      const pas = $('g-solde').parentElement.clientWidth < 520 ? 2 : 1;
      const premiers = jours.map(([j]) => j).filter((j) => j.endsWith('-01'));
      o.scales.x.ticks.callback = function (v) {
        const j = this.getLabelForValue(v);
        const i = premiers.indexOf(j);
        return i >= 0 && (premiers.length - 1 - i) % pas === 0 ? moisCourtNom(j.slice(0, 7)) : null;
      };
      o.scales.x.ticks.autoSkip = false;
      o.scales.y.grid.color = (c) => (c.tick.value === 0 ? couleur('--encre-2') : couleur('--filet'));
      o.plugins.tooltip.callbacks.title = (items) => new Date(`${items[0].label}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      return o;
    })(),
  });
  tableau('t-solde', ['Fin de mois', 'Solde'], moisL.map((m) => { const dernier = jours.filter(([j]) => j.startsWith(m)).pop(); return [nomMois(m), dernier ? fmt(dernier[1]) : '–']; }));
}
$('choix-cat-graph').addEventListener('click', (e) => {
  const b = e.target.closest('[data-g]');
  if (!b) return;
  const id = b.dataset.g;
  if (catsGraph.includes(id)) { if (catsGraph.length > 1) catsGraph = catsGraph.filter((x) => x !== id); }
  else catsGraph = [...catsGraph, id].slice(-MAX_CATS_GRAPH);   // au-delà de 4, la plus ancienne cède sa place
  ecrire('gr-cats', catsGraph);
  dessinerGraphiques();
});

function dessinerProjetsParMois(ops, moisL) {
  const d = donnees;
  const opsP = ops.filter((o) => o.projet && moisL.includes(o.date.slice(0, 7)));
  const parProjet = {};
  for (const o of opsP) {
    const x = (parProjet[o.projet] ??= { id: o.projet, nom: o.projetNom || 'Projet supprimé', total: 0, mois: {} });
    const m = o.date.slice(0, 7);
    x.total -= o.montant;
    x.mois[m] = (x.mois[m] || 0) - o.montant;
  }
  const liste = Object.values(parProjet).filter((x) => x.total).sort((a, b) => b.total - a.total);
  const vide = !liste.length;
  $('cadre-g-projets').hidden = vide;
  $('legende-projets').hidden = vide;
  $('vide-projets').hidden = !vide;
  if (vide) { graphs['g-projets']?.destroy(); delete graphs['g-projets']; $('totaux-projets').innerHTML = ''; $('t-projets').innerHTML = ''; return; }
  const couleurs = seriesGraph();
  // 4 couleurs ; avec 5 projets ou plus, les plus petits sont regroupés en gris.
  const tete = liste.length > MAX_CATS_GRAPH ? liste.slice(0, MAX_CATS_GRAPH - 1) : liste;
  const reste = liste.slice(tete.length);
  const series = tete.map((x, i) => ({ ...x, couleur: couleurs[i] }));
  if (reste.length) {
    const autres = { id: null, nom: `Autres projets (${reste.length})`, total: 0, mois: {}, couleur: couleur('--serie-autre') };
    for (const x of reste) { autres.total += x.total; for (const [m, v] of Object.entries(x.mois)) autres.mois[m] = (autres.mois[m] || 0) + v; }
    series.push(autres);
  }
  const coul = Object.fromEntries(series.filter((x) => x.id).map((x) => [x.id, x.couleur]));
  $('legende-projets').innerHTML = series.map((x) => `<span><i style="background:${x.couleur}"></i>${echapper(x.nom)}</span>`).join('');
  graphique('g-projets', {
    type: 'bar',
    data: {
      labels: moisL.map(moisCourtNom),
      datasets: series.map((x) => ({ label: x.nom, data: moisL.map((m) => Math.max(x.mois[m] || 0, 0) / 100), backgroundColor: x.couleur,
        borderColor: couleur('--surface'), borderWidth: { top: 2 }, borderSkipped: 'bottom', borderRadius: 4, maxBarThickness: 22, stack: 's' })),
    },
    options: (() => { const o = optionsCommunes(); o.scales.x.stacked = true; o.scales.y.stacked = true;
      o.plugins.tooltip.filter = (c) => c.raw > 0; return o; })(),
  });
  const total = liste.reduce((t, x) => t + x.total, 0);
  $('g-projets').setAttribute('aria-label', `Dépenses de projets par mois, ${fmt(total)} sur la période`);
  $('totaux-projets').innerHTML = liste.map((x) => `<li><button data-projet-graph="${echapper(x.id)}">
      <i style="background:${coul[x.id] || couleur('--serie-autre')}"></i><span>${echapper(x.nom)}</span><b>${fmt(x.total)}</b></button></li>`).join('')
    + `<li class="total"><span>Total de la période</span><b>${fmt(total)}</b></li>`;
  tableau('t-projets', ['Mois', ...series.map((x) => x.nom), 'Total'],
    moisL.map((m) => [nomMois(m), ...series.map((x) => fmt(x.mois[m] || 0)), fmt(series.reduce((t, x) => t + (x.mois[m] || 0), 0))]));
}
$('totaux-projets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-projet-graph]');
  if (!b || !donnees.projets.some((p) => p.id === b.dataset.projetGraph)) return;
  afficherPage('comptes');
  ouvrirReleveProjet(b.dataset.projetGraph);
});

// ---------- graphique du livret (saisies) ----------
function dessinerGraphLivret(moisL) {
  const hist = (donnees.livret?.historique || []).filter((h) => h.date.slice(0, 7) >= moisL[0] && h.date.slice(0, 7) <= moisL[moisL.length - 1]);
  $('bloc-graph-livret').hidden = hist.length < 2;
  if (hist.length < 2) return;
  const o = optionsCommunes();
  o.plugins.tooltip.callbacks.title = (items) => dateCourteJ(hist[items[0].dataIndex].date);
  graphique('g-livret', {
    type: 'line',
    data: { labels: hist.map((h) => dateCourteJ(h.date)), datasets: [{ label: 'Livret projets', data: hist.map((h) => h.solde / 100), borderColor: couleur('--serie-1'), borderWidth: 2, pointRadius: 4, tension: 0 }] },
    options: o,
  });
}

// ---------- période des graphiques ----------
// Mois de fin + durée (1, 3, 6 ou 12 mois), dans la limite de l'historique ; mémorisés sur le téléphone.
let grFin = lire('gr-fin') || moisCourant();
let grDuree = lire('gr-duree') || 12;
if (grFin > moisCourant()) grFin = moisCourant();
function moisPeriode() {
  const l = [];
  for (let i = grDuree - 1; i >= 0; i--) l.push(decalerMois(grFin, -i));
  const debut = historique?.depuis || '0000-00';
  const r = l.filter((m) => m >= debut && m <= moisCourant());
  return r.length ? r : [grFin];
}
const moisAbrege = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
function texteMois(l) {
  if (!l.length) return '';
  return l.length === 1 ? nomMois(l[0]) : `${moisAbrege(l[0])} → ${moisAbrege(l[l.length - 1])}`;
}
function majPeriodeGraph(moisL) {
  $('gr-nom').textContent = texteMois(moisL);
  $('gr-suiv').disabled = grFin >= moisCourant();
  $('gr-prec').disabled = !!historique && decalerMois(grFin, -1) < historique.depuis;
  document.querySelectorAll('[data-duree]').forEach((b) => b.classList.toggle('actif', Number(b.dataset.duree) === grDuree));
  if (moisAtterrissage && !moisL.includes(moisAtterrissage)) moisAtterrissage = null;
}
$('gr-prec').addEventListener('click', () => { grFin = decalerMois(grFin, -grDuree); ecrire('gr-fin', grFin); dessinerGraphiques(); });
$('gr-suiv').addEventListener('click', () => {
  grFin = decalerMois(grFin, grDuree);
  if (grFin > moisCourant()) grFin = moisCourant();
  ecrire('gr-fin', grFin);
  dessinerGraphiques();
});
document.querySelectorAll('[data-duree]').forEach((b) => b.addEventListener('click', () => {
  grDuree = Number(b.dataset.duree);
  ecrire('gr-duree', grDuree);
  dessinerGraphiques();
}));

// Graphiques repliables : ouverture mémorisée sur le téléphone ; un graphique dessiné replié
// est redimensionné à l'ouverture.
const replisOuverts = new Set(lire('gr-ouverts') || []);
document.querySelectorAll('[data-repli]').forEach((det) => {
  det.open = replisOuverts.has(det.dataset.repli);
  det.addEventListener('toggle', () => {
    if (det.open) replisOuverts.add(det.dataset.repli); else replisOuverts.delete(det.dataset.repli);
    ecrire('gr-ouverts', [...replisOuverts]);
    if (det.open) det.querySelectorAll('canvas').forEach((c) => globalThis.Chart?.getChart(c)?.resize());
  });
});
