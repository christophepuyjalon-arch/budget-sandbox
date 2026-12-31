import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertir, dateAchat, nettoyerLibelle, enCentimes } from '../src/banque.js';

test('montants en centimes', () => {
  assert.equal(enCentimes('12.34'), 1234);
  assert.equal(enCentimes('12,3'), 1230);
  assert.equal(enCentimes(undefined), 0);
});

test('date d’achat « FACT jjmmaa » des cartes à débit différé', () => {
  assert.equal(dateAchat(['CB SPEEDY FACT 290926'], '2026-10-05'), '2026-09-29');
  assert.equal(dateAchat(['CB SPEEDY FACT 290926'], '2027-03-05'), null, 'trop ancienne : ignorée');
  assert.equal(dateAchat(['SANS DATE'], '2026-10-05'), null);
});

test('libellé : numéro de carte extrait, codes retirés', () => {
  assert.deepEqual(nettoyerLibelle('SPEEDY000000296   342031******5'), { texte: 'SPEEDY', carte: '5' });
  assert.deepEqual(nettoyerLibelle('CB AMAZON FACT 121126 4970****1234'), { texte: 'CB AMAZON', carte: '1234' });
});

test('conversion : sens, statut carte (AVNR), date d’achat, identifiant stable', async () => {
  const brut = [
    { entry_reference: 'A1', transaction_amount: { amount: '42.50' }, credit_debit_indicator: 'DBIT', booking_date: '2026-11-03', remittance_information: ['PRLV EDF'], status: 'BOOK' },
    { transaction_amount: { amount: '19.99' }, credit_debit_indicator: 'DBIT', transaction_date: '2026-12-05', remittance_information: ['CB SPEEDY FACT 281126 342031******5'], status: 'OTHR' },
    { transaction_amount: { amount: '19.99' }, credit_debit_indicator: 'DBIT', transaction_date: '2026-12-05', remittance_information: ['CB SPEEDY FACT 281126 342031******5'], status: 'OTHR' },
    { entry_reference: 'S1', transaction_amount: { amount: '4200' }, credit_debit_indicator: 'CRDT', booking_date: '2026-12-01', remittance_information: ['VIR SALAIRE'], debtor: { name: 'EMPLOYEUR' } },
  ];
  const ops = await convertir('c1', brut);
  assert.equal(ops[0].montant, -4250);
  assert.equal(ops[0].id, 'c1:A1');
  assert.equal(ops[1].statut, 'AVNR');
  assert.equal(ops[1].date, '2026-11-28');
  assert.equal(ops[1].carte, '5');
  assert.notEqual(ops[1].id, ops[2].id, 'deux achats identiques gardent deux identifiants');
  assert.deepEqual((await convertir('c1', brut)).map((x) => x.id), ops.map((x) => x.id), 'identifiants stables d’une synchro à l’autre');
  assert.equal(ops[3].montant, 420000);
  assert.equal(ops[3].contrepartie, 'EMPLOYEUR');
});
