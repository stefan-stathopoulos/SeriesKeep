import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  SeriesRecord,
  SubStatus,
  buildNextEpisodeUrl,
  buildSubs4SeriesSearchUrl,
  formatEntryToKeepLine,
  formatIsoToDayMonth,
  shiftIsoDate,
} from '../lib/keepParser';

interface SeriesModalProps {
  open: boolean;
  editing: SeriesRecord | null;
  trailingStar: boolean;
  onSave: (data: Omit<SeriesRecord, 'id' | 'ownerId'>) => Promise<void>;
  onClose: () => void;
}

export function SeriesModal({
  open,
  editing,
  trailingStar,
  onSave,
  onClose,
}: SeriesModalProps) {
  const [title, setTitle] = useState('');
  const [airDate, setAirDate] = useState('');
  const [minusOneDay, setMinusOneDay] = useState(false);
  const [season, setSeason] = useState(1);
  const [episodeExpr, setEpisodeExpr] = useState('1');
  const [subStatus, setSubStatus] = useState<SubStatus>('ok');
  const [missingCount, setMissingCount] = useState(0);
  const [dashesText, setDashesText] = useState('');
  const [fromSeasonStart, setFromSeasonStart] = useState(false);
  const [nextEpisodeUrl, setNextEpisodeUrl] = useState('');
  const [tvmazeUrl, setTvmazeUrl] = useState('');
  const [subsUrl, setSubsUrl] = useState('');
  const [extUrl, setExtUrl] = useState('');
  const [showStatus, setShowStatus] = useState('');
  const [lastAiredDate, setLastAiredDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setAirDate(editing.airDate);
      setMinusOneDay(Boolean(editing.minusOneDay));
      setSeason(editing.season);
      setEpisodeExpr(editing.episodeExpr);
      setSubStatus(editing.subStatus);
      setMissingCount(editing.missingCount);
      setDashesText(
        editing.subStatus === 'missing'
          ? '-'.repeat(Math.min(40, Math.max(1, editing.missingCount || 1)))
          : ''
      );
      setFromSeasonStart(editing.fromSeasonStart);
      setNextEpisodeUrl(editing.nextEpisodeUrl || '');
      setTvmazeUrl(editing.tvmazeUrl || '');
      setSubsUrl(editing.subsUrl || '');
      setExtUrl(editing.extUrl || '');
      setShowStatus(editing.showStatus || '');
      setLastAiredDate(editing.lastAiredDate || '');
    } else {
      setTitle('');
      setAirDate(new Date().toISOString().slice(0, 10));
      setMinusOneDay(false);
      setSeason(1);
      setEpisodeExpr('1');
      setSubStatus('ok');
      setMissingCount(0);
      setDashesText('');
      setFromSeasonStart(false);
      setNextEpisodeUrl('');
      setTvmazeUrl('');
      setSubsUrl('');
      setExtUrl('');
      setShowStatus('');
      setLastAiredDate('');
    }
    setError(null);
  }, [open, editing]);

  if (!open) return null;

  const previewLine = formatEntryToKeepLine(
    {
      airDate,
      minusOneDay,
      title: title.trim() || 'Series Name',
      season: Number(season) || 1,
      episodeExpr: episodeExpr.trim() || '1',
      subStatus,
      missingCount:
        subStatus === 'missing'
          ? Math.min(40, Math.max(1, dashesText.length || missingCount))
          : 0,
    },
    trailingStar
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Series name is required.');
      return;
    }
    const cleanEp = episodeExpr.trim();
    if (!/^[0-9]+([_\-][0-9]+)*$/.test(cleanEp)) {
      setError('Episode must be a number, underscore list (5_6), or range (1-8).');
      return;
    }
    if (airDate && !/^\d{4}-\d{2}-\d{2}$/.test(airDate)) {
      setError('Date must be YYYY-MM-DD or left empty for --/--.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const cleanUrl = nextEpisodeUrl.trim();
      const cleanSubsUrl = subsUrl.trim();
      await onSave({
        title: cleanTitle.slice(0, 120),
        airDate,
        minusOneDay,
        season: Math.min(99, Math.max(1, Number(season) || 1)),
        episodeExpr: cleanEp.slice(0, 24),
        subStatus,
        missingCount:
          subStatus === 'star'
            ? 4
            : subStatus === 'missing'
            ? Math.min(40, Math.max(1, dashesText.length || missingCount))
            : 0,
        fromSeasonStart,
        nextEpisodeUrl: cleanUrl ? cleanUrl.slice(0, 300) : buildNextEpisodeUrl(cleanTitle),
        tvmazeUrl: tvmazeUrl.trim().slice(0, 300),
        subsUrl: cleanSubsUrl ? cleanSubsUrl.slice(0, 300) : buildSubs4SeriesSearchUrl(cleanTitle),
        extUrl: extUrl.trim().slice(0, 300),
        lastCheckNote: editing?.lastCheckNote || '',
        lastCheckedAt: editing?.lastCheckedAt || '',
        showStatus: showStatus.trim().slice(0, 40),
        lastAiredDate: /^\d{4}-\d{2}-\d{2}$/.test(lastAiredDate) ? lastAiredDate : '',
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save series.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="series-modal-title"
    >
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="series-modal-title" className="text-base font-semibold text-slate-900">
            {editing ? 'Edit Series' : 'Add Series'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          <div>
            <label htmlFor="series-title" className="block text-xs font-medium text-slate-700 mb-1.5">
              Series Name
            </label>
            <input
              id="series-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Only Murders in the Building"
              maxLength={120}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[1.25fr_0.65fr_0.8fr_1.3fr_1.25fr] gap-3">
            <div className="min-w-0">
              <label
                htmlFor="series-date"
                className="block text-xs font-medium text-slate-700 mb-1.5 whitespace-nowrap"
              >
                Next Air Date
              </label>
              <input
                id="series-date"
                type="date"
                value={airDate}
                onChange={(e) => setAirDate(e.target.value)}
                className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <label className="mt-1.5 flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={minusOneDay}
                  onChange={(e) => setMinusOneDay(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="text-[11px] text-slate-600 whitespace-nowrap">
                  Subtract 1 day
                  {minusOneDay && airDate ? (
                    <span className="ml-1 font-mono text-blue-700">
                      ({formatIsoToDayMonth(shiftIsoDate(airDate, -1))})
                    </span>
                  ) : null}
                </span>
              </label>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="series-season"
                className="block text-xs font-medium text-slate-700 mb-1.5 whitespace-nowrap"
              >
                Season
              </label>
              <input
                id="series-season"
                type="number"
                min={1}
                max={99}
                value={season}
                onChange={(e) => setSeason(parseInt(e.target.value, 10) || 1)}
                className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="series-ep"
                className="block text-xs font-medium text-slate-700 mb-1.5 whitespace-nowrap"
              >
                Episode(s)
              </label>
              <input
                id="series-ep"
                type="text"
                value={episodeExpr}
                onChange={(e) => setEpisodeExpr(e.target.value)}
                placeholder="12, 5_6"
                maxLength={24}
                className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="series-show-status"
                className="block text-xs font-medium text-slate-700 mb-1.5 whitespace-nowrap"
              >
                Show Status
              </label>
              <select
                id="series-show-status"
                value={showStatus}
                onChange={(e) => setShowStatus(e.target.value)}
                className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Auto / Unknown</option>
                <option value="Running">Running</option>
                <option value="To Be Determined">Season Ended / TBD</option>
                <option value="In Development">In Development</option>
                <option value="Ended">Ended</option>
                <option value="Canceled">Canceled</option>
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="series-last-aired"
                className="block text-xs font-medium text-slate-700 mb-1.5 whitespace-nowrap"
              >
                Last Aired
              </label>
              <input
                id="series-last-aired"
                type="date"
                value={lastAiredDate}
                onChange={(e) => setLastAiredDate(e.target.value)}
                className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-slate-700">
              Greek Subtitle Status
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSubStatus('ok');
                  setMissingCount(0);
                  setDashesText('');
                }}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  subStatus === 'ok'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Available
              </button>

              <input
                id="series-dashes"
                type="text"
                maxLength={40}
                value={subStatus === 'missing' ? dashesText : ''}
                onFocus={() => {
                  if (subStatus !== 'missing') {
                    setSubStatus('missing');
                    if (!dashesText) {
                      setDashesText('-');
                      setMissingCount(1);
                    }
                  }
                }}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^-]/g, '').slice(0, 40);
                  setDashesText(cleaned);
                  if (cleaned.length > 0) {
                    setSubStatus('missing');
                    setMissingCount(cleaned.length);
                  } else {
                    setSubStatus('ok');
                    setMissingCount(0);
                  }
                }}
                placeholder="Type dashes (e.g. ---)"
                aria-label="Missing subtitles dashes"
                className={`w-44 px-3 py-2 text-xs font-mono tracking-widest bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                  subStatus === 'missing'
                    ? 'border-amber-500 text-amber-800 font-semibold focus:ring-amber-500'
                    : 'border-slate-300 text-slate-700 focus:ring-blue-600'
                }`}
              />

              <button
                type="button"
                onClick={() => {
                  setSubStatus('star');
                  setMissingCount(4);
                  setDashesText('');
                }}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  subStatus === 'star'
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                No Season Subs (*)
              </button>

              <button
                type="button"
                onClick={() => setAirDate('')}
                className="ml-auto px-2 py-2 text-xs text-slate-500 hover:text-slate-800 underline-offset-2 hover:underline whitespace-nowrap shrink-0"
              >
                Clear date (--/--)
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="series-next-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                next-episode.net URL (optional — use for remakes)
              </label>
              <input
                id="series-next-url"
                type="url"
                value={nextEpisodeUrl}
                onChange={(e) => setNextEpisodeUrl(e.target.value)}
                placeholder="https://next-episode.net/family-matters-2024"
                maxLength={300}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="series-tvmaze-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                TVmaze URL (optional — pins exact show ID for schedule checks)
              </label>
              <input
                id="series-tvmaze-url"
                type="url"
                value={tvmazeUrl}
                onChange={(e) => setTvmazeUrl(e.target.value)}
                placeholder="https://www.tvmaze.com/shows/80525/family-planning"
                maxLength={300}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="series-subs-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                subs4series.com URL (optional — custom series or search page)
              </label>
              <input
                id="series-subs-url"
                type="url"
                value={subsUrl}
                onChange={(e) => setSubsUrl(e.target.value)}
                placeholder="https://www.subs4series.com/tv-series/..."
                maxLength={300}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="series-ext-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                ext.to URL (optional — custom series or search page)
              </label>
              <input
                id="series-ext-url"
                type="url"
                value={extUrl}
                onChange={(e) => setExtUrl(e.target.value)}
                placeholder="https://ext.to/search/?q=..."
                maxLength={300}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500 mb-1">
              Keep Line Preview
            </div>
            <div className="font-mono text-xs text-slate-900 truncate">{previewLine}</div>
          </div>

          {error && (
            <p className="text-xs text-red-600" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Series'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
