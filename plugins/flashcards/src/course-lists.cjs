'use strict';

function listKind(line) {
  if (!/^(?:список|перечень|вопросы\s+на)(?:\s|$)/iu.test(line)) return;
  if (/дополнительн/iu.test(line)) return 'extra';
  if (/формулиров|определени/iu.test(line)) return 'formulations';
  if (/доказательств/iu.test(line)) return 'proofs';
}

function readCourseLists(documents) {
  const proofs = new Set(), formulations = new Set();
  for (const { markdown } of documents) {
    let kind, rows = [];
    function finish() {
      if (kind === 'proofs' || kind === 'formulations') {
        const collection = kind === 'proofs' ? proofs : formulations;
        for (const [index, lines] of rows.entries()) {
          const number = index + 1;
          const prefix = kind === 'formulations' ? 'Ф' + number : String(number);
          const title = lines.join('\n')
            .replace(/(?<=\p{L})-\n(?=\p{Ll})/gu, '')
            .replace(/\s+/g, ' ').trim();
          collection.add(prefix + '. ' + title);
        }
      }
      kind = undefined;
      rows = [];
    }
    for (const raw of markdown.split(/\r?\n/)) {
      const line = raw.trim().replace(/^#{1,6}\s+/, '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      if (!line || /^--- Page \d+ ---$|^\d+$/.test(line)) continue;
      const heading = listKind(line);
      if (heading) {
        finish();
        kind = heading;
        continue;
      }
      if (!kind || kind === 'extra') continue;
      if (/^(?:часть\s+[IVX\d]+|коллоквиум\s+\d+|математический анализ\s*[-–]\s*\d)/iu.test(line)) {
        if (rows.length) finish();
        continue;
      }
      const numbered = /^(\d{1,3})[.)]\s+(\S.*)$/.exec(line);
      if (numbered) {
        if (Number(numbered[1]) !== rows.length + 1) {
          finish();
          continue;
        }
        rows.push([numbered[2]]);
      } else if (rows.length && !/^Страница\s+\d+/iu.test(line)) {
        rows.at(-1).push(line);
      }
    }
    finish();
  }
  return { proofs: [...proofs], formulations: [...formulations] };
}

function numberedFormulation(text) {
  return /^\s*(?:#{1,6}\s+)?Ф\s*(\d{1,3})(?=[\s.:-])/iu.exec(text)?.[1];
}

module.exports = { readCourseLists, numberedFormulation };
