'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');

const source = {
  filename: 'Коллоквиум · fixture.md', markdown: '# Теория\n\nФормулировка.',
  projectId: 'math', projectName: 'Математический анализ', fingerprint: 'fixture-fingerprint',
};

test('colloquium submits the source through native notes import in the chosen project', async t => {
  const { importColloquiumGraph } = await import('../src/colloquium-graph.js');
  const calls = [];
  const ctx = { async call(operation, input) {
    calls.push([operation, input]);
    return operation === 'colloquium-graph-source' ? source : { saved: true };
  } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/graph/import');
    assert.equal(init.method, 'POST');
    assert.equal(init.body.get('projectId'), source.projectId);
    const file = init.body.get('files');
    assert.equal(file.name, source.filename);
    assert.equal(await file.text(), source.markdown);
    return Response.json({ results: [{ ok: true, stats: { nodes: 3, chains: 2 } }] });
  });
  assert.deepEqual(await importColloquiumGraph(ctx, 'exam'), { project: source.projectName, nodes: 3, chains: 2 });
  assert.deepEqual(calls, [
    ['colloquium-graph-source', { id: 'exam' }],
    ['colloquium-graph-imported', { id: 'exam', fingerprint: source.fingerprint }],
  ]);
});

test('unchanged theory skips import and an incomplete extraction cannot mark the source synced', async t => {
  const { importColloquiumGraph } = await import('../src/colloquium-graph.js');
  const calls = [];
  let imported = true;
  const ctx = { async call(operation) {
    calls.push(operation);
    return { ...source, imported };
  } };
  const upload = t.mock.method(globalThis, 'fetch', async () => Response.json({
    results: [{ ok: false, outcome: 'partial', stats: { nodes: 1, chains: 0 }, error: 'Extraction interrupted.' }],
  }));
  assert.deepEqual(await importColloquiumGraph(ctx, 'exam'), { project: source.projectName, alreadyImported: true });
  assert.equal(upload.mock.callCount(), 0);
  imported = false;
  await assert.rejects(importColloquiumGraph(ctx, 'exam'), /Часть материала уже перенесена/);
  assert.deepEqual(calls, ['colloquium-graph-source', 'colloquium-graph-source']);
});
