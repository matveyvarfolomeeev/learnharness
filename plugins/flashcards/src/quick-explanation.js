export function explanationButton({ ctx, parent, layout, source, signal, button, markdown, label, title }) {
  const triggerSlot = document.createElement('span');
  parent.append(triggerSlot);
  let panel, input, showPanel;
  return button(triggerSlot, label, () => {
    if (!panel) {
      panel = document.createElement('aside');
      panel.className = 'fc-explainer';
      panel.setAttribute('aria-label', title);
      layout.append(panel);
      signal.addEventListener('abort', () => panel.remove(), { once: true });
      const heading = document.createElement('h3');
      heading.textContent = title;
      const header = document.createElement('div');
      header.className = 'fc-explainer-heading';
      header.append(heading);
      const close = () => {
        panel.hidden = true;
        triggerSlot.querySelector('button')?.focus({ preventScroll: true });
      };
      button(header, 'Закрыть', close, signal, { variant: 'ghost' });
      const history = [];
      const log = document.createElement('div');
      log.className = 'fc-explainer-log';
      log.setAttribute('role', 'log');
      log.setAttribute('aria-label', 'Ответы по теме');
      const status = document.createElement('p');
      status.className = 'fc-review-meta';
      status.setAttribute('role', 'status');
      const error = document.createElement('p');
      error.className = 'fc-error';
      error.setAttribute('role', 'alert');
      const actions = document.createElement('div');
      actions.className = 'fc-actions';
      input = document.createElement('textarea');
      input.className = 'fc-input';
      input.rows = 2; input.maxLength = 4000;
      input.placeholder = 'Что осталось непонятно?';
      input.setAttribute('aria-label', 'Уточняющий вопрос');
      let pending = false;
      const submit = async question => {
        question = question.trim();
        if (!question || pending || signal.aborted) return;
        pending = true;
        send.update({ disabled: true });
        quick.update({ disabled: true });
        error.textContent = ''; status.textContent = 'Готовлю короткий ответ…';
        try {
          const result = await ctx.call('colloquium-explain', { ...source, history: history.slice(-6), question });
          if (signal.aborted) return;
          history.push({ question, answer: result.answer });
          const exchange = document.createElement('div');
          exchange.className = 'fc-explainer-exchange';
          const asked = document.createElement('p');
          asked.className = 'fc-explainer-question'; asked.textContent = question;
          exchange.append(asked);
          markdown(exchange, result.answer, signal);
          log.append(exchange);
          log.scrollTop = log.scrollHeight;
          if (input.value.trim() === question) input.value = '';
        } catch (cause) {
          if (!signal.aborted) error.textContent = cause instanceof Error ? cause.message : String(cause);
        } finally {
          pending = false;
          if (!signal.aborted) {
            send.update({ disabled: false }); quick.update({ disabled: false });
            status.textContent = '';
          }
        }
      };
      const send = button(actions, 'Спросить', () => submit(input.value), signal, { variant: 'default' });
      const quick = button(actions, 'Объясни коротко', () => submit('Объясни этот ответ коротко.'), signal);
      panel.append(header, log, status, error, input, actions);
      panel.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.isComposing) {
          event.preventDefault(); event.stopPropagation(); close();
        }
        if (event.target === input && event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
          event.preventDefault(); event.stopPropagation(); void submit(input.value);
        }
      }, { signal });
      showPanel = () => {
        panel.hidden = false;
        input.focus();
      };
    }
    showPanel();
  }, signal);
}
