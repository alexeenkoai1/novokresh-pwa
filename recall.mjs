import { icon } from './icons.mjs';
import { TOPICS } from './study.mjs';
import { attr, bar, empty, esc, itemCount, link, pageHeading, sourceRef, topicName } from './display.mjs';
import { isRecallValid, pickRecallTopic } from './recall-engine.mjs';

const questionForms = ['вопрос', 'вопроса', 'вопросов'];

function anchors(item) {
  return `<ul class="recall-anchors" aria-label="Опорные слова">${item.anchors.map(word => `<li>${esc(word)}</li>`).join('')}</ul>`;
}

function action(label, actionName, id = '', secondary = false, extra = '') {
  return `<button type="button" class="button ${secondary ? 'secondary' : 'primary'}" ${attr('action', actionName)} ${id ? attr('id', id) : ''} ${extra}>${esc(label)}</button>`;
}

export function recallHero(corpus, state) {
  const session = isRecallValid(corpus, state.recall) && !state.recall.finished ? state.recall : null;
  const topic = session?.topic ?? pickRecallTopic(corpus, state);
  let time = '≈ 90 сек';
  if (session) time = session.index < session.baseIds.length ? `${session.index + 1} из ${session.baseIds.length}` : 'Повтор вопроса';
  const detail = topic ? `Три вопроса · ${topicName(topic)}` : 'Три вопроса по материалам курса';
  return { time, detail, start: session ? 'Продолжить повтор' : 'Начать повтор' };
}

function recap(corpus, session) {
  const firstRecall = session.baseIds.filter(id => session.results[id]?.first === 'good').length;
  const ordered = [...session.baseIds].sort((a, b) => Number(session.results[a]?.first === 'good') - Number(session.results[b]?.first === 'good'));
  return `<div class="session recall-session">
    ${pageHeading('Опоры перед парой', `${topicName(session.topic)} · Без подсказки в первом круге ${firstRecall} из ${session.baseIds.length}`, link('home'), 'На главную')}
    <section class="recall-recap" aria-label="Короткие ответы по теме">${ordered.map(id => {
      const item = corpus.recallItem.get(id);
      return `<article class="point"><h2>${esc(item.prompt)}</h2>${anchors(item)}<p>${esc(item.phrase)}</p>${sourceRef(corpus, item.ref)}</article>`;
    }).join('')}</section>
    <div class="action-row recall-actions">${action('Новый повтор', 'recall-start')}<a class="button secondary" href="${link('recall', 'topics')}">Выбрать тему</a></div>
  </div>`;
}

export function recallPage(corpus, session) {
  if (!isRecallValid(corpus, session)) return `<div class="session recall-session">${pageHeading('Перед парой', '', link('home'))}${empty('Повтор пока недоступен', 'Конспекты и карточки можно открыть в материалах.', `<a class="button primary" href="${link('library')}">Материалы</a>`)}</div>`;
  if (session.finished) return recap(corpus, session);

  const item = corpus.recallItem.get(session.queue[session.index]);
  const count = session.baseIds.length;
  const retry = session.index >= count;
  const status = retry ? 'Ещё раз из памяти' : `Вопрос ${session.index + 1} из ${count}`;
  const showActions = session.shown
    ? action('Повторить', 'recall-rate', 'again', true) + action(session.hint ? 'Вспомнил с подсказкой' : 'Вспомнил', 'recall-rate', 'good')
    : action(session.hint ? 'Подсказка открыта' : 'Подсказка', 'recall-hint', '', true, `aria-expanded="${session.hint}" aria-controls="recall-hint"${session.hint ? ' disabled' : ''}`)
      + action('Показать ответ', 'recall-reveal', '', false, 'aria-expanded="false" aria-controls="recall-reveal"');

  return `<div class="session recall-session">${pageHeading('Перед парой', topicName(session.topic), link('home'), 'На главную')}
    <div class="recall-progress session-progress"><span>${status}</span><a class="text-link" href="${link('recall', 'topics')}">Выбрать тему</a></div>
    ${bar(Math.min(session.index, count), count, 'Основных вопросов пройдено')}
    <article class="point recall-card" aria-labelledby="recall-question"><h2 class="recall-question" id="recall-question" tabindex="-1">${esc(item.prompt)}</h2>
      ${session.shown ? '' : '<p class="recall-instruction">Произнесите ответ вслух или про себя.</p>'}
      <p class="recall-hint" id="recall-hint" tabindex="-1" ${session.hint && !session.shown ? '' : 'hidden'}>${session.hint && !session.shown ? esc(item.hint) : ''}</p>
      <div class="recall-reveal" id="recall-reveal" ${session.shown ? '' : 'hidden'}>
        ${session.shown ? `${anchors(item)}<div class="recall-phrase" id="recall-phrase" tabindex="-1"><h3>Как сказать на паре</h3><p>${esc(item.phrase)}</p></div>
          ${item.example ? `<p class="recall-example">${esc(item.example)}</p>` : ''}${sourceRef(corpus, item.ref)}` : ''}
      </div>
    </article>
    <div class="action-row recall-actions">${showActions}</div>
  </div>`;
}

export function recallTopics(corpus, state) {
  const topics = Object.entries(TOPICS).map(([id, entry]) => ({ id, entry, count: corpus.recall.filter(item => item.topic === id).length }))
    .filter(topic => topic.count >= 3);
  const current = isRecallValid(corpus, state.recall) ? state.recall : null;
  return `<div class="session recall-session">${pageHeading('Тема перед парой', 'Выберите раздел, который хотите освежить', current ? link('recall') : link('home'), current ? 'К повтору' : 'На главную')}
    <div class="topic-grid recall-topics">${topics.map(({ id, entry, count }) => `<button type="button" class="topic-tile recall-topic" data-action="recall-pick" ${attr('id', id)}><span class="row-icon mint">${icon(entry.icon, { size: 22 })}</span><strong>${esc(entry.name)}</strong><span>${itemCount(count, questionForms)}</span></button>`).join('')}</div>
    <div class="action-row recall-actions">${action('Подобрать по прогрессу', 'recall-pick', 'auto', true)}</div>
  </div>`;
}
