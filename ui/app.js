import { createTransferView } from './transfers.js';

const byId = id => document.getElementById(id);
const invoke = window.__TAURI__?.core.invoke;
const message = byId('message');
const dialog = byId('add-dialog');
const form = byId('add-form');
const source = byId('source');
const folderLabel = byId('destination');
const addMessage = byId('add-message');
const openAdd = byId('open-add');
const categoriesToggle = byId('toggle-categories');
const downloadRate = byId('download-rate');
const uploadRate = byId('upload-rate');
const rateUnits = ['B/s', 'KiB/s', 'MiB/s', 'GiB/s', 'TiB/s', 'PiB/s', 'EiB/s'];
const rateNumber = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
let destination = null;
let dialogBusy = false;
let snapshotVersion = 0;
let refreshTimer;
let refreshInFlight = false;
let refreshRequested = false;
let refreshError = '';
let actionMessage = '';

function showRate(element, bytes) {
  const index = bytes > 0 ? Math.min(Math.floor(Math.log2(bytes) / 10), rateUnits.length - 1) : 0;
  const value = bytes === undefined ? '—' : rateNumber.format(bytes / 1024 ** index);
  const unit = bytes === undefined ? '' : rateUnits[index];
  if (element.textContent !== value) element.textContent = value;
  if (element.nextElementSibling.textContent !== unit) element.nextElementSibling.textContent = unit;
}

function showStatus() {
  const text = actionMessage || refreshError;
  if (message.textContent !== text) message.textContent = text;
  message.classList.toggle('error', Boolean(refreshError || actionMessage));
}

function setDialogBusy(busy) {
  dialogBusy = busy;
  for (const id of ['pick-file', 'pick-folder', 'cancel-add', 'submit-add']) byId(id).disabled = busy;
  source.readOnly = busy;
}

function showAddMessage(text, isError = false) {
  addMessage.textContent = text;
  addMessage.classList.toggle('error', isError);
}

async function pick(folder) {
  setDialogBusy(true);
  showAddMessage('');
  try {
    const path = await invoke('choose', { folder });
    if (!path) return;
    if (folder) {
      destination = path;
      folderLabel.textContent = path;
      folderLabel.title = path;
    } else {
      source.value = path;
    }
  } catch (error) {
    showAddMessage(String(error), true);
  } finally {
    setDialogBusy(false);
    (folder ? byId('pick-folder') : source).focus();
  }
}

const view = createTransferView(async transfer => {
  const { id, paused } = transfer;
  view.setPending(id, true);
  actionMessage = '';
  showStatus();
  try {
    await invoke('set_paused', { id, paused: !paused });
    snapshotVersion++;
    view.updatePaused(id, !paused);
    void refresh();
  } catch (error) {
    actionMessage = String(error);
    showStatus();
  } finally {
    view.setPending(id, false);
  }
});

async function refresh() {
  clearTimeout(refreshTimer);
  if (refreshInFlight) {
    refreshRequested = true;
    return;
  }
  refreshInFlight = true;
  refreshRequested = false;
  const version = snapshotVersion;
  try {
    const snapshot = await invoke('transfers');
    if (version === snapshotVersion) {
      view.update(snapshot.transfers);
      showRate(downloadRate, snapshot.download_bytes_per_second);
      showRate(uploadRate, snapshot.upload_bytes_per_second);
    }
    refreshError = '';
  } catch (error) {
    refreshError = 'No se pudieron leer las transferencias. ' + String(error);
    view.showUnavailable();
    showRate(downloadRate);
    showRate(uploadRate);
  } finally {
    showStatus();
    refreshInFlight = false;
    refreshTimer = setTimeout(refresh, refreshRequested ? 0 : 1000);
  }
}

categoriesToggle.addEventListener('click', () => {
  const hidden = byId('categories').toggleAttribute('hidden');
  categoriesToggle.setAttribute('aria-expanded', String(!hidden));
});

openAdd.addEventListener('click', () => {
  showAddMessage('');
  dialog.showModal();
});
byId('pick-folder').addEventListener('click', () => void pick(true));
byId('pick-file').addEventListener('click', () => void pick(false));
byId('cancel-add').addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => {
  if (dialogBusy) event.preventDefault();
});
dialog.addEventListener('close', () => openAdd.focus());

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (dialogBusy) return;
  const torrentSource = source.value.trim();
  if (!torrentSource) {
    showAddMessage('Introduce un enlace magnet o elige un archivo .torrent.', true);
    source.focus();
    return;
  }
  setDialogBusy(true);
  showAddMessage('Abriendo torrent y buscando metadatos…');
  try {
    await invoke('add', { source: torrentSource, destination });
    snapshotVersion++;
    source.value = '';
    actionMessage = '';
    dialog.close();
    void refresh();
  } catch (error) {
    showAddMessage(String(error), true);
    source.focus();
  } finally {
    setDialogBusy(false);
  }
});

if (invoke) {
  void refresh();
} else {
  view.update([]);
  openAdd.disabled = true;
  message.textContent = 'Abre Hadron desde Tauri para gestionar transferencias.';
}
