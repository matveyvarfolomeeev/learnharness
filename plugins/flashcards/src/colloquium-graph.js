export async function importColloquiumGraph(ctx, id) {
  const source = await ctx.call('colloquium-graph-source', { id });
  if (source.imported) return { project: source.projectName, alreadyImported: true };

  // The core Flashcards view uses the same admitted import as «Extract files».
  const form = new FormData();
  form.set('files', new File([source.markdown], source.filename, { type: 'text/markdown' }));
  if (source.projectId) form.set('projectId', source.projectId);
  const response = await fetch('/api/graph/import', { method: 'POST', body: form });
  const result = await response.json();
  const outcome = result.results?.[0];
  if (!response.ok || !outcome?.ok) {
    const partial = outcome?.stats;
    const prefix = outcome?.outcome === 'partial' || partial?.nodes || partial?.chains ? 'Часть материала уже перенесена. ' : '';
    throw new Error(prefix + (outcome?.error || result.error || 'Не удалось перенести материал в граф.'));
  }

  await ctx.call('colloquium-graph-imported', { id, fingerprint: source.fingerprint });
  return { project: source.projectName, nodes: outcome.stats.nodes, chains: outcome.stats.chains };
}
