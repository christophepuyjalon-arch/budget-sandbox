// Sauvegarde du travail de classement : tout ce que la banque ne peut pas renvoyer.
// Une copie automatique par mois (12 gardées), téléchargeable et restaurable depuis les Réglages.
// Les opérations elles-mêmes n'y sont pas : la banque les renvoie à la prochaine connexion.

const REGLAGES = ['livret', 'prevision', 'tresorerie', 'cartes'];
const GARDER = 12;

export async function creerSauvegarde(env) {
  const [categories, regles, projets, comptes, reglages, operations] = await env.DB.batch([
    env.DB.prepare('SELECT id, nom, type, budget, ordre FROM categories ORDER BY ordre'),
    env.DB.prepare("SELECT id, motif, categorie, note, tags, montant, cree FROM regles WHERE source = 'perso'"),
    env.DB.prepare('SELECT id, nom, budget, debut, fin, motif, archive, echeancier, cree FROM projets'),
    env.DB.prepare('SELECT id, nom, type, masque, jour_debit FROM comptes'),
    env.DB.prepare(`SELECT cle, valeur FROM reglages WHERE cle IN (${REGLAGES.map(() => '?').join(', ')})`).bind(...REGLAGES),
    env.DB.prepare(`SELECT id, categorie, projet, note, tags FROM operations
      WHERE categorie IS NOT NULL OR projet IS NOT NULL OR note IS NOT NULL OR tags IS NOT NULL`),
  ]);
  return {
    application: 'budget', format: 1, date: new Date().toISOString(),
    categories: categories.results, regles: regles.results, projets: projets.results, comptes: comptes.results,
    reglages: Object.fromEntries(reglages.results.map((r) => [r.cle, JSON.parse(r.valeur)])),
    operations: operations.results,
  };
}

// Appelée à chaque synchro planifiée : une sauvegarde par mois, la première synchro du mois.
export async function sauvegardeMensuelle(env) {
  const mois = new Date().toISOString().slice(0, 7);
  if (await env.DB.prepare('SELECT 1 FROM sauvegardes WHERE id = ?').bind(mois).first()) return;
  const s = await creerSauvegarde(env);
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO sauvegardes (id, date, contenu) VALUES (?, ?, ?)').bind(mois, s.date, JSON.stringify(s)),
    env.DB.prepare(`DELETE FROM sauvegardes WHERE id NOT IN (SELECT id FROM sauvegardes ORDER BY id DESC LIMIT ${GARDER})`),
  ]);
}

export async function listerSauvegardes(env) {
  const r = await env.DB.prepare('SELECT id, date, length(contenu) AS taille FROM sauvegardes ORDER BY id DESC').all();
  return r.results;
}

export async function lireSauvegarde(env, id) {
  const r = await env.DB.prepare('SELECT contenu FROM sauvegardes WHERE id = ?').bind(id).first();
  return r ? JSON.parse(r.contenu) : null;
}

// Remet catégories, règles personnelles, projets et réglages dans l'état de la sauvegarde, et
// reprend les choix faits à la main sur les opérations qu'elle contient. Les opérations arrivées
// depuis gardent leur classement.
export function verifierSauvegarde(s) {
  if (s?.application !== 'budget' || s.format !== 1 || !Array.isArray(s.categories) || !s.categories.length) {
    throw new Error('Ce fichier n’est pas une sauvegarde de Budget.');
  }
}
export async function restaurer(env, s) {
  verifierSauvegarde(s);
  const db = env.DB;
  const texte = (v, max = 200) => (v == null || v === '' ? null : String(v).slice(0, max));
  const entier = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
  const ops = [
    db.prepare('DELETE FROM categories'),
    ...s.categories.map((c, i) => db.prepare('INSERT INTO categories (id, nom, type, budget, ordre) VALUES (?, ?, ?, ?, ?)')
      .bind(String(c.id), texte(c.nom, 40) || 'Catégorie', ['fixe', 'enveloppe', 'suivi', 'hors'].includes(c.type) ? c.type : 'suivi', entier(c.budget) || 0, i)),
    db.prepare("DELETE FROM regles WHERE source = 'perso'"),
    ...(s.regles || []).map((r) => db.prepare("INSERT INTO regles (id, motif, categorie, note, tags, montant, source, cree) VALUES (?, ?, ?, ?, ?, ?, 'perso', ?)")
      .bind(String(r.id), texte(r.motif, 60) || '?', r.categorie || '', texte(r.note), texte(r.tags), entier(r.montant), r.cree || new Date().toISOString())),
    db.prepare('DELETE FROM projets'),
    ...(s.projets || []).map((p) => db.prepare('INSERT INTO projets (id, nom, budget, debut, fin, motif, archive, echeancier, cree) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(String(p.id), texte(p.nom, 60) || 'Projet', entier(p.budget) || 0, String(p.debut), String(p.fin), texte(p.motif, 60), p.archive ? 1 : 0,
        p.echeancier == null ? null : (typeof p.echeancier === 'string' ? p.echeancier : JSON.stringify(p.echeancier)), p.cree || new Date().toISOString())),
    ...Object.entries(s.reglages || {}).filter(([cle]) => REGLAGES.includes(cle)).map(([cle, v]) =>
      db.prepare('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur').bind(cle, JSON.stringify(v))),
    ...(s.comptes || []).map((c) => db.prepare('UPDATE comptes SET nom = ?, type = ?, masque = ?, jour_debit = ? WHERE id = ?')
      .bind(texte(c.nom, 60) || 'Compte', ['courant', 'carte', 'epargne'].includes(c.type) ? c.type : 'courant', c.masque ? 1 : 0, entier(c.jour_debit), String(c.id))),
  ];
  // Choix manuels des opérations : par paquets, en une instruction chacun.
  const liste = (s.operations || []).map((o) => ({ id: String(o.id), c: o.categorie ?? null, p: o.projet ?? null, n: texte(o.note), t: texte(o.tags) }));
  for (let i = 0; i < liste.length; i += 2000) {
    ops.push(db.prepare(`UPDATE operations SET categorie = s.c, projet = s.p, note = s.n, tags = s.t
      FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.c') AS c, json_extract(value, '$.p') AS p,
                   json_extract(value, '$.n') AS n, json_extract(value, '$.t') AS t FROM json_each(?)) AS s
      WHERE operations.id = s.id`).bind(JSON.stringify(liste.slice(i, i + 2000))));
  }
  await db.batch(ops);
  return { categories: s.categories.length, regles: (s.regles || []).length, projets: (s.projets || []).length, operations: liste.length };
}
