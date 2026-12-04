import { bar, empty, esc, link, pageHeading } from './display.mjs';
import { icon } from './icons.mjs';

const ROUND_SIZE = 5;
const REQUEST_TIMEOUT = 15_000;
const DRAFT_KEY = 'pered-paroy.contest.v1';
const CONTEST_START = /^contest(?:_([0-9a-f]{24}))?$/;
const TELEGRAM_BOT_PATH = /^\/[a-z\d_]{5,32}(?:\/[a-z\d_]{1,32})?\/?$/i;
const contestDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const scrollTargets = new Set(['#contest-question-title', '#contest-result-title', '#contest-submit-error']);

const webApp = () => globalThis.Telegram?.WebApp;
const hosted = () => globalThis.document?.documentElement?.hasAttribute('data-telegram-hosted');
const hasSession = () => typeof webApp()?.initData === 'string' && webApp().initData.trim().length > 0;
const onContest = () => globalThis.location?.hash.split('/')[0] === link('contest');
const selected = (choice, count) => choice === null || (Number.isInteger(choice) && choice >= 0 && choice < count);

function safeTelegramLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname === 't.me' && !url.port && !url.username && !url.password && TELEGRAM_BOT_PATH.test(url.pathname)) return url;
  } catch {
    // Missing launch links are normal in the standalone PWA.
  }
  return null;
}

function button(action, label, { id, symbol, kind = 'primary', disabled = false, extra = '' } = {}) {
  return `<button type="button" class="button ${kind}${extra ? ` ${extra}` : ''}" data-action="${action}"${id === undefined ? '' : ` data-id="${esc(id)}"`}${disabled ? ' disabled' : ''}>${symbol ? icon(symbol, { size: 20 }) : ''}${esc(label)}</button>`;
}

function request(name, input) {
  return new Promise((resolve, reject) => {
    const api = webApp()?.Serverless;
    if (typeof api?.call !== 'function') {
      reject({ type: 'SDK_UNAVAILABLE' });
      return;
    }
    const timeout = setTimeout(() => reject({ type: 'CLIENT_TIMEOUT' }), REQUEST_TIMEOUT);
    try {
      api.call(name, input, (error, value) => {
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve(value);
      });
    } catch (error) {
      clearTimeout(timeout);
      reject(error);
    }
  });
}

function compatibleDraft(draft, model) {
  return draft?.day === model.day && draft.alias === model.alias && Array.isArray(draft.questions) &&
    draft.questions.length === model.questions.length && draft.questions.every((id, index) => id === model.questions[index].id);
}

function readDraft(model) {
  try {
    const saved = JSON.parse(globalThis.sessionStorage.getItem(DRAFT_KEY));
    if (!compatibleDraft(saved, model) || !Array.isArray(saved.answers) || !Number.isInteger(saved.index)) return null;
    const answers = [];
    for (const [index, question] of model.questions.entries()) {
      const choice = saved.answers[index];
      if (!selected(choice, question.options.length)) break;
      answers.push(choice);
    }
    return { ...saved, answers, index: Math.max(0, Math.min(saved.index, answers.length, model.questions.length - 1)) };
  } catch {
    return null;
  }
}

function saveDraft(draft) {
  try {
    if (draft) globalThis.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else globalThis.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // The current round remains usable when the browser blocks storage.
  }
}

function checkSnapshot(value) {
  const basic = value && typeof value.alias === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.day) &&
    Number.isFinite(Date.parse(`${value.day}T12:00:00Z`)) && typeof value.submitted === 'boolean' && Array.isArray(value.players);
  if (!basic) throw new Error('Invalid contest');
  const questions = Array.isArray(value.questions) ? value.questions : [];
  const ids = new Set(questions.map(question => question?.id));
  if (!value.submitted && (questions.length !== ROUND_SIZE || ids.size !== ROUND_SIZE || questions.some(question =>
    typeof question?.id !== 'string' || typeof question.prompt !== 'string' || !Array.isArray(question.options) ||
    question.options.length < 2 || question.options.some(option => typeof option !== 'string')))) throw new Error('Invalid round');
  return { ...value, questions };
}

function checkResult(result) {
  if (!result || !Number.isInteger(result.score) || result.score < 0 || result.score > ROUND_SIZE ||
      result.total !== ROUND_SIZE || !Array.isArray(result.review)) throw new Error('Invalid result');
  return result;
}

function message(error, fallback) {
  if (error?.type === 'SDK_UNAVAILABLE') return 'Обновите Telegram, чтобы участвовать в зачёте.';
  if (error?.type === 'UNAUTHORIZED') return 'Откройте зачёт заново через бота в Telegram.';
  return fallback;
}

function dateLabel(day) {
  return contestDate.format(new Date(`${day}T12:00:00Z`));
}

function scoreLabel(score, total) {
  return Number.isInteger(score) ? `${score} из ${total}` : '—';
}

function errorMarkup(text) {
  return text ? `<p class="contest-status" role="alert">${esc(text)}</p>` : '';
}

export function createTelegramContest({ refresh, notify }) {
  let model;
  let draft;
  let rival;
  let period = 'day';
  let loadedPeriod;
  let requestId = 0;
  let loading = false;
  let inRound = false;
  let submitPending = false;
  let sharePending = false;
  let loadError = '';
  let submitError = '';
  let invite;
  let inviteNeedsTap = false;
  let showReview = false;

  const active = () => Boolean(hosted() && hasSession());
  const toast = text => { if (onContest()) notify(text); };

  function paint(selector) {
    if (!onContest()) return;
    const expanded = globalThis.document?.getElementById?.('contest-review');
    if (expanded) showReview = expanded.open;
    refresh(selector);
    if (scrollTargets.has(selector)) {
      globalThis.document?.querySelector?.(selector)?.scrollIntoView({ block: 'nearest' });
    }
  }

  function initialize() {
    if (!active()) return undefined;
    const app = webApp();
    const commands = {
      ready: undefined, expand: undefined,
      setHeaderColor: '#102722', setBackgroundColor: '#122b27', setBottomBarColor: '#15322a',
    };
    for (const [name, argument] of Object.entries(commands)) {
      try {
        if (argument === undefined) app[name]?.();
        else app[name]?.(argument);
      } catch {
        // Earlier SDK versions can reject optional appearance methods.
      }
    }
    const param = app.initDataUnsafe?.start_param || new URLSearchParams(app.initData).get('start_param')
      || new URLSearchParams(globalThis.location?.search ?? '').get('launch');
    const match = typeof param === 'string' ? CONTEST_START.exec(param) : null;
    rival = match?.[1];
    return match ? link('contest') : undefined;
  }

  async function load({ focus, quiet = false } = {}) {
    if (!active()) return;
    const id = ++requestId;
    const requestedPeriod = period;
    loading = true;
    loadError = '';
    if (!quiet) paint(focus);
    try {
      const next = checkSnapshot(await request('getContest', { period: requestedPeriod, ...(rival ? { rival } : {}) }));
      if (id !== requestId) return;
      const sameRound = next.day === model?.day && next.alias === model.alias;
      if (!sameRound) {
        draft = undefined;
        inRound = false;
        invite = undefined;
        inviteNeedsTap = false;
        showReview = false;
        submitError = '';
      }
      if (next.submitted) {
        draft = undefined;
        inRound = false;
        saveDraft(null);
        if (sameRound && !next.review?.length && model.review?.length) next.review = model.review;
      } else if (!compatibleDraft(draft, next)) {
        draft = readDraft(next);
        if (draft && !sameRound) inRound = true;
      }
      model = next;
      loadedPeriod = requestedPeriod;
    } catch (error) {
      if (id === requestId) loadError = message(error, 'Не удалось загрузить зачёт. Попробуйте ещё раз.');
    } finally {
      if (id === requestId) {
        loading = false;
        paint(quiet ? undefined : focus);
      }
    }
  }

  function startRound() {
    if (!model || model.submitted || submitPending || model.questions.length !== ROUND_SIZE) return;
    draft ??= { day: model.day, alias: model.alias, questions: model.questions.map(question => question.id), index: 0, answers: [] };
    saveDraft(draft);
    inRound = true;
    paint('#contest-question-title');
  }

  function pick(id) {
    if (!inRound || !draft || submitPending) return;
    const choice = id === 'skip' ? null : /^\d+$/.test(id ?? '') ? Number(id) : undefined;
    if (!selected(choice, model.questions[draft.index].options.length)) return;
    draft.answers[draft.index] = choice;
    submitError = '';
    saveDraft(draft);
    paint(`[data-action="contest-pick"][data-id="${id}"]`);
  }

  function move(direction) {
    if (!inRound || !draft || submitPending) return;
    const index = draft.index + direction;
    if (index < 0 || index >= model.questions.length || (direction > 0 && index > draft.answers.length)) return;
    draft.index = index;
    submitError = '';
    saveDraft(draft);
    paint('#contest-question-title');
  }

  async function submit() {
    if (!inRound || !draft || !model || model.submitted || submitPending || draft.answers.length !== ROUND_SIZE) return;
    const { day, alias, questions } = model;
    const answers = questions.map((question, index) => ({ id: question.id, choice: draft.answers[index] }));
    if (!answers.every((answer, index) => selected(answer.choice, questions[index].options.length))) return;
    submitPending = true;
    submitError = '';
    paint();
    try {
      const result = checkResult(await request('submitContest', { day, answers }));
      if (model.day !== day || model.alias !== alias) return;
      model = { ...model, submitted: true, todayScore: result.score, total: result.total, review: result.review };
      draft = undefined;
      inRound = false;
      showReview = true;
      saveDraft(null);
      paint('#contest-result-title');
      void load({ quiet: true });
    } catch (error) {
      if (error?.parameters?.code === 'DAY_CHANGED') {
        model = undefined;
        loadedPeriod = undefined;
        draft = undefined;
        inRound = false;
        saveDraft(null);
        toast('Появились задания нового дня.');
        await load();
      } else {
        submitError = message(error, 'Связь прервалась. Попробуйте отправить те же ответы ещё раз.');
      }
    } finally {
      submitPending = false;
      if (submitError) paint('#contest-submit-error');
      else if (!model?.submitted) paint('[data-action="contest-start"]');
    }
  }

  function shareUrl() {
    const url = new URL('https://t.me/share/url');
    url.searchParams.set('url', invite.href);
    url.searchParams.set('text', 'Пройди сегодняшний зачёт «Перед парой» и сравни результат со мной.');
    return url;
  }

  async function share() {
    if (!onContest() || !model?.submitted || sharePending) return;
    const { day, alias } = model;
    sharePending = true;
    paint();
    try {
      if (!invite) {
        const result = await request('createContestInvite', { day });
        const url = safeTelegramLink(result?.url);
        const code = url?.searchParams.get('startapp') ?? url?.searchParams.get('start') ?? '';
        if (!url || !/^contest_[0-9a-f]{24}$/.test(code)) throw new Error('Invalid invite');
        if (day !== model?.day || alias !== model.alias) return;
        invite = url;
      }
      if (!onContest()) return;
      if (typeof webApp()?.openTelegramLink === 'function') webApp().openTelegramLink(shareUrl().href);
      else inviteNeedsTap = true;
    } catch (error) {
      if (invite) inviteNeedsTap = true;
      else toast(message(error, 'Не удалось создать вызов. Попробуйте ещё раз.'));
    } finally {
      sharePending = false;
      paint('#contest-invite');
    }
  }

  function fallback() {
    const url = safeTelegramLink(globalThis.document?.documentElement?.dataset.telegramLink);
    const detail = hosted() ? 'Откройте мини‑приложение из бота, чтобы участвовать в общем зачёте.' :
      'В Telegram можно пройти задания дня, увидеть место в зачёте и вызвать друга.';
    const launch = url ? `<a class="button primary" href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${icon('arrow-right', { size: 20 })}Открыть в Telegram</a>` : '';
    return `<div class="reader contest">${pageHeading('Зачёт')}${empty('Зачёт в Telegram', detail, `<div class="action-row contest-actions">${launch}<a class="button secondary" href="${link('practice')}">К тренировкам</a></div>`)}</div>`;
  }

  function roundMarkup() {
    const { index, answers } = draft;
    const question = model.questions[index];
    const options = question.options.map((label, option) => `<button type="button" class="choice contest-option" aria-pressed="${answers[index] === option}" data-action="contest-pick" data-id="${option}"${submitPending ? ' disabled' : ''}><span class="choice-letter" aria-hidden="true">${'АБВГДЕ'[option] ?? option + 1}</span><span>${esc(label)}</span></button>`).join('');
    const skip = `<button type="button" class="button secondary contest-option contest-skip" aria-pressed="${answers[index] === null}" data-action="contest-pick" data-id="skip"${submitPending ? ' disabled' : ''}>Не знаю</button>`;
    const last = index === model.questions.length - 1;
    const canContinue = selected(answers[index], question.options.length);
    return `<div class="reader contest"><h1 class="sr-only">Зачёт</h1><section class="point contest-round" aria-labelledby="contest-question-title" aria-busy="${submitPending}">
      <div class="contest-progress"><strong>Задание ${index + 1} из ${ROUND_SIZE}</strong><span>Готово ${answers.length} из ${ROUND_SIZE}</span>${bar(answers.length, ROUND_SIZE, 'Дано ответов')}</div>
      <h2 class="contest-question" id="contest-question-title" tabindex="-1">${esc(question.prompt)}</h2>
      <div class="quiz-choices contest-options">${options}${skip}</div>
      ${submitError ? `<p class="contest-status" id="contest-submit-error" role="alert" tabindex="-1">${esc(submitError)}</p>` : ''}
      <div class="action-row contest-buttons">${button('contest-back', 'Назад', { kind: 'secondary', symbol: 'arrow-left', disabled: submitPending || index === 0 })}${last ? button('contest-submit', submitPending ? 'Отправляем…' : 'Отправить результат', { symbol: 'check', disabled: submitPending || !canContinue }) : button('contest-next', 'Дальше', { symbol: 'arrow-right', disabled: !canContinue })}</div>
      ${button('contest-lobby', 'К зачёту', { kind: 'secondary', extra: 'contest-lobby', disabled: submitPending })}
      </section></div>`;
  }

  function resultMarkup(todayScore, total) {
    const status = showReview ? ' open' : '';
    const review = Array.isArray(model.review) ? model.review : [];
    const entries = review.map(item => {
      const correct = item.choice === item.correct;
      const yourAnswer = item.choice === null || item.choice === undefined ? 'Пропуск' : item.options?.[item.choice] ?? '—';
      return `<li class="contest-review-item ${correct ? 'contest-review-correct' : 'contest-review-missed'}"><h3>${icon(correct ? 'check' : 'info', { size: 20 })}${esc(item.prompt)}</h3><p><strong>${correct ? 'Ваш верный ответ' : 'Ваш ответ'}</strong> ${esc(yourAnswer)}</p>${correct ? '' : `<p><strong>Верный ответ</strong> ${esc(item.options?.[item.correct] ?? '—')}</p>`}${item.explanation ? `<p>${esc(item.explanation)}</p>` : ''}</li>`;
    }).join('');
    const inviteAction = invite && inviteNeedsTap ? `<a id="contest-invite" class="button secondary" href="${esc(shareUrl().href)}" target="_blank" rel="noopener noreferrer">${icon('share', { size: 20 })}Открыть окно Telegram</a>` :
      `<div id="contest-invite">${button('contest-share', sharePending ? 'Готовим ссылку…' : 'Вызвать друга', { symbol: 'share', kind: 'secondary', disabled: sharePending })}</div>`;
    return `<section class="point contest-round"><h2 id="contest-result-title" tabindex="-1">Раунд завершён</h2><p>Ваш результат ${scoreLabel(todayScore, total)}</p><div class="action-row contest-actions">${inviteAction}</div>${entries ? `<details class="disclosure contest-review" id="contest-review"${status}><summary>Разобрать ответы ${icon('chevron-right', { size: 20 })}</summary><ol>${entries}</ol></details>` : ''}</section>`;
  }

  function leaderboardMarkup() {
    const names = { day: 'Сегодня', week: 'Неделя' };
    const periods = Object.entries(names).map(([id, name]) => `<button type="button" class="contest-period" aria-pressed="${period === id}" data-action="contest-period" data-id="${id}">${name}</button>`).join('');
    const waiting = loading && period !== loadedPeriod;
    const players = period === loadedPeriod ? model.players : [];
    const results = players.map(player => `<li class="contest-rank${player.me ? ' contest-rank-me' : ''}"><span class="contest-place"><span class="sr-only">Место </span>${esc(player.rank)}</span><strong>${esc(player.alias)}${player.me ? ' <small>Вы</small>' : ''}</strong><span class="contest-rank-score">${esc(player.score)}<span class="sr-only"> баллов</span></span></li>`).join('');
    return `<section class="point contest-leaderboard" aria-labelledby="contest-board-title" aria-busy="${waiting}"><h2 id="contest-board-title">Таблица зачёта</h2><div class="contest-periods" role="group" aria-label="Период">${periods}</div>
      ${waiting ? '<p class="contest-status" role="status">Загружаем результаты…</p>' : results ? `<ol aria-label="Участники">${results}</ol>` : loadError ? '' : '<p class="contest-status">В этом периоде пока нет результатов.</p>'}
      ${errorMarkup(loadError)}${loadError ? button('contest-reload', 'Обновить', { kind: 'secondary', symbol: 'repeat' }) : ''}<p class="contest-ties">При равном счёте участники делят место.${period === 'week' ? ' Недельный счёт складывается из результатов с понедельника.' : ''}</p></section>`;
  }

  function render() {
    if (!active()) return fallback();
    if (inRound && draft && model && !model.submitted) return roundMarkup();
    const heading = pageHeading('Зачёт', '', link('practice'));
    if (!model) {
      const retry = button('contest-reload', 'Повторить', { symbol: 'repeat' });
      return `<div class="reader contest">${heading}${loadError ? empty('Не удалось открыть зачёт', loadError, retry) : '<div class="loading-placeholder" aria-hidden="true"></div><p class="contest-status" role="status">Загружаем задания…</p>'}</div>`;
    }
    const total = model.total ?? ROUND_SIZE;
    const todayScore = model.submitted ? model.todayScore ?? (loadedPeriod === 'day' ? model.score : undefined) : undefined;
    const rank = loadedPeriod === period && Number.isInteger(model.rank) && model.rank > 0 ? model.rank : '—';
    const comparison = model.rival && Number.isInteger(todayScore) ? todayScore === model.rival.score ? 'Ничья' : todayScore > model.rival.score ? 'Вы победили' : 'Соперник победил' : '';
    const match = model.rival ? `<section class="point contest-rival"><h2>Вас вызвали</h2><div class="contest-kpis"><div class="contest-kpi"><span>${esc(model.rival.alias)}</span><strong>${scoreLabel(model.rival.score, total)}</strong></div><div class="contest-kpi"><span>Ваш счёт</span><strong>${scoreLabel(todayScore, total)}</strong></div></div>${comparison ? `<p class="contest-comparison" role="status">${comparison}</p>` : ''}</section>` : '';
    const unfinished = draft && !model.submitted;
    const start = `<section class="point contest-round"><h2>Раунд дня</h2><p>Одна попытка и пять одинаковых заданий для всех. В зачёт идёт только точность, по одному баллу за верный ответ.</p>${unfinished ? `<p class="contest-status">Готово ${draft.answers.length} из ${ROUND_SIZE}</p>` : ''}
      <div class="action-row contest-actions"><div id="contest-start">${button('contest-start', unfinished ? 'Продолжить' : 'Начать раунд', { symbol: 'bolt', disabled: submitPending })}</div></div></section>`;
    return `<div class="reader contest">${heading}<section class="point contest-summary" aria-label="Ваш зачёт"><div class="contest-identity"><time datetime="${esc(model.day)}">${esc(dateLabel(model.day))}</time><span>Ваш псевдоним ${esc(model.alias)}</span></div><div class="contest-kpis"><div class="contest-kpi"><span>Ваш счёт сегодня</span><strong>${scoreLabel(todayScore, total)}</strong></div><div class="contest-kpi"><span>${period === 'day' ? 'Место сегодня' : 'Место за неделю'}</span><strong>${rank}</strong></div></div></section>
      ${match}${model.submitted ? resultMarkup(todayScore, total) : start}${leaderboardMarkup()}</div>`;
  }

  return {
    initialize, active, open: () => load(), render,
    actions: {
      'contest-start': startRound,
      'contest-pick': pick,
      'contest-back': () => move(-1),
      'contest-next': () => move(1),
      'contest-submit': submit,
      'contest-lobby': () => { if (!submitPending) { inRound = false; paint('[data-action="contest-start"]'); } },
      'contest-period': id => {
        if ((id !== 'day' && id !== 'week') || id === period) return;
        period = id;
        void load({ focus: `[data-action="contest-period"][data-id="${id}"]` });
      },
      'contest-reload': () => load(),
      'contest-share': share,
    },
  };
}
