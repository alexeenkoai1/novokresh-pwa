import { icon } from './icons.mjs';
import { TOPICS, numberForm } from './study.mjs';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
export const link = (page, id = '') => `#${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
export const itemCount = (number, forms) => `${number} ${numberForm(number, forms)}`;
export const topicName = key => TOPICS[key]?.name ?? 'Курс';
export const attr = (kind, value) => `data-${kind}="${esc(value)}"`;

export function pageHeading(title, description = '', back = '', backLabel = 'Назад') {
  return `<div class="page-heading">${back ? `<a class="back-link" href="${back}">${icon('arrow-left', { size: 20 })} ${esc(backLabel)}</a>` : ''}<h1>${esc(title)}</h1>${description ? `<p>${esc(description)}</p>` : ''}</div>`;
}

export function sectionHeading(title, label = '', url = '') {
  return `<div class="section-heading"><h2>${esc(title)}</h2>${label ? `<a class="text-link" href="${url}">${esc(label)}${icon('chevron-right', { size: 19 })}</a>` : ''}</div>`;
}

export function sourceRef(corpus, ref, prefix = '') {
  const source = corpus.source.get(ref?.sourceId);
  if (!source) return '';
  return `<a class="reference" href="${link(source.kind === 'audio' ? 'audio' : 'source', source.id)}">${icon('source', { size: 16 })}<span>${esc(prefix)}${esc(source.title)}${ref.at ? ` · ${esc(ref.at)}` : ''}</span></a>`;
}

export function empty(title, detail, action = '') {
  return `<div class="empty-state"><h2>${esc(title)}</h2><p>${esc(detail)}</p>${action}</div>`;
}

export function bar(value, total, label) {
  return `<progress class="study-bar" value="${value}" max="${Math.max(1, total)}" aria-label="${esc(label)}"></progress>`;
}

export function row({ href, symbol, title, detail, color = 'mint', end }) {
  return `<a class="list-row" href="${href}"><span class="row-icon ${color}">${icon(symbol, { size: 22 })}</span><span class="row-text"><strong>${esc(title)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span><span class="row-end">${icon(end ?? 'chevron-right', { size: 21 })}</span></a>`;
}

export function choices({ options, order = options.map((_, index) => index), picked, answer, action }) {
  const answered = Number.isInteger(picked);
  return `<div class="quiz-choices">${order.map((option, orderIndex) => {
    let tone = '';
    if (answered) {
      if (option === answer) tone = ' correct';
      else if (option === picked) tone = ' incorrect';
    }
    return `<button class="choice${tone}" type="button" ${attr('action', action)} ${attr('id', option)} ${answered ? 'disabled' : ''}><span class="choice-letter">${'АБВГ'[orderIndex]}</span><span>${esc(options[option])}</span>${tone ? `<span class="choice-status"><span class="sr-only">${tone === ' correct' ? 'Верный ответ' : 'Ошибка'}</span>${icon(tone === ' correct' ? 'check' : 'close', { size: 20 })}</span>` : ''}</button>`;
  }).join('')}</div>`;
}
