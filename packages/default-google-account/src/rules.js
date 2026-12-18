// Shared settings model + declarativeNetRequest rule builder.
// Used by both background.js and popup.js (ES module).

export const STORAGE_KEY = 'settings';
export const ACCOUNT_COUNT = 6;

export const OVERRIDE_VALUES = ['global', 'off', ...Array.from({ length: ACCOUNT_COUNT }, (_, i) => String(i))];

const ALLOW_RULE_ID = 1;
const REDIRECT_RULE_BASE = 100;
const ALLOW_PRIORITY = 100;
const REDIRECT_PRIORITY = 10;

// Every capture group used in substitutions always participates (possibly empty),
// so substitutions behave identically on Chrome (RE2) and Firefox.
// `{N}` is replaced with the chosen account index.
export const SERVICES = [
  {
    id: 'gmail',
    name: 'Gmail',
    host: 'mail.google.com',
    patterns: [
      {
        regex: '^https://mail\\.google\\.com/(?:mail/?)?((?:\\?.*)?)$',
        sub: 'https://mail.google.com/mail/u/{N}/\\1'
      }
    ]
  },
  {
    id: 'drive',
    name: 'Drive',
    host: 'drive.google.com',
    patterns: [
      {
        regex: '^https://drive\\.google\\.com/(?:drive/?)?((?:\\?.*)?)$',
        sub: 'https://drive.google.com/drive/u/{N}/\\1'
      },
      {
        regex: '^https://drive\\.google\\.com/drive/(my-drive|home|recent|starred|shared-with-me|computers|shared-drives|trash)/?((?:\\?.*)?)$',
        sub: 'https://drive.google.com/drive/u/{N}/\\1\\2'
      }
    ]
  },
  {
    id: 'docs',
    name: 'Docs / Sheets',
    host: 'docs.google.com',
    patterns: [
      {
        regex: '^https://docs\\.google\\.com/((?:\\?.*)?)$',
        sub: 'https://docs.google.com/document/u/{N}/\\1'
      },
      {
        regex: '^https://docs\\.google\\.com/(document|spreadsheets|presentation|forms|drawings)/?((?:\\?.*)?)$',
        sub: 'https://docs.google.com/\\1/u/{N}/\\2'
      }
    ]
  },
  {
    id: 'calendar',
    name: 'Calendar',
    host: 'calendar.google.com',
    patterns: [
      {
        regex: '^https://calendar\\.google\\.com/(?:calendar/?(?:r/?)?)?((?:\\?.*)?)$',
        sub: 'https://calendar.google.com/calendar/u/{N}/r\\1'
      }
    ]
  },
  {
    id: 'meet',
    name: 'Meet',
    host: 'meet.google.com',
    patterns: [
      { regex: '^https://meet\\.google\\.com/(?:landing/?)?((?:\\?.*)?)$', authuser: true }
    ]
  },
  {
    id: 'searchconsole',
    name: 'Search Console',
    host: 'search.google.com',
    patterns: [
      {
        regex: '^https://search\\.google\\.com/search-console/?((?:\\?.*)?)$',
        sub: 'https://search.google.com/u/{N}/search-console\\1'
      }
    ]
  },
  {
    id: 'cloudconsole',
    name: 'Cloud Console',
    host: 'console.cloud.google.com',
    patterns: [
      {
        regex: '^https://console\\.cloud\\.google\\.com/(?:welcome/?|home/dashboard/?|home/?)?((?:\\?.*)?)$',
        authuser: true
      }
    ]
  },
  {
    id: 'colab',
    name: 'Colab',
    host: 'colab.research.google.com',
    patterns: [
      {
        regex: '^https://colab\\.research\\.google\\.com/(?:notebooks/(?:welcome|intro)\\.ipynb)?((?:\\?.*)?)$',
        authuser: true
      }
    ]
  }
];

export const HOST_ORIGINS = SERVICES.map((s) => `https://${s.host}/*`);

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  defaultIndex: 0,
  labels: Array.from({ length: ACCOUNT_COUNT }, () => ''),
  services: Object.fromEntries(SERVICES.map((s) => [s.id, 'global']))
});

function isValidIndex(n) {
  return Number.isInteger(n) && n >= 0 && n < ACCOUNT_COUNT;
}

export function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const rawLabels = Array.isArray(r.labels) ? r.labels : [];
  const rawServices = r.services && typeof r.services === 'object' ? r.services : {};
  const services = {};
  for (const svc of SERVICES) {
    const v = rawServices[svc.id];
    services[svc.id] = OVERRIDE_VALUES.includes(v) ? v : 'global';
  }
  return {
    enabled: r.enabled !== false,
    defaultIndex: isValidIndex(r.defaultIndex) ? r.defaultIndex : 0,
    labels: Array.from({ length: ACCOUNT_COUNT }, (_, i) =>
      typeof rawLabels[i] === 'string' ? rawLabels[i].slice(0, 24) : ''
    ),
    services
  };
}

/** Returns the account index for a service, or null when not rewriting. */
export function effectiveIndex(settings, serviceId) {
  if (!settings.enabled) return null;
  const o = settings.services[serviceId] ?? 'global';
  if (o === 'off') return null;
  if (o === 'global') return settings.defaultIndex;
  const n = Number(o);
  return isValidIndex(n) ? n : null;
}

export function accountLabel(settings, i) {
  const label = (settings.labels[i] || '').trim();
  return label ? `${i} · ${label}` : `Account ${i}`;
}

function redirectAction(pattern, n) {
  if (pattern.authuser) {
    return {
      type: 'redirect',
      redirect: {
        transform: {
          queryTransform: {
            addOrReplaceParams: [{ key: 'authuser', value: String(n) }]
          }
        }
      }
    };
  }
  return {
    type: 'redirect',
    redirect: { regexSubstitution: pattern.sub.split('{N}').join(String(n)) }
  };
}

export function buildRules(settings) {
  const s = normalizeSettings(settings);
  if (!s.enabled) return [];

  const rules = [];
  const activeHosts = [];
  let id = REDIRECT_RULE_BASE;

  for (const svc of SERVICES) {
    const n = effectiveIndex(s, svc.id);
    if (n === null) continue;
    activeHosts.push(svc.host);
    for (const pattern of svc.patterns) {
      rules.push({
        id: id++,
        priority: REDIRECT_PRIORITY,
        action: redirectAction(pattern, n),
        condition: {
          regexFilter: pattern.regex,
          requestDomains: [svc.host],
          resourceTypes: ['main_frame']
        }
      });
    }
  }

  if (!activeHosts.length) return [];

  // Never override explicit ?authuser=N / &authuser=N links (also prevents redirect loops).
  // Explicit /u/N/ paths are never matched by the anchored root regexes above.
  rules.unshift({
    id: ALLOW_RULE_ID,
    priority: ALLOW_PRIORITY,
    action: { type: 'allow' },
    condition: {
      regexFilter: '[?&]authuser=',
      requestDomains: activeHosts,
      resourceTypes: ['main_frame']
    }
  });

  return rules;
}
