import { createReviewController } from './review.js';
import { buildPracticeCards } from './practice-queue.js';
import { explanationButton } from './quick-explanation.js';

const outcomes = { complete: 'Ответил сам', partial: 'Частичный ответ', gap: 'Нужно повторить' };
const ticketState = item => item.lastCheck ? outcomes[item.lastCheck.result] : item.viewed ? 'Просмотрен' : item.outline ? 'Ответ готов' : 'Ждёт разбора';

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
  async function openPractice(scope, signal, weak = false) {
    const snapshot = await ctx.call('get-state');
    if (signal.aborted) return;
    let cards = buildPracticeCards(snapshot, scope);
    if (weak) {
      const weakIds = new Set(snapshot.propositions.flatMap(target => target.cues.filter(cue => cue.latestRating === 1 || cue.latestRating === 2).map(cue => cue.id)));
      cards = cards.filter(card => weakIds.has(card.cueId) || scope.weakCueIds.includes(card.cueId));
    }
    if (!cards.length) throw new Error(weak ? 'Пока нет карточек с отмеченными затруднениями.' : 'В этой подборке пока нет карточек.');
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
    const deck = select(form, 'Колода Flashcards', [['', 'Создать колоду'], ...options.decks.map(item => [item.id, item.name])], '');
    form.insertBefore(columns, deck.closest('label'));
    const list = field(form, 'Билеты · один на строку', '', 'textarea');
    list.maxLength = 100_000;
    list.placeholder = 'Вставь официальный список с номерами или составь его из материалов.';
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
      if (!signal.aborted) { list.value = proposal.titles.join('\n'); list.focus(); }
    }), signal);
    const id = crypto.randomUUID();
    button(actions, 'Создать подготовку', run('Сохраняю список и колоду…', async () => {
      const record = await ctx.call('colloquium-create', { id, name: name.value, projectId: project.value, titles: list.value, date: date.value, deckId: deck.value, files });
      if (!signal.aborted) study(record);
    }), signal, { variant: 'default' });
    root.append(form);
  }
  function study(record, selectedId, mode = 'read') {
    const previousList = root.querySelector('.fc-colloquium-tickets');
    const listScrollTop = previousList?.dataset.preparationId === record.id ? previousList.scrollTop : 0;
    const { signal, run } = begin();
    const item = record.tickets.find(candidate => candidate.id === selectedId) ??
      record.tickets.find(candidate => !candidate.viewed) ?? record.tickets[0];
    const payload = { id: record.id, ticketId: item.id };
    const scope = { deckIds: [record.deckId] };
    const available = record.tickets.filter(candidate => candidate.outline);
    const pending = record.tickets.length - available.length;
    const actions = el('div', 'fc-actions fc-colloquium-back');
    button(actions, 'Мои подготовки', loadList, signal, { variant: 'ghost' });
    const header = el('header', 'fc-colloquium-header');
    header.append(el('h2', '', record.name), el('p', 'fc-muted', [
      `Просмотрел ${record.viewed} из ${record.total}`, `Ответил сам ${record.recalled} из ${record.total}`,
      record.date ? `Коллок ${record.date.split('-').reverse().join('.')}` : '',
    ].filter(Boolean).join(' · ')));
    const tools = el('div', 'fc-actions');
    const next = () => {
      const others = available.filter(candidate => candidate.id !== item.id);
      const pool = others.length ? others : available;
      const weak = pool.filter(candidate => candidate.lastCheck?.result !== 'complete');
      const candidates = weak.length ? weak : pool;
      if (candidates.length) study(record, candidates[Math.floor(Math.random() * candidates.length)].id, 'recall');
    };
    if (pending) button(tools, `Подготовить следующие ${Math.min(pending, 5)}`, run('Готовлю короткие ответы и карточки…', async () => {
      const firstPending = record.tickets.find(candidate => !candidate.outline);
      const updated = await ctx.call('colloquium-prepare', { id: record.id });
      if (!signal.aborted) study(updated, firstPending.id);
    }), signal, { variant: 'default' });
    if (available.length) button(tools, 'Билет вслепую', next, signal);
    if (record.deckAvailable) {
      button(tools, 'Прогнать колоду', run('Открываю колоду…', () => openPractice(scope, signal)), signal);
      button(tools, 'Повторить слабые', run('Собираю карточки на пробелы…', () => openPractice({
        ...scope, weakCueIds: record.tickets.filter(candidate => ['partial', 'gap'].includes(candidate.lastCheck?.result)).flatMap(candidate => candidate.cueIds),
      }, signal, true)), signal);
      button(tools, 'По расписанию', () => review.open(scope), signal);
    }
    header.append(tools);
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
    const heading = el('h3', '', item.title); heading.tabIndex = -1;
    body.append(heading);
    layout.append(body);
    const content = el('div', 'fc-colloquium-grid'); content.append(nav, layout);
    root.append(actions, header, content);
    nav.scrollTop = listScrollTop;
    if (selectedId) heading.focus({ preventScroll: true });
    const ticketActions = el('div', 'fc-actions fc-ticket-actions');
    const update = (operation, label, input, nextMode = mode) => run(label, async () => {
      const updated = await ctx.call(operation, { ...payload, ...input });
      if (!signal.aborted) study(updated, item.id, nextMode);
    });
    function answerGuide() {
      if (!item.references?.some(reference => reference.courseFile)) body.append(el('p', 'fc-muted', 'Сверить с курсом'));
      markdown(body, item.outline, signal);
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
      button(ticketActions, 'Подготовить ответ и карточки', update('colloquium-prepare', 'Готовлю билет…'), signal, { variant: 'default' });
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
        button(ticketActions, 'Следующий билет', next, signal);
      } else {
        answerGuide();
        if (!item.viewed) button(ticketActions, 'Прочитал', update('colloquium-viewed', 'Сохраняю прогресс…'), signal);
        if (item.lastCheck) button(ticketActions, 'Последняя проверка', () => study(record, item.id, 'result'), signal);
      }
      explanationButton({ ctx, parent: ticketActions, layout, source: payload, signal, button, markdown,
        label: 'Разобрать', title: 'Разобрать билет' });
      if (item.cueIds.length && record.deckAvailable) button(ticketActions, 'Карточки билета',
        run('Открываю карточки билета…', () => openPractice({ ...scope, cueIds: item.cueIds }, signal)), signal);
      button(ticketActions, 'Ответить по памяти', () => study(record, item.id, 'recall'), signal);
      if (mode === 'result') button(ticketActions, 'К краткому ответу', () => study(record, item.id), signal);
    }
    body.append(ticketActions);
    const more = el('details', 'fc-colloquium-more');
    more.append(el('summary', '', 'Добавить билеты'));
    const extra = field(more, 'Новые билеты · один на строку', '', 'textarea'); extra.maxLength = 100_000;
    button(more, 'Добавить', run('Добавляю билеты…', async () => {
      const updated = await ctx.call('colloquium-add-tickets', { id: record.id, titles: extra.value });
      if (!signal.aborted) study(updated, item.id, mode);
    }), signal);
    root.append(more);
  }
  void loadList();
  return () => view.abort();
}
