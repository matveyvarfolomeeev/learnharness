import { createReviewController } from './review.js';
import { buildPracticeCards } from './practice-queue.js';
import { explanationButton } from './quick-explanation.js';
import { formatTicketAnswer, ticketHeading } from './ticket-answer.js';
import { importColloquiumGraph } from './colloquium-graph.js';
import { manualTicketStatuses, isTicketViewed, isTicketKnown } from './ticket-status.cjs';

const outcomes = { complete: 'Ответил сам', partial: 'Частичный ответ', gap: 'Нужно повторить' };
const statusOptions = [['auto', 'Автоматически'], ...Object.entries(manualTicketStatuses)];

function ticketState(item) {
  if (item.manualStatus) return manualTicketStatuses[item.manualStatus];
  if (item.lastCheck) return outcomes[item.lastCheck.result];
  if (isTicketViewed(item)) return 'Просмотрен';
  return item.outline ? 'Ответ готов' : 'Ждёт разбора';
}

export function mountColloquium(ctx, container, hostSignal, { el, field, button, markdown, lifetime }) {
  const view = lifetime(hostSignal, ctx.signal);
  const root = el('div', 'fc-root fc-colloquium');
  container.append(root);
  view.signal.addEventListener('abort', () => root.remove(), { once: true });
  const review = createReviewController({ ctx, signal: view.signal, button, markdown });
  const query = new URLSearchParams(globalThis.location?.search ?? '');
  let screen;
  function begin() {
    screen?.abort();
    screen = lifetime(view.signal);
    root.replaceChildren();
    const status = el('p', 'fc-colloquium-status');
    status.setAttribute('role', 'status');
    const error = el('p', 'fc-error');
    error.setAttribute('role', 'alert');
    root.append(status, error);
    let busy = false;
    const signal = screen.signal;
    const run = (label, action) => async () => {
      if (busy || signal.aborted) return;
      busy = true; status.textContent = label; error.textContent = '';
      try { await action(signal); }
      catch (cause) { if (!signal.aborted) error.textContent = cause instanceof Error ? cause.message : String(cause); }
      finally { busy = false; if (!signal.aborted) status.textContent = ''; }
    };
    return { signal, run };
  }
  function select(parent, label, options, value) {
    const wrapper = el('label', 'fc-field');
    const input = el('select', 'fc-input');
    for (const [id, name] of options) {
      const option = el('option', '', name); option.value = id; input.append(option);
      if (id === value) option.selected = true;
    }
    wrapper.append(el('span', 'fc-label', label), input); parent.append(wrapper);
    return input;
  }
  async function openPractice(scope, signal) {
    const snapshot = await ctx.call('get-state');
    if (signal.aborted) return;
    const cards = buildPracticeCards(snapshot, scope);
    if (!cards.length) throw new Error('В этой подборке пока нет карточек.');
    review.openPractice(cards);
  }
  async function loadList() {
    const { signal, run } = begin();
    const go = run('Открываю подготовки…', async () => {
      const options = await ctx.call('colloquium-list');
      if (!signal.aborted) setup(options);
    });
    const retry = el('div', 'fc-actions');
    root.append(retry);
    button(retry, 'Обновить', go, signal);
    await go();
  }
  function setup(options) {
    const { signal, run } = begin();
    const selectedProject = options.projects.find(item => item.id === query.get('project'));
    const top = el('div', 'fc-actions fc-colloquium-back');
    button(top, 'Flashcards', () => ctx.app.openView('library'), signal);
    root.append(top);
    if (options.preparations.length) {
      const saved = el('section', 'fc-colloquium-saved');
      saved.append(el('h2', '', 'Продолжить подготовку'));
      for (const previous of [...options.preparations].reverse()) {
        const row = el('div', 'fc-colloquium-saved-row'); saved.append(row);
        button(row, previous.name, run('Открываю билеты…', async () => {
          const record = await ctx.call('colloquium-get', { id: previous.id });
          if (!signal.aborted) study(record);
        }), signal);
        const projectName = options.projects.find(item => item.id === previous.projectId)?.name;
        row.append(el('span', 'fc-muted', [projectName, `ответил сам ${previous.recalled} из ${previous.total}`].filter(Boolean).join(' · ')));
      }
      root.append(saved);
    }
    const form = el('section', 'fc-study-panel fc-colloquium-setup');
    form.append(el('h2', '', 'Новая подготовка'));
    const name = field(form, 'Название', selectedProject ? `Коллоквиум · ${selectedProject.name}` : 'Коллоквиум');
    name.maxLength = 160;
    const columns = el('div', 'fc-colloquium-fields');
    const project = select(columns, 'Проект', [['', 'Без проекта'], ...options.projects.map(item => [item.id, item.name])], selectedProject?.id ?? '');
    const date = field(columns, 'Дата коллока', '', 'date');
    const deckOptions = options.decks.map(item => [item.id, item.name]);
    const deck = select(form, 'Колода пробелов доказательств', [['', 'Создать после первой ошибки'], ...deckOptions], '');
    form.insertBefore(columns, deck.closest('label'));
    const list = field(form, 'Билеты · один на строку', '', 'textarea');
    list.maxLength = 100_000;
    list.placeholder = 'Вставь официальный список с номерами или составь его из материалов.';
    const formulas = field(form, 'Формулировки · одна на строку', '', 'textarea');
    formulas.maxLength = 100_000;
    formulas.placeholder = 'Пресет найдёт список формулировок в материалах.';
    const formulaDeck = select(form, 'Колода формулировок', [['', 'Собрать из материалов'], ...deckOptions], '');
    const attachments = el('div', 'fc-colloquium-attachments');
    const filesInput = field(attachments, 'Материалы курса · PDF или текст', '', 'file');
    filesInput.multiple = true; filesInput.accept = '.pdf,.txt,.md,.tex,.csv';
    const attached = el('ul', 'fc-colloquium-file-list');
    attachments.append(attached);
    const files = [];
    function renderFiles() {
      attached.replaceChildren();
      for (const file of files) {
        const line = el('li', '', file.name);
        button(line, 'Убрать', () => { files.splice(files.indexOf(file), 1); renderFiles(); }, signal, { variant: 'ghost' });
        attached.append(line);
      }
    }
    filesInput.disabled = !ctx.documents?.toMarkdown;
    filesInput.addEventListener('change', () => {
      const selected = [...(filesInput.files ?? [])]; filesInput.value = '';
      void run('Читаю материалы…', async () => {
        if (files.length + selected.length > 12) throw new Error('Можно приложить до 12 файлов.');
        filesInput.disabled = true;
        try {
          for (const file of selected) {
            const converted = await ctx.documents.toMarkdown(file, { signal });
            if (signal.aborted) return;
            files.push({ name: converted.name, markdown: converted.markdown });
            renderFiles();
            for (const notice of converted.notices ?? []) attachments.append(el('p', 'fc-muted', notice));
          }
        } finally { filesInput.disabled = false; }
      })();
    }, { signal });
    const actions = el('div', 'fc-actions');
    form.append(attachments, actions);
    button(actions, 'Предложить билеты', run('Составляю список по материалам…', async () => {
      const proposal = await ctx.call('colloquium-propose', { projectId: project.value, files });
      if (!signal.aborted) {
        list.value = proposal.titles.join('\n');
        formulas.value = proposal.formulations.join('\n');
        (list.value ? list : formulas).focus();
      }
    }), signal);
    const id = crypto.randomUUID();
    button(actions, 'Создать подготовку', run('Сохраняю список и колоду…', async () => {
      if (files.length && !list.value.trim() && !formulas.value.trim() && !formulaDeck.value) {
        const proposal = await ctx.call('colloquium-propose', { projectId: project.value, files });
        if (signal.aborted) return;
        list.value = proposal.titles.join('\n');
        formulas.value = proposal.formulations.join('\n');
      }
      const record = await ctx.call('colloquium-create', { id, name: name.value, projectId: project.value, titles: list.value,
        formulations: formulas.value, date: date.value, deckId: deck.value, formulationDeckId: formulaDeck.value, files });
      if (!signal.aborted) study(record, undefined, 'read', true);
    }), signal, { variant: 'default' });
    root.append(form);
  }
  function formulationControls(header, record, signal, startOnCreate) {
    let progress = record.formulation;
    const section = el('section', 'fc-colloquium-formulations');
    const status = el('p', 'fc-muted'); status.setAttribute('role', 'status');
    const error = el('p', 'fc-error'); error.setAttribute('role', 'alert');
    const actions = el('div', 'fc-actions');
    const linkForm = el('div', 'fc-colloquium-deck-link'); linkForm.hidden = true;
    section.append(el('h3', '', 'Формулировки'), status, error, actions, linkForm);
    header.append(section);
    let timer;
    const clearPoll = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    signal.addEventListener('abort', clearPoll, { once: true });
    const protect = action => async () => {
      try { await action(); }
      catch (cause) { if (!signal.aborted) error.textContent = cause instanceof Error ? cause.message : String(cause); }
    };
    const changeGeneration = operation => protect(async () => {
      const updated = await ctx.call(operation, { id: record.id });
      if (!signal.aborted) render(updated);
    });
    const start = changeGeneration('colloquium-formulations-start');
    const buildSlot = el('span'), stopSlot = el('span'), practiceSlot = el('span'), scheduledSlot = el('span'), linkSlot = el('span');
    actions.append(buildSlot, stopSlot, practiceSlot, scheduledSlot, linkSlot);
    const build = button(buildSlot, 'Собрать формулировки', start, signal, { variant: 'default' });
    button(stopSlot, 'Остановить сборку', changeGeneration('colloquium-formulations-stop'), signal);
    button(practiceSlot, 'Повторить формулировки', protect(() => openPractice({ deckIds: [progress.deckId] }, signal)), signal);
    button(scheduledSlot, 'По расписанию', () => review.open({ deckIds: [progress.deckId] }), signal);
    button(linkSlot, 'Выбрать готовую колоду', protect(async () => {
      const { decks } = await ctx.call('colloquium-list');
      if (signal.aborted) return;
      linkForm.replaceChildren();
      linkForm.hidden = false;
      const selection = select(linkForm, 'Колода формулировок', decks.filter(item => item.id !== record.deckId).map(item => [item.id, item.name]));
      button(linkForm, 'Привязать колоду', protect(async () => {
        const updated = await ctx.call('colloquium-link-formulations', { id: record.id, deckId: selection.value });
        if (!signal.aborted) { linkForm.hidden = true; render(updated); }
      }), signal, { disabled: !selection.options.length });
      button(linkForm, 'Отмена', () => { linkForm.hidden = true; }, signal);
    }), signal);
    function render(updated) {
      progress = updated;
      const { busy, ready, total, missing, canStart } = progress;
      build.update({ label: ready ? 'Продолжить сборку' : 'Собрать формулировки' });
      buildSlot.hidden = busy || !canStart;
      stopSlot.hidden = !busy;
      practiceSlot.hidden = scheduledSlot.hidden = !ready;
      linkSlot.hidden = busy || Boolean(ready);
      if (linkSlot.hidden) linkForm.hidden = true;
      status.textContent = [
        busy ? 'Собираю карточки из материалов…' : '',
        total ? `Готово ${ready} из ${total}` : '',
        missing ? `В тексте не найден полный ответ на ${missing} пунктов` : '',
        !busy && !ready && !canStart ? 'Выбери готовую колоду формулировок' : '',
      ].filter(Boolean).join(' · ');
      error.textContent = progress.error ?? '';
      clearPoll();
      if (busy) timer = setTimeout(refresh, 1500);
    }
    async function refresh() {
      try {
        const current = await ctx.call('colloquium-formulations-status', { id: record.id });
        if (!signal.aborted) render(current);
      } catch (cause) {
        if (!signal.aborted) {
          render(progress);
          error.textContent = cause instanceof Error ? cause.message : String(cause);
        }
      }
    }
    render(progress);
    if (startOnCreate && progress.canStart && !progress.busy) void start();
    else if (!progress.busy) void refresh();
  }
  function rebuildControls(header, actions, record, signal, onFinished) {
    let progress = record.outlineRebuild, timer;
    const startSlot = el('span'), stopSlot = el('span');
    const status = el('p', 'fc-muted'); status.setAttribute('role', 'status');
    const error = el('p', 'fc-error'); error.setAttribute('role', 'alert');
    actions.append(startSlot, stopSlot);
    header.append(status, error);
    const clearPoll = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
    signal.addEventListener('abort', clearPoll, { once: true });
    const update = operation => async () => {
      try {
        const next = await ctx.call(operation, { id: record.id });
        if (signal.aborted) return;
        const finished = progress.busy && !next.busy && next.done > 0;
        render(next);
        if (finished) await onFinished();
      } catch (cause) {
        if (!signal.aborted) {
          render(progress);
          error.textContent = cause instanceof Error ? cause.message : String(cause);
        }
      }
    };
    const refresh = update('colloquium-rebuild-status');
    const start = button(startSlot, 'Пересобрать готовые', update('colloquium-rebuild-start'), signal);
    button(stopSlot, 'Остановить пересборку', update('colloquium-rebuild-stop'), signal);
    function render(next) {
      progress = next;
      record.outlineRebuild = next;
      start.update({ label: next.done < next.total ? 'Продолжить пересборку' : 'Пересобрать готовые' });
      startSlot.hidden = next.busy;
      stopSlot.hidden = !next.busy;
      status.textContent = next.total ? `Пересобрано ${next.done} из ${next.total}` : '';
      error.textContent = next.error ?? '';
      clearPoll();
      if (next.busy) timer = setTimeout(refresh, 1500);
    }
    render(progress);
    if (!progress.busy) void refresh();
  }
  function study(record, selectedId, mode = 'read', startFormulations = false) {
    const previousList = root.querySelector('.fc-colloquium-tickets');
    const samePreparation = previousList?.dataset.preparationId === record.id;
    const listScrollTop = samePreparation ? previousList.scrollTop : 0;
    const previousBody = root.querySelector('.fc-ticket-body');
    const fullAnswerOpen = samePreparation && previousBody?.dataset.ticketId === selectedId &&
      !!previousBody?.querySelector('.fc-ticket-full[open]');
    const { signal, run } = begin();
    const item = record.tickets.find(candidate => candidate.id === selectedId) ??
      record.tickets.find(candidate => !isTicketViewed(candidate)) ?? record.tickets[0];
    const payload = { id: record.id, ticketId: item?.id };
    const scope = { deckIds: [record.deckId] };
    const available = record.tickets.filter(candidate => candidate.outline);
    const viewedTickets = available.filter(isTicketViewed);
    const blindOptions = { disabled: viewedTickets.length === 0 };
    const pending = record.tickets.length - available.length;
    const actions = el('div', 'fc-actions fc-colloquium-back');
    button(actions, 'Мои подготовки', loadList, signal, { variant: 'ghost' });
    const header = el('header', 'fc-colloquium-header');
    header.append(el('h2', '', record.name), el('p', 'fc-muted', [
      ...(record.total ? [`Готово билетов ${available.length} из ${record.total}`, `Просмотрел ${record.viewed} из ${record.total}`, `Ответил сам ${record.recalled} из ${record.total}`] : []),
      record.date ? `Коллок ${record.date.split('-').reverse().join('.')}` : '',
    ].filter(Boolean).join(' · ')));
    const tools = el('div', 'fc-actions');
    const next = () => {
      const others = viewedTickets.filter(candidate => candidate.id !== item.id);
      const pool = others.length ? others : viewedTickets;
      const weak = pool.filter(candidate => !isTicketKnown(candidate));
      const candidates = weak.length ? weak : pool;
      if (candidates.length) study(record, candidates[Math.floor(Math.random() * candidates.length)].id, 'recall');
    };
    if (pending) button(tools, `Подготовить следующие ${Math.min(pending, 5)}`, run('Готовлю короткие ответы на билеты…', async () => {
      const firstPending = record.tickets.find(candidate => !candidate.outline);
      const updated = await ctx.call('colloquium-prepare', { id: record.id });
      if (!signal.aborted) study(updated, firstPending.id);
    }), signal, { variant: 'default' });
    if (available.length) button(tools, 'Билет вслепую', next, signal, blindOptions);
    const gapCueIds = [...new Set(record.tickets.flatMap(candidate => candidate.gapCueIds ?? []))];
    if (record.deckAvailable && gapCueIds.length) button(tools, 'Повторить ошибки',
      run('Открываю карточки на пробелы…', () => openPractice({ ...scope, cueIds: gapCueIds }, signal)), signal);
    header.append(tools);
    if (available.length && !viewedTickets.length) {
      header.append(el('p', 'fc-muted', 'Отметь билет «Прочитал», чтобы начать случайную проверку.'));
    }
    if (available.length || record.formulation.ready || record.formulation.canStart || record.formulation.busy) {
      const notice = el('p', 'fc-muted fc-colloquium-graph-status');
      notice.setAttribute('role', 'status');
      header.append(notice);
      button(tools, 'В граф знаний', async () => {
        notice.className = 'fc-muted fc-colloquium-graph-status';
        notice.textContent = 'Извлекаю знания для графа проекта…';
        try {
          const result = await importColloquiumGraph(ctx, record.id);
          if (signal.aborted) return;
          notice.textContent = result.alreadyImported
            ? `В графе «${result.project}» уже есть этот материал.`
            : `Проект «${result.project}» · новых знаний ${result.nodes} · связей ${result.chains}`;
        } catch (error) {
          if (signal.aborted) return;
          notice.className = 'fc-error fc-colloquium-graph-status';
          notice.textContent = error instanceof Error ? error.message : String(error);
        }
      }, signal);
    }
    root.append(actions, header);
    if (available.length) rebuildControls(header, tools, record, signal, async () => {
      const current = await ctx.call('colloquium-get', { id: record.id });
      if (signal.aborted) return;
      if (mode === 'read' && !root.querySelector('.fc-explainer:not([hidden])')) study(current, item.id, mode);
      else Object.assign(record, current);
    });
    formulationControls(header, record, signal, startFormulations);
    const more = el('details', 'fc-colloquium-more');
    more.append(el('summary', '', 'Добавить билеты'));
    const extra = field(more, 'Новые билеты · один на строку', '', 'textarea'); extra.maxLength = 100_000;
    button(more, 'Добавить', run('Добавляю билеты…', async () => {
      const updated = await ctx.call('colloquium-add-tickets', { id: record.id, titles: extra.value });
      if (!signal.aborted) study(updated, item?.id, mode);
    }), signal);
    if (!item) { root.append(more); return; }
    const layout = el('div', 'fc-study-layout fc-ticket-layout');
    const nav = el('nav', 'fc-colloquium-tickets'); nav.setAttribute('aria-label', 'Билеты');
    nav.dataset.preparationId = record.id;
    for (const candidate of record.tickets) {
      const row = el('button', 'fc-colloquium-ticket'); row.type = 'button';
      row.append(el('span', '', candidate.title), el('span', 'fc-muted', ticketState(candidate)));
      if (candidate.id === item.id) row.setAttribute('aria-current', 'true');
      row.onclick = () => study(record, candidate.id);
      nav.append(row);
    }
    const body = el('article', 'fc-study-panel fc-ticket-body');
    body.dataset.ticketId = item.id;
    const display = ticketHeading(item.title);
    const heading = el('h3', 'fc-ticket-title', display.title); heading.tabIndex = -1;
    body.append(heading);
    if (mode !== 'recall') {
      const statusField = el('div', 'fc-ticket-status');
      const savedStatus = item.manualStatus ?? 'auto';
      const input = select(statusField, 'Статус билета', statusOptions, savedStatus);
      input.addEventListener('change', () => {
        const status = input.value;
        input.value = savedStatus;
        void run('Сохраняю статус…', async () => {
          const updated = await ctx.call('colloquium-ticket-status', { ...payload, status });
          if (signal.aborted) return;
          study(updated, item.id, mode);
          root.querySelector('.fc-ticket-status select')?.focus({ preventScroll: true });
        })();
      }, { signal });
      body.append(statusField);
    }
    if (display.question) {
      const question = el('details', 'fc-ticket-question');
      question.open = mode === 'recall' || !item.outline;
      question.append(el('summary', '', 'Вопрос целиком'));
      markdown(question, display.question, signal);
      body.append(question);
    }
    layout.append(body);
    const content = el('div', 'fc-colloquium-grid'); content.append(nav, layout);
    root.append(content);
    nav.scrollTop = listScrollTop;
    if (selectedId) heading.focus({ preventScroll: true });
    const ticketActions = el('div', 'fc-actions fc-ticket-actions');
    const update = (operation, label, input, nextMode = mode) => run(label, async () => {
      const updated = await ctx.call(operation, { ...payload, ...input });
      if (!signal.aborted) study(updated, item.id, nextMode);
    });
    function answerGuide() {
      if (!item.references?.some(reference => reference.courseFile)) body.append(el('p', 'fc-muted', 'Сверить с курсом'));
      const outline = el('div', 'fc-ticket-outline');
      markdown(outline, formatTicketAnswer(item.shortOutline || item.outline), signal);
      body.append(outline);
      if (item.shortOutline) {
        const full = el('details', 'fc-ticket-full');
        full.append(el('summary', '', 'Полный разбор'));
        full.addEventListener('toggle', () => {
          if (!full.open || full.querySelector('.fc-ticket-outline')) return;
          const completeAnswer = el('div', 'fc-ticket-outline');
          full.append(completeAnswer);
          markdown(completeAnswer, formatTicketAnswer(item.outline), signal);
        }, { signal });
        full.open = fullAnswerOpen;
        body.append(full);
      }
      if (item.references?.length) {
        const details = el('details', 'fc-ticket-sources');
        details.append(el('summary', '', 'Фрагменты материалов'));
        for (const reference of item.references) {
          details.append(el('p', 'fc-label', reference.label));
          markdown(details, reference.excerpt, signal);
        }
        body.append(details);
      }
    }
    if (!item.outline) {
      button(ticketActions, 'Подготовить ответ', update('colloquium-prepare', 'Готовлю билет…'), signal, { variant: 'default' });
    } else if (mode === 'recall') {
      const input = field(body, 'Ответ по памяти', '', 'textarea'); input.maxLength = 12_000;
      let dictation;
      if (ctx.ui.mountDictation) {
        const dictationSlot = el('span', 'fc-button'); ticketActions.append(dictationSlot);
        dictation = ctx.ui.mountDictation(dictationSlot, { onTranscript: text => {
          input.value = [input.value.trim(), text].filter(Boolean).join(' ').slice(0, 12_000);
        } }, { signal });
      }
      button(ticketActions, 'Проверить ответ', run('Сверяю ответ с билетом…', async () => {
        await dictation?.finish();
        const updated = await ctx.call('colloquium-check', { ...payload, response: input.value });
        if (!signal.aborted) study(updated, item.id, 'result');
      }), signal, { variant: 'default' });
      button(ticketActions, 'К краткому ответу', () => study(record, item.id), signal);
    } else {
      if (mode === 'result' && item.lastCheck) {
        body.append(el('p', 'fc-colloquium-outcome', outcomes[item.lastCheck.result]));
        markdown(body, item.lastCheck.feedback, signal);
        if (item.lastCheck.card && !item.lastCheck.cardAdded) {
          button(ticketActions, 'Карточка на пробел', update('colloquium-gap-card', 'Добавляю карточку…', { at: item.lastCheck.at }), signal, { variant: 'default' });
        }
        if (item.lastCheck.cardAdded) body.append(el('p', 'fc-muted', 'Карточка на пропущенный шаг в «Повторить ошибки».'));
        button(ticketActions, 'Следующий билет', next, signal, blindOptions);
      } else {
        answerGuide();
        if (!isTicketViewed(item)) button(ticketActions, 'Прочитал', update('colloquium-viewed', 'Сохраняю прогресс…'), signal);
        if (item.lastCheck) button(ticketActions, 'Последняя проверка', () => study(record, item.id, 'result'), signal);
        button(ticketActions, 'Пересобрать ответ', update('colloquium-prepare', 'Пересобираю ответ…', { rebuild: true }), signal, { variant: 'ghost' });
      }
      explanationButton({ ctx, parent: ticketActions, layout, source: payload, signal, button, markdown,
        label: 'Разобрать', title: 'Разобрать билет' });
      if (item.gapCueIds?.length && record.deckAvailable) button(ticketActions, 'Карточки на ошибки билета',
        run('Открываю карточки билета…', () => openPractice({ ...scope, cueIds: item.gapCueIds }, signal)), signal);
      button(ticketActions, 'Ответить по памяти', () => study(record, item.id, 'recall'), signal);
      if (mode === 'result') button(ticketActions, 'К краткому ответу', () => study(record, item.id), signal);
    }
    body.append(ticketActions);
    root.append(more);
  }
  void loadList();
  return () => view.abort();
}
