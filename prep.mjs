import { icon } from './icons.mjs';
import { TOPICS, clockText, localDay, matches, timerSeconds, topicReview } from './study.mjs';
import {
  attr, bar, choices, empty, esc, itemCount, link, pageHeading, row, sectionHeading, sourceRef, topicName,
} from './display.mjs';

const lessonsForms = ['занятие', 'занятия', 'занятий'];
const caseForms = ['кейс', 'кейса', 'кейсов'];
const topicEntries = Object.entries(TOPICS);

function button(text, action, id = '', secondary = false, symbol = '') {
  return `<button type="button" class="button ${secondary ? 'secondary' : 'primary'}" ${attr('action', action)} ${id ? attr('id', id) : ''}>${symbol ? icon(symbol, { size: 20 }) : ''}${esc(text)}</button>`;
}

function headline(page, title, detail, backLabel = 'Практика') {
  return pageHeading(title, detail, link(page), backLabel);
}

export function dailyHero(state) {
  const date = localDay();
  const current = state.daily?.date === date ? state.daily : null;
  if (state.dailyDone[date]) return { title: 'На сегодня готово', detail: 'Можно повторить трудное или открыть новый урок', time: 'Сегодня', action: 'Смотреть итог', href: link('daily') };
  const time = current ? `Шаг ${current.index + 1} из ${current.steps.length}` : 'Сегодня · 3–5 мин';
  return { title: 'Практика на сегодня', detail: 'Вспомнить, применить и объяснить', time, action: current ? 'Продолжить' : 'Начать тренировку', href: link('daily') };
}

function dailySummary(corpus, state, session) {
  const marks = Object.values(session?.results ?? {});
  const total = session?.steps.length ?? marks.length;
  const weak = topicReview(corpus, state)[0]?.[0];
  return `<div class="session">${headline('home', 'На сегодня готово', '', 'Главная')}<div class="result-panel">${icon('check', { size: 37 })}<strong>${total} из ${total}</strong><p>Все шаги выполнены</p>${session?.xp ? `<span class="result-xp">${icon('bolt', { size: 20 })} +${session.xp} очков</span>` : ''}<a class="button primary" href="${weak ? link('roadmap', weak) : link('practice')}">${weak ? `Ещё раз · ${esc(topicName(weak))}` : 'К практике'}</a></div></div>`;
}

function recallView(corpus, session, step) {
  const oral = step.type === 'oral';
  const item = oral ? corpus.lesson.get(step.id) : corpus.card.get(step.id);
  const open = Boolean(session.open[session.index]);
  const question = oral ? item.exam.question : item.front;
  const reference = oral ? item.exam.ref ?? item.points[0]?.ref : item.ref;
  const answer = oral ? `<ol class="prep-outline">${item.exam.outline.map(text => `<li>${esc(text)}</li>`).join('')}</ol>` : `<p>${esc(item.back)}</p>`;
  return `<article class="point recall-panel"><h2 id="prep-prompt" tabindex="-1">${esc(question)}</h2><p>${oral ? 'Сформулируйте ответ своими словами. Назовите главный тезис и объясните его на примере.' : 'Попробуйте вспомнить ответ перед сверкой.'}</p>
    ${open ? `<div class="prep-revealed" id="prep-feedback" tabindex="-1">${answer}${sourceRef(corpus, reference)}</div>` : ''}</article>
    <div class="action-row prep-actions">${open ? button(oral ? 'Нужна практика' : 'Ещё раз', 'daily-rate', 'again', true, 'repeat') + button(oral ? 'Могу объяснить' : 'Помню', 'daily-rate', 'good', false, 'check') : button(oral ? 'Сверить с планом' : 'Показать ответ', 'daily-reveal')}</div>`;
}

export function appliedQuestion(corpus, item, { action, picked, order, next = '' }) {
  const answered = Number.isInteger(picked);
  const correct = picked === item.answer;
  return `${item.scenario ? `<div class="point scenario"><h2>Ситуация</h2><p>${esc(item.scenario)}</p></div>` : ''}
    <section class="question-block" aria-labelledby="prep-prompt"><h2 id="prep-prompt" tabindex="-1">${esc(item.prompt)}</h2>
    ${choices({ options: item.options, order, picked, answer: item.answer, action })}</section>
    ${answered ? `<div class="quiz-feedback${correct ? ' correct' : ' incorrect'}" id="prep-feedback" tabindex="-1"><strong>${correct ? 'Верно' : 'Как разобрать ситуацию'}</strong><p>${esc(item.explanation)}</p>${sourceRef(corpus, item.ref)}</div>${next}` : ''}`;
}

export function dailyPage(corpus, state) {
  const session = state.daily;
  if (!session?.steps.length) return headline('home', 'Практика на сегодня', '', 'Главная') + empty('Задания появятся после загрузки', 'Откройте материалы ещё раз.');
  if (session.finished) return dailySummary(corpus, state, session);
  const step = session.steps[session.index];
  const stepCount = session.steps.length;
  const solution = session.results[session.index];
  const item = step.type === 'case' ? corpus.case.get(step.id) : corpus.question.get(step.id);
  const content = step.type === 'card' || step.type === 'oral' ? recallView(corpus, session, step) : appliedQuestion(corpus, item, {
    action: 'daily-answer', picked: solution?.pick, order: step.order,
    next: `<div class="action-row prep-actions">${button('Следующий шаг', 'daily-next', '', false, 'arrow-right')}</div>`,
  });
  return `<div class="session">${headline('home', 'Практика на сегодня', topicName(session.focus), 'Главная')}
    <div class="session-progress"><span>Шаг ${session.index + 1} из ${stepCount}</span><span>${step.type === 'case' ? 'Кейс' : step.type === 'oral' ? 'Ответ вслух' : 'Вспоминаем'}</span></div>
    ${bar(session.index, stepCount, 'Шагов выполнено')}<div data-prep-step>${content}</div></div>`;
}

export function glossaryResults(corpus, query) {
  const terms = corpus.terms.filter(term => matches(query, term.title, term.definition, term.example, topicName(term.topic)))
    .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  if (!terms.length) return empty('Термин не найден', 'Попробуйте другое слово или его часть.');
  return `<div class="term-stack">${terms.map(term => `<details class="disclosure"><summary>${esc(term.title)}${icon('chevron-right', { size: 20 })}</summary><div class="term-content"><p>${esc(term.definition)}</p><p class="term-example">${esc(term.example)}</p>${sourceRef(corpus, term.ref)}${term.lessonId ? `<a class="text-link" href="${link('lesson', term.lessonId)}">К уроку ${icon('chevron-right', { size: 18 })}</a>` : ''}</div></details>`).join('')}</div>`;
}

export function glossaryPage(corpus, query) {
  return `<div class="reader">${headline('library', 'Словарь понятий', 'Определения, примеры и ссылки на материалы курса', 'Материалы')}
    <label class="search-field">${icon('search', { size: 22 })}<span class="sr-only">Поиск по словарю</span><input id="glossary-query" type="search" placeholder="Найти термин или понятие" value="${esc(query)}" autocomplete="off"></label>
    <div id="glossary-results" class="prep-search-results" aria-live="polite">${glossaryResults(corpus, query)}</div></div>`;
}

function listCase(item, state) {
  return row({ href: link('case', item.id), symbol: 'layers', title: item.title,
    detail: topicName(item.topic), end: state.quiz[item.id]?.lastCorrect ? 'check' : 'chevron-right' });
}

export function casesPage(corpus, state, topic = '') {
  const items = topic ? corpus.cases.filter(item => item.topic === topic) : corpus.cases;
  const heading = topic ? pageHeading('Мини-кейсы', topicName(topic), link('roadmap', topic), 'К теме')
    : headline('practice', 'Мини-кейсы', 'Примените идеи курса к новой ситуации');
  return `<div class="reader">${heading}${items.length ? `<div class="list-stack">${items.map(item => listCase(item, state)).join('')}</div>` : empty('Кейсы не найдены', 'Откройте общий список кейсов.')}</div>`;
}

export function casePage(corpus, state, item) {
  if (!item) return headline('cases', 'Кейс', '', 'К кейсам') + empty('Кейс не найден', 'Выберите задание в списке.');
  const next = corpus.cases[(corpus.cases.indexOf(item) + 1) % corpus.cases.length];
  const actions = `<div class="action-row prep-actions">${button('Повторить кейс', 'retry-case', item.id, true)}<a class="button primary" href="${link('case', next.id)}">Следующий кейс ${icon('arrow-right', { size: 19 })}</a></div>`;
  return `<div class="session">${headline('cases', item.title, topicName(item.topic), 'К кейсам')}${appliedQuestion(corpus, item, { action: 'case-answer', picked: state.casePicks[item.id], next: actions })}</div>`;
}

export function roadmapPage(corpus, state, topic = '') {
  const watch = new Map(topicReview(corpus, state));
  if (!TOPICS[topic]) return `${headline('practice', 'Темы курса', 'Выберите тему для чтения и активной практики')}
    <div class="topic-grid">${topicEntries.map(([id, entry]) => {
      const lessons = corpus.lessons.filter(item => item.topic === id);
      const completed = lessons.filter(item => state.lessons[item.id]).length;
      return `<a class="topic-tile" href="${link('roadmap', id)}"><span class="row-icon mint">${icon(entry.icon, { size: 22 })}</span><strong>${esc(entry.name)}</strong><span>${completed} из ${itemCount(lessons.length, lessonsForms)}</span>${bar(completed, lessons.length, `Прогресс темы ${entry.name}`)}${watch.has(id) ? '<span class="topic-review">Есть что повторить</span>' : '<span aria-hidden="true"></span>'}</a>`;
    }).join('')}</div>`;
  const lessons = corpus.lessons.filter(item => item.topic === topic);
  const count = corpus.cases.filter(item => item.topic === topic).length;
  return `<div class="reader">${headline('roadmap', topicName(topic), `${itemCount(lessons.length, lessonsForms)} по теме`, 'К темам')}
    <div class="action-row prep-actions">${button('Блиц по теме', 'topic-quiz', topic, false, 'bolt')}${button('Карточки по теме', 'topic-cards', topic, true, 'layers')}${count ? `<a class="button secondary" href="${link('cases', topic)}">${esc(itemCount(count, caseForms))}</a>` : ''}</div>
    <section class="app-section">${sectionHeading('Занятия')}<div class="list-stack">${lessons.map(item => row({ href: link('lesson', item.id), symbol: 'book', title: item.title, detail: `${item.minutes} мин`, end: state.lessons[item.id] ? 'check' : 'chevron-right' })).join('')}</div></section></div>`;
}

function planBody(corpus, plan) {
  return `<p class="plan-opener">${esc(plan.opener)}</p><ol class="prep-outline">${plan.points.map(point => `<li><p>${esc(point.text)}</p>${sourceRef(corpus, point.ref)}</li>`).join('')}</ol>${plan.pitfall ? `<p class="plan-pitfall">${esc(plan.pitfall)}</p>` : ''}`;
}

export function ticketPlanMarkup(corpus, ticket) {
  const plans = corpus.examPlan.get(ticket.id) ?? [];
  return plans.map(plan => `<details class="disclosure"><summary>План ответа ${plan.number}${icon('chevron-right', { size: 20 })}</summary><div><h2>${esc(ticket.prompts[plan.number - 1])}</h2>${planBody(corpus, plan)}</div></details>`).join('');
}

export function examPage(corpus, state, ticket, minutes = 4) {
  if (!ticket) {
    const pending = corpus.tickets.find(item => ['running', 'review'].includes(state.examSessions[item.id]?.phase));
    return `<div class="reader">${headline('practice', 'Репетиция экзамена', 'Два устных ответа, таймер и сверка по критериям')}
      <div class="action-row prep-actions">${pending ? `<a class="button primary" href="${link('exam', pending.id)}">Продолжить репетицию</a>` : ''}${button('Случайный билет', 'exam-random', '', Boolean(pending), 'repeat')}</div>
      <section class="app-section">${sectionHeading('Выбрать билет')}<div class="ticket-grid">${corpus.tickets.map(item => row({ href: link('exam', item.id), symbol: 'list', title: item.title, detail: `${item.prompts.length} вопроса` })).join('')}</div></section></div>`;
  }
  const plans = corpus.examPlan.get(ticket.id) ?? [];
  const attempt = state.examSessions[ticket.id];
  const heading = headline('exam', ticket.title, 'Репетиция экзамена', 'К билетам');
  if (attempt?.phase === 'result') {
    return `<div class="session">${heading}<div class="result-panel">${icon('check', { size: 37 })}<strong>${attempt.score} из ${attempt.total}</strong><p>Критериев вы отметили в своём ответе</p><div class="action-row prep-actions">${button('Попробовать ещё раз', 'exam-restart', ticket.id, true)}<a class="button primary" href="${link('tickets', ticket.id)}">Открыть планы</a></div></div></div>`;
  }
  if (attempt?.phase === 'review') {
    const checked = attempt.checked ?? [];
    return `<div class="session">${heading}<form id="exam-review" data-ticket="${esc(ticket.id)}"><div class="point-stack">${plans.map(plan => `<section class="point exam-review"><h2>${esc(ticket.prompts[plan.number - 1])}</h2>${planBody(corpus, plan)}
      <fieldset><legend>Что прозвучало в ответе</legend>${plan.check.map((criterion, index) => {
        const key = `${plan.number}:${index}`;
        return `<label><input type="checkbox" name="criterion" value="${key}" ${checked.includes(key) ? 'checked' : ''}><span>${esc(criterion)}</span></label>`;
      }).join('')}</fieldset></section>`).join('')}</div><div class="action-row prep-actions"><button type="submit" class="button primary">Сохранить самооценку</button></div></form></div>`;
  }
  const running = attempt?.phase === 'running';
  const timed = running ? Number.isFinite(attempt.endAt) : minutes > 0;
  const clock = running && timed ? timerSeconds(attempt.endAt) : minutes * 60;
  const timeLabel = !running ? 'Время тренировки' : !timed ? 'Говорите в своём темпе'
    : clock ? 'Время на устный ответ' : 'Время вышло. Можно перейти к сверке.';
  return `<div class="session">${heading}<div class="point exam-time"><span ${timed ? 'role="timer"' : ''} id="exam-clock">${timed ? clockText(clock) : 'Без таймера'}</span><p id="exam-clock-label" role="status">${timeLabel}</p>
    ${running ? '' : `<div class="filter-list" aria-label="Время тренировки">${[0, 2, 4, 6].map(value => `<button type="button" class="filter-chip" data-action="exam-minutes" data-id="${value}" aria-pressed="${value === minutes}">${value ? `${value} мин` : 'Без таймера'}</button>`).join('')}</div>`}</div>
    <article class="point ticket-prompts"><h2>Вопросы билета</h2><ol>${ticket.prompts.map(text => `<li>${esc(text)}</li>`).join('')}</ol>${sourceRef(corpus, ticket.ref)}</article>
    <div class="action-row prep-actions">${running ? button('Закончить и свериться', 'exam-review', ticket.id, false, 'check') : button(timed ? 'Запустить таймер' : 'Начать репетицию', 'exam-start', ticket.id, false, 'play')}</div></div>`;
}
