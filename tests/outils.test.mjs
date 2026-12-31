import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargerOutils } from './charger-outils.mjs';

const o = chargerOutils();
// Les objets venant du contexte isolé ont d'autres prototypes : on compare leur contenu.
const pareil = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);

test('dates : changement d’année et mois de février', () => {
  assert.equal(o.decalerMois('2026-12', 1), '2027-01');
  assert.equal(o.decalerMois('2027-01', -1), '2026-12');
  assert.equal(o.decalerMois('2026-01', -13), '2024-12');
  assert.equal(o.joursDansMois('2028-02'), 29);
  assert.equal(o.joursDansMois('2027-02'), 28);
  assert.equal(o.moisCourant(), '2026-12');
});

test('texte : majuscules, accents et ponctuation', () => {
  assert.equal(o.normaliser('  Aroma-Zone  été '), 'AROMA-ZONE ETE');
  assert.equal(o.sansPonctuation('PPG*N LAB'), 'PPG N LAB');
});

test('recherche par montant', () => {
  pareil(o.plageMontant('45'), [4500, 4599]);
  pareil(o.plageMontant('45,9'), [4590, 4599]);
  pareil(o.plageMontant('45.90'), [4590, 4590]);
  pareil(o.plageMontant('-45 €'), [4500, 4599]);
  pareil(o.plageMontant('1 234,56'), [123456, 123456]);
  assert.equal(o.plageMontant('IZA'), null);
  assert.equal(o.plageMontant('45 COURSES'), null);
});

test('tags : nettoyage', () => {
  assert.equal(o.nettoyerTag('Noël 2026'), '#noel-2026');
  assert.equal(o.nettoyerTag('##Été'), '#ete');
  assert.equal(o.nettoyerTag('  '), '');
});

const donneesBase = () => ({
  mois: '2026-11',
  categories: [
    { id: 'courses', nom: 'Courses', type: 'enveloppe', budget: 160000 },
    { id: 'shopping', nom: 'Shopping', type: 'enveloppe', budget: 94000 },
    { id: 'transports', nom: 'Transports', type: 'fixe', budget: 24000 },
    { id: 'revenus', nom: 'Revenus', type: 'hors', budget: 0 },
  ],
  regles: [
    { id: 'r1', motif: 'CARREFOUR', categorie: 'courses', source: 'defaut' },
    { id: 'r2', motif: 'PPG*N LAB', categorie: 'shopping', source: 'perso' },
    { id: 'r3', motif: 'TESTEUR', categorie: 'transports', montant: 52000, note: 'Loyer garage', source: 'perso' },
    { id: 'r4', motif: 'TOTAL', categorie: '', tags: '#voiture', source: 'perso' },
    { id: 'r5', motif: 'AVIA', categorie: 'transports', tags: '#voiture #essence', source: 'perso' },
  ],
  comptes: [{ id: 'c1', type: 'courant', solde: 100000 }, { id: 'e1', type: 'epargne', solde: 500000 }],
  projets: [{ id: 'ski', nom: 'Ski' }],
  operations: [],
  encours: [],
});

test('règles : catégorie, ponctuation, pluriel, montant exact', () => {
  const d = donneesBase();
  o.preparerRegles(d);
  const op = (libelle, montant = -1000, extra = {}) => ({ libelle, montant, ...extra });
  assert.equal(o.categorieDe(op('PAIEMENT CB CARREFOURS MARKET'), d), 'courses');
  assert.equal(o.categorieDe(op('PPG N LAB PARIS'), d), 'shopping');
  assert.equal(o.categorieDe(op('VIR TESTEUR JEAN', -52000), d), 'transports');
  assert.equal(o.categorieDe(op('VIR TESTEUR JEAN', -22000), d), null, 'autre montant : la règle ne vaut pas');
  assert.equal(o.categorieDe(op('CARREFOUR', -1000, { categorie: 'shopping' }), d), 'shopping', 'le choix manuel gagne');
  assert.equal(o.categorieDe(op('VIREMENT RECU', 420000), d), 'revenus');
  assert.equal(o.categorieDe(op('XCARREFOURX'), d), null, 'le motif doit être un mot entier');
});

test('règles : commentaire et tags (toutes les règles qui correspondent)', () => {
  const d = donneesBase();
  o.preparerRegles(d);
  assert.equal(o.noteDe({ libelle: 'VIR TESTEUR', montant: -52000 }), 'Loyer garage');
  assert.equal(o.noteDe({ libelle: 'VIR TESTEUR', montant: -52000, note: 'Autre' }), 'Autre');
  const station = { libelle: 'TOTAL ACCESS AVIA', montant: -6000, tags: '#vacances' };
  pareil([...o.tagsDe(station, 'plein #autoroute')].sort(), ['#autoroute', '#essence', '#vacances', '#voiture']);
  assert.equal(o.categorieDe({ libelle: 'TOTAL ENERGIES', montant: -6000 }, d), null, 'règle « tag seulement » : pas de catégorie');
});

test('motif proposé pour une règle', () => {
  assert.equal(o.motifPropose({ libelle: 'PAIEMENT CB AMAZON PAYMENTS 12/11' }), 'AMAZON PAYMENTS');
});

test('récurrences : clé indépendante du mois, rythmes hebdo et mensuel', () => {
  assert.equal(o.cleRecurrence({ libelle: 'VIR SALAIRE NOVEMBRE', montant: 1 }), o.cleRecurrence({ libelle: 'VIR SALAIRE OCTOBRE', montant: 1 }));
  const d = donneesBase();
  const ops = [];
  for (const m of ['2026-09', '2026-10', '2026-11']) ops.push({ compte: 'c1', libelle: 'PRLV SEPA EDF', montant: -9000, statut: 'BOOK', date: `${m}-05`, date_compta: `${m}-05`, cat: 'courses' });
  for (let j = new Date('2026-08-20T12:00:00'); j <= new Date('2026-12-10T12:00:00'); j.setDate(j.getDate() + 7)) {
    const iso = j.toISOString().slice(0, 10);
    ops.push({ compte: 'c1', libelle: 'VIR INST IZA MENAGE', montant: -6000, statut: 'BOOK', date: iso, date_compta: iso });
  }
  const r = Object.fromEntries(o.detecterRecurrences(ops, d).map((x) => [x.libelle, x]));
  assert.equal(r['PRLV SEPA EDF'].frequence, 'mensuel');
  assert.equal(r['PRLV SEPA EDF'].jour, 5);
  assert.equal(r['PRLV SEPA EDF'].montant, -9000);
  assert.equal(r['VIR INST IZA MENAGE'].frequence, 'hebdo');
});

test('projets : répartition mensuelle et échéancier', () => {
  const p = { budget: 400000, debut: '2026-09', fin: '2026-12' };
  assert.equal(o.prevuProjetMois(p, '2026-10'), 100000);
  assert.equal(o.prevuProjetMois(p, '2027-01'), 0);
  const ech = { budget: 400000, debut: '2026-05', fin: '2026-08', echeancier: [{ mois: '2026-05', montant: 150000 }, { mois: '2026-08', montant: 250000 }] };
  assert.equal(o.prevuProjetMois(ech, '2026-05'), 150000);
  assert.equal(o.prevuProjetMois(ech, '2026-06'), 0);
});

test('calcul du mois : dépenses par catégorie, à classer, projets et épargne à part', () => {
  const d = donneesBase();
  d.operations = [
    { id: 1, compte: 'c1', date: '2026-11-03', montant: -5000, libelle: 'CARREFOUR' },
    { id: 2, compte: 'c1', date: '2026-11-04', montant: -2000, libelle: 'INCONNU' },
    { id: 3, compte: 'c1', date: '2026-11-05', montant: -30000, libelle: 'SKISET', projet: 'ski' },
    { id: 4, compte: 'e1', date: '2026-11-06', montant: -10000, libelle: 'CARREFOUR' },
    { id: 5, compte: 'c1', date: '2026-12-02', montant: -999, libelle: 'CARREFOUR' },
  ];
  const k = o.calculer(d);
  assert.equal(k.ops.length, 4, 'le début du mois suivant ne compte pas');
  assert.equal(k.cats.find((c) => c.id === 'courses').depense, 5000);
  assert.equal(k.aClasser, 1);
  assert.equal(k.depenseAClasser, 2000);
  assert.equal(k.totalDepense, 7000, 'projet et épargne exclus');
  assert.equal(k.epargne, 500000);
});

test('récurrences : salaire de fin de mois versé en retard, ou en avance', () => {
  const d = donneesBase();
  const sal = (date) => ({ compte: 'c1', libelle: 'VIR SALAIRE ACME', montant: 320000, statut: 'BOOK', date, date_compta: date, cat: 'revenus' });
  // Fin de mois, celui de novembre versé le 1er décembre : il compte pour novembre, décembre reste attendu.
  let r = o.detecterRecurrences([sal('2026-09-29'), sal('2026-10-30'), sal('2026-12-01')], d)[0];
  assert.equal(r.frequence, 'mensuel');
  assert.equal(r.ceMois, 0, 'le salaire de décembre est encore attendu');
  assert.ok(r.jour >= 29, `jour de fin de mois (${r.jour})`);
  assert.equal(r.montant, 320000, 'un seul salaire par mois');
  // Le 31 décembre : celui de décembre est arrivé le 30.
  const o31 = chargerOutils('2026-12-31T12:00:00');
  r = o31.detecterRecurrences([sal('2026-09-29'), sal('2026-10-30'), sal('2026-12-01'), sal('2026-12-30')], d)[0];
  assert.equal(r.ceMois, 320000);
  assert.equal(r.avance, 0);
  // Salaire du 1er versé en avance le 30 décembre : il compte pour janvier.
  r = o31.detecterRecurrences([sal('2026-10-01'), sal('2026-11-02'), sal('2026-12-01'), sal('2026-12-30')], d)[0];
  assert.equal(r.ceMois, 320000);
  assert.equal(r.avance, 320000, 'janvier déjà reçu');
  assert.ok(r.jour <= 2, `jour de début de mois (${r.jour})`);
  assert.equal(o31.moisNominal('2027-01-02', 'fin'), '2026-12');
});

test('récurrences : une facture en plus n’est pas une échéance avancée', () => {
  const o31 = chargerOutils('2026-12-31T12:00:00');
  const edf = (date, montant = -9000) => ({ compte: 'c1', libelle: 'PRLV SEPA EDF', montant, statut: 'BOOK', date, date_compta: date });
  const r = o31.detecterRecurrences([edf('2026-10-05'), edf('2026-11-05'), edf('2026-12-04'), edf('2026-12-27', -31000)], donneesBase())[0];
  assert.equal(r.avance, 0, 'la régularisation du 27 ne remplace pas l’échéance de janvier');
});

test('échéancier : dates prévues et pointage à quelques jours près', () => {
  const o31 = chargerOutils('2026-12-31T12:00:00');
  const sal = { id: 's', base: '+SALAIRE ACME', libelle: 'Salaire', montant: 320000, jour: 30, frequence: 'mensuel' };
  pareil(o31.datesEcheance(sal, '2026-12-21', '2027-03-10'), ['2026-12-30', '2027-01-30', '2027-02-28']);
  const imp = { ...sal, id: 'i', jour: 15, frequence: 'mensuel', fin: '2027-01' };
  assert.equal(o31.datesEcheance(imp, '2026-12-01', '2027-06-30').length, 2, 'arrêt après la date de fin');
  const tf = { ...sal, id: 't', frequence: 'annuel', mois: 10, jour: 15 };
  pareil(o31.datesEcheance(tf, '2026-12-01', '2027-12-31'), ['2027-10-15']);
  // Salaire de janvier versé le 29 décembre : pointé, donc plus prévu.
  const ops = [{ libelle: 'VIR SALAIRE ACME', montant: 318000, date: '2026-12-29', date_compta: '2026-12-29' },
    { libelle: 'VIR SALAIRE ACME', montant: 320000, date: '2026-11-28', date_compta: '2026-11-28' }];
  sal.base = o31.cleRecurrence(ops[0]);
  const p = o31.pointerEcheances([sal], ops, '2026-12-31', '2027-02-10');
  pareil(p.map((x) => [x.nominale, !!x.op]), [['2026-12-30', true], ['2027-01-30', false]]);
});

test('exception d’une échéance : retrouvée malgré un nouveau nom ou une date voisine', () => {
  const ex = { 'salaire-acme|2027-01-28': { saute: true }, 'e:42|2027-03-02': { montant: -9000 } };
  // Échéancier créé après coup : l'exception porte encore le nom de la détection (e.base).
  pareil(o.trouverException(ex, ['e:1', 'salaire-acme'], '2027-01-28', 10)?.cle, 'salaire-acme|2027-01-28');
  // Jour recalculé (le 30 au lieu du 28) : toujours la même échéance.
  pareil(o.trouverException(ex, ['salaire-acme'], '2027-01-30', 10)?.x, { saute: true });
  // Le mois suivant n'est pas concerné, ni une autre récurrence.
  pareil(o.trouverException(ex, ['salaire-acme'], '2027-02-28', 10), null);
  pareil(o.trouverException(ex, ['autre'], '2027-01-28', 10), null);
  // Une exception ne sert qu'une fois.
  const prises = new Set();
  assert.ok(o.trouverException(ex, ['e:42'], '2027-03-01', 3, prises));
  pareil(o.trouverException(ex, ['e:42'], '2027-03-04', 3, prises), null);
});
