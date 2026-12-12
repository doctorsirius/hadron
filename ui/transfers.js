const statuses = {
  downloading: 'En curso',
  seeding: 'Compartiendo',
  paused: 'En pausa',
  error: 'Con error',
};
const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
const number = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('es-ES', { style: 'percent' });
const folded = text => text.toLocaleLowerCase('es');

function formatBytes(bytes) {
  const index = bytes > 0 ? Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1) : 0;
  return number.format(bytes / 1024 ** index) + ' ' + units[index];
}

function statusOf(transfer) {
  if (transfer.error) return 'error';
  if (transfer.paused) return 'paused';
  return transfer.finished ? 'seeding' : 'downloading';
}

function writeText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

export function createTransferView(togglePause) {
  const byId = id => document.getElementById(id);
  const list = byId('transfer-list');
  const filters = [...document.querySelectorAll('#filters button')];
  const search = byId('search');
  const resume = byId('resume-transfer');
  const pause = byId('pause-transfer');
  const rows = new Map();
  const pending = new Set();
  let transfers = [];
  let loaded = false;
  let unavailable = false;
  let filter = 'all';
  let selectedId;

  function createRow(id) {
    const group = byId('transfer-row').content.firstElementChild.cloneNode(true);
    const name = group.querySelector('.transfer-name');
    name.addEventListener('click', () => {
      selectedId = id;
      render();
    });
    return {
      group, name,
      label: name.querySelector('span'),
      folder: group.querySelector('.transfer-folder'),
      size: group.querySelector('.transfer-size'),
      downloaded: group.querySelector('.transfer-downloaded'),
      status: group.querySelector('.transfer-status'),
      bar: group.querySelector('progress'),
      percent: group.querySelector('.transfer-percent'),
    };
  }

  function updateRow(parts, transfer) {
    const { group, name, label, folder, size, downloaded, status, bar } = parts;
    const selected = transfer.id === selectedId;
    const state = statusOf(transfer);
    const progress = transfer.finished ? 1 :
      transfer.total > 0 ? Math.min(transfer.downloaded / transfer.total, 1) : null;
    const hasProgress = progress !== null;
    group.toggleAttribute('data-selected', selected);
    group.dataset.status = state;
    name.setAttribute('aria-pressed', String(selected));
    writeText(label, transfer.name);
    name.title = transfer.name;
    writeText(folder, transfer.folder);
    folder.title = transfer.folder;
    writeText(size, transfer.total > 0 || transfer.finished ? formatBytes(transfer.total) : '—');
    writeText(downloaded, formatBytes(transfer.downloaded) + ' descargados');
    writeText(status, statuses[state]);
    bar.setAttribute('aria-label', 'Progreso de ' + transfer.name);
    if (hasProgress) bar.value = progress * 100;
    else bar.removeAttribute('value');
    writeText(parts.percent, hasProgress ? percent.format(progress) : '—');
  }

  function renderDetails(transfer) {
    byId('details-content').hidden = !transfer;
    byId('details-empty').hidden = Boolean(transfer);
    const error = byId('details-error');
    error.hidden = !transfer?.error;
    writeText(error, transfer?.error ?? '');
    if (!transfer) return;
    writeText(byId('details-folder'), transfer.folder);
    writeText(byId('details-downloaded'), formatBytes(transfer.downloaded));
  }

  function renderActions(transfer) {
    const blocked = !transfer || pending.has(transfer.id);
    resume.setAttribute('aria-disabled', String(blocked || !transfer.paused));
    pause.setAttribute('aria-disabled', String(blocked || transfer.paused));
  }

  function toggleSelected(button) {
    if (button.getAttribute('aria-disabled') === 'true') return;
    const transfer = transfers.find(item => item.id === selectedId);
    if (transfer) void togglePause(transfer);
  }

  function render() {
    const query = folded(search.value.trim());
    const counts = { all: transfers.length, downloading: 0, seeding: 0, paused: 0, error: 0 };
    const visible = [];
    for (const transfer of transfers) {
      const status = statusOf(transfer);
      counts[status]++;
      if ((filter === 'all' || filter === status) && folded(transfer.name).includes(query)) {
        visible.push(transfer);
      }
    }

    for (const button of filters) {
      const key = button.dataset.filter;
      button.setAttribute('aria-pressed', String(key === filter));
      writeText(button.querySelector('.count'), loaded ? String(counts[key]) : '');
    }

    const selected = visible.find(item => item.id === selectedId) ?? visible[0];
    selectedId = selected?.id;
    const visibleIds = new Set(visible.map(item => item.id));
    for (const [id, parts] of rows) {
      if (!visibleIds.has(id)) {
        parts.group.remove();
        rows.delete(id);
      }
    }

    let nextGroup = list.tBodies[0] ?? null;
    for (const transfer of visible) {
      const parts = rows.get(transfer.id) ?? createRow(transfer.id);
      rows.set(transfer.id, parts);
      updateRow(parts, transfer);
      if (parts.group === nextGroup) nextGroup = nextGroup.nextElementSibling;
      else list.insertBefore(parts.group, nextGroup);
    }

    const empty = byId('empty');
    empty.hidden = visible.length > 0;
    if (!empty.hidden) {
      const filtered = Boolean(transfers.length || query || filter !== 'all');
      const title = filtered ? 'No hay coincidencias' : 'Aún no hay transferencias';
      const hint = filtered ? 'Cambia la búsqueda o el estado.' : 'Añade un enlace magnet o un archivo .torrent.';
      writeText(byId('empty-title'), loaded ? title :
        unavailable ? 'No se pudieron cargar las transferencias' : 'Cargando transferencias…');
      writeText(byId('empty-hint'), loaded ? hint : '');
    }
    renderDetails(selected);
    renderActions(selected);
    const total = transfers.length;
    writeText(byId('summary'), loaded ? (visible.length === total ? String(total) : visible.length + ' de ' + total) +
      (total === 1 ? ' transferencia' : ' transferencias') : '');
  }

  resume.addEventListener('click', () => toggleSelected(resume));
  pause.addEventListener('click', () => toggleSelected(pause));
  for (const button of filters) {
    button.addEventListener('click', () => {
      filter = button.dataset.filter;
      render();
    });
  }
  search.addEventListener('input', render);
  render();

  return {
    update(items) {
      transfers = [...items].sort((a, b) => a.id - b.id);
      loaded = true;
      render();
    },
    showUnavailable() {
      if (loaded || unavailable) return;
      unavailable = true;
      render();
    },
    setPending(id, busy) {
      if (busy) pending.add(id);
      else pending.delete(id);
      render();
    },
    updatePaused(id, paused) {
      const transfer = transfers.find(item => item.id === id);
      if (transfer) transfer.paused = paused;
      render();
    },
  };
}
