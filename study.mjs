const STORAGE_KEY = 'pered-paroy-study-v1';
const DAY = 86_400_000;
const REVIEW_INTERVALS = [1, 3, 7, 14, 30];

export const TOPICS = {
  system: { name: 'Системы', icon: 'layers' },
  state: { name: 'Государство', icon: 'book' },
  local: { name: 'Самоуправление', icon: 'home' },
  staff: { name: 'Кадры и служба', icon: 'progress' },
  city: { name: 'Город', icon: 'layers' },
  ideas: { name: 'Теории', icon: 'info' },
};

export const SOURCE_TYPES = {
  lecture: 'Лекция', article: 'Статья', exam: 'Экзамен',
  slides: 'Слайды', report: 'Доклад', audio: 'Аудиообзор',
};

export async function loadCorpus() {
  const packs = await Promise.all(['core', 'supplement', 'exam-plans', 'toolkit', 'recall'].map(async name => {
    const response = await fetch(new URL(`./content/${name}.json`, import.meta.url));
    if (!response.ok) throw new Error(`Content unavailable: ${name}`);
    return response.json();
  }));
  const corpus = Object.fromEntries(['sources', 'lessons', 'cards', 'questions', 'tickets', 'plans', 'terms', 'cases', 'recall'].map(key => [
    key, packs.flatMap(pack => pack[key] ?? []),
  ]));
  corpus.source = new Map(corpus.sources.map(item => [item.id, item]));
  corpus.lesson = new Map(corpus.lessons.map(item => [item.id, item]));
  corpus.card = new Map(corpus.cards.map(item => [item.id, item]));
  corpus.question = new Map(corpus.questions.map(item => [item.id, item]));
  corpus.ticket = new Map(corpus.tickets.map(item => [item.id, item]));
  corpus.case = new Map(corpus.cases.map(item => [item.id, item]));
  corpus.recallItem = new Map(corpus.recall.map(item => [item.id, item]));
  corpus.examPlan = new Map();
  for (const plan of corpus.plans) {
    const ticketPlans = corpus.examPlan.get(plan.ticketId) ?? [];
    ticketPlans[plan.number - 1] = plan;
    corpus.examPlan.set(plan.ticketId, ticketPlans);
  }
  return corpus;
}

export function readProgress() {
  const defaults = {
    lessons: {}, bookmarks: [], reviews: {}, quiz: {}, sessions: {},
    days: {}, score: 0, lastLesson: '', settings: { platform: 'auto', transparency: true },
    daily: null, dailyDone: {}, casePicks: {}, oralNotes: {}, examSessions: {}, examResults: [],
    recall: null, recallNotes: {}, recallPreference: '',
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { ...defaults, ...saved, settings: { ...defaults.settings, ...saved?.settings } };
  } catch {
    return defaults;
  }
}

export function topicReview(corpus, state) {
  const topics = new Map(Object.keys(TOPICS).map(topic => [topic, 0]));
  const mark = topic => { if (topics.has(topic)) topics.set(topic, topics.get(topic) + 1); };
  for (const question of [...corpus.questions, ...corpus.cases]) {
    if (state.quiz[question.id]?.lastCorrect === false) mark(question.topic ?? corpus.lesson.get(question.lessonId)?.topic);
  }
  for (const card of corpus.cards) {
    if (state.reviews[card.id]?.step === -1) mark(corpus.lesson.get(card.lessonId)?.topic);
  }
  for (const lesson of corpus.lessons) {
    if (state.oralNotes[lesson.id] === false) mark(lesson.topic);
  }
  return [...topics].filter(([, score]) => score).sort((a, b) => b[1] - a[1]);
}

export function todaySession(corpus, state, now = new Date()) {
  const date = localDay(0, now);
  if (state.daily?.date === date) {
    const resources = { card: corpus.card, case: corpus.case, question: corpus.question, oral: corpus.lesson };
    if (state.daily.steps.every(step => resources[step.type]?.has(step.id))) return state.daily;
  }

  const topics = Object.keys(TOPICS);
  const seenDays = Object.keys(state.dailyDone).length;
  const focus = topicReview(corpus, state)[0]?.[0] ?? topics[seenDays % topics.length];
  const matchesFocus = item => corpus.lesson.get(item.lessonId)?.topic === focus;
  const due = dueCards(corpus.cards, state, now.getTime());
  const scheduled = due.filter(card => state.reviews[card.id]);
  const fresh = due.filter(card => !state.reviews[card.id]);
  const prioritized = [...scheduled, ...fresh.filter(matchesFocus), ...fresh.filter(card => !matchesFocus(card))];
  const cards = [...new Set([...prioritized, ...corpus.cards])].slice(0, 2);

  const casePool = corpus.cases.filter(item => item.topic === focus);
  const choose = items => {
    const unanswered = items.filter(item => state.quiz[item.id]?.lastCorrect !== true);
    const choices = unanswered.length ? unanswered : items;
    return choices[seenDays % choices.length];
  };
  const scenario = choose(casePool.length ? casePool : corpus.cases);
  const question = scenario ? null : choose(corpus.questions.filter(matchesFocus)) ?? choose(corpus.questions);
  const oralPool = corpus.lessons.filter(lesson => lesson.topic === focus && lesson.exam);
  const oral = oralPool.find(lesson => state.oralNotes[lesson.id] === false) ?? oralPool[seenDays % oralPool.length];
  const steps = cards.map(card => ({ type: 'card', id: card.id }));
  if (scenario) steps.push({ type: 'case', id: scenario.id, order: shuffle(scenario.options.map((_, index) => index)) });
  if (question) steps.push({ type: 'question', id: question.id, order: shuffle(question.options.map((_, index) => index)) });
  if (oral) steps.push({ type: 'oral', id: oral.id });

  return { date, focus, steps, index: 0, results: {}, open: {}, finished: false, xp: 0 };
}

export function timerSeconds(endAt, now = Date.now()) {
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

export function clockText(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function saveProgress(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function localDay(offset = 0, now = new Date()) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function currentStreak(state) {
  let offset = state.days[localDay()] ? 0 : -1;
  let count = 0;
  while (state.days[localDay(offset)]) {
    count += 1;
    offset -= 1;
  }
  return count;
}

export function award(state, token, points) {
  const today = localDay();
  const day = state.days[today] ??= {};
  if (Object.hasOwn(day, token)) return 0;
  day[token] = points;
  state.score += points;
  return points;
}

export function dueCards(cards, state, now = Date.now()) {
  return cards.filter(card => (state.reviews[card.id]?.due ?? 0) <= now)
    .sort((left, right) => (state.reviews[left.id]?.due ?? now) - (state.reviews[right.id]?.due ?? now));
}

export function rateCard(state, id, recalled, now = Date.now()) {
  const previous = state.reviews[id];
  const attempts = (previous?.attempts ?? 0) + 1;
  if (recalled && previous?.due > now) {
    state.reviews[id] = { ...previous, attempts };
  } else {
    const step = recalled ? Math.min((previous?.step ?? -1) + 1, REVIEW_INTERVALS.length - 1) : -1;
    const delay = recalled ? REVIEW_INTERVALS[step] * DAY : 10 * 60_000;
    state.reviews[id] = { step, due: now + delay, attempts };
  }
  return award(state, `card:${id}`, 3);
}

export function recordAnswer(state, id, correct) {
  const previous = state.quiz[id];
  state.quiz[id] = {
    lastCorrect: correct,
    attempts: (previous?.attempts ?? 0) + 1,
    correct: (previous?.correct ?? 0) + Number(correct),
  };
  return award(state, correct ? `right:${id}` : `miss:${id}`, correct ? 5 : 0);
}

export function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const random = Math.floor(Math.random() * (index + 1));
    [result[index], result[random]] = [result[random], result[index]];
  }
  return result;
}

export function matches(query, ...parts) {
  const normalize = value => String(value ?? '').toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const haystack = normalize(parts.flat(Infinity).join(' '));
  return normalize(query).trim().split(/\s+/).every(word => haystack.includes(word));
}

export function numberForm(number, variants) {
  const last = number % 10;
  const tail = number % 100;
  return variants[tail >= 11 && tail <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
}
