import { award, rateCard, topicReview } from './study.mjs';

const ROUND_SIZE = 3;
const GRADES = new Set(['good', 'hint', 'again']);
const difficulty = new Map([['again', 2], ['hint', 1]]);

function availableTopics(corpus) {
  const counts = new Map();
  for (const { topic } of corpus.recall ?? []) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= ROUND_SIZE).map(([topic]) => topic));
}

export function pickRecallTopic(corpus, state) {
  const topics = availableTopics(corpus);
  if (!topics.size) return '';
  if (topics.has(state.recallPreference)) return state.recallPreference;

  const weak = new Map();
  for (const item of corpus.recall) {
    const weight = difficulty.get(state.recallNotes?.[item.id]?.last);
    if (weight && topics.has(item.topic)) weak.set(item.topic, (weak.get(item.topic) ?? 0) + weight);
  }
  const [recallTopic] = [...weak].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (recallTopic) return recallTopic;

  const [reviewTopic] = topicReview(corpus, state).find(([topic]) => topics.has(topic)) ?? [];
  if (reviewTopic) return reviewTopic;

  const lastTopic = corpus.lesson.get(state.lastLesson)?.topic;
  if (topics.has(lastTopic)) return lastTopic;
  const unread = corpus.lessons.find(lesson => topics.has(lesson.topic) && !state.lessons?.[lesson.id]);
  return unread?.topic ?? topics.values().next().value;
}

function recallPriority(corpus, state, item) {
  const note = state.recallNotes?.[item.id];
  if (note?.last === 'again') return 0;
  if (note?.last === 'hint') return 1;
  if (item.cardId && corpus.card.has(item.cardId) && state.reviews?.[item.cardId]?.step === -1) return 2;
  return note?.last === 'good' ? 4 : 3;
}

export function createRecall(corpus, state, topic = pickRecallTopic(corpus, state)) {
  if (!availableTopics(corpus).has(topic)) topic = pickRecallTopic(corpus, state);
  if (!topic) return null;

  const items = corpus.recall.filter(item => item.topic === topic);
  items.sort((left, right) => {
    const rank = recallPriority(corpus, state, left) - recallPriority(corpus, state, right);
    return rank || (state.recallNotes?.[left.id]?.updated ?? 0) - (state.recallNotes?.[right.id]?.updated ?? 0);
  });
  const baseIds = items.slice(0, ROUND_SIZE).map(item => item.id);
  return { topic, baseIds, queue: [...baseIds], index: 0, hint: false, shown: false, results: {}, repeatId: '', finished: false };
}

export function isRecallValid(corpus, session) {
  if (!session) return false;
  const { topic, baseIds, queue, index, hint, shown, results, repeatId, finished } = session;
  if (typeof topic !== 'string' || !topic) return false;
  if (!Array.isArray(baseIds) || baseIds.length !== ROUND_SIZE || new Set(baseIds).size !== ROUND_SIZE) return false;
  if (!baseIds.every(id => corpus.recallItem?.get(id)?.topic === topic)) return false;
  if (!Array.isArray(queue) || queue.length !== ROUND_SIZE + Number(Boolean(repeatId))) return false;
  if (!baseIds.every((id, position) => queue[position] === id)) return false;
  if (!Number.isInteger(index) || index < 0 || index >= queue.length) return false;
  if (typeof hint !== 'boolean' || typeof shown !== 'boolean' || typeof finished !== 'boolean') return false;
  if (finished && (index !== queue.length - 1 || hint || shown)) return false;
  if (!results || typeof results !== 'object' || Array.isArray(results)) return false;
  if (typeof repeatId !== 'string') return false;
  if (repeatId && (queue[ROUND_SIZE] !== repeatId || !baseIds.slice(0, -1).includes(repeatId) || !difficulty.has(results[repeatId]?.first))) return false;

  const attempts = new Map();
  for (const id of queue.slice(0, finished ? queue.length : index)) attempts.set(id, (attempts.get(id) ?? 0) + 1);
  const entries = Object.entries(results);
  return entries.length === attempts.size && entries.every(([id, result]) =>
    result && attempts.get(id) === result.attempts && GRADES.has(result.first) && GRADES.has(result.last)
    && (result.attempts === 2 || result.first === result.last),
  );
}

export function rateRecall(corpus, state, remembered, now = Date.now()) {
  const session = state.recall;
  if (!isRecallValid(corpus, session) || session.finished || !session.shown || typeof remembered !== 'boolean') return false;

  const id = session.queue[session.index];
  const item = corpus.recallItem.get(id);
  const grade = remembered ? (session.hint ? 'hint' : 'good') : 'again';
  const result = session.results[id];
  session.results[id] = { first: result?.first ?? grade, last: grade, attempts: (result?.attempts ?? 0) + 1 };

  const notes = state.recallNotes ??= {};
  notes[id] = { last: grade, updated: now, attempts: (notes[id]?.attempts ?? 0) + 1 };
  if (item.cardId && corpus.card.has(item.cardId)) rateCard(state, item.cardId, grade === 'good', now);
  else award(state, `recall:${id}`, 3);

  if (grade !== 'good' && !session.repeatId && session.index < ROUND_SIZE - 1) {
    session.repeatId = id;
    session.queue.push(id);
  }
  session.finished = session.index === session.queue.length - 1;
  if (!session.finished) session.index += 1;
  session.hint = false;
  session.shown = false;
  return true;
}
