import { icon } from './icons.mjs';
import { bindCardSwipe } from './swipe.mjs';
import { enter, stopMotion } from './motion.mjs';
import {
  TOPICS, SOURCE_TYPES, loadCorpus, readProgress, saveProgress, localDay, currentStreak,
  award, clockText, dueCards, rateCard, recordAnswer, shuffle, matches, numberForm, timerSeconds, todaySession, topicReview,
} from './study.mjs';
import { attr, bar, choices, empty, esc, itemCount, link, pageHeading, row, sectionHeading, sourceRef, topicName } from './display.mjs';
import { casePage, casesPage, dailyHero, dailyPage, examPage, glossaryPage, glossaryResults, roadmapPage, ticketPlanMarkup } from './prep.mjs';
import { createRecall, isRecallValid, rateRecall } from './recall-engine.mjs';
import { recallHero, recallPage, recallTopics } from './recall.mjs';
import { createTelegramContest } from './telegram.mjs';

const main = document.querySelector('#main');
const navigation = document.querySelector('#navigation');
const tools = document.querySelector('#topbar-tools');
const dialog = document.querySelector('#preferences');
const toast = document.querySelector('#toast');
const state = readProgress();
const library = { view: 'topics', topic: 'all', query: '' };
const tabs = [
  ['home', 'Главная'], ['library', 'Материалы'], ['practice', 'Практика'], ['progress', 'Прогресс'],
];
const tabFor = { lesson: 'library', source: 'library', audio: 'library', glossary: 'library', cards: 'practice', quiz: 'practice', tickets: 'practice', daily: 'home', recall: 'home', roadmap: 'practice', case: 'practice', cases: 'practice', exam: 'practice', contest: 'practice' };
const correctForms = ['верный ответ', 'верных ответа', 'верных ответов'];
const dayForms = ['день', 'дня', 'дней'];
const lessonForms = ['занятие', 'занятия', 'занятий'];
const cardForms = ['карточка', 'карточки', 'карточек'];
const questionForms = ['вопрос', 'вопроса', 'вопросов'];
const allPages = new Set([...tabs.map(([page]) => page), ...Object.keys(tabFor)]);
const name = 'Новокрещёнов';
let corpus;
let current = { page: 'home', id: '' };
let installPrompt;
let sw;
let offlineReady = false;
let toastTimer;
let cleanSwipe;
let audioObjectUrl;
let speechActive = false;
let speechUtterance;
let pendingFocus = '';
let pressedTab;
let glossaryQuery = '';
let examMinutes = 4;
let examTimer;
let materialBack = null;
const materialBackLabels = {
  lesson: 'К уроку', glossary: 'К словарю', daily: 'К тренировке', exam: 'К репетиции',
  case: 'К кейсу', quiz: 'К блицу', cards: 'К карточкам', tickets: 'К билету', recall: 'К повтору',
};

const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const reference = (ref, prefix = '') => sourceRef(corpus, ref, prefix);
const contest = createTelegramContest({
  refresh: focus => { if (corpus && current.page === 'contest') redraw(focus); },
  notify,
});

function parseRoute() {
  const [page, id] = location.hash.slice(1).split('/');
  if (!allPages.has(page)) return { page: 'home', id: '' };
  try { return { page, id: decodeURIComponent(id ?? '') }; } catch { return { page, id: '' }; }
}

function routeDepth({ page, id }) {
  if (!tabFor[page]) return 0;
  if (['source', 'audio', 'case'].includes(page) || (['tickets', 'exam', 'roadmap', 'recall'].includes(page) && id)) return 2;
  return 1;
}

function routeEffect(previous, next) {
  if (next.page === 'recall') return 'tab';
  const depth = routeDepth(next);
  if (!depth && next.page !== tabFor[previous.page]) return 'tab';
  return depth < routeDepth(previous) ? 'back' : 'open';
}

function go(page, id = '') {
  const hash = link(page, id);
  if (hash === location.hash) showPage();
  else location.hash = hash;
}

function persist() {
  if (!saveProgress(state)) notify('Браузер ограничил сохранение. Прогресс доступен в этой вкладке.');
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.dataset.visible = 'true';
  toastTimer = setTimeout(() => { delete toast.dataset.visible; }, 3400);
}

function setPlatform() {
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  document.documentElement.dataset.platform = state.settings.platform === 'auto' ? (apple ? 'ios' : 'android') : state.settings.platform;
  document.documentElement.dataset.transparency = state.settings.transparency ? 'system' : 'solid';
}

function navItem(page, label) {
  return `<a class="nav-item" data-nav="${page}" href="${link(page)}"><span class="nav-icon">${icon(page)}</span><span class="nav-label">${label}</span></a>`;
}

function renderChrome() {
  if (!navigation.firstElementChild) {
    navigation.innerHTML = `<nav class="bottom-nav" aria-label="Разделы">${tabs.map(([id, label]) => navItem(id, label)).join('')}</nav>`;
  }
  const active = tabFor[current.page] ?? current.page;
  const nav = navigation.firstElementChild;
  nav.dataset.activeIndex = tabs.findIndex(([page]) => page === active);
  for (const item of nav.querySelectorAll('a')) {
    const chosen = item.dataset.nav === active;
    if (item.hasAttribute('aria-current') === chosen) continue;
    if (chosen) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
    item.querySelector('.nav-icon').innerHTML = icon(item.dataset.nav, { filled: chosen });
  }
  const status = !navigator.onLine ? '<span class="network-status"><span aria-hidden="true"></span>Офлайн</span>' : '';
  const install = isInstalled() || contest.active() ? '' : `<button class="install-button" data-action="install" aria-label="Установить приложение">${icon('download', { size: 19 })}<span>Установить</span></button>`;
  tools.innerHTML = `${status}${install}${iconButton('settings', 'Настройки', 'settings')}`;
}

function iconButton(symbol, title, action, id = '', extra = '') {
  return `<button type="button" class="icon-button" ${attr('action', action)} ${id ? attr('id', id) : ''} aria-label="${esc(title)}" ${extra}>${icon(symbol)}</button>`;
}

function nextLesson() {
  const uncompleted = corpus.lessons.find(item => !state.lessons[item.id]);
  return corpus.lesson.get(state.lastLesson && !state.lessons[state.lastLesson] ? state.lastLesson : '') ?? uncompleted ?? corpus.lessons[0];
}

function metric(symbol, value, label, tone = '') {
  return `<div class="metric ${tone}"><strong>${icon(symbol, { size: 21 })}<span>${value}</span></strong><span>${esc(label)}</span></div>`;
}

function metrics() {
  const lessons = Object.keys(state.lessons).filter(id => corpus.lesson.has(id)).length;
  const streak = currentStreak(state);
  return `<div class="metrics">${metric('book', `${lessons}<span class="metric-total"> / ${corpus.lessons.length}</span>`, 'занятий')}${metric('bolt', state.score, 'очков', 'lime')}${metric('flame', streak, numberForm(streak, dayForms) + ' подряд', 'amber')}</div>`;
}

function reviewLabel(fallback) {
  const available = dueCards(corpus.cards, state);
  const scheduled = available.filter(card => state.reviews[card.id]).length;
  if (scheduled) return `${scheduled} к повтору`;
  return available.length ? 'Новые карточки' : fallback;
}

function fastTile(action, symbol, title, detail, color, href = '') {
  const body = `<span class="mode-icon ${color}">${icon(symbol, { size: 24 })}</span><strong>${esc(title)}</strong><span>${esc(detail)}</span>`;
  return href ? `<a class="mode-tile" href="${href}">${body}</a>` : `<button type="button" class="mode-tile" ${attr('action', action)}>${body}</button>`;
}

function home() {
  const lesson = nextLesson();
  const resume = lesson && lesson.id === state.lastLesson && !state.lessons[lesson.id];
  const quizResume = state.sessions.quiz && !state.sessions.quiz.finished;
  const today = dailyHero(state);
  const recall = recallHero(corpus, state);
  return `${pageHeading(name, 'Государственное и муниципальное управление')}
    <section class="hero recall-hero" aria-labelledby="hero-title">
      <img class="hero-art" src="./assets/notebook.webp" alt="" decoding="async" fetchpriority="high">
      <div class="hero-body"><span class="hero-time">${icon('clock', { size: 17 })} ${esc(recall.time)}</span><h2 id="hero-title">Вспомнить главное</h2>
      <p class="hero-detail">${esc(recall.detail)}</p><button class="button primary hero-button" type="button" data-action="recall-start">${esc(recall.start)}${icon('arrow-right', { size: 20 })}</button></div>
    </section>
    <div class="recall-home-links">
      ${row({ href: today.href, symbol: 'clock', title: 'Практика на сегодня', detail: today.time })}
      ${lesson ? row({ href: link('lesson', lesson.id), symbol: 'book', title: lesson.title, detail: `${resume ? 'Продолжить чтение' : 'Занятие курса'} · ${lesson.minutes} мин` }) : ''}
    </div>
    <section class="app-section" aria-labelledby="modes-title"><div class="section-heading"><h2 id="modes-title">Быстрые режимы</h2></div>
      <div class="mode-grid">${fastTile('start-quiz', 'bolt', 'Блиц', quizResume ? 'Продолжить' : '5 вопросов', 'lime')}${fastTile('start-cards', 'layers', 'Карточки', reviewLabel('Вспомнить'), 'mint')}${fastTile('', 'list', 'Билеты', 'К экзамену', 'lavender', link('tickets'))}</div>
    </section>
    <section class="app-section">${sectionHeading('Ваш прогресс', 'Подробнее', link('progress'))}${metrics()}</section>`;
}

function sourceKind(source) {
  const duration = source.duration ? ` · ${Math.max(1, Math.round(source.duration / 60))} мин` : '';
  return `${SOURCE_TYPES[source.kind] ?? 'Источник'}${source.year ? ` · ${source.year}` : ''}${duration}`;
}

function lessonRow(lesson) {
  return row({ href: link('lesson', lesson.id), symbol: TOPICS[lesson.topic]?.icon ?? 'book', title: lesson.title,
    detail: `${topicName(lesson.topic)} · ${lesson.minutes} мин`, end: state.lessons[lesson.id] ? 'check' : 'chevron-right' });
}

function sourceRow(source) {
  const audio = source.kind === 'audio';
  return row({ href: link(audio ? 'audio' : 'source', source.id), symbol: audio ? 'headphones' : 'book', title: source.title,
    detail: `${sourceKind(source)}${audio || !source.byline ? '' : ` · ${source.byline}`}`, color: audio ? 'lavender' : 'mint' });
}

function libraryResults() {
  const { query, topic, view } = library;
  const findSource = source => matches(query, source.title, source.file, source.byline, source.note, source.chapters?.map(chapter => [chapter.title, chapter.summary]));
  if (view === 'source' || view === 'audio') {
    const results = corpus.sources.filter(source => (view === 'audio' ? source.kind === 'audio' : source.kind !== 'audio') && findSource(source));
    return results.length ? `<div class="list-stack">${results.map(sourceRow).join('')}</div>` : empty('Совпадений нет', 'Попробуйте сократить запрос.');
  }
  const results = corpus.lessons.filter(lesson => (topic === 'all' || lesson.topic === topic) &&
    matches(query, topicName(lesson.topic), lesson.title, lesson.description, lesson.points.map(point => [point.title, point.text, corpus.source.get(point.ref.sourceId)?.byline])));
  if (view === 'stances') {
    const points = results.flatMap(lesson => lesson.points.filter(point => point.stance && matches(query, lesson.title, point.title, point.text, corpus.source.get(point.ref.sourceId)?.byline)));
    return points.length ? `<div class="point-stack">${points.map(point => `<article class="point stance"><h2>${esc(point.title)}</h2><p>${esc(point.text)}</p>${reference(point.ref)}</article>`).join('')}</div>` : empty('Совпадений нет', 'Выберите другую тему или измените запрос.');
  }
  const selected = view === 'saved' ? results.filter(lesson => state.bookmarks.includes(lesson.id)) : results;
  if (selected.length) return `<div class="list-stack">${selected.map(lessonRow).join('')}</div>`;
  return view === 'saved' && !state.bookmarks.length ? empty('Закладок пока нет', 'Откройте занятие и нажмите на значок закладки вверху.') : empty('Совпадений нет', 'Выберите другую тему или измените запрос.');
}

function filter(kind, active, values) {
  return values.map(([id, label]) => `<button type="button" class="filter-chip" ${attr('action', kind)} ${attr('id', id)} aria-pressed="${id === active}">${esc(label)}</button>`).join('');
}

function libraryPage() {
  const views = [['topics', 'Темы'], ['stances', 'Позиции автора'], ['audio', 'Аудио'], ['source', 'Источники'], ['saved', 'Закладки']];
  const showTopics = ['topics', 'stances', 'saved'].includes(library.view);
  return `${pageHeading('Материалы', 'Конспекты лекций, статьи и аудиообзоры')}
    <div class="library-tools"><label class="search-field">${icon('search', { size: 22 })}<span class="sr-only">Поиск по материалам</span><input id="library-query" type="search" placeholder="Тема, автор или понятие" value="${esc(library.query)}" autocomplete="off"></label>
    <div class="filter-list filter-views" aria-label="Виды материалов">${filter('library-view', library.view, views)}<a class="filter-chip glossary-link" href="${link('glossary')}">Словарь${icon('chevron-right', { size: 16 })}</a></div>
    ${showTopics ? `<div class="filter-list filter-topics" aria-label="Разделы курса">${filter('topic', library.topic, [['all', 'Все темы'], ...Object.entries(TOPICS).map(([id, value]) => [id, value.name])])}</div>` : ''}</div>
    <div id="library-results" class="library-results" aria-live="polite">${libraryResults()}</div>`;
}

function lessonPage(lesson) {
  if (!lesson) return missing('Занятие', 'library');
  const bookmarked = state.bookmarks.includes(lesson.id);
  const complete = Boolean(state.lessons[lesson.id]);
  return `<div class="reader">
    <div class="reader-actions"><a class="back-link" href="#library">${icon('arrow-left', { size: 20 })} Материалы</a>
    <div>${iconButton('headphones', speechActive ? 'Остановить чтение' : 'Озвучить занятие', 'speak', lesson.id, `id="speak-button" ${'speechSynthesis' in window ? '' : 'hidden'}`)}
    ${iconButton('favorite', bookmarked ? 'Убрать закладку' : 'Сохранить занятие', 'bookmark', lesson.id, `id="bookmark-button" aria-pressed="${bookmarked}"`)}</div></div>
    <div class="page-heading reader-heading"><span class="lesson-meta">${esc(topicName(lesson.topic))} <span aria-hidden="true">·</span> ${lesson.minutes} мин</span><h1>${esc(lesson.title)}</h1><p>${esc(lesson.description)}</p></div>
    <div class="point-stack">${lesson.points.map(point => `<article class="point${point.stance ? ' stance' : ''}">${point.stance ? '<small class="stance-label">Позиция в публикации</small>' : ''}<h2>${esc(point.title)}</h2><p>${esc(point.text)}</p>${reference(point.ref)}</article>`).join('')}</div>
    <aside class="takeaway"><h2>Запомнить</h2><p>${esc(lesson.takeaway)}</p></aside>
    ${lesson.exam ? `<details class="disclosure"><summary>Как ответить на экзамене${icon('chevron-right', { size: 20 })}</summary><div><h2>${esc(lesson.exam.question)}</h2><ol>${lesson.exam.outline.map(item => `<li>${esc(item)}</li>`).join('')}</ol>${reference(lesson.exam.ref)}</div></details>` : ''}
    <div class="action-row"><button type="button" class="button primary" data-action="complete" data-id="${esc(lesson.id)}" ${complete ? 'disabled' : ''}>${icon('check', { size: 20 })}${complete ? 'Пройдено' : 'Отметить пройденным'}</button>
    ${corpus.cards.some(item => item.lessonId === lesson.id) ? `<button type="button" class="button secondary" data-action="lesson-cards" data-id="${esc(lesson.id)}">${icon('layers', { size: 20 })}Карточки занятия</button>` : ''}</div></div>`;
}

function missing(title, back) {
  return `${pageHeading(title, '', link(back))}${empty('Раздел не найден', 'Вернитесь к списку и выберите материал заново.')}`;
}

function relatedLessons(source) {
  return corpus.lessons.filter(lesson => source.lessonIds?.includes(lesson.id) || lesson.points.some(point => point.ref?.sourceId === source.id));
}

function sourcePage(source) {
  if (!source) return missing('Источник', 'library');
  if (source.kind === 'audio') return audioPage(source);
  const related = relatedLessons(source);
  const info = [sourceKind(source), source.byline].filter(Boolean).join(' · ');
  const published = source.url && /^https:\/\//.test(source.url);
  return `<div class="reader">${pageHeading(source.title, info, materialBack?.href ?? link('library'), materialBack?.label ?? 'Материалы')}<div class="point source-card"><h2>${published ? 'Публикация' : 'Файл в архиве'}</h2><p class="filename">${esc(source.file)}</p>${source.note ? `<p>${esc(source.note)}</p>` : ''}${published ? `<p><a class="text-link" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">Открыть публикацию${icon('arrow-right', { size: 18 })}</a></p>` : ''}</div>
    ${related.length ? `<section class="app-section">${sectionHeading('Занятия по источнику')}<div class="list-stack">${related.map(lessonRow).join('')}</div></section>` : ''}</div>`;
}

function timestamp(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function audioPage(source) {
  if (!source || source.kind !== 'audio') return missing('Аудиообзор', 'library');
  const chapters = source.chapters ?? [];
  const related = relatedLessons(source);
  return `<div class="reader">${pageHeading(source.title, sourceKind(source), materialBack?.href ?? link('library'), materialBack?.label ?? 'Материалы')}
    <div class="point source-card"><h2>Прослушать запись</h2><p class="filename">${esc(source.file)}</p><p>Выберите этот файл на телефоне. Запись воспроизводится с устройства.</p>
    ${source.note ? `<p>${esc(source.note)}</p>` : ''}
    <label class="file-picker button secondary">${icon('headphones', { size: 20 })}Выбрать аудиофайл<input id="audio-file" type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.aac,.flac" aria-label="Выбрать аудиофайл"></label>
    <audio id="audio-player" controls preload="metadata" hidden></audio></div>
    ${chapters.length ? `<section class="app-section">${sectionHeading('Главы и конспект')}<div class="point-stack">${chapters.map(chapter => `<article class="point"><button class="chapter-time" data-action="chapter" data-id="${Number(chapter.start)}" aria-label="Перейти к ${timestamp(chapter.start)}">${icon('play', { size: 18 })}${timestamp(chapter.start)}</button><h2>${esc(chapter.title)}</h2><p>${esc(chapter.summary)}</p></article>`).join('')}</div></section>` : ''}
    ${related.length ? `<section class="app-section">${sectionHeading('Занятия по теме')}<div class="list-stack">${related.map(lessonRow).join('')}</div></section>` : ''}</div>`;
}

function practiceOption(action, symbol, title, detail, color, id = '') {
  return `<button type="button" class="list-row" ${attr('action', action)} ${id ? attr('id', id) : ''}><span class="row-icon ${color}">${icon(symbol, { size: 23 })}</span><span class="row-text"><strong>${esc(title)}</strong><small>${esc(detail)}</small></span><span class="row-end">${icon('chevron-right', { size: 21 })}</span></button>`;
}

function practicePage() {
  const mistakes = corpus.questions.filter(question => state.quiz[question.id]?.lastCorrect === false).length;
  const quizResume = state.sessions.quiz && !state.sessions.quiz.finished;
  const cardResume = state.sessions.cards && !state.sessions.cards.finished;
  const today = dailyHero(state);
  const recall = recallHero(corpus, state);
  const competition = row({ href: link('contest'), symbol: 'trophy', title: 'Соревнование в Telegram', detail: 'Раунд дня, рейтинг и вызов другу', color: 'amber' });
  return `${pageHeading('Практика', 'Вспомните главное перед парой или экзаменом')}
    <div class="practice-today list-stack"><div class="recall-entry">${practiceOption('recall-start', 'bolt', 'Вспомнить главное', recall.time, 'lime')}</div>${row({ href: link('daily'), symbol: 'clock', title: today.title, detail: today.time, color: 'mint' })}${contest.active() ? competition : ''}</div>
    <div class="practice-grid"><section class="practice-block"><div class="practice-intro"><span class="mode-icon lime">${icon('bolt')}</span><h2>Блиц</h2><p>Выберите ответ и сразу проверьте себя.</p></div>
    <div class="list-stack">${practiceOption('start-quiz', 'play', quizResume ? 'Продолжить блиц' : '5 вопросов', 'Короткий раунд в дороге', 'lime')}${practiceOption('fresh-quiz', 'list', '10 вопросов', 'Тренировка перед парой', 'mint', '10')}${mistakes ? practiceOption('mistakes', 'repeat', 'Повторить ошибки', itemCount(mistakes, questionForms), 'amber') : ''}</div></section>
    <section class="practice-block"><div class="practice-intro"><span class="mode-icon mint">${icon('layers')}</span><h2>Карточки</h2><p>Сначала ответьте по памяти, затем сверяйтесь.</p></div>
    <div class="list-stack">${practiceOption('start-cards', 'play', cardResume ? 'Продолжить повторение' : 'Повторить карточки', reviewLabel('Всё повторено'), 'mint')}${practiceOption('all-cards', 'layers', 'Вся колода', itemCount(corpus.cards.length, cardForms), 'mint')}</div></section></div>
    <section class="app-section">${sectionHeading('Активная подготовка')}<div class="prep-link-grid">
    ${row({ href: link('roadmap'), symbol: 'layers', title: 'Темы курса', detail: 'Отдельные раунды по каждому разделу' })}
    ${row({ href: link('cases'), symbol: 'book', title: 'Мини-кейсы', detail: 'Применить теорию к ситуации' })}
    ${row({ href: link('tickets'), symbol: 'list', title: 'Билеты и планы', detail: `${corpus.tickets.length} билетов к экзамену`, color: 'lavender' })}
    ${row({ href: link('exam'), symbol: 'clock', title: 'Репетиция экзамена', detail: 'Таймер ответа и самопроверка', color: 'lavender' })}
    </div></section>`;
}

function startCards({ lessonId = '', topic = '', all = false, force = false } = {}) {
  if (!force && state.sessions.cards && !state.sessions.cards.finished) {
    go('cards');
    return;
  }
  const pool = corpus.cards.filter(card => (!lessonId || card.lessonId === lessonId) && (!topic || corpus.lesson.get(card.lessonId)?.topic === topic));
  const due = dueCards(pool, state);
  const items = (all || lessonId || !due.length ? pool : due).slice(0, all ? pool.length : 8);
  state.sessions.cards = { ids: items.map(item => item.id), index: 0, shown: {}, rated: {}, xp: 0, finished: false };
  persist();
  go('cards');
}

function deckPage() {
  const session = state.sessions.cards;
  if (!session?.ids.length) return `${pageHeading('Карточки', '', link('practice'))}${empty('Откройте колоду', 'Начните с нескольких карточек на повторение.', '<button class="button primary" data-action="all-cards">Начать повторение</button>')}`;
  if (session.finished) {
    const remembered = Object.values(session.rated).filter(Boolean).length;
    return `${pageHeading('Повторение завершено', '', link('practice'))}<div class="result-panel">${icon('check', { size: 36 })}<strong>${remembered} из ${session.ids.length}</strong><p>Вы вспомнили ${itemCount(remembered, ['карточку', 'карточки', 'карточек'])}.${remembered === session.ids.length ? '' : ' Трудные карточки вернутся к повторению через 10 минут.'}</p><span class="result-xp">${icon('bolt', { size: 20 })} +${session.xp} очков</span><a class="button primary" href="#practice">К практике</a></div>`;
  }
  const card = corpus.card.get(session.ids[session.index]);
  if (!card) return missing('Карточки', 'practice');
  const shown = session.shown[card.id];
  const rated = Object.hasOwn(session.rated, card.id);
  const marked = rated ? `<span class="lesson-meta">${session.rated[card.id] ? 'Вспомнили' : 'Повторить ещё раз'}</span>` : '';
  const lesson = corpus.lesson.get(card.lessonId);
  return `<div class="session">${pageHeading('Карточки', '', link('practice'))}
    <div class="session-progress"><span>${session.index + 1} из ${session.ids.length}</span><span>${Object.keys(session.rated).length} проверено</span></div>${bar(Object.keys(session.rated).length, session.ids.length, 'Карточек проверено')}
    <article class="flash-card" tabindex="0" aria-label="Карточка ${session.index + 1} из ${session.ids.length}">
      <div class="flash-content"><span class="lesson-meta">${esc(topicName(lesson?.topic))}</span><h2>${esc(card.front)}</h2>
      <div class="flash-answer" ${shown ? '' : 'data-veiled aria-hidden="true" inert'}><p>${esc(card.back)}</p>${reference(card.ref)}</div></div>
    </article>
    <div class="card-rate">${!shown ? '<button type="button" id="flip-button" class="button primary" data-action="reveal">Показать ответ</button>' : rated ? marked : `<button type="button" class="button secondary" id="rate-again" data-action="rate" data-id="again">${icon('repeat', { size: 20 })}Ещё раз</button><button type="button" class="button primary" data-action="rate" data-id="good">${icon('check', { size: 20 })}Помню</button>`}</div>
    <div class="card-travel"><button type="button" class="button quiet" id="card-prev" data-action="card-step" data-id="-1" ${session.index === 0 ? 'disabled' : ''}>${icon('chevron-left', { size: 20 })}Назад</button><span>Свайп или кнопки</span><button type="button" class="button quiet" id="card-next" data-action="card-step" data-id="1" ${session.index + 1 >= session.ids.length ? 'disabled' : ''}>Дальше${icon('chevron-right', { size: 20 })}</button></div></div>`;
}

function canMoveCard(direction) {
  const session = state.sessions.cards;
  const next = session.index + direction;
  return next >= 0 && next < session.ids.length;
}

function moveCard(direction, focus = '') {
  if (!canMoveCard(direction)) return;
  state.sessions.cards.index += direction;
  persist();
  redraw(focus);
  enter(main.querySelector('.flash-content'), 'step', direction);
}

function applyRating(recalled) {
  const session = state.sessions.cards;
  const id = session.ids[session.index];
  if (!session.shown[id] || Object.hasOwn(session.rated, id)) return;
  session.rated[id] = recalled;
  session.xp += rateCard(state, id, recalled);
  const order = [...session.ids.slice(session.index + 1), ...session.ids.slice(0, session.index)];
  const next = order.find(key => !Object.hasOwn(session.rated, key));
  if (next) session.index = session.ids.indexOf(next);
  else session.finished = true;
  persist();
  redraw(next ? '#flip-button' : '.result-panel');
  enter(main.querySelector(next ? '.flash-content' : '.result-panel'), next ? 'step' : 'feedback');
}

function startQuiz(length = 5, mode = 'normal', force = false, topic = '') {
  const existing = state.sessions.quiz;
  if (!force && existing && !existing.finished) {
    go('quiz');
    return;
  }
  const pool = corpus.questions.filter(question => (mode !== 'mistakes' || state.quiz[question.id]?.lastCorrect === false) && (!topic || corpus.lesson.get(question.lessonId)?.topic === topic));
  const items = shuffle(pool).slice(0, length);
  state.sessions.quiz = { ids: items.map(question => question.id), index: 0, chosen: {}, xp: 0, finished: false, mode, topic,
    order: Object.fromEntries(items.map(question => [question.id, shuffle(question.options.map((_, index) => index))])) };
  persist();
  go('quiz');
}

function quizPage() {
  const session = state.sessions.quiz;
  if (!session?.ids.length) return `${pageHeading('Блиц', '', link('practice'))}${empty('Готовы проверить себя?', 'Короткий раунд из пяти вопросов.', '<button class="button primary" data-action="fresh-quiz" data-id="5">Начать блиц</button>')}`;
  if (session.finished) {
    const wrong = session.ids.map(id => corpus.question.get(id)).filter(item => item && session.chosen[item.id] !== item.answer);
    const correct = session.ids.length - wrong.length;
    return `<div class="session">${pageHeading('Блиц завершён', '', link('practice'))}<div class="result-panel">${icon(correct === session.ids.length ? 'trophy' : 'check', { size: 37 })}<strong>${correct} из ${session.ids.length}</strong><p>${itemCount(correct, correctForms)}</p><span class="result-xp">${icon('bolt', { size: 20 })} +${session.xp} очков</span><div class="action-row">${wrong.length ? '<button class="button primary" type="button" data-action="mistakes">Повторить ошибки</button>' : ''}<button class="button ${wrong.length ? 'secondary' : 'primary'}" type="button" data-action="fresh-quiz" data-id="5">Новый блиц</button></div></div>
      ${wrong.length ? `<section class="app-section">${sectionHeading('Разбор ошибок')}<div class="point-stack">${wrong.map(item => `<article class="point"><h2>${esc(item.prompt)}</h2><p><strong>${esc(item.options[item.answer])}</strong></p><p>${esc(item.explanation)}</p>${reference(item.ref)}</article>`).join('')}</div></section>` : ''}</div>`;
  }
  const question = corpus.question.get(session.ids[session.index]);
  if (!question) return missing('Блиц', 'practice');
  const picked = session.chosen[question.id];
  const answered = Number.isInteger(picked);
  const isRight = picked === question.answer;
  return `<div class="session">${pageHeading(session.mode === 'mistakes' ? 'Повтор ошибок' : 'Блиц', session.topic ? topicName(session.topic) : '', link('practice'))}
    <div class="session-progress"><span>Вопрос ${session.index + 1} из ${session.ids.length}</span><span>${Object.keys(session.chosen).length} отвечено</span></div>${bar(Object.keys(session.chosen).length, session.ids.length, 'Вопросов отвечено')}
    <section class="question-block" aria-labelledby="question-title"><h2 id="question-title" tabindex="-1">${esc(question.prompt)}</h2>
    ${choices({ options: question.options, order: session.order[question.id], picked, answer: question.answer, action: 'answer' })}</section>
    ${answered ? `<div class="quiz-feedback${isRight ? ' correct' : ' incorrect'}" id="quiz-feedback" tabindex="-1"><strong>${isRight ? 'Верно' : 'Разберём ответ'}</strong><p>${esc(question.explanation)}</p>${reference(question.ref)}</div><button class="button primary next-quiz" type="button" data-action="quiz-next">${session.index + 1 === session.ids.length ? 'Показать результат' : 'Дальше'}${icon('arrow-right', { size: 20 })}</button>` : ''}</div>`;
}

function answerQuestion(option) {
  const session = state.sessions.quiz;
  const question = corpus.question.get(session.ids[session.index]);
  if (Object.hasOwn(session.chosen, question.id) || !question.options[option]) return;
  session.chosen[question.id] = option;
  session.xp += recordAnswer(state, question.id, option === question.answer);
  persist();
  redraw('#quiz-feedback');
  enter(main.querySelector('#quiz-feedback'), 'feedback');
  main.querySelector('.next-quiz')?.scrollIntoView({ block: 'nearest' });
}

function ticketPage(ticket) {
  if (current.id && !ticket) return missing('Экзаменационный билет', 'tickets');
  if (!ticket) return `<div class="reader">${pageHeading('Экзаменационные билеты', 'ТиМ СГУ · 2026–2027 учебный год', link('practice'))}<button type="button" class="button primary random-ticket" data-action="random-ticket">${icon('repeat', { size: 20 })}Случайный билет</button><div class="ticket-grid">${corpus.tickets.map((item, index) => row({ href: link('tickets', item.id), title: item.title, symbol: 'list', detail: itemCount(item.prompts.length, questionForms), end: state.days[localDay()]?.[`ticket:${item.id}`] ? 'check' : 'chevron-right', color: index % 2 ? 'mint' : 'lavender' })).join('')}</div></div>`;
  const lessons = (ticket.lessonIds ?? []).map(id => corpus.lesson.get(id)).filter(Boolean);
  const plans = ticketPlanMarkup(corpus, ticket);
  const practiced = Boolean(state.days[localDay()]?.[`ticket:${ticket.id}`]);
  return `<div class="reader">${pageHeading(ticket.title, 'Экзаменационный билет', link('tickets'))}
    <div class="point ticket-prompts"><h2>Вопросы</h2><ol>${ticket.prompts.map(prompt => `<li>${esc(prompt)}</li>`).join('')}</ol>${reference(ticket.ref)}</div>
    <div class="action-row"><a class="button primary" href="${link('exam', ticket.id)}">${icon('clock', { size: 20 })}Репетировать</a><button type="button" class="button secondary" data-action="practice-ticket" data-id="${esc(ticket.id)}" ${practiced ? 'disabled' : ''}>${icon('check', { size: 20 })}${practiced ? 'Отрепетировано сегодня' : 'Ответил вслух'}</button></div>
    ${plans ? `<section class="app-section">${sectionHeading('Планы ответов')}${plans}</section>` : ''}
    ${lessons.length ? `<section class="app-section">${sectionHeading('Связанные занятия')}<div class="list-stack">${lessons.map(lessonRow).join('')}</div></section>` : ''}
    <div class="action-row"><button type="button" class="button secondary" data-action="random-ticket">Следующий случайный</button></div></div>`;
}

function progressPage() {
  const complete = corpus.lessons.filter(lesson => state.lessons[lesson.id]).length;
  const reviewed = corpus.cards.filter(card => state.reviews[card.id]).length;
  const mistakes = corpus.questions.filter(question => state.quiz[question.id]?.lastCorrect === false).length;
  const saved = corpus.lessons.filter(lesson => state.bookmarks.includes(lesson.id)).length;
  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const key = localDay(index - 6);
    const date = new Date(`${key}T12:00:00`);
    const label = new Intl.DateTimeFormat('ru', { weekday: 'short' }).format(date);
    const active = Boolean(state.days[key]);
    return `<li ${active ? 'class="studied"' : ''} ${index === 6 ? 'aria-current="date"' : ''}><span>${esc(label)}</span><span class="day-mark" aria-label="${active ? 'Было занятие' : 'Без занятий'}">${active ? icon('check', { size: 16 }) : date.getDate()}</span></li>`;
  }).join('');
  const badges = [['Первое занятие', 'Пройти одно занятие', complete > 0], ['Вспомнил главное', 'Проверить 10 карточек', reviewed >= 10], ['Три дня подряд', 'Заниматься три дня подряд', longestStreak() >= 3]];
  const review = topicReview(corpus, state).slice(0, 3);
  const lastExam = state.examResults.find(result => corpus.ticket.has(result.ticketId));
  return `${pageHeading('Прогресс', 'Занятия и повторения на этом устройстве')}${metrics()}
    <div class="progress-grid app-section"><section class="progress-panel"><h2>Последние 7 дней</h2><ol class="week-strip">${weekdays}</ol></section>
    <section class="progress-panel"><h2>Пройдено по курсу</h2><p>${complete} из ${itemCount(corpus.lessons.length, lessonForms)}</p>${bar(complete, corpus.lessons.length, 'Занятий пройдено')}</section></div>
    <section class="app-section">${sectionHeading('К повторению')}<div class="list-stack">${practiceOption('start-cards', 'layers', 'Карточки', reviewLabel('На сегодня всё повторено'), 'mint')}${practiceOption(mistakes ? 'mistakes' : 'start-quiz', 'repeat', mistakes ? 'Ошибки блица' : 'Блиц', mistakes ? itemCount(mistakes, questionForms) : 'Новый раунд', 'amber')}${practiceOption('open-saved', 'favorite', 'Закладки', `${saved} сохранено`, 'lavender')}</div></section>
    ${review.length ? `<section class="app-section">${sectionHeading('Темы для повторения')}<div class="list-stack">${review.map(([topic]) => row({ href: link('roadmap', topic), symbol: 'repeat', title: topicName(topic), detail: 'Есть ошибки или трудные ответы', color: 'amber' })).join('')}</div></section>` : ''}
    ${lastExam ? `<section class="app-section">${sectionHeading('Последняя репетиция')}<div class="list-stack">${row({ href: link('exam', lastExam.ticketId), symbol: 'clock', title: corpus.ticket.get(lastExam.ticketId).title, detail: `${lastExam.score} из ${lastExam.total} критериев самооценки`, color: 'lavender' })}</div></section>` : ''}
    <section class="app-section">${sectionHeading('Достижения')}<div class="achievements">${badges.map(([title, detail, earned]) => `<div class="achievement ${earned ? 'earned' : ''}"><span class="row-icon ${earned ? 'amber' : 'mint'}">${icon(earned ? 'trophy' : 'info', { size: 22 })}</span><strong>${esc(title)}</strong><span>${esc(earned ? 'Получено' : detail)}</span></div>`).join('')}</div></section>`;
}

function longestStreak() {
  const dates = Object.keys(state.days).sort();
  let longest = 0;
  let run = 0;
  let previous;
  for (const date of dates) {
    const yesterday = localDay(-1, new Date(`${date}T12:00:00`));
    run = previous === yesterday ? run + 1 : 1;
    longest = Math.max(run, longest);
    previous = date;
  }
  return longest;
}

const pages = {
  home, library: libraryPage, lesson: () => lessonPage(corpus.lesson.get(current.id)),
  source: () => sourcePage(corpus.source.get(current.id)), audio: () => audioPage(corpus.source.get(current.id)),
  practice: practicePage, cards: deckPage, quiz: quizPage,
  tickets: () => ticketPage(corpus.ticket.get(current.id)), progress: progressPage,
  daily: () => dailyPage(corpus, state), roadmap: () => roadmapPage(corpus, state, current.id),
  recall: () => current.id === 'topics' ? recallTopics(corpus, state) : recallPage(corpus, state.recall),
  glossary: () => glossaryPage(corpus, glossaryQuery),
  cases: () => casesPage(corpus, state, current.id), case: () => casePage(corpus, state, corpus.case.get(current.id)),
  exam: () => current.id && !corpus.ticket.has(current.id) ? missing('Репетиция экзамена', 'exam') : examPage(corpus, state, corpus.ticket.get(current.id), examMinutes),
  contest: contest.render,
};

function redraw(focus = '') {
  cleanSwipe?.();
  cleanSwipe = undefined;
  main.dataset.page = current.page;
  main.innerHTML = pages[current.page]();
  syncExamClock();
  const heading = main.querySelector('h1');
  document.title = `${heading?.textContent ?? name} · Перед парой`;
  const card = main.querySelector('.flash-card');
  if (card) cleanSwipe = bindCardSwipe(card, direction => moveCard(direction), canMoveCard);
  if (focus) {
    const target = main.querySelector(focus) ?? main;
    if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.tabIndex = -1;
    (target.matches(':disabled') ? main : target).focus({ preventScroll: true });
  }
}

function showPage({ takeFocus = false } = {}) {
  const previous = current;
  current = parseRoute();
  const changed = current.page !== previous.page || current.id !== previous.id;
  if (changed) stopMotion(main);
  if (changed && ['source', 'audio'].includes(current.page)) {
    const label = materialBackLabels[previous.page];
    materialBack = label ? { href: link(previous.page, previous.id), label } : null;
  }
  if (audioObjectUrl && changed) {
    main.querySelector('audio')?.pause();
    URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = undefined;
  }
  if (speechActive && changed) stopSpeech();
  renderChrome();
  if (!corpus) return;
  if (current.page === 'daily') {
    const plan = todaySession(corpus, state);
    if (plan !== state.daily) { state.daily = plan; persist(); }
  }
  if (current.page === 'recall' && current.id !== 'topics' && !isRecallValid(corpus, state.recall)) {
    state.recall = createRecall(corpus, state);
    if (state.recall) persist();
  }
  if (current.page === 'lesson' && corpus.lesson.has(current.id) && !state.lessons[current.id] && current.id !== state.lastLesson) {
    state.lastLesson = current.id;
    persist();
  }
  redraw(takeFocus ? 'h1' : '');
  if (current.page === 'contest') contest.open();
  if (takeFocus) {
    window.scrollTo(0, 0);
    if (changed) enter(main, routeEffect(previous, current));
  }
}

function changeLibrary(view, topic = library.topic) {
  library.view = view;
  library.topic = topic;
  redraw(pendingFocus);
}

function renderDialog(installOnly = false) {
  const ios = document.documentElement.dataset.platform === 'ios';
  const status = offlineReady ? 'Готово к работе без сети' : 'Материалы сохраняются после первой полной загрузки';
  let installSteps = '<p>Откройте меню браузера и выберите установку приложения или добавление на главный экран.</p>';
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (ios && navigator.maxTouchPoints > 1)) {
    installSteps = '<ol><li>Откройте эту страницу в Safari.</li><li>Нажмите «Поделиться» и выберите «На экран Домой».</li><li>Включите «Открыть как веб-приложение» и нажмите «Добавить».</li></ol>';
  }
  dialog.innerHTML = `<div class="dialog-head"><h2 id="preferences-title">${installOnly ? 'Установка' : 'Настройки'}</h2>${iconButton('close', 'Закрыть', 'close-dialog')}</div>
    ${installOnly ? `<div class="install-guide">${installSteps}</div>` : `<fieldset class="platform-switch"><legend>Оформление</legend><div class="segment">${[['auto', 'Авто'], ['android', 'Android'], ['ios', 'iPhone']].map(([value, label]) => `<label><input type="radio" name="platform" value="${value}" ${state.settings.platform === value ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div></fieldset>
    <label class="transparency-setting"><span>Прозрачная панель на iPhone</span><input type="checkbox" name="transparency" ${state.settings.transparency ? 'checked' : ''} role="switch"></label>
    ${!isInstalled() ? '<button class="button primary" type="button" data-action="install">Установить приложение</button>' : ''}`}
    <p class="offline-status">${icon(offlineReady ? 'check' : 'download', { size: 19 })}${status}</p>`;
  if (!dialog.open) dialog.showModal();
  if (installOnly) dialog.querySelector('button').focus();
}

async function installApp() {
  if (!installPrompt) {
    renderDialog(true);
    return;
  }
  try {
    const prompt = installPrompt;
    installPrompt = undefined;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') {
      dialog.close();
      notify('Приложение добавлено');
    }
  } catch {
    renderDialog(true);
  }
}

function stopSpeech() {
  speechActive = false;
  speechUtterance = undefined;
  window.speechSynthesis?.cancel();
  document.querySelector('#speak-button')?.setAttribute('aria-label', 'Озвучить занятие');
}

function speakLesson(id) {
  if (speechActive) { stopSpeech(); return; }
  const lesson = corpus.lesson.get(id);
  const voice = speechSynthesis.getVoices().find(item => item.lang.toLowerCase().startsWith('ru') && item.localService);
  if (!voice) { notify('Для озвучки нужен русский голос в настройках устройства.'); return; }
  const speech = new SpeechSynthesisUtterance([lesson.title, ...lesson.points.flatMap(point => [point.title, point.text]), lesson.takeaway].join('. '));
  speech.voice = voice;
  speech.lang = voice.lang;
  speech.rate = 0.94;
  speech.onend = speech.onerror = () => { if (speechUtterance === speech) stopSpeech(); };
  speechUtterance = speech;
  speechActive = true;
  document.querySelector('#speak-button')?.setAttribute('aria-label', 'Остановить чтение');
  speechSynthesis.speak(speech);
}

function bookmark(id) {
  const selected = state.bookmarks.includes(id);
  state.bookmarks = selected ? state.bookmarks.filter(item => item !== id) : [...state.bookmarks, id];
  persist();
  const button = document.querySelector('#bookmark-button');
  button.setAttribute('aria-pressed', String(!selected));
  button.setAttribute('aria-label', selected ? 'Сохранить занятие' : 'Убрать закладку');
  button.innerHTML = icon('favorite', { filled: !selected });
  notify(selected ? 'Занятие убрано из закладок' : 'Занятие сохранено');
}

function finishLesson(id) {
  if (state.lessons[id]) return;
  state.lessons[id] = new Date().toISOString();
  const points = award(state, `lesson:${id}`, 15);
  persist();
  const button = main.querySelector('[data-action="complete"]');
  button.disabled = true;
  button.innerHTML = `${icon('check', { size: 20 })}Пройдено`;
  notify(`Занятие пройдено · +${points} очков`);
}

function nextQuiz() {
  const session = state.sessions.quiz;
  if (!Object.hasOwn(session.chosen, session.ids[session.index])) return;
  if (session.index + 1 === session.ids.length) session.finished = true;
  else session.index += 1;
  persist();
  redraw(session.finished ? '.result-panel' : '#question-title');
  window.scrollTo(0, 0);
  enter(main.querySelector(session.finished ? '.result-panel' : '.question-block'), 'feedback');
}

function reviewTicket(id) {
  const points = award(state, `ticket:${id}`, 8);
  persist();
  const button = main.querySelector('[data-action="practice-ticket"]');
  button.disabled = true;
  button.innerHTML = `${icon('check', { size: 20 })}Отрепетировано сегодня`;
  notify(`Устный ответ отмечен · +${points} очков`);
}

function seekChapter(seconds) {
  const player = document.querySelector('#audio-player');
  if (player.hidden) { notify('Сначала выберите аудиофайл.'); return; }
  const seek = () => {
    player.currentTime = Math.min(Number(seconds), Number.isFinite(player.duration) ? player.duration : Number(seconds));
  };
  if (player.readyState >= 1) seek();
  else player.addEventListener('loadedmetadata', seek, { once: true });
  player.play().catch(() => { if (player.error) notify('Не удалось воспроизвести этот файл.'); });
}

function renderPrepFeedback() {
  redraw('#prep-feedback');
  enter(main.querySelector('#prep-feedback'), 'feedback');
  main.querySelector('.prep-actions')?.scrollIntoView({ block: 'nearest' });
}

function dailyRecall(recalled) {
  const session = state.daily;
  const step = session?.steps[session.index];
  if (!step || !session.open[session.index] || Object.hasOwn(session.results, session.index)) return;
  if (step.type === 'card') session.xp += rateCard(state, step.id, recalled);
  else if (step.type === 'oral') {
    state.oralNotes[step.id] = recalled;
    session.xp += award(state, `oral:${step.id}`, 3);
  } else return;
  session.results[session.index] = { ok: recalled };
  advanceDaily();
}

function dailyAnswer(pick) {
  const session = state.daily;
  const step = session?.steps[session.index];
  if (!step || Object.hasOwn(session.results, session.index)) return;
  const question = step.type === 'case' ? corpus.case.get(step.id) : corpus.question.get(step.id);
  if (!question?.options[pick]) return;
  const ok = pick === question.answer;
  session.results[session.index] = { pick, ok };
  session.xp += recordAnswer(state, question.id, ok);
  persist();
  renderPrepFeedback();
}

function advanceDaily() {
  const session = state.daily;
  if (!session || session.finished || !Object.hasOwn(session.results, session.index)) return;
  if (session.index + 1 < session.steps.length) session.index += 1;
  else {
    session.finished = true;
    session.xp += award(state, `daily:${session.date}`, 5);
    state.dailyDone[session.date] = { steps: session.steps.length, focus: session.focus };
  }
  persist();
  redraw(session.finished ? '.result-panel' : '#prep-prompt');
  window.scrollTo(0, 0);
  enter(main.querySelector(session.finished ? '.result-panel' : '[data-prep-step]'), 'feedback');
}

function answerCase(pick) {
  const scenario = corpus.case.get(current.id);
  if (!scenario?.options[pick] || Object.hasOwn(state.casePicks, scenario.id)) return;
  state.casePicks[scenario.id] = pick;
  recordAnswer(state, scenario.id, pick === scenario.answer);
  persist();
  renderPrepFeedback();
}

function syncExamClock() {
  clearInterval(examTimer);
  const attempt = current.page === 'exam' && state.examSessions[current.id];
  const clock = document.querySelector('#exam-clock');
  if (attempt?.phase !== 'running' || !Number.isFinite(attempt.endAt) || !clock) return;
  const update = () => {
    const remaining = timerSeconds(attempt.endAt);
    const text = clockText(remaining);
    if (clock.textContent !== text) clock.textContent = text;
    if (!remaining) {
      clearInterval(examTimer);
      main.querySelector('#exam-clock-label').textContent = 'Время вышло. Можно перейти к сверке.';
    }
  };
  if (timerSeconds(attempt.endAt)) examTimer = setInterval(update, 250);
  update();
}

function startExam(id) {
  if (!corpus.ticket.has(id) || state.examSessions[id]) return;
  state.examSessions[id] = { phase: 'running', endAt: examMinutes ? Date.now() + examMinutes * 60_000 : null, checked: [] };
  persist();
  redraw('#exam-clock');
}

function reviewExam(id) {
  const attempt = state.examSessions[id];
  if (attempt?.phase !== 'running') return;
  attempt.phase = 'review';
  persist();
  redraw('#exam-review h2');
  window.scrollTo(0, 0);
  enter(main.querySelector('#exam-review'), 'feedback');
}

function examChecks(form) {
  const plans = corpus.examPlan.get(current.id) ?? [];
  const allowed = new Set(plans.flatMap(plan => plan.check.map((_, index) => `${plan.number}:${index}`)));
  const checked = [...new Set(new FormData(form).getAll('criterion'))].filter(key => allowed.has(key));
  return { score: checked.length, total: allowed.size, checked };
}

function beginRecall(requestedTopic) {
  if (!requestedTopic && isRecallValid(corpus, state.recall) && !state.recall.finished) {
    go('recall');
    return;
  }
  const preference = state.recallPreference;
  if (requestedTopic === 'auto') state.recallPreference = '';
  else if (Object.hasOwn(TOPICS, requestedTopic)) state.recallPreference = requestedTopic;
  const session = createRecall(corpus, state);
  if (!session) {
    state.recallPreference = preference;
    go('recall', 'topics');
    return;
  }
  state.recall = session;
  persist();
  if (location.hash === link('recall')) {
    redraw('#recall-question');
    window.scrollTo(0, 0);
    enter(main.querySelector('.recall-card'), 'feedback');
  } else go('recall');
}

function revealRecall(part) {
  const session = state.recall;
  if (!isRecallValid(corpus, session) || session.finished || session.shown || session[part]) return;
  session[part] = true;
  persist();
  const target = part === 'hint' ? '#recall-hint' : '#recall-phrase';
  redraw(target);
  enter(main.querySelector(part === 'hint' ? target : '.recall-reveal'), 'feedback');
  main.querySelector('.recall-actions')?.scrollIntoView({ block: 'nearest' });
}

function markRecall(id) {
  if (!['good', 'again'].includes(id) || !rateRecall(corpus, state, id === 'good')) return;
  persist();
  redraw(state.recall.finished ? 'h1' : '#recall-question');
  window.scrollTo(0, 0);
  enter(main.querySelector(state.recall.finished ? '.recall-recap' : '.recall-card'), 'feedback');
}

const actions = {
  settings: () => renderDialog(), 'close-dialog': () => dialog.close(), install: installApp,
  'library-view': id => changeLibrary(id), topic: id => changeLibrary(library.view, id),
  'open-saved': () => { Object.assign(library, { view: 'saved', query: '', topic: 'all' }); go('library'); },
  bookmark, speak: speakLesson, complete: finishLesson,
  'start-cards': () => startCards(), 'all-cards': () => startCards({ all: true, force: true }),
  'lesson-cards': lessonId => startCards({ lessonId, force: true }),
  'topic-cards': topic => startCards({ topic, force: true }),
  'topic-quiz': topic => startQuiz(5, 'normal', true, topic),
  'recall-start': () => beginRecall(), 'recall-pick': beginRecall,
  'recall-hint': () => revealRecall('hint'), 'recall-reveal': () => revealRecall('shown'), 'recall-rate': markRecall,
  'card-step': id => moveCard(Number(id), Number(id) > 0 ? '#card-next' : '#card-prev'),
  reveal: () => {
    const session = state.sessions.cards;
    session.shown[session.ids[session.index]] = true;
    persist();
    redraw('.flash-answer');
    enter(main.querySelector('.flash-answer'), 'feedback');
  },
  rate: id => applyRating(id === 'good'),
  'start-quiz': () => startQuiz(), 'fresh-quiz': id => startQuiz(Number(id), 'normal', true),
  mistakes: () => startQuiz(10, 'mistakes', true), answer: id => answerQuestion(Number(id)), 'quiz-next': nextQuiz,
  'random-ticket': () => {
    const pool = corpus.tickets.filter(item => item.id !== current.id);
    const ticket = pool[Math.floor(Math.random() * pool.length)] ?? corpus.tickets[0];
    if (ticket) go('tickets', ticket.id);
  },
  'practice-ticket': reviewTicket, chapter: seekChapter,
  'daily-reveal': () => {
    const session = state.daily;
    if (!session || session.finished) return;
    session.open[session.index] = true;
    persist();
    renderPrepFeedback();
  },
  'daily-rate': id => dailyRecall(id === 'good'), 'daily-answer': id => dailyAnswer(Number(id)), 'daily-next': advanceDaily,
  'case-answer': id => answerCase(Number(id)), 'retry-case': id => { delete state.casePicks[id]; persist(); redraw('#prep-prompt'); },
  'exam-random': () => { const ticket = corpus.tickets[Math.floor(Math.random() * corpus.tickets.length)]; if (ticket) go('exam', ticket.id); },
  'exam-minutes': value => { if ([0, 2, 4, 6].includes(Number(value))) { examMinutes = Number(value); redraw(pendingFocus); } },
  'exam-start': startExam, 'exam-review': reviewExam,
  'exam-restart': id => { delete state.examSessions[id]; persist(); redraw('[data-action="exam-start"]'); },
  ...contest.actions,
};

function releaseTab(event) {
  if (!pressedTab || (event && pressedTab.pointer !== event.pointerId)) return;
  delete pressedTab.tab.dataset.pressed;
  pressedTab = undefined;
}

navigation.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.pointerType === 'mouse' || event.button !== 0) return;
  const tab = event.target.closest('.nav-item');
  if (!tab) return;
  releaseTab();
  tab.dataset.pressed = 'true';
  pressedTab = { tab, pointer: event.pointerId };
});
document.addEventListener('pointerup', releaseTab);
document.addEventListener('pointercancel', releaseTab);
window.addEventListener('blur', () => releaseTab());

document.addEventListener('click', event => {
  const skip = event.target.closest('.skip-link');
  if (skip) { event.preventDefault(); main.focus(); return; }
  const trigger = event.target.closest('[data-action]');
  if (!trigger || trigger.disabled) return;
  const { action, id } = trigger.dataset;
  pendingFocus = id ? `[data-action="${action}"][data-id="${CSS.escape(id)}"]` : '';
  actions[action]?.(id);
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'library-query') {
    library.query = target.value;
    document.querySelector('#library-results').innerHTML = libraryResults();
  }
  if (target.id === 'glossary-query') {
    glossaryQuery = target.value;
    document.querySelector('#glossary-results').innerHTML = glossaryResults(corpus, glossaryQuery);
  }
});

document.addEventListener('change', event => {
  const target = event.target;
  if (target.name === 'criterion' && target.form?.id === 'exam-review' && state.examSessions[current.id]?.phase === 'review') {
    state.examSessions[current.id].checked = examChecks(target.form).checked;
    persist();
  }
  if (target.name === 'platform' || target.name === 'transparency') {
    if (target.name === 'platform') state.settings.platform = target.value;
    else state.settings.transparency = target.checked;
    setPlatform();
    persist();
  }
  if (target.id === 'audio-file' && target.files[0]) {
    const player = document.querySelector('#audio-player');
    player.pause();
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = URL.createObjectURL(target.files[0]);
    player.src = audioObjectUrl;
    player.hidden = false;
    player.onerror = () => notify('Не удалось воспроизвести этот файл.');
  }
});

document.addEventListener('submit', event => {
  if (event.target.id !== 'exam-review') return;
  event.preventDefault();
  if (state.examSessions[current.id]?.phase !== 'review') return;
  const { score, total } = examChecks(event.target);
  const result = { ticketId: current.id, date: localDay(), score, total };
  state.examSessions[current.id] = { ...result, phase: 'result' };
  state.examResults = [result, ...state.examResults].slice(0, 20);
  award(state, `ticket:${current.id}`, 8);
  persist();
  redraw('.result-panel');
  window.scrollTo(0, 0);
  enter(main.querySelector('.result-panel'), 'feedback');
});

main.addEventListener('keydown', event => {
  if (!event.target.classList.contains('flash-card') || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  moveCard(event.key === 'ArrowRight' ? 1 : -1, '.flash-card');
});

window.addEventListener('hashchange', () => showPage({ takeFocus: true }));
window.addEventListener('online', renderChrome);
window.addEventListener('offline', renderChrome);
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('appinstalled', () => { installPrompt = undefined; renderChrome(); });

async function bootstrap() {
  setPlatform();
  const launch = contest.initialize();
  if (contest.active()) document.documentElement.dataset.telegramActive = 'true';
  if (launch && (!location.hash || location.hash === '#home')) history.replaceState(null, '', launch);
  showPage();
  try {
    corpus = await loadCorpus();
    for (const [mode, index] of [['cards', corpus.card], ['quiz', corpus.question]]) {
      if (state.sessions[mode]?.ids.some(id => !index.has(id))) delete state.sessions[mode];
    }
    showPage();
  } catch (error) {
    console.error(error);
    main.innerHTML = `${pageHeading('Материалы не загрузились')}${empty('Откройте приложение ещё раз', 'Для первой загрузки материалов нужен интернет.', '<a class="button primary" href="./">Попробовать снова</a>')}`;
  }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    try {
      sw = await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      offlineReady = Boolean(sw.active);
    } catch (error) {
      console.warn('Офлайн-копия не создана', error);
    }
  }
}

bootstrap();
