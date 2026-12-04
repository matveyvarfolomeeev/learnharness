'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');

test('legacy answer labels become flat sections and important equations use display math', async () => {
  const { formatTicketAnswer } = await import('../src/ticket-answer.js');
  const equation = String.raw`f'(a)=\lim_{h\to0}\frac{f(a+h)-f(a)}{h}`;
  const outline = [
    '**Формулировка.** Существует производная $A$.',
    '1. **Эквивалентность.** Делим на $h\\ne0$ и получаем $' + equation + '$.',
    '2. **Пример.** Рассмотрим функцию $x^2$.',
  ].join('\n');
  const formatted = formatTicketAnswer(outline);
  assert.deepEqual([...formatted.matchAll(/^### (.+)$/gm)].map(match => match[1]), ['Формулировка', 'Эквивалентность', 'Пример']);
  assert.ok(formatted.includes('\n$$\n' + equation + '.\n$$\n'));
  assert.ok(formatted.includes('$h\\ne0$'));
  assert.ok(formatted.includes('$x^2$'));
  assert.doesNotMatch(formatted, /^[12]\. /m);
  assert.equal(formatTicketAnswer(formatted), formatted);
});

test('existing sections, code, math blocks, list steps and table cells retain their structure', async () => {
  const { formatTicketAnswer } = await import('../src/ticket-answer.js');
  const fenced = [
    '### Доказательство',
    '\x60\x60\x60',
    '1. **Это строка кода.** $a=b+123456789012345678901234567890$',
    '\x60\x60\x60',
    '1. Обычный шаг без подзаголовка.',
    '$$',
    'x = a + b',
    '$$',
    '| $a=b+123456789012345678901234567890$ | пример |',
  ].join('\n');
  assert.equal(formatTicketAnswer(fenced), fenced);
  const inlineCode = 'Фрагмент \x60$long_variable=123456789012345678901234567890$\x60 отмечен как исходник.';
  assert.equal(formatTicketAnswer(inlineCode), inlineCode);
});

test('long official numbers have a short heading and keep the full question accessible', async () => {
  const { ticketHeading } = await import('../src/ticket-answer.js');
  const question = 'Сформулируйте утверждение и докажите его при указанных условиях. '.repeat(3).trim();
  assert.deepEqual(ticketHeading('24. ' + question), { title: 'Билет 24', question });
  assert.deepEqual(ticketHeading('Билет 8'), { title: 'Билет 8' });
});
