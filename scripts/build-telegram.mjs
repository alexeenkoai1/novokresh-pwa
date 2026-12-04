import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const destination = join(project, 'dist-telegram');
const modules = new Map([
  'app', 'study', 'display', 'prep', 'recall', 'recall-engine', 'telegram', 'motion', 'swipe', 'icons',
].map(name => [`${name}.mjs`, `${name}.js`]));
const shared = ['app.css', 'platform.css', 'prep.css', 'recall.css', 'manifest.webmanifest'];
const assetTypes = new Set(['.avif', '.gif', '.ico', '.jpeg', '.jpg', '.png', '.svg', '.webp', '.woff', '.woff2']);
const notices = new Set(['Manrope-OFL.txt', 'MATERIAL-SYMBOLS-LICENSE.txt']);
const sdk = 'https://telegram.org/js/telegram-web-app.js?65';

async function entryAt(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function requireFile(name) {
  const path = join(project, name);
  if (!(await entryAt(path))?.isFile()) throw new Error(`В сборке Telegram нужен обычный файл ${name}.`);
  return path;
}

// Vite-style .js URLs let the hosting service assign a JavaScript Content-Type.
function rewriteModuleUrls(source) {
  return source.replace(/(['"`])(\.\/)?([\w-]+\.mjs)([?#][^'"`\r\n]*)?\1/g, (value, quote, prefix = '', name, suffix = '') => {
    const target = modules.get(name);
    return target ? `${quote}${prefix}${target}${suffix}${quote}` : value;
  });
}

function addTelegramSdk(source) {
  const appScript = /^([\t ]*)(<script\b(?=[^>]*\btype=['"]module['"])(?=[^>]*\bsrc=['"]\.\/app\.mjs(?:[?#][^'">]*)?['"])[^>]*><\/script>)/m;
  if (!/<html\b/i.test(source) || !appScript.test(source) || /telegram-web-app\.js|data-telegram-hosted/i.test(source)) {
    throw new Error('В исходном index.html ожидается обычный HTML с модулем app.mjs и без Telegram SDK.');
  }
  return rewriteModuleUrls(source
    .replace(/<html\b/i, '<html data-telegram-hosted="true"')
    .replace(appScript, (_, indent, script) => `${indent}<script src="${sdk}" defer></script>\n${indent}${script}`));
}

async function copyDirectory(source, target, allowFile) {
  if (!(await entryAt(source))?.isDirectory()) throw new Error(`Ожидалась папка ${source}.`);
  await mkdir(target);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Символическая ссылка в статических файлах ${from}.`);
    if (entry.isDirectory()) await copyDirectory(from, to, allowFile);
    else if (entry.isFile() && allowFile(entry.name)) await copyFile(from, to);
  }
}

const temporary = await realpath(await mkdtemp(join(project, '.dist-telegram-')));
if (dirname(temporary) !== project) throw new Error('Временная папка сборки находится вне проекта.');
const next = join(temporary, 'site');
const previous = join(temporary, 'previous');
let previousMoved = false;
let published = false;

try {
  await mkdir(next);
  const html = await readFile(await requireFile('index.html'), 'utf8');
  await writeFile(join(next, 'index.html'), addTelegramSdk(html));
  for (const [source, target] of modules) {
    const module = await readFile(await requireFile(source), 'utf8');
    await writeFile(join(next, target), rewriteModuleUrls(module));
  }
  for (const name of shared) await copyFile(await requireFile(name), join(next, name));
  const worker = await readFile(await requireFile('sw.js'), 'utf8');
  await writeFile(join(next, 'sw.js'), rewriteModuleUrls(worker));
  await copyDirectory(join(project, 'assets'), join(next, 'assets'), name => notices.has(name) || assetTypes.has(extname(name).toLowerCase()));
  await copyDirectory(join(project, 'content'), join(next, 'content'), name => extname(name) === '.json');

  const existing = await entryAt(destination);
  if (existing) {
    if (!existing.isDirectory() || await realpath(destination) !== destination) throw new Error('dist-telegram должна быть обычной папкой внутри проекта.');
    await rename(destination, previous);
    previousMoved = true;
  }
  await rename(next, destination);
  published = true;
  console.log('Сборка Telegram Mini App готова в dist-telegram/.');
} catch (error) {
  if (previousMoved && !published && !await entryAt(destination)) {
    await rename(previous, destination);
    previousMoved = false;
  }
  throw error;
} finally {
  if (!previousMoved || published || await entryAt(destination)) {
    await rm(temporary, { recursive: true, force: true });
  }
}
