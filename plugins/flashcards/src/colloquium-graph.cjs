'use strict';
const { createHash } = require('node:crypto');

function labelPart(value) {
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

function graphSource(state, record, projects) {
  const project = projects.find(candidate => candidate.id === record.projectId);
  const title = project ? project.name + ' — ' + record.name : record.name;
  const filename = (labelPart(record.name) || 'Коллоквиум') + ' · ' + record.id.slice(0, 8) + '.md';
  const deck = state.decks.find(candidate => candidate.id === record.formulationDeckId);
  const formulations = (deck?.propositionIds ?? []).flatMap(id => {
    const target = state.propositions[id];
    const cue = target?.cues.find(candidate => !candidate.deleted);
    const statement = (target?.statement || cue?.answer || '').trim();
    return statement ? ['### ' + target.name + '\n\n' + statement] : [];
  });
  const proofs = record.tickets.flatMap(ticket => {
    if (!ticket.outline) return [];
    // Examples of calculations belong in the ticket itself. Keep statements,
    // assumptions and reasoning, including counterexamples to a theorem.
    const outline = ticket.outline.split(/(?=^ {0,3}#{1,6}\s)/m)
      .filter(section => !/^ {0,3}#{1,6}\s+Примеры?\s+(?:вычислен|решени|по определению)/iu.test(section))
      .join('').trim();
    return outline ? [outline] : [];
  });
  const sections = [];
  if (formulations.length) sections.push('## Определения и формулировки\n\n' + formulations.join('\n\n'));
  if (proofs.length) sections.push('## Доказательства и методы рассуждения\n\n' + proofs.join('\n\n---\n\n'));
  if (!sections.length) return null;
  const markdown = '# ' + title.replace(/\s+/g, ' ') + '\n\n' + sections.join('\n\n');
  const projectId = project?.id ?? null;
  const fingerprint = createHash('sha256').update(JSON.stringify([filename, projectId, sections])).digest('hex');
  return { filename, markdown, projectId, projectName: project?.name ?? 'Без проекта', fingerprint };
}

function registerGraphImport({ ctx, register, store, change, exam, projects }) {
  const notesSources = () => ctx.learning.readGraphFile?.('sources.json') ?? [];
  const hasSource = filename => notesSources().some(source => source.filePath === filename);
  const currentSource = id => graphSource(store.get(), exam(store.get(), id), projects());
  register('colloquium-graph-source', ({ id }) => {
    const source = currentSource(id);
    if (!source) throw new Error('В подготовке пока нет готовых формулировок или доказательств.');
    const saved = exam(store.get(), id).graphImport;
    return { ...source, imported: saved?.fingerprint === source.fingerprint && hasSource(source.filename) };
  });
  register('colloquium-graph-imported', ({ id, fingerprint }) => {
    const source = currentSource(id);
    if (!source || fingerprint !== source.fingerprint || !hasSource(source.filename)) return { saved: false };
    change(state => { exam(state, id).graphImport = { fingerprint }; });
    return { saved: true };
  });
}

module.exports = { graphSource, registerGraphImport };
