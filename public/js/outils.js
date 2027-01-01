// Budget — outils et calculs sans interface (testés dans tests/).
'use strict';

// Numéro de version affiché dans Réglages (à augmenter avec le cache du service worker).
const VERSION_APP = 54;

const $ = (id) => document.getElementById(id);
const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eurosSigne = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' });
const fmt = (centimes) => euros.format((centimes || 0) / 100);
const fmtSigne = (centimes) => eurosSigne.format((centimes || 0) / 100);
const nomMois = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const nomJour = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dateCourte = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const aujourdhui = () => isoLocal(new Date());
const moisCourant = () => aujourdhui().slice(0, 7);
const decalerMois = (m, n) => { const d = new Date(`${m}-15T12:00:00`); d.setMonth(d.getMonth() + n); return isoLocal(d).slice(0, 7); };
const joursDansMois = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function lire(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function ecrire(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } }

const estInstallee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const estIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let moi = null;
let donnees = null;
let mois = moisCourant();
let invitationInstall = null;

class NonActive extends Error {}

async function api(chemin, options = {}) {
  const r = await fetch(chemin, {
    ...options,
    credentials: 'same-origin',
    headers: options.body ? { 'content-type': 'application/json' } : {},
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && chemin !== '/api/activer') throw new NonActive(d.erreur);
  if (!r.ok) throw new Error(d.erreur || `Erreur ${r.status}`);
  return d;
}

function statut(texte, auto = false) {
  $('statut').textContent = texte || '';
  if (auto) $('statut').dataset.auto = '1'; else delete $('statut').dataset.auto;
}


// ---------- classement des opérations ----------
// Tout le classement se fait sur le téléphone : le serveur ne garde que les choix manuels.

const normaliser = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// Pour comparer libellés et motifs, la ponctuation compte comme un espace :
// « PPG*N LAB », « Aroma-Zone » et « AROMA ZONE » se ressemblent.
const sansPonctuation = (t) => normaliser(t).replace(/[^A-Z0-9&]+/g, ' ').trim();
const echapperRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let reglesPretes = null;
function preparerRegles(d) {
  const cats = new Set(d.categories.map((c) => c.id));
  reglesPretes = d.regles
    .filter((r) => (cats.has(r.categorie) || (!r.categorie && (r.note || r.tags))) && r.motif.trim())
    .map((r) => ({ ...r, re: new RegExp(`(^|[^A-Z])${echapperRegex(sansPonctuation(r.motif))}S?(?=[^A-Z]|$)`) }))
    // Tes règles d'abord, puis le motif le plus long (le plus précis).
    .sort((a, b) => (a.source === 'perso' ? 0 : 1) - (b.source === 'perso' ? 0 : 1)
      || (a.montant != null ? 0 : 1) - (b.montant != null ? 0 : 1) || b.motif.trim().length - a.motif.trim().length);
}

const regleVaut = (r, o, texte) => r.re.test(texte) && (r.montant == null || Math.abs(o.montant) === r.montant);

// Commentaire : celui saisi sur l'opération, sinon celui d'une règle.
function noteDe(o) {
  if (o.note) return o.note;
  const texte = sansPonctuation(`${o.libelle} ${o.contrepartie || ''}`);
  for (const r of reglesPretes) if (r.note && regleVaut(r, o, texte)) return r.note;
  return null;
}

// Tags posés par les règles : ceux de toutes les règles qui correspondent.
function tagsRegleDe(o) {
  if (!reglesPretes) return [];
  const texte = sansPonctuation(`${o.libelle} ${o.contrepartie || ''}`);
  const l = [];
  for (const r of reglesPretes) if (r.tags && regleVaut(r, o, texte)) l.push(...r.tags.split(' ').filter(Boolean));
  return l;
}

function categorieDe(o, d) {
  if (o.categorie && d.categories.some((c) => c.id === o.categorie)) return o.categorie;
  const texte = sansPonctuation(`${o.libelle} ${o.contrepartie || ''}`);
  for (const r of reglesPretes) if (r.categorie && regleVaut(r, o, texte)) return r.categorie;
  return o.montant > 0 && d.categories.some((c) => c.id === 'revenus') ? 'revenus' : null;
}

// Motif proposé pour « toujours classer ainsi » : le commerçant, sans les mots bancaires.
function motifPropose(o) {
  const base = normaliser(o.contrepartie || o.libelle)
    .replace(/\b(PAIEMENT|CB|CARTE|PRLV|SEPA|VIR|VIREMENT|INST|RETRAIT|DAB|ACHAT|FACT|DU|LE)\b/g, ' ')
    .replace(/\bX?\d[\d/.:-]*\b/g, ' ')
    .replace(/[^A-Z0-9&' ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return base.split(' ').slice(0, 3).join(' ');
}

const nomCarte = (d, carte) => {
  const nom = d.nomsCartes?.[carte];
  return carte === '?' ? 'Carte' : `Carte …${carte}${nom ? ` (${nom})` : ''}`;
};
const typeCompte = (d, id) => d.comptes.find((c) => c.id === id)?.type || 'courant';
const nomCategorie = (d, id) => d.categories.find((c) => c.id === id)?.nom || 'À classer';

// Calcule tous les indicateurs du mois affiché.
function calculer(d) {
  preparerRegles(d);
  const enCours = d.mois === moisCourant();
  const passe = d.mois < moisCourant();
  const jour = enCours ? new Date().getDate() : passe ? joursDansMois(d.mois) : 0;
  const nbJours = joursDansMois(d.mois);
  const fraction = enCours ? jour / nbJours : passe ? 1 : 0;

  const parCat = Object.fromEntries(d.categories.map((c) => [c.id, 0]));
  const ops = [];
  let aClasser = 0;
  // Les mois passés n'ont souvent pas le détail des paiements carte (la banque ne le transmet plus
  // une fois débité) : le prélèvement du mois suivant compte alors comme dépense du mois.
  const detailCartes = d.operations.some((o) => o.carte && o.date.startsWith(d.mois));
  let cartesSansDetail = 0;
  const debitsCartes = [];
  if (!detailCartes) {
    for (const o of d.operations) {
      if (o.date > `${d.mois}-31` && o.montant < 0 && typeCompte(d, o.compte) !== 'epargne' && categorieDe(o, d) === 'differe') {
        cartesSansDetail -= o.montant;
        debitsCartes.push({ ...o, cat: 'differe', projetNom: null, epargne: false });
      }
    }
  }
  let depenseAClasser = 0;
  for (const o of d.operations) {
    if (!o.date.startsWith(d.mois)) continue;     // début du mois suivant : sert seulement au prélèvement carte
    const epargne = typeCompte(d, o.compte) === 'epargne';
    const projet = o.projet ? d.projets.find((p) => p.id === o.projet) : null;
    const cat = epargne ? null : categorieDe(o, d);
    const commentaire = noteDe(o);
    const x = { ...o, cat, projetNom: projet?.nom || null, epargne, commentaire, tagsListe: tagsDe(o, commentaire) };
    ops.push(x);
    if (epargne || projet) continue;
    if (cat) parCat[cat] -= o.montant;
    else { aClasser++; depenseAClasser -= o.montant; }
  }

  const cats = d.categories.map((c) => ({ ...c, depense: parCat[c.id] || 0 }));
  const budgetes = cats.filter((c) => c.type === 'fixe' || c.type === 'enveloppe');
  const enveloppes = cats.filter((c) => c.type === 'enveloppe');
  const totalBudget = budgetes.reduce((s, c) => s + c.budget, 0);
  // Ce qui n'est pas encore classé et les cartes sans détail comptent aussi : ce sont des dépenses réelles.
  const totalDepense = budgetes.reduce((s, c) => s + Math.max(c.depense, 0), 0) + Math.max(depenseAClasser, 0) + cartesSansDetail;
  const resteEnveloppes = enveloppes.reduce((s, c) => s + Math.max(c.budget - c.depense, 0), 0);
  const joursRestants = enCours ? nbJours - jour + 1 : 0;

  // Disponible = comptes courants − paiements carte pas encore débités (débit différé).
  let courant = 0, epargne = 0;
  for (const c of d.comptes.filter((x) => !x.masque)) {
    if (c.type === 'epargne') epargne += c.solde || 0;
    else courant += c.solde || 0;
  }
  const encoursParCarte = {};
  for (const e of d.encours || []) encoursParCarte[e.carte || '?'] = (encoursParCarte[e.carte || '?'] || 0) + e.montant;
  const encours = Object.values(encoursParCarte).reduce((t, v) => t + v, 0);
  return {
    enCours, passe, jour, nbJours, fraction, cats, ops, aClasser, totalBudget, totalDepense,
    resteEnveloppes, joursRestants, courant, encours, encoursParCarte, epargne,
    revenus: parCat.revenus || 0, depenseAClasser, cartesSansDetail, debitsCartes,
  };
}


// « 45 » → de 45,00 à 45,99 € ; « 45,9 » → de 45,90 à 45,99 € ; « 45,90 » → 45,90 € pile.
// Signe, symbole €, espaces des milliers (« 1 234 ») et point ou virgule acceptés.
function plageMontant(q) {
  const t = q.replace(/[\s\u00a0\u202f€+-]|EUR/g, '');
  const m = /^(\d+)(?:[.,](\d{0,2}))?$/.exec(t);
  if (!m || !/\d/.test(q)) return null;
  const euros = Number(m[1]) * 100, dec = m[2] || '';
  if (dec.length === 2) return [euros + Number(dec), euros + Number(dec)];
  if (dec.length === 1) return [euros + Number(dec) * 10, euros + Number(dec) * 10 + 9];
  return [euros, euros + 99];
}

// Une opération garde sa catégorie ; ses tags (colonne tags + « #mots » du commentaire) permettent
// de regrouper des dépenses de plusieurs catégories (un week-end, un anniversaire…).
const nettoyerTag = (t) => {
  const x = String(t || '').trim().replace(/^#+/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return x ? `#${x}` : '';
};

function tagsDe(o, commentaire) {
  const l = String(o.tags || '').split(' ').filter(Boolean);
  for (const m of String(commentaire || '').match(/#[\p{L}\p{N}_-]+/gu) || []) l.push(nettoyerTag(m));
  l.push(...tagsRegleDe(o));
  return [...new Set(l.filter(Boolean))];
}

const MOIS_EN_LETTRES = /\b(JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE|JANV|FEVR?|AVR|JUIL|SEPT?|OCT|NOV|DEC)\b/g;

// Clé d'une opération récurrente : le commerçant ou l'émetteur, sans dates ni mois (« SALAIRE NOVEMBRE » = « SALAIRE OCTOBRE »).
function cleRecurrence(o) {
  const base = normaliser(o.contrepartie || o.libelle)
    .replace(/\b(PAIEMENT|CB|CARTE|PRLV|SEPA|VIR|VIREMENT|INST|RECU|EMIS|DE|DU|LE|LA|M|MME|MR)\b/g, ' ')
    .replace(MOIS_EN_LETTRES, ' ')
    .replace(/\bX?\d[\d/.:-]*\b/g, ' ').replace(/[^A-Z0-9&' ]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${o.montant > 0 ? '+' : '-'}${base.split(' ').slice(0, 3).join(' ')}`;
}

const mediane = (l) => { const t = [...l].sort((a, b) => a - b); const n = t.length; return n ? (n % 2 ? t[(n - 1) / 2] : (t[n / 2 - 1] + t[n / 2]) / 2) : 0; };

const dateDuMois = (m, jour) => `${m}-${String(Math.min(jour, joursDansMois(m))).padStart(2, '0')}`;

const lendemain = (iso) => { const j = new Date(`${iso}T12:00:00`); j.setDate(j.getDate() + 1); return isoLocal(j); };

const plusJours = (iso, n) => { const j = new Date(`${iso}T12:00:00`); j.setDate(j.getDate() + n); return isoLocal(j); };

// Opérations qui reviennent au moins 2 des 3 derniers mois (hors cartes), avec leur jour et montant habituels.
// Rythmes reconnus : chaque semaine, toutes les 2 semaines, toutes les 4 semaines, chaque mois.
const RYTHMES = { hebdo: [7, 'chaque semaine'], quinzaine: [14, 'toutes les 2 semaines'], '4sem': [28, 'toutes les 4 semaines'], mensuel: [0, 'chaque mois'] };

const nomRythme = (f) => RYTHMES[f || 'mensuel'][1];

// Opérations récurrentes (hors cartes), avec leur rythme, leur montant et leur jour habituels.
//   - rythme régulier (semaine, 2 semaines, 4 semaines) : déduit des écarts entre les opérations
//     des 120 derniers jours (au moins 3 opérations) ;
//   - sinon, mensuel : au moins 2 des 3 derniers mois.
// Une opération qui tombe d'habitude en fin de mois et passe en tout début du mois suivant
// (ou l'inverse) compte pour son mois « normal » : un salaire du 30 versé le 2 reste celui du mois d'avant.
function habitudeDe(jours) {
  const debut = jours.filter((j) => j <= 7).length, fin = jours.filter((j) => j >= 24).length;
  if (!debut && !fin) return null;
  return fin >= debut ? 'fin' : 'debut';
}
const habitudeDuJour = (jour) => (jour >= 24 ? 'fin' : jour <= 7 ? 'debut' : null);
function moisNominal(iso, habitude) {
  const j = Number(iso.slice(8, 10)), m = iso.slice(0, 7);
  if (habitude === 'fin' && j <= 7) return decalerMois(m, -1);
  if (habitude === 'debut' && j >= 24) return decalerMois(m, 1);
  return m;
}
// Jour du mois « continu » : le 2 d'une habitude de fin de mois vaut 32 (→ fin du mois), le 30 d'une habitude de début vaut 0 (→ le 1er).
function jourNominal(iso, habitude) {
  const j = Number(iso.slice(8, 10));
  if (habitude === 'fin' && j <= 7) return joursDansMois(decalerMois(iso.slice(0, 7), -1)) + j;
  if (habitude === 'debut' && j >= 24) return j - joursDansMois(iso.slice(0, 7));
  return j;
}

function detecterRecurrences(ops, d) {
  const m0 = moisCourant(), m1 = decalerMois(m0, 1);
  const prec = [1, 2, 3].map((n) => decalerMois(m0, -n));
  const fenetre = new Set([m0, ...prec, decalerMois(m0, -4)]);
  const courants = new Set(d.comptes.filter((c) => !c.masque && c.type !== 'epargne').map((c) => c.id));
  const depuis120 = plusJours(aujourdhui(), -120);
  const groupes = {};
  for (const o of ops) {
    if (!courants.has(o.compte) || o.carte || o.statut !== 'BOOK' || Math.abs(o.montant) < 500 || o.cat === 'differe') continue;
    const k = cleRecurrence(o);
    const g = (groupes[k] ??= { cle: k, libelle: o.libelle, mois: {}, jours: [], ceMois: 0, avance: 0, avanceDate: null, recentes: [], occ: [] });
    if (o.date_compta >= depuis120) g.recentes.push(o);
    if (fenetre.has(o.date_compta.slice(0, 7))) g.occ.push(o);
  }
  for (const g of Object.values(groupes)) {
    const habitude = habitudeDe(g.occ.map((o) => Number(o.date_compta.slice(8, 10))));
    g.habitude = habitude;
    // Seul un montant habituel (à 25 % près) peut changer de mois : une facture en plus n'est pas une échéance avancée.
    const med = mediane(g.occ.map((o) => o.montant));
    const habituel = (o) => Math.abs(o.montant - med) <= Math.abs(med) * 0.25;
    for (const o of [...g.occ].sort((a, b) => a.date_compta.localeCompare(b.date_compta))) {
      const h = habituel(o) ? habitude : null;
      const m = moisNominal(o.date_compta, h);
      if (m === m0) { g.ceMois += o.montant; continue; }
      if (m === m1) { g.avance += o.montant; g.avanceDate = o.date_compta; continue; }   // versée en avance
      if (!prec.includes(m)) continue;
      g.mois[m] = (g.mois[m] || 0) + o.montant;
      g.jours.push(jourNominal(o.date_compta, h));
      g.libelle = o.libelle;
      g.cat = o.projet ? null : o.cat;
      g.projet = o.projet || null;
    }
    delete g.occ;
  }
  const resultat = [];
  for (const g of Object.values(groupes)) {
    // 1. Rythme régulier ?
    const r = [...g.recentes].sort((a, b) => a.date_compta.localeCompare(b.date_compta));
    if (r.length >= 3) {
      const ecarts = r.slice(1).map((o, i) => Math.round((Date.parse(o.date_compta) - Date.parse(r[i].date_compta)) / 86400000));
      const med = mediane(ecarts);
      const reguliers = ecarts.filter((e) => Math.abs(e - med) <= 2).length >= ecarts.length * 0.75;
      const joursDuMois = r.map((o) => Number(o.date_compta.slice(8, 10)));
      const derive = Math.max(...joursDuMois) - Math.min(...joursDuMois) > 3;   // le jour du mois glisse : pas mensuel
      let frequence = null;
      if (reguliers && med >= 6 && med <= 8) frequence = 'hebdo';
      else if (reguliers && med >= 13 && med <= 15) frequence = 'quinzaine';
      else if (reguliers && med >= 27 && med <= 29 && derive) frequence = '4sem';
      if (frequence) {
        const derniere = r[r.length - 1];
        resultat.push({
          ...g, frequence, periode: RYTHMES[frequence][0], derniere: derniere.date_compta,
          montant: Math.round(mediane(r.slice(-4).map((o) => o.montant))), jour: Number(derniere.date_compta.slice(8, 10)),
          libelle: derniere.libelle, cat: derniere.projet ? null : derniere.cat, projet: derniere.projet || null,
        });
        continue;
      }
    }
    // 2. Sinon, mensuel.
    if (Object.keys(g.mois).length >= 2 && (g.mois[prec[0]] || g.mois[prec[1]])) {
      resultat.push({ ...g, frequence: 'mensuel', montant: Math.round(mediane(Object.values(g.mois))),
        jour: Math.min(31, Math.max(1, Math.round(mediane(g.jours)))) });
    }
  }
  return resultat;
}

// Projets, vus comme des comptes mensuels : chacun est « rechargé » de ce qu'il prévoit de dépenser
// ce mois-ci (échéancier, sinon budget réparti à parts égales sur ses mois), puis débité de ses
// dépenses du mois.
function prevuProjetMois(p, m) {
  if (p.echeancier?.length) return p.echeancier.filter((e) => e.mois === m).reduce((t, e) => t + e.montant, 0);
  if (m < p.debut || m > p.fin) return 0;
  let n = 0;
  for (let x = p.debut; x <= p.fin && n < 60; x = decalerMois(x, 1)) n++;
  return Math.round(p.budget / Math.max(n, 1));
}

// ---------- échéancier ----------
// Échéance : { id, base (clé du libellé bancaire), libelle, montant (signé), jour, frequence, mois (annuel, 1-12), fin (AAAA-MM), depuis }.
const FENETRE_POINTAGE = { mensuel: 10, annuel: 20, hebdo: 3, quinzaine: 5 };
// Dates prévues d'une échéance entre debut et fin (inclus).
function datesEcheance(e, debut, fin) {
  const dates = [];
  const freq = e.frequence || 'mensuel';
  if (freq === 'hebdo' || freq === 'quinzaine') {
    const pas = freq === 'hebdo' ? 7 : 14;
    let d = e.depuis || debut;
    if (d < debut) d = plusJours(d, Math.floor((Date.parse(debut) - Date.parse(d)) / 86400000 / pas) * pas);
    for (let k = 0; k < 200 && d <= fin; k++, d = plusJours(d, pas)) if (d >= debut) dates.push(d);
  } else {
    for (let m = decalerMois(debut.slice(0, 7), -1); m <= fin.slice(0, 7); m = decalerMois(m, 1)) {
      if (freq === 'annuel' && Number(m.slice(5, 7)) !== Number(e.mois)) continue;
      const d = dateDuMois(m, e.jour);
      if (d >= debut && d <= fin) dates.push(d);
    }
  }
  return dates.filter((d) => !e.fin || d.slice(0, 7) <= e.fin);
}
// Rapproche chaque date prévue d'une opération réelle (même libellé, à quelques jours près) :
// une échéance passée en banque, même en avance ou en retard, n'est plus prévue.
function pointerEcheances(echeancier, ops, auj, horizon) {
  const prises = new Set();
  const resultat = [];
  const parBase = {};
  for (const e of echeancier) (parBase[e.base] ??= []).push(e);
  for (const e of echeancier) {
    const fen = FENETRE_POINTAGE[e.frequence || 'mensuel'] || 10;
    const seule = parBase[e.base].length === 1;
    const candidates = ops.filter((o) => cleRecurrence(o) === e.base
      && (seule || Math.abs(o.montant - e.montant) <= Math.abs(e.montant) * 0.5));
    for (const nominale of datesEcheance(e, plusJours(auj, -fen), horizon)) {
      let op = null, ecart = Infinity;
      for (const o of candidates) {
        if (prises.has(o)) continue;
        const j = Math.abs(Date.parse(o.date_compta || o.date) - Date.parse(nominale)) / 86400000;
        if (j <= fen && j < ecart) { op = o; ecart = j; }
      }
      if (op) prises.add(op);
      resultat.push({ e, nominale, op });
    }
  }
  return resultat;
}
// Exception d'une seule échéance : clé « récurrence|date prévue ». La date prévue peut bouger de quelques jours
// (jour recalculé, échéance modifiée) et la récurrence changer de nom (création de l'échéancier) :
// on accepte les autres noms connus et la date la plus proche dans la fenêtre. Chaque exception ne sert qu'une fois.
function trouverException(exceptions, cles, nominale, fenetre, prises = new Set()) {
  let trouvee = null, ecart = Infinity;
  for (const [cle, x] of Object.entries(exceptions || {})) {
    if (prises.has(cle)) continue;
    const i = cle.lastIndexOf('|');
    if (!cles.includes(cle.slice(0, i))) continue;
    const j = Math.abs(Date.parse(cle.slice(i + 1)) - Date.parse(nominale)) / 86400000;
    if (j <= fenetre && (j < ecart || (j === ecart && cle.slice(0, i) === cles[0]))) { trouvee = cle; ecart = j; }
  }
  if (trouvee) prises.add(trouvee);
  return trouvee ? { cle: trouvee, x: exceptions[trouvee] } : null;
}
// Équivalent mensuel d'une échéance (pour les totaux de l'échéancier).
const parMoisEcheance = (e) => ({ annuel: e.montant / 12, hebdo: e.montant * 52 / 12, quinzaine: e.montant * 26 / 12 }[e.frequence] ?? e.montant);
