import { useEffect, useState } from 'react';
import { UserPreferences } from '../lib/firebase';
import {
  DEFAULT_EXT_DOMAIN,
  DEFAULT_EXT_ORDER_SORT,
  DEFAULT_EXT_QUERY_SUFFIX,
  DEFAULT_NEXT_EPISODE_DOMAIN,
  DEFAULT_SUBS_DOMAIN,
  DEFAULT_TVMAZE_DOMAIN,
  DOMAIN_PATTERN,
  EXT_ORDER_SORT_PATTERN,
  buildExtToSearchUrl,
  buildSubs4SeriesSearchUrl,
} from '../lib/keepParser';

interface RulesViewProps {
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => Promise<void>;
}

const ORDER_SORT_PRESETS = [
  { label: 'Newest (age, desc)', value: 'order=age&sort=desc' },
  { label: 'Most seeded (seed, desc)', value: 'order=seed&sort=desc' },
  { label: 'Largest (size, desc)', value: 'order=size&sort=desc' },
  { label: 'None', value: '' },
];

function cleanDomainInput(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
}

export function RulesView({ preferences, onUpdatePreferences }: RulesViewProps) {
  const [draftSuffix, setDraftSuffix] = useState(preferences.extQuerySuffix);
  const [draftOrderSort, setDraftOrderSort] = useState(preferences.extOrderSort);
  const [savingExt, setSavingExt] = useState(false);

  const [draftNextDomain, setDraftNextDomain] = useState(preferences.nextEpisodeDomain);
  const [draftTvmazeDomain, setDraftTvmazeDomain] = useState(preferences.tvmazeDomain);
  const [draftSubsDomain, setDraftSubsDomain] = useState(preferences.subsDomain);
  const [draftExtDomain, setDraftExtDomain] = useState(preferences.extDomain);
  const [savingDomains, setSavingDomains] = useState(false);

  useEffect(() => {
    setDraftSuffix(preferences.extQuerySuffix);
  }, [preferences.extQuerySuffix]);

  useEffect(() => {
    setDraftOrderSort(preferences.extOrderSort);
  }, [preferences.extOrderSort]);

  useEffect(() => {
    setDraftNextDomain(preferences.nextEpisodeDomain);
    setDraftTvmazeDomain(preferences.tvmazeDomain);
    setDraftSubsDomain(preferences.subsDomain);
    setDraftExtDomain(preferences.extDomain);
  }, [
    preferences.nextEpisodeDomain,
    preferences.tvmazeDomain,
    preferences.subsDomain,
    preferences.extDomain,
  ]);

  const normalizedOrderSort = draftOrderSort.trim().replace(/^[?&]+|[?&]+$/g, '');
  const isOrderSortValid =
    normalizedOrderSort.length <= 60 && EXT_ORDER_SORT_PATTERN.test(normalizedOrderSort);
  const normalizedSuffix = draftSuffix.trim().slice(0, 40);
  const isExtDirty =
    normalizedSuffix !== preferences.extQuerySuffix ||
    normalizedOrderSort !== preferences.extOrderSort;

  const cleanNext = cleanDomainInput(draftNextDomain);
  const cleanTvmaze = cleanDomainInput(draftTvmazeDomain);
  const cleanSubs = cleanDomainInput(draftSubsDomain);
  const cleanExt = cleanDomainInput(draftExtDomain);
  const isDomainValid = (val: string) =>
    Boolean(val) && val.length <= 100 && DOMAIN_PATTERN.test(val);
  const allDomainsValid =
    isDomainValid(cleanNext) &&
    isDomainValid(cleanTvmaze) &&
    isDomainValid(cleanSubs) &&
    isDomainValid(cleanExt);
  const isDomainsDirty =
    cleanNext !== preferences.nextEpisodeDomain ||
    cleanTvmaze !== preferences.tvmazeDomain ||
    cleanSubs !== preferences.subsDomain ||
    cleanExt !== preferences.extDomain;

  const handleSaveExt = async () => {
    if (!isOrderSortValid || savingExt) return;
    setSavingExt(true);
    try {
      await onUpdatePreferences({
        ...preferences,
        extQuerySuffix: normalizedSuffix,
        extOrderSort: normalizedOrderSort,
      });
    } finally {
      setSavingExt(false);
    }
  };

  const handleSaveDomains = async () => {
    if (!allDomainsValid || savingDomains) return;
    setSavingDomains(true);
    try {
      await onUpdatePreferences({
        ...preferences,
        nextEpisodeDomain: cleanNext,
        tvmazeDomain: cleanTvmaze,
        subsDomain: cleanSubs,
        extDomain: cleanExt,
      });
    } finally {
      setSavingDomains(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Keep Formatting &amp; Automation Preferences
        </h2>

        <div className="divide-y divide-slate-100">
          <label className="py-3.5 flex items-start justify-between gap-6 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-900">
                Auto-promote 4 dashes (----) to star (*)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                When 4 consecutive episodes lack Greek subtitles from the season start, automatically replace ---- with *.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.autoPromoteFourDashes}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  autoPromoteFourDashes: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
          </label>

          <label className="py-3.5 flex items-start justify-between gap-6 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-900">
                Append trailing * on Keep export
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Formats starred series as <span className="font-mono">20/12 * The Simpsons 38x12 *</span> instead of prefix-only.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.trailingStar}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  trailingStar: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
          </label>

          <label className="py-3.5 flex items-start justify-between gap-6 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-900">
                Missing subtitles since season start (promotes ---- to * after 4 episodes)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                When checked, applies globally to all series so reaching 4 missing episodes promotes <span className="font-mono">----</span> to <span className="font-mono">*</span>.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.missingFromSeasonStartGlobal}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  missingFromSeasonStartGlobal: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
          </label>

          <label className="py-3.5 flex items-start justify-between gap-6 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-900">
                Show second subs4series link with season &amp; episode
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Adds a second link (e.g. <span className="font-mono">s38e12</span>) next to subs4series that searches with the title and current episode code. Suggest links always omit season and episode.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.includeSeasonEpisodeInSubs}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  includeSeasonEpisodeInSubs: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
          </label>

          <label className="py-3.5 flex items-start justify-between gap-6 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-slate-900">
                Show second ext.to link with season &amp; episode
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Adds a second link (e.g. <span className="font-mono">s38e12</span>) next to ext.to that always searches with title, query text (e.g. <span className="font-mono">720p</span>), and episode code. Suggest links always omit season and episode.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.includeSeasonEpisodeInExt}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  includeSeasonEpisodeInExt: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
          </label>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              ext.to Search Parameters
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Applied to <span className="font-mono">ext.to (search)</span> links and <span className="font-mono">ext.to</span> Suggest results.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDraftSuffix(DEFAULT_EXT_QUERY_SUFFIX);
              setDraftOrderSort(DEFAULT_EXT_ORDER_SORT);
            }}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
          >
            Reset to defaults
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="ext-query-suffix"
              className="block text-sm font-medium text-slate-900"
            >
              Query text
            </label>
            <input
              id="ext-query-suffix"
              type="text"
              maxLength={40}
              value={draftSuffix}
              onChange={(e) => setDraftSuffix(e.target.value)}
              placeholder="e.g. 720p (leave blank for none)"
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-xs text-slate-500">
              Appended after the series title (e.g. <span className="font-mono">720p</span>, <span className="font-mono">1080p</span>).
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="ext-order-sort"
              className="block text-sm font-medium text-slate-900"
            >
              Order &amp; sort
            </label>
            <input
              id="ext-order-sort"
              type="text"
              maxLength={60}
              value={draftOrderSort}
              onChange={(e) => setDraftOrderSort(e.target.value)}
              placeholder="order=age&sort=desc"
              className={`w-full px-3 py-2 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                isOrderSortValid
                  ? 'border-slate-300 focus:ring-blue-600'
                  : 'border-red-400 focus:ring-red-500'
              }`}
            />
            {isOrderSortValid ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                <span>Presets:</span>
                {ORDER_SORT_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setDraftOrderSort(preset.value)}
                    className="text-blue-700 hover:underline whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-red-700">
                Use <span className="font-mono">key=value&amp;key=value</span> format (e.g. <span className="font-mono">order=age&amp;sort=desc</span>), or leave blank.
              </p>
            )}
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 space-y-2">
          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500">ext.to preview</div>
            <div className="text-xs font-mono text-slate-800 break-all">
              {buildExtToSearchUrl(
                'The Simpsons',
                normalizedSuffix,
                isOrderSortValid ? normalizedOrderSort : '',
                38,
                '12',
                preferences.includeSeasonEpisodeInExt,
                isDomainValid(cleanExt) ? cleanExt : preferences.extDomain
              )}
            </div>
          </div>
          <div className="space-y-0.5 pt-1.5 border-t border-slate-200">
            <div className="text-[11px] font-medium text-slate-500">subs4series.com preview</div>
            <div className="text-xs font-mono text-slate-800 break-all">
              {buildSubs4SeriesSearchUrl(
                'The Simpsons',
                38,
                '12',
                preferences.includeSeasonEpisodeInSubs,
                isDomainValid(cleanSubs) ? cleanSubs : preferences.subsDomain
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          {isExtDirty && (
            <button
              type="button"
              onClick={() => {
                setDraftSuffix(preferences.extQuerySuffix);
                setDraftOrderSort(preferences.extOrderSort);
              }}
              disabled={savingExt}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors disabled:opacity-50"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveExt()}
            disabled={!isExtDirty || !isOrderSortValid || savingExt}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {savingExt ? 'Saving...' : 'Save ext.to Settings'}
          </button>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Site Domain Names
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize the hostname for each site (useful when a mirror domain changes).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDraftNextDomain(DEFAULT_NEXT_EPISODE_DOMAIN);
              setDraftTvmazeDomain(DEFAULT_TVMAZE_DOMAIN);
              setDraftSubsDomain(DEFAULT_SUBS_DOMAIN);
              setDraftExtDomain(DEFAULT_EXT_DOMAIN);
            }}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
          >
            Reset to defaults
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              id: 'domain-next-episode',
              label: 'next-episode.net',
              value: draftNextDomain,
              onChange: setDraftNextDomain,
              placeholder: DEFAULT_NEXT_EPISODE_DOMAIN,
              valid: isDomainValid(cleanNext),
            },
            {
              id: 'domain-tvmaze',
              label: 'TVmaze',
              value: draftTvmazeDomain,
              onChange: setDraftTvmazeDomain,
              placeholder: DEFAULT_TVMAZE_DOMAIN,
              valid: isDomainValid(cleanTvmaze),
            },
            {
              id: 'domain-subs',
              label: 'subs4series',
              value: draftSubsDomain,
              onChange: setDraftSubsDomain,
              placeholder: DEFAULT_SUBS_DOMAIN,
              valid: isDomainValid(cleanSubs),
            },
            {
              id: 'domain-ext',
              label: 'ext.to',
              value: draftExtDomain,
              onChange: setDraftExtDomain,
              placeholder: DEFAULT_EXT_DOMAIN,
              valid: isDomainValid(cleanExt),
            },
          ].map((field) => (
            <div key={field.id} className="space-y-1.5">
              <label
                htmlFor={field.id}
                className="block text-sm font-medium text-slate-900"
              >
                {field.label}
              </label>
              <input
                id={field.id}
                type="text"
                maxLength={100}
                value={field.value}
                onChange={(e) => field.onChange(e.target.value)}
                placeholder={field.placeholder}
                className={`w-full px-3 py-2 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                  field.valid
                    ? 'border-slate-300 focus:ring-blue-600'
                    : 'border-red-400 focus:ring-red-500'
                }`}
              />
              {!field.valid && (
                <p className="text-xs text-red-700">
                  Enter a valid hostname (e.g. <span className="font-mono">{field.placeholder}</span>).
                </p>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-3">
          {isDomainsDirty && (
            <button
              type="button"
              onClick={() => {
                setDraftNextDomain(preferences.nextEpisodeDomain);
                setDraftTvmazeDomain(preferences.tvmazeDomain);
                setDraftSubsDomain(preferences.subsDomain);
                setDraftExtDomain(preferences.extDomain);
              }}
              disabled={savingDomains}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors disabled:opacity-50"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveDomains()}
            disabled={!isDomainsDirty || !allDomainsValid || savingDomains}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {savingDomains ? 'Saving...' : 'Save Domains'}
          </button>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Notation &amp; Workflow Reference
        </h2>
        <div className="divide-y divide-slate-100 text-sm">
          <div className="py-3 grid grid-cols-12 gap-4">
            <div className="col-span-4 font-mono text-xs text-slate-700">DD/MM</div>
            <div className="col-span-8 text-xs text-slate-600">
              Next air date (e.g. <span className="font-mono">20/12</span>). Rows always sort chronologically with upcoming or recent episodes first.
            </div>
          </div>
          <div className="py-3 grid grid-cols-12 gap-4">
            <div className="col-span-4 font-mono text-xs text-slate-700">38x12 · 6x5_6 · 1-8</div>
            <div className="col-span-8 text-xs text-slate-600">
              Season and episode notation: single episode (<span className="font-mono">38x12</span>), double episode (<span className="font-mono">6x5_6</span>), or range (<span className="font-mono">1-8</span>).
            </div>
          </div>
          <div className="py-3 grid grid-cols-12 gap-4">
            <div className="col-span-4 font-mono text-xs text-amber-700">- · -- · ---</div>
            <div className="col-span-8 text-xs text-slate-600">
              Number of aired episodes still missing Greek subtitles on subs4series.com.
            </div>
          </div>
          <div className="py-3 grid grid-cols-12 gap-4">
            <div className="col-span-4 font-mono text-xs text-red-700">* (after ----)</div>
            <div className="col-span-8 text-xs text-slate-600">
              No Greek subtitles found after four episodes from the start of the season; tracked without waiting on subtitles.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
