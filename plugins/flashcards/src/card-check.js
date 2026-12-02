const verdicts = { complete: 'Верно', partial: 'Частично верно', gap: 'Нужно повторить' };

export function mountCardCheck({ ctx, cueId, actions, footer, signal, el, button, markdown, lifetime }) {
  const scope = lifetime(signal), checkSignal = scope.signal;
  const panel = el('section', 'fc-card-check');
  panel.setAttribute('aria-label', 'Проверка формулировки');
  panel.hidden = true;
  const label = el('label', 'fc-field');
  const input = el('textarea', 'fc-input'); input.maxLength = 12_000;
  label.append(el('span', 'fc-label', 'Твой ответ по памяти'), input);
  const controls = el('div', 'fc-actions');
  const status = el('p', 'fc-review-meta'); status.setAttribute('role', 'status');
  const error = el('p', 'fc-error'); error.setAttribute('role', 'alert');
  const feedback = el('div', 'fc-card-feedback'); feedback.setAttribute('aria-live', 'polite');
  panel.append(label, controls, status, error, feedback);
  footer.append(panel);
  checkSignal.addEventListener('abort', () => panel.remove(), { once: true });

  const anchor = el('span', 'fc-button'); actions.append(anchor);
  button(anchor, 'Сверить мой ответ', () => {
    panel.hidden = false;
    input.focus();
  }, checkSignal);
  let dictation;
  if (ctx.ui.mountDictation) {
    const slot = el('span', 'fc-button'); controls.append(slot);
    dictation = ctx.ui.mountDictation(slot, { onTranscript: text => {
      input.value = [input.value.trim(), text].filter(Boolean).join(' ').slice(0, 12_000);
    } }, { signal: checkSignal });
  }
  let feedbackScope;
  button(controls, 'Проверить ответ', async () => {
    error.textContent = '';
    status.textContent = 'Сверяю формулировку…';
    feedbackScope?.abort(); feedback.replaceChildren();
    try {
      await dictation?.finish();
      if (checkSignal.aborted) return;
      const response = input.value.trim();
      if (!response) throw new Error('Введи или надиктуй ответ.');
      input.readOnly = true;
      const result = await ctx.call('colloquium-formulation-check', { cueId, response });
      if (checkSignal.aborted) return;
      feedbackScope = lifetime(checkSignal);
      feedback.append(el('p', 'fc-colloquium-outcome', verdicts[result.result]));
      markdown(feedback, result.feedback, feedbackScope.signal);
    } catch (cause) {
      if (!checkSignal.aborted) error.textContent = cause instanceof Error ? cause.message : String(cause);
    } finally {
      input.readOnly = false;
      status.textContent = '';
    }
  }, checkSignal, { variant: 'default' });
  const hide = () => {
    dictation?.cancel();
    panel.hidden = true;
    anchor.querySelector('button')?.focus({ preventScroll: true });
  };
  button(controls, 'Закрыть', hide, checkSignal, { variant: 'ghost' });
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault(); event.stopPropagation();
    hide();
  }, { signal: checkSignal });
  return () => scope.abort();
}
