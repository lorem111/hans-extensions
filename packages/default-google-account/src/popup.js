import {
  ACCOUNT_COUNT,
  DEFAULT_SETTINGS,
  HOST_ORIGINS,
  SERVICES,
  STORAGE_KEY,
  accountLabel,
  effectiveIndex,
  normalizeSettings
} from './rules.js';

const ext = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

const els = {
  enabled: $('enabled'),
  status: $('status'),
  perm: $('perm'),
  grant: $('grant'),
  main: $('main'),
  seg: $('seg'),
  globalLabel: $('globalLabel'),
  labelGrid: $('labelGrid'),
  services: $('services'),
  resetServices: $('resetServices')
};

let settings = normalizeSettings(DEFAULT_SETTINGS);
const segButtons = [];
const serviceRows = new Map();
let labelTimer = 0;

function save() {
  return ext.storage.local.set({ [STORAGE_KEY]: settings });
}

/* ---------- Build (once) ---------- */

function buildSegments() {
  for (let i = 0; i < ACCOUNT_COUNT; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.textContent = String(i);
    b.addEventListener('click', () => setDefault(i));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = (i + (e.key === 'ArrowRight' ? 1 : ACCOUNT_COUNT - 1)) % ACCOUNT_COUNT;
        setDefault(next);
        segButtons[next].focus();
      }
    });
    segButtons.push(b);
  }
  els.seg.replaceChildren(...segButtons);
}

function buildLabels() {
  const fields = [];
  for (let i = 0; i < ACCOUNT_COUNT; i++) {
    const wrap = document.createElement('label');
    wrap.className = 'label-field';
    const num = document.createElement('span');
    num.textContent = String(i);
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 24;
    input.placeholder = i === 0 ? 'Personal' : i === 1 ? 'Work' : `Account ${i}`;
    input.value = settings.labels[i];
    input.setAttribute('aria-label', `Label for account ${i}`);
    input.addEventListener('input', () => {
      settings.labels[i] = input.value.slice(0, 24);
      updateDynamic();
      clearTimeout(labelTimer);
      labelTimer = setTimeout(save, 300);
    });
    wrap.append(num, input);
    fields.push(wrap);
  }
  els.labelGrid.replaceChildren(...fields);
}

function buildServices() {
  const rows = SERVICES.map((svc) => {
    const li = document.createElement('li');
    li.className = 'svc';

    const meta = document.createElement('div');
    meta.className = 'svc-meta';
    const name = document.createElement('span');
    name.className = 'svc-name';
    name.textContent = svc.name;
    const host = document.createElement('span');
    host.className = 'svc-host';
    host.textContent = svc.host;
    meta.append(name, host);

    const eff = document.createElement('span');
    eff.className = 'eff';

    const select = document.createElement('select');
    select.setAttribute('aria-label', `${svc.name} account`);
    select.addEventListener('change', () => {
      settings.services[svc.id] = select.value;
      updateDynamic();
      save();
    });

    li.append(meta, eff, select);
    serviceRows.set(svc.id, { select, eff });
    return li;
  });
  els.services.replaceChildren(...rows);
}

/* ---------- Update ---------- */

function makeOption(value, text) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = text;
  return o;
}

function updateDynamic() {
  els.enabled.checked = settings.enabled;
  els.main.classList.toggle('dim', !settings.enabled);

  segButtons.forEach((b, i) => {
    const on = i === settings.defaultIndex;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
    b.title = accountLabel(settings, i);
  });
  els.globalLabel.textContent = accountLabel(settings, settings.defaultIndex);

  let active = 0;
  for (const svc of SERVICES) {
    const row = serviceRows.get(svc.id);
    const value = settings.services[svc.id];
    const opts = [
      makeOption('global', `Global (${settings.defaultIndex})`),
      makeOption('off', 'Off')
    ];
    for (let i = 0; i < ACCOUNT_COUNT; i++) opts.push(makeOption(String(i), accountLabel(settings, i)));
    row.select.replaceChildren(...opts);
    row.select.value = value;

    const n = effectiveIndex(settings, svc.id);
    if (n === null) {
      row.eff.textContent = 'off';
      row.eff.classList.add('off');
      row.eff.title = 'Not rewritten';
    } else {
      active++;
      row.eff.textContent = `/${n}`;
      row.eff.classList.remove('off');
      row.eff.title = `Opens in ${accountLabel(settings, n)}`;
    }
  }

  if (!settings.enabled) {
    els.status.textContent = 'Paused';
    els.status.classList.remove('on');
  } else {
    els.status.textContent = `Active on ${active}/${SERVICES.length} services`;
    els.status.classList.toggle('on', active > 0);
  }
}

function setDefault(i) {
  if (settings.defaultIndex === i) return;
  settings.defaultIndex = i;
  updateDynamic();
  save();
}

/* ---------- Permissions (Firefox MV3 host access is opt-in) ---------- */

async function checkPermissions() {
  try {
    const ok = await ext.permissions.contains({ origins: HOST_ORIGINS });
    els.perm.hidden = ok;
  } catch {
    els.perm.hidden = true;
  }
}

els.grant.addEventListener('click', () => {
  // Must be called synchronously inside the user gesture.
  ext.permissions
    .request({ origins: HOST_ORIGINS })
    .then(checkPermissions)
    .catch(checkPermissions);
});

/* ---------- Events ---------- */

els.enabled.addEventListener('change', () => {
  settings.enabled = els.enabled.checked;
  updateDynamic();
  save();
});

els.resetServices.addEventListener('click', () => {
  for (const svc of SERVICES) settings.services[svc.id] = 'global';
  updateDynamic();
  save();
});

/* ---------- Init ---------- */

async function init() {
  const stored = await ext.storage.local.get(STORAGE_KEY);
  settings = normalizeSettings(stored[STORAGE_KEY]);
  buildSegments();
  buildLabels();
  buildServices();
  updateDynamic();
  checkPermissions();
}

init().catch((err) => {
  els.status.textContent = 'Failed to load settings';
  console.error(err);
});
