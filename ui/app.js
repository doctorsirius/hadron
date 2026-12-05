const invoke = window.__TAURI__.core.invoke;
const byId = id => document.getElementById(id);
let destination = null;
const message = text => { byId('message').textContent = text; };
function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
async function pick(folder) {
  try {
    const path = await invoke('choose', {folder});
    if (!path) return;
    if (folder) {
      destination = path;
      byId('folder').textContent = path + ' ▾';
    } else {
      byId('source').value = path;
    }
  } catch (error) { message(String(error)); }
}
byId('folder').onclick = () => pick(true);
byId('file').onclick = () => pick(false);
byId('form').onsubmit = async event => {
  event.preventDefault();
  const button = byId('form').querySelector('.primary');
  button.disabled = true;
  const source = byId('source').value.trim();
  message('Abriendo torrent y buscando metadatos…');
  try {
    await invoke('add', {source, destination});
    if (byId('source').value.trim() === source) byId('source').value = '';
    message('');
  } catch (error) { message(String(error)); }
  finally { button.disabled = false; }
};
const mib = bytes => (bytes / 1048576).toLocaleString('es-ES', {maximumFractionDigits: 1});
function card(t) {
  const node = element('article', '');
  const state = t.error || (t.paused ? 'En pausa' : t.finished ? 'Compartiendo' : 'En curso');
  const bar = document.createElement('progress');
  bar.max = Math.max(1, t.total);
  if (t.finished || t.total) bar.value = t.finished ? bar.max : t.downloaded;
  bar.setAttribute('aria-label', 'Progreso de ' + t.name);
  const row = element('div', '', 'row');
  row.append(element('span', state + ' · ' + mib(t.downloaded) + ' / ' + mib(t.total) + ' MiB'));
  const button = element('button', t.paused ? 'Reanudar' : 'Pausar');
  button.onclick = async () => {
    button.disabled = true;
    try { await invoke('set_paused', {id: t.id, paused: !t.paused}); }
    catch (error) { message(String(error)); }
    finally { button.disabled = false; }
  };
  row.append(button);
  node.append(element('h2', t.name), bar, row, element('p', t.folder, 'detail'));
  return node;
}
let previous;
async function refresh() {
  try {
    const items = await invoke('transfers');
    items.sort((a,b) => a.id - b.id);
    const snapshot = JSON.stringify(items);
    if (snapshot !== previous) {
      byId('list').replaceChildren(...(items.length ? items.map(card) :
        [element('p', 'Todavía no hay transferencias.', 'empty')]));
      previous = snapshot;
    }
  } catch (error) { message(String(error)); }
  setTimeout(refresh, 1000);
}
refresh();
