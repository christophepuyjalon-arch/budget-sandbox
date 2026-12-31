// Charge public/js/outils.js (script classique du navigateur) dans un contexte Node isolé.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const CODE = readFileSync(new URL('../public/js/outils.js', import.meta.url), 'utf8');

// maintenant : date ISO figée, pour les calculs qui dépendent du jour (mois en cours…).
export function chargerOutils(maintenant = '2026-12-15T12:00:00') {
  const fixe = new Date(maintenant).getTime();
  class DateFigee extends Date {
    constructor(...a) { super(...(a.length ? a : [fixe])); }
    static now() { return fixe; }
  }
  const contexte = vm.createContext({ Date: DateFigee, Intl, console });
  vm.runInContext(CODE, contexte, { filename: 'outils.js' });
  // Les déclarations « const » et « function » du script sont lisibles par une expression.
  return new Proxy({}, { get: (_, nom) => vm.runInContext(String(nom), contexte) });
}
