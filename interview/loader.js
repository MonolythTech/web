const LAUNCH_URL = 'https://monolyth-first-day-3d.pottedcockatoo64.chatgpt.site/api/launch';
const WORKSHOP_PATH = '/interview/';
const form = document.querySelector('#entry-form');
const passwordInput = document.querySelector('#workshop-password');
const showPassword = document.querySelector('#show-password');
const unlockButton = document.querySelector('#unlock-button');
const unlockLabel = document.querySelector('#unlock-label');
const status = document.querySelector('#entry-status');
const reloadButton = document.querySelector('#reload-button');
const entryStyles = [...document.querySelectorAll('[data-entry-style]')];
const moduleURLs = new Set();
let opening = false;
let mounted = false;

class WorkshopError extends Error {}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.dataset.error = String(isError);
}

function setBusy(busy, label = 'Unlock workshop') {
  opening = busy;
  unlockButton.disabled = busy;
  passwordInput.disabled = busy;
  showPassword.disabled = busy;
  unlockButton.setAttribute('aria-busy', String(busy));
  form.setAttribute('aria-busy', String(busy));
  unlockLabel.textContent = label;
}

function revokeModules() {
  for (const url of moduleURLs) URL.revokeObjectURL(url);
  moduleURLs.clear();
}

function requireWebGL() {
  const canvas = document.createElement('canvas');
  let context;
  try { context = canvas.getContext('webgl2'); } catch {}
  if (!context) throw new WorkshopError('This 3D workshop needs WebGL 2. Turn on graphics acceleration in your browser, or try a current version of Chrome, Edge, Firefox, or Safari.');
  context.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.width = canvas.height = 1;
}

function assetPath(specifier, importer = '/index.html') {
  if (typeof specifier !== 'string' || specifier.includes('\\')) throw new WorkshopError('The workshop package contains an invalid file path. Please reload and try again.');
  const resolved = new URL(specifier, `https://workshop.invalid${importer}`);
  if (resolved.origin !== 'https://workshop.invalid' || resolved.search || resolved.hash) throw new WorkshopError('The workshop package contains an unsupported file path. Please reload and try again.');
  return resolved.pathname;
}

function createPackageReader(assets) {
  const decoded = new Map();
  return function read(path, kind) {
    const asset = Object.hasOwn(assets, path) ? assets[path] : null;
    if (!asset || typeof asset.body !== 'string' || typeof asset.contentType !== 'string') throw new WorkshopError('A workshop file is missing. Please reload and try again.');
    const type = asset.contentType.split(';', 1)[0].trim().toLowerCase();
    const accepted = kind === 'js' ? ['text/javascript', 'application/javascript'] : kind === 'css' ? ['text/css'] : ['text/html'];
    if (!accepted.includes(type)) throw new WorkshopError('A workshop file has an unexpected format. Please reload and try again.');
    if (!decoded.has(path)) {
      try {
        const binary = atob(asset.body);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        decoded.set(path, new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      } catch {
        throw new WorkshopError('A workshop file could not be read. Please reload and try again.');
      }
    }
    return decoded.get(path);
  };
}

// The bundled modules use a contiguous header of static import declarations.
// Read only that header so strings, shader source, and dynamic imports stay intact.
function rewriteImportHeader(source, importer, getModuleURL) {
  let cursor = 0;
  let rewritten = '';
  while (cursor < source.length) {
    const trivia = /^(?:\s+|\/\/[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/)*/.exec(source.slice(cursor))[0];
    rewritten += trivia;
    cursor += trivia.length;
    const declaration = /^import\s+(?:(?:[^'";]+?)\s+from\s*)?(['"])([^'"\r\n]+)\1[ \t]*;?/.exec(source.slice(cursor));
    if (!declaration) break;
    const [, quote, specifier] = declaration;
    let code = declaration[0];
    if (/^\.{1,2}\//.test(specifier)) {
      const target = getModuleURL(assetPath(specifier, importer));
      code = code.replace(`${quote}${specifier}${quote}`, `${quote}${target}${quote}`);
    }
    rewritten += code;
    cursor += declaration[0].length;
  }
  return rewritten + source.slice(cursor);
}

function compileModules(entry, read) {
  const memo = new Map();
  const visiting = new Set();
  function moduleURL(path) {
    if (memo.has(path)) return memo.get(path);
    if (visiting.has(path)) throw new WorkshopError('The workshop package could not be opened. Please reload and try again.');
    visiting.add(path);
    const source = rewriteImportHeader(read(path, 'js'), path, moduleURL);
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript;charset=utf-8' }));
    memo.set(path, url);
    moduleURLs.add(url);
    visiting.delete(path);
    return url;
  }
  return moduleURL(entry);
}

async function mountWorkshop(bundle) {
  if (!bundle || bundle.version !== 1 || bundle.entry !== '/explore.js' || !bundle.assets || typeof bundle.assets !== 'object' || Array.isArray(bundle.assets)) throw new WorkshopError('The workshop returned an unexpected response. Please reload and try again.');
  const read = createPackageReader(bundle.assets);
  const page = new DOMParser().parseFromString(read('/index.html', 'html'), 'text/html');
  if (!page.querySelector('#world') || !page.querySelector('#welcome')) throw new WorkshopError('The workshop page is incomplete. Please reload and try again.');
  const styles = [...page.querySelectorAll('link[rel="stylesheet"]')].map(link => {
    const css = document.createElement('style');
    css.dataset.workshopStyle = '';
    css.textContent = read(assetPath(link.getAttribute('href')), 'css');
    return css;
  });
  if (!styles.length) throw new WorkshopError('The workshop styles are missing. Please reload and try again.');
  const entryURL = compileModules(bundle.entry, read);
  page.querySelectorAll('script,link,base,meta,iframe,object,embed').forEach(node => node.remove());
  const gameBody = document.importNode(page.body, true);
  for (const node of gameBody.querySelectorAll('*')) {
    for (const attribute of [...node.attributes]) {
      if (attribute.name.toLowerCase().startsWith('on')) node.removeAttribute(attribute.name);
    }
  }
  const savedBody = [...document.body.childNodes];
  const savedClass = document.body.className;
  const savedTitle = document.title;
  document.head.append(...styles);
  document.body.className = gameBody.className;
  document.body.replaceChildren(...gameBody.childNodes);
  document.title = page.title || 'MONOLYTH / The Workshop';
  entryStyles.forEach(style => style.remove());
  mounted = true;
  try {
    await import(entryURL);
  } catch {
    // A failed module can have partial side effects. Require a clean reload;
    // never retry a second game inside this document.
    styles.forEach(style => style.remove());
    document.head.append(...entryStyles);
    document.body.className = savedClass;
    document.body.replaceChildren(...savedBody);
    document.title = savedTitle;
    revokeModules();
    form.hidden = true;
    reloadButton.hidden = false;
    setStatus('Your browser could not start the workshop. Reload this page to try again. If it keeps happening, allow this site in any script-blocking extension or try another current browser.', true);
    reloadButton.focus();
    return false;
  }
  return true;
}

async function unlock(event) {
  event.preventDefault();
  if (opening || mounted || !form.reportValidity()) return;
  passwordInput.removeAttribute('aria-invalid');
  const body = new URLSearchParams({ password: passwordInput.value });
  passwordInput.value = '';
  passwordInput.type = 'password';
  showPassword.textContent = 'Show';
  showPassword.setAttribute('aria-label', 'Show password');
  showPassword.setAttribute('aria-pressed', 'false');
  setBusy(true, 'Checking your password');
  setStatus('Opening your private workshop…');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    requireWebGL();
    const response = await fetch(LAUNCH_URL, {
      method: 'POST', body, mode: 'cors', credentials: 'omit',
      redirect: 'error', cache: 'no-store', signal: controller.signal
    });
    const bundle = await response.json().catch(() => { throw new WorkshopError('The workshop is not responding as expected. Please try again in a moment.'); });
    if (!response.ok) {
      if (response.status === 401) passwordInput.setAttribute('aria-invalid', 'true');
      const message = typeof bundle?.error === 'string' ? bundle.error.slice(0,350) : 'The workshop could not be opened. Please try again.';
      throw new WorkshopError(message);
    }
    clearTimeout(timeout);
    setBusy(true, 'Opening the 3D space');
    setStatus('Loading the workshop. This can take a few seconds.');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await mountWorkshop(bundle);
  } catch (error) {
    revokeModules();
    setBusy(false);
    if (error instanceof WorkshopError) setStatus(error.message, true);
    else if (error?.name === 'AbortError') setStatus('The workshop took too long to respond. Check your connection and try again.', true);
    else setStatus('The workshop could not be reached. Check your connection and try again. If you use a content blocker, allow this workshop and retry.', true);
    passwordInput.focus();
  } finally {
    clearTimeout(timeout);
    body.delete('password');
    passwordInput.value = '';
  }
}

// The game creates this form later, so interception belongs on the document.
document.addEventListener('submit', event => {
  if (!(event.target instanceof HTMLFormElement)) return;
  const action = new URL(event.target.getAttribute('action') || '', location.href);
  if (action.origin === location.origin && action.pathname === '/auth/logout') {
    event.preventDefault();
    event.stopImmediatePropagation();
    revokeModules();
    location.replace(WORKSHOP_PATH);
  }
}, true);

showPassword.addEventListener('click', () => {
  const visible = passwordInput.type === 'password';
  passwordInput.type = visible ? 'text' : 'password';
  showPassword.textContent = visible ? 'Hide' : 'Show';
  showPassword.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  showPassword.setAttribute('aria-pressed', String(visible));
  passwordInput.focus();
});
reloadButton.addEventListener('click', () => location.replace(WORKSHOP_PATH));
form.addEventListener('submit', unlock);
setBusy(false);

// Navigating away cannot leave an unlocked game in the back-forward cache.
window.addEventListener('pagehide', () => { passwordInput.value = ''; revokeModules(); });
window.addEventListener('pageshow', event => { if (event.persisted && mounted) location.replace(WORKSHOP_PATH); });
