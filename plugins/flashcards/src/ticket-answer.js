const codeFence = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const namedListItem = /^ {0,3}\d{1,3}[.)]\s+\*\*([^*\n]{1,100})\*\*[.:]?(?:\s+(.*)|$)/;
const namedParagraph = /^\*\*([^*\n]{1,100}[.:])\*\*(?:\s+(.*)|$)/;
const namedParagraphWithColon = /^\*\*([^*\n]{1,100})\*\*:(?:\s+(.*)|$)/;

function displayLongEquations(line) {
  // Leave Markdown containers intact. The saved labelled list items are
  // handled as ordinary prose after their labels become headings.
  if (/^(?:\s{4}| {0,3}\|| {0,3}(?:[-+*]|\d+[.)]|>|#{1,6})\s)|\]\(|\*\*|\$\$/.test(line)) return line;
  const inline = /(`+)[^\n]*?\1|(?<![\\$])\$(?!\$)([^$\n]+?)(?<!\\)\$(?!\$)([.,;:]?)|\\\((.+?)\\\)([.,;:]?)/g;
  return line.replace(inline, (token, code, dollars, punctuation, parentheses, trailing) => {
    if (code) return token;
    const equation = (dollars ?? parentheses).trim();
    if (equation.length < 28 || !/[=<>]|\\(?:lim|frac|to|le|ge)\b/.test(equation)) return token;
    return '\n\n$$\n' + equation + (punctuation || trailing || '') + '\n$$\n\n';
  });
}

/** Improve saved layouts at presentation time. The stored reference answer
 * and its math remain available to grading, unchanged by the reading view. */
export function formatTicketAnswer(outline) {
  const hasHeadings = /^ {0,3}#{1,6}\s+\S/m.test(outline);
  let fence, mathDelimiter;
  return outline.split(/\r?\n/).map(line => {
    const marker = codeFence.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      return line;
    }
    if (mathDelimiter) {
      if (line.trim() === mathDelimiter) mathDelimiter = undefined;
      return line;
    }
    if (marker) { fence = marker[1]; return line; }
    if (line.trim() === '$$' || line.trim() === '\\[') {
      mathDelimiter = line.trim() === '$$' ? '$$' : '\\]';
      return line;
    }
    if (!hasHeadings) {
      const match = namedListItem.exec(line) ?? namedParagraph.exec(line) ?? namedParagraphWithColon.exec(line);
      if (match) {
        const heading = match[1].trim().replace(/[.:]$/, '');
        const body = match[2] ?? '';
        return '\n### ' + heading + (body ? '\n\n' + displayLongEquations(body) : '') + '\n';
      }
    }
    return displayLongEquations(line);
  }).join('\n').trim();
}

export function ticketHeading(title) {
  const numbered = /^(?:№\s*)?(\d{1,3})[.)]\s+([\s\S]+)$/.exec(title);
  return title.length > 150 && numbered
    ? { title: 'Билет ' + numbered[1], question: numbered[2] }
    : { title };
}
