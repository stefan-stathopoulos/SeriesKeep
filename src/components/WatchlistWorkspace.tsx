import { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Asterisk,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  LogOut,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SkipForward,
  Trash2,
} from 'lucide-react';
import {
  SeriesRecord,
  applyMissingSubIncrement,
  buildNextEpisodeUrl,
  buildSubs4SeriesSearchUrl,
  buildTvmazeSearchUrl,
  countEpisodesInExpr,
  exportSeriesToKeepText,
  formatIsoToDayMonth,
  getNextEpisodeExpr,
  getRecentEpisodeDate,
  isSeriesEndedOrCanceled,
  isSeriesUpcoming,
  sortSeriesList,
} from '../lib/keepParser';
import {
  UserPreferences,
  batchImportSeries,
  createSeriesEntry,
  deleteSeriesEntry,
  logoutUser,
  savePreferences,
  updateSeriesEntry,
} from '../lib/firebase';
import { SeriesModal } from './SeriesModal';
import { KeepSyncView } from './KeepSyncView';
import { RulesView } from './RulesView';
import { ConfirmDialog } from './ConfirmDialog';

type TabKey = 'watchlist' | 'keep' | 'rules';
type FilterKey =
  | 'all'
  | 'upcoming'
  | 'ok'
  | 'missing_subs'
  | 'missing'
  | 'star'
  | 'valid_next_episode'
  | 'missing_next_episode'
  | 'valid_tvmaze'
  | 'missing_tvmaze'
  | 'valid_subs4series'
  | 'missing_subs4series';

function hasValidNextEpisodeLink(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl.trim());
    return (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      (u.hostname === 'next-episode.net' || u.hostname === 'www.next-episode.net') &&
      u.pathname.length > 1 &&
      !u.pathname.startsWith('/search')
    );
  } catch {
    return false;
  }
}

function hasValidTvmazeLink(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl.trim());
    return (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      (u.hostname === 'tvmaze.com' || u.hostname === 'www.tvmaze.com') &&
      /^\/shows\/\d+/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

function hasValidSubs4SeriesLink(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl.trim());
    if (
      (u.protocol !== 'https:' && u.protocol !== 'http:') ||
      (u.hostname !== 'subs4series.com' && u.hostname !== 'www.subs4series.com')
    ) {
      return false;
    }
    if (u.pathname === '/' || u.pathname === '') return false;
    if (u.pathname.startsWith('/search_report.php')) {
      return Boolean(u.searchParams.get('search')?.trim());
    }
    return true;
  } catch {
    return false;
  }
}

function formatDisplayTitle(raw: string): string {
  const cleaned = raw
    .replace(/\s*--\/--\s*/g, ' ')
    .replace(/\s*\?\?\/\?\?\s*/g, ' ')
    .replace(/\b\d{1,2}[xX]\d+(?:[_\-\/]\d+)*[_\-\/]?/g, ' ')
    .replace(/\*+/g, ' ')
    .replace(/^[\s\-/*_·•]+|[\s\-/*_·•]+$/g, '')
    .replace(/\s+[\-/*_·•]+\s+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || raw;
}

function formatAiredRelative(airDate: string, todayIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(airDate) || !/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) {
    return '';
  }
  const [ay, am, ad] = airDate.split('-').map(Number);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const diffDays = Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(ay, am - 1, ad)) / 86_400_000
  );
  if (diffDays === 1) return 'aired yesterday';
  if (diffDays > 1 && diffDays < 7) return `aired ${diffDays} days ago`;
  if (diffDays >= 7) return `aired on ${formatIsoToDayMonth(airDate)}`;
  return 'aired today';
}

const LINK_FILTER_LABELS: Partial<Record<FilterKey, string>> = {
  missing: 'Missing subs (-)',
  star: 'No season subs (*)',
  valid_next_episode: 'Valid next-episode.net link',
  missing_next_episode: 'Missing next-episode.net link',
  valid_tvmaze: 'Valid TVmaze link',
  missing_tvmaze: 'Missing TVmaze link',
  valid_subs4series: 'Valid subs4series.com link',
  missing_subs4series: 'Missing subs4series.com link',
};

interface LiveCheckResult {
  nextEpisode: {
    status: 'found' | 'not_found' | 'tbd' | 'manual_required';
    airDate: string;
    lastAiredDate?: string;
    season?: number;
    episodeExpr?: string;
    episodeTitle?: string;
    showStatus?: string;
    showUrl: string;
    tvmazeUrl?: string;
    source: string;
    note: string;
    citations?: Array<{ title?: string; url: string }>;
  };
  subtitles: {
    status: 'found' | 'not_found' | 'manual_required';
    matchedReleases: Array<{ label: string; url: string }>;
    searchUrl: string;
    note: string;
  };
  checkedAt: string;
}

interface TvmazeSuggestDraft {
  url: string;
  checked: boolean;
  showName: string;
  premieredYear: string;
  status: string;
}

interface WatchlistWorkspaceProps {
  user: User;
  series: SeriesRecord[];
  loadingSeries: boolean;
  preferences: UserPreferences;
}

export function WatchlistWorkspace({
  user,
  series,
  loadingSeries,
  preferences,
}: WatchlistWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('watchlist');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterKey>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSeries, setEditingSeries] = useState<SeriesRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SeriesRecord | null>(null);
  const [checkingIds, setCheckingIds] = useState<Record<string, boolean>>({});
  const [checkingAll, setCheckingAll] = useState(false);
  const [liveResults, setLiveResults] = useState<Record<string, LiveCheckResult>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [tvmazeSuggestMode, setTvmazeSuggestMode] = useState(false);
  const [loadingTvmazeSuggest, setLoadingTvmazeSuggest] = useState(false);
  const [savingTvmazeUpdate, setSavingTvmazeUpdate] = useState(false);
  const [suggestTargetIds, setSuggestTargetIds] = useState<string[]>([]);
  const [suggestDrafts, setSuggestDrafts] = useState<Record<string, TvmazeSuggestDraft>>({});
  const [checkedMissedIds, setCheckedMissedIds] = useState<Record<string, boolean>>({});
  const autoCheckUidRef = useRef<string | null>(null);
  const cancelAutoCheckRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const AUTO_CHECK_STALE_MS = 12 * 60 * 60 * 1000;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  const sortedSeries = useMemo(() => sortSeriesList(series, todayIso), [series, todayIso]);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const targetSet = tvmazeSuggestMode ? new Set(suggestTargetIds) : null;
    return sortedSeries.filter((item) => {
      if (targetSet) {
        if (!targetSet.has(item.id)) return false;
      } else {
        const resolvedTvmaze = item.tvmazeUrl || liveResults[item.id]?.nextEpisode.tvmazeUrl;
        if (statusFilter === 'upcoming') {
          if (!isSeriesUpcoming(item, todayIso)) return false;
        } else if (statusFilter === 'missing_subs') {
          if (item.subStatus !== 'missing' && item.subStatus !== 'star') return false;
        } else if (statusFilter === 'ok' || statusFilter === 'missing' || statusFilter === 'star') {
          if (item.subStatus !== statusFilter) return false;
        } else if (statusFilter === 'valid_next_episode') {
          if (!hasValidNextEpisodeLink(item.nextEpisodeUrl)) return false;
        } else if (statusFilter === 'missing_next_episode') {
          if (hasValidNextEpisodeLink(item.nextEpisodeUrl)) return false;
        } else if (statusFilter === 'valid_tvmaze') {
          if (!hasValidTvmazeLink(resolvedTvmaze)) return false;
        } else if (statusFilter === 'missing_tvmaze') {
          if (hasValidTvmazeLink(resolvedTvmaze)) return false;
        } else if (statusFilter === 'valid_subs4series') {
          if (!hasValidSubs4SeriesLink(item.subsUrl)) return false;
        } else if (statusFilter === 'missing_subs4series') {
          if (hasValidSubs4SeriesLink(item.subsUrl)) return false;
        }
      }
      if (q && !item.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sortedSeries, searchQuery, statusFilter, liveResults, tvmazeSuggestMode, suggestTargetIds, todayIso]);

  const activeFilteredSeries = useMemo(
    () => filteredSeries.filter((item) => !isSeriesEndedOrCanceled(item)),
    [filteredSeries]
  );

  const endedFilteredSeries = useMemo(
    () => filteredSeries.filter((item) => isSeriesEndedOrCanceled(item)),
    [filteredSeries]
  );

  const missedSeries = useMemo(() => {
    return series
      .filter(
        (item) =>
          !isSeriesEndedOrCanceled(item) &&
          !checkedMissedIds[item.id] &&
          Boolean(
            item.airDate &&
              /^\d{4}-\d{2}-\d{2}$/.test(item.airDate) &&
              item.airDate < todayIso
          )
      )
      .sort((a, b) => b.airDate.localeCompare(a.airDate));
  }, [series, todayIso, checkedMissedIds]);

  const counts = useMemo(() => {
    let ok = 0;
    let missing = 0;
    let star = 0;
    let upcoming = 0;
    let validNextEpisode = 0;
    let validTvmaze = 0;
    let validSubs4Series = 0;

    for (const item of series) {
      if (item.subStatus === 'star') star += 1;
      else if (item.subStatus === 'missing') missing += 1;
      else ok += 1;

      if (isSeriesUpcoming(item, todayIso)) upcoming += 1;

      if (hasValidNextEpisodeLink(item.nextEpisodeUrl)) validNextEpisode += 1;
      const resolvedTvmaze = item.tvmazeUrl || liveResults[item.id]?.nextEpisode.tvmazeUrl;
      if (hasValidTvmazeLink(resolvedTvmaze)) validTvmaze += 1;
      if (hasValidSubs4SeriesLink(item.subsUrl)) validSubs4Series += 1;
    }

    return {
      total: series.length,
      upcoming,
      ok,
      missing,
      star,
      missingSubs: missing + star,
      validNextEpisode,
      missingNextEpisode: series.length - validNextEpisode,
      validTvmaze,
      missingTvmaze: series.length - validTvmaze,
      validSubs4Series,
      missingSubs4Series: series.length - validSubs4Series,
    };
  }, [series, liveResults, todayIso]);

  const exitTvmazeSuggest = (nextFilter: FilterKey = 'all') => {
    setTvmazeSuggestMode(false);
    setSuggestTargetIds([]);
    setSuggestDrafts({});
    setStatusFilter(nextFilter);
  };

  const applySummaryFilter = (nextFilter: FilterKey) => {
    setActiveTab('watchlist');
    if (tvmazeSuggestMode) {
      exitTvmazeSuggest(nextFilter);
    } else {
      setStatusFilter(nextFilter);
    }
  };

  const handleCheckSeries = async (item: SeriesRecord, quiet = false) => {
    setCheckingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const res = await fetch('/api/check-series', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: item.title,
          season: item.season,
          episodeExpr: item.episodeExpr,
          nextEpisodeUrl: item.nextEpisodeUrl,
          tvmazeUrl: item.tvmazeUrl,
        }),
      });
      if (!res.ok) {
        throw new Error('Schedule check failed.');
      }
      const data = (await res.json()) as LiveCheckResult;
      setLiveResults((prev) => ({ ...prev, [item.id]: data }));

      const nextNoteParts: string[] = [];
      if (data.nextEpisode.note) nextNoteParts.push(data.nextEpisode.note);
      if (data.subtitles.note) nextNoteParts.push(data.subtitles.note);

      const patch: Partial<Omit<SeriesRecord, 'id' | 'ownerId'>> = {
        nextEpisodeUrl: data.nextEpisode.showUrl || item.nextEpisodeUrl,
        tvmazeUrl: data.nextEpisode.tvmazeUrl || item.tvmazeUrl || '',
        subsUrl: data.subtitles.searchUrl || item.subsUrl,
        lastCheckNote: nextNoteParts.join(' · ').slice(0, 240),
        lastCheckedAt: data.checkedAt || new Date().toISOString(),
        showStatus: data.nextEpisode.showStatus ?? item.showStatus ?? '',
        lastAiredDate: data.nextEpisode.lastAiredDate ?? item.lastAiredDate ?? '',
      };

      if (data.nextEpisode.status === 'found' && data.nextEpisode.airDate) {
        patch.airDate = data.nextEpisode.airDate;
        if (
          typeof data.nextEpisode.season === 'number' &&
          data.nextEpisode.season >= 1 &&
          data.nextEpisode.episodeExpr
        ) {
          patch.season = data.nextEpisode.season;
          patch.episodeExpr = data.nextEpisode.episodeExpr;
        }
      } else if (data.nextEpisode.status === 'tbd') {
        patch.airDate = '';
        if (
          typeof data.nextEpisode.season === 'number' &&
          data.nextEpisode.season >= 1 &&
          data.nextEpisode.episodeExpr
        ) {
          patch.season = data.nextEpisode.season;
          patch.episodeExpr = data.nextEpisode.episodeExpr;
        }
      }

      if (data.subtitles.status === 'found' && item.subStatus === 'missing') {
        patch.subStatus = 'ok';
        patch.missingCount = 0;
      }

      await updateSeriesEntry(user.uid, item.id, item, patch);
    } catch (err) {
      if (!quiet) {
        showToast(err instanceof Error ? err.message : 'Could not check series.');
      }
    } finally {
      setCheckingIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  useEffect(() => {
    if (loadingSeries || series.length === 0) return;
    if (autoCheckUidRef.current === user.uid) return;
    autoCheckUidRef.current = user.uid;
    cancelAutoCheckRef.current = false;

    const nowMs = Date.now();
    const staleItems = sortSeriesList(series, todayIso).filter((item) => {
      if (isSeriesEndedOrCanceled(item)) return false;
      if (!item.lastCheckedAt) return true;
      const checkedMs = Date.parse(item.lastCheckedAt);
      if (Number.isNaN(checkedMs)) return true;
      return nowMs - checkedMs >= AUTO_CHECK_STALE_MS;
    });

    if (staleItems.length === 0) return;

    void (async () => {
      let updatedCount = 0;
      for (const item of staleItems) {
        if (!isMountedRef.current || cancelAutoCheckRef.current) break;
        await handleCheckSeries(item, true);
        updatedCount += 1;
      }
      if (isMountedRef.current && !cancelAutoCheckRef.current && updatedCount > 0) {
        showToast(
          `Auto-checked ${updatedCount} series not updated in the last 12 hours.`
        );
      }
    })();
  }, [loadingSeries, series, user.uid, todayIso]);

  const handleCheckAll = async () => {
    if (sortedSeries.length === 0 || checkingAll) return;
    cancelAutoCheckRef.current = true;
    setCheckingAll(true);
    for (const item of sortedSeries) {
      await handleCheckSeries(item);
    }
    setCheckingAll(false);
    showToast(`Checked ${sortedSeries.length} series.`);
  };

  const handleTvmazeSuggest = async () => {
    if (loadingTvmazeSuggest || checkingAll) return;
    cancelAutoCheckRef.current = true;
    const targets = sortedSeries.filter((item) => {
      const resolvedTvmaze = item.tvmazeUrl || liveResults[item.id]?.nextEpisode.tvmazeUrl;
      return !hasValidTvmazeLink(resolvedTvmaze);
    });
    if (targets.length === 0) {
      showToast('All series already have valid TVmaze links.');
      return;
    }

    setLoadingTvmazeSuggest(true);
    try {
      const drafts: Record<string, TvmazeSuggestDraft> = {};
      for (const t of targets) {
        drafts[t.id] = { url: '', checked: false, showName: '', premieredYear: '', status: '' };
      }

      const chunkSize = 50;
      for (let i = 0; i < targets.length; i += chunkSize) {
        const chunk = targets.slice(i, i + chunkSize).map((t) => ({ id: t.id, title: t.title }));
        const res = await fetch('/api/tvmaze-suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: chunk }),
        });
        if (!res.ok) {
          throw new Error('Could not fetch TVmaze suggestions.');
        }
        const data = (await res.json()) as {
          suggestions?: Array<{
            id: string;
            url: string;
            showName: string;
            premieredYear: string;
            status: string;
          }>;
        };
        for (const sug of data.suggestions ?? []) {
          drafts[sug.id] = {
            url: sug.url || '',
            checked: false,
            showName: sug.showName || '',
            premieredYear: sug.premieredYear || '',
            status: sug.status || '',
          };
        }
      }

      const foundCount = Object.values(drafts).filter((d) => hasValidTvmazeLink(d.url)).length;
      setSuggestTargetIds(targets.map((t) => t.id));
      setSuggestDrafts(drafts);
      setStatusFilter('missing_tvmaze');
      setTvmazeSuggestMode(true);
      showToast(
        `Found TVmaze matches for ${foundCount} of ${targets.length} missing series. Check each approved row, then click TVMaze Update.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to suggest TVmaze links.');
    } finally {
      setLoadingTvmazeSuggest(false);
    }
  };

  const handleTvmazeUpdate = async () => {
    if (savingTvmazeUpdate) return;
    setSavingTvmazeUpdate(true);
    let saved = 0;
    let unchanged = 0;
    let invalidChecked = 0;

    try {
      for (const id of suggestTargetIds) {
        const item = series.find((s) => s.id === id);
        const draft = suggestDrafts[id];
        if (!item || !draft || !draft.checked) {
          unchanged += 1;
          continue;
        }
        const trimmedUrl = draft.url.trim().slice(0, 300);
        if (!hasValidTvmazeLink(trimmedUrl)) {
          invalidChecked += 1;
          continue;
        }
        await updateSeriesEntry(user.uid, item.id, item, {
          tvmazeUrl: trimmedUrl,
          ...(draft.status ? { showStatus: draft.status } : {}),
        });
        saved += 1;
      }

      exitTvmazeSuggest('all');

      const parts = [`Saved ${saved} TVmaze link${saved === 1 ? '' : 's'}`];
      if (unchanged > 0) parts.push(`${unchanged} left unchanged`);
      if (invalidChecked > 0) parts.push(`${invalidChecked} checked skipped (invalid URL)`);
      showToast(`${parts.join(' · ')}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update TVmaze links.');
    } finally {
      setSavingTvmazeUpdate(false);
    }
  };

  const handleMissingSub = async (item: SeriesRecord) => {
    const epCount = countEpisodesInExpr(item.episodeExpr);
    const next = applyMissingSubIncrement(item, preferences.autoPromoteFourDashes, epCount);
    await updateSeriesEntry(user.uid, item.id, item, {
      subStatus: next.subStatus,
      missingCount: next.missingCount,
      fromSeasonStart: next.fromSeasonStart,
    });
    if (next.promotedToStar) {
      showToast(`${item.title} reached 4 missing episodes and was promoted to *.`);
    }
  };

  const handleMarkSubFound = async (item: SeriesRecord) => {
    await updateSeriesEntry(user.uid, item.id, item, {
      subStatus: 'ok',
      missingCount: 0,
    });
    showToast(`Greek subtitles marked available for ${item.title}.`);
  };

  const handleAdvanceEpisode = async (item: SeriesRecord) => {
    const nextEp = getNextEpisodeExpr(item.episodeExpr);
    const prevAirDate =
      item.airDate && /^\d{4}-\d{2}-\d{2}$/.test(item.airDate) && item.airDate <= todayIso
        ? item.airDate
        : '';
    const nextLastAired =
      prevAirDate && (!item.lastAiredDate || prevAirDate > item.lastAiredDate)
        ? prevAirDate
        : item.lastAiredDate || '';
    const updatedItem: SeriesRecord = {
      ...item,
      episodeExpr: nextEp,
      airDate: '',
      lastAiredDate: nextLastAired,
    };
    await updateSeriesEntry(user.uid, item.id, item, {
      episodeExpr: updatedItem.episodeExpr,
      airDate: updatedItem.airDate,
      lastAiredDate: updatedItem.lastAiredDate,
    });
    showToast(`Advanced ${formatDisplayTitle(item.title)} to ${item.season}x${nextEp}.`);
    void handleCheckSeries(updatedItem);
  };

  const handleDismissMissed = async (item: SeriesRecord) => {
    setCheckedMissedIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await handleAdvanceEpisode(item);
    } catch (err) {
      setCheckedMissedIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      showToast(err instanceof Error ? err.message : 'Could not update episode.');
    }
  };

  const handleCopyKeep = async () => {
    const text = exportSeriesToKeepText(sortedSeries, preferences.trailingStar);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      showToast('Copy failed — open Keep Import & Export tab.');
    }
  };

  const handleLoadExamples = async () => {
    await batchImportSeries(user.uid, [
      {
        title: 'The Simpsons',
        airDate: resolveExampleDate(20, 12),
        season: 38,
        episodeExpr: '12',
        subStatus: 'star',
        missingCount: 4,
        fromSeasonStart: true,
        nextEpisodeUrl: buildNextEpisodeUrl('The Simpsons'),
        subsUrl: buildSubs4SeriesSearchUrl('The Simpsons'),
        lastCheckNote: 'No Greek subs after 4 episodes (*)',
        lastCheckedAt: '',
      },
      {
        title: 'Only Murders in the Building',
        airDate: resolveExampleDate(21, 12),
        season: 6,
        episodeExpr: '5_6',
        subStatus: 'missing',
        missingCount: 1,
        fromSeasonStart: false,
        nextEpisodeUrl: buildNextEpisodeUrl('Only Murders in the Building'),
        subsUrl: buildSubs4SeriesSearchUrl('Only Murders in the Building'),
        lastCheckNote: '1 episode waiting for Greek subtitles (-)',
        lastCheckedAt: '',
      },
    ]);
    showToast('Added your 2 example series.');
  };

  const renderSeriesRow = (item: SeriesRecord) => {
    const isChecking = Boolean(checkingIds[item.id]);
    const live = liveResults[item.id];
    const epCount = countEpisodesInExpr(item.episodeExpr);
    const endedOrCanceled = isSeriesEndedOrCanceled(item);
    const recentDate = getRecentEpisodeDate(item, todayIso);
    const dateState = endedOrCanceled
      ? item.showStatus || 'Ended'
      : !item.airDate
      ? recentDate
        ? 'No upcoming'
        : 'No date'
      : item.airDate === todayIso
      ? 'Today'
      : item.airDate < todayIso
      ? 'Aired'
      : 'Upcoming';

    return (
      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
        <td className="py-3 px-4 align-top whitespace-nowrap">
          <div className="font-mono tabular-nums font-medium text-slate-900">
            {formatIsoToDayMonth(item.airDate)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {dateState}
          </div>
          {!item.airDate && recentDate && (
            <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
              Last {formatIsoToDayMonth(recentDate)}
            </div>
          )}
        </td>

        <td className="py-3 px-3 align-top whitespace-nowrap">
          {item.subStatus === 'star' ? (
            <div className="flex items-center gap-1.5 text-red-700">
              <Asterisk className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono font-semibold text-xs">*</span>
              <span className="text-xs">No subs</span>
            </div>
          ) : item.subStatus === 'missing' ? (
            <div className="flex items-center gap-1.5 text-amber-700">
              <Minus className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono font-semibold text-xs">
                {'-'.repeat(Math.max(1, item.missingCount))}
              </span>
              <span className="text-xs">{item.missingCount} missing</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="text-xs font-medium">Ready</span>
            </div>
          )}
        </td>

        <td className="py-3 px-4 align-top">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {tvmazeSuggestMode && (
              <input
                type="checkbox"
                checked={Boolean(suggestDrafts[item.id]?.checked)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSuggestDrafts((prev) => {
                    const current = prev[item.id] ?? {
                      url: '',
                      checked: false,
                      showName: '',
                      premieredYear: '',
                      status: '',
                    };
                    return {
                      ...prev,
                      [item.id]: { ...current, checked },
                    };
                  });
                }}
                aria-label={`Confirm TVmaze link for ${item.title}`}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer shrink-0"
              />
            )}
            <span className="font-semibold text-slate-900 text-[0.9625rem]">
              {formatDisplayTitle(item.title)}
            </span>
          </div>
          <div className="text-[0.825rem] mt-0.5 flex flex-wrap items-center gap-x-1.5">
            <span className="font-mono tabular-nums font-semibold">
              <span className="text-red-700">
                S{String(item.season).padStart(2, '0')}
              </span>
              <span className="text-blue-700">
                E{item.episodeExpr.replace(/\d+/g, (n) => n.padStart(2, '0'))}
              </span>
            </span>
            {item.fromSeasonStart && (
              <>
                <span className="text-slate-400 text-[11px]" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-500 text-[11px]">Season-start rule active</span>
              </>
            )}
          </div>
        </td>

        <td className="py-3 px-4 align-top max-w-xs">
          {tvmazeSuggestMode ? (
            (() => {
              const draft = suggestDrafts[item.id] ?? {
                url: '',
                checked: false,
                showName: '',
                premieredYear: '',
                status: '',
              };
              const isValidDraft = hasValidTvmazeLink(draft.url);
              const canOpen = /^https?:\/\//i.test(draft.url.trim());
              return (
                <div className="space-y-1.5 min-w-[240px]">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      value={draft.url}
                      onChange={(e) => {
                        const url = e.target.value;
                        setSuggestDrafts((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, url },
                        }));
                      }}
                      placeholder="https://www.tvmaze.com/shows/..."
                      aria-label={`Suggested TVmaze link for ${item.title}`}
                      className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    {canOpen && (
                      <a
                        href={draft.url.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open link to verify"
                        aria-label={`Open suggested TVmaze link for ${item.title}`}
                        className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-slate-100 rounded-md border border-slate-200 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    {draft.checked && !isValidDraft ? (
                      <span className="text-red-700">
                        Enter a valid tvmaze.com/shows/... URL
                      </span>
                    ) : draft.showName ? (
                      <span className="text-slate-600 truncate">
                        {draft.showName}
                        {draft.premieredYear ? ` · ${draft.premieredYear}` : ''}
                        {draft.status ? ` · ${draft.status}` : ''}
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        No TVmaze match found
                      </span>
                    )}
                    <a
                      href={buildTvmazeSearchUrl(item.title)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
                    >
                      Search
                    </a>
                  </div>
                </div>
              );
            })()
          ) : (
            <>
              <div className="space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <a
                    href={item.nextEpisodeUrl || buildNextEpisodeUrl(item.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline whitespace-nowrap"
                  >
                    <span>next-episode.net</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <a
                    href={item.subsUrl || buildSubs4SeriesSearchUrl(item.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline whitespace-nowrap"
                  >
                    <span>subs4series.com</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div>
                  <a
                    href={
                      item.tvmazeUrl ||
                      live?.nextEpisode.tvmazeUrl ||
                      buildTvmazeSearchUrl(item.title)
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-700 hover:underline whitespace-nowrap"
                  >
                    <span>
                      {item.tvmazeUrl || live?.nextEpisode.tvmazeUrl
                        ? 'TVmaze'
                        : 'TVmaze (search)'}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
              {item.lastCheckNote && (
                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                  {item.lastCheckNote}
                </p>
              )}
              {live?.subtitles.matchedReleases &&
                live.subtitles.matchedReleases.length > 0 && (
                  <div className="mt-1.5 space-y-0.5">
                    {live.subtitles.matchedReleases.slice(0, 2).map((rel, i) => (
                      <a
                        key={i}
                        href={rel.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-[11px] text-emerald-700 hover:underline truncate"
                      >
                        Download: {rel.label}
                      </a>
                    ))}
                  </div>
                )}
            </>
          )}
        </td>

        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleCheckSeries(item)}
              disabled={isChecking}
              title="Check next-episode.net & subs4series.com"
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors disabled:opacity-50"
            >
              {isChecking ? 'Checking...' : 'Check'}
            </button>

            {item.subStatus !== 'star' && (
              <button
                type="button"
                onClick={() => handleMissingSub(item)}
                title={`Add ${epCount} missing Greek subtitle dash(es)`}
                className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md transition-colors"
              >
                {epCount > 1 ? `-${epCount} Subs` : '- Sub'}
              </button>
            )}

            {item.subStatus !== 'ok' && (
              <button
                type="button"
                onClick={() => handleMarkSubFound(item)}
                title="Mark Greek subtitle available"
                className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors"
              >
                Sub OK
              </button>
            )}

            <button
              type="button"
              onClick={() => handleAdvanceEpisode(item)}
              title="Advance to next episode & check schedule"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition-colors"
            >
              <SkipForward className="w-3 h-3" />
              <span>Next Ep</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingSeries(item);
                setModalOpen(true);
              }}
              aria-label={`Edit ${item.title}`}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setDeleteTarget(item)}
              aria-label={`Delete ${item.title}`}
              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
        <div>
          <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between lg:block">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              SeriesKeep
            </span>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Primary">
            <button
              type="button"
              onClick={() => setActiveTab('watchlist')}
              className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'watchlist'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <CalendarDays className="w-4 h-4 shrink-0" />
              <span>Watchlist</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('keep')}
              className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'keep'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>Keep Import &amp; Export</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rules')}
              className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'rules'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>Rules &amp; Preferences</span>
            </button>
          </nav>

          <div className="hidden lg:block px-3 py-4 mt-2 border-t border-slate-100 space-y-1 text-xs">
            <div className="px-2 pb-1.5 font-medium text-slate-500">Summary</div>
            {(
              [
                {
                  key: 'all' as FilterKey,
                  label: 'Tracked series',
                  count: counts.total,
                  textClass: 'text-slate-700',
                  activeClass: 'bg-slate-100 text-slate-900 font-medium',
                },
                {
                  key: 'missing' as FilterKey,
                  label: 'Missing subs (-)',
                  count: counts.missing,
                  textClass: 'text-amber-700',
                  activeClass: 'bg-amber-50 text-amber-800 font-medium',
                },
                {
                  key: 'star' as FilterKey,
                  label: 'No season subs (*)',
                  count: counts.star,
                  textClass: 'text-red-700',
                  activeClass: 'bg-red-50 text-red-800 font-medium',
                },
              ]
            ).map((row) => {
              const isActive = activeTab === 'watchlist' && statusFilter === row.key;
              return (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => applySummaryFilter(row.key)}
                  className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between transition-colors text-left ${
                    isActive ? row.activeClass : `${row.textClass} hover:bg-slate-50`
                  }`}
                >
                  <span>{row.label}</span>
                  <span className="font-mono tabular-nums font-semibold underline-offset-2 hover:underline">
                    {row.count}
                  </span>
                </button>
              );
            })}

            <div className="px-2 pt-3 pb-1.5 font-medium text-slate-500 border-t border-slate-100 mt-2">
              Links found (missing)
            </div>
            {(
              [
                {
                  validKey: 'valid_next_episode' as FilterKey,
                  missingKey: 'missing_next_episode' as FilterKey,
                  label: 'next-episode.net',
                  validCount: counts.validNextEpisode,
                  missingCount: counts.missingNextEpisode,
                },
                {
                  validKey: 'valid_tvmaze' as FilterKey,
                  missingKey: 'missing_tvmaze' as FilterKey,
                  label: 'TVmaze',
                  validCount: counts.validTvmaze,
                  missingCount: counts.missingTvmaze,
                },
                {
                  validKey: 'valid_subs4series' as FilterKey,
                  missingKey: 'missing_subs4series' as FilterKey,
                  label: 'subs4series.com',
                  validCount: counts.validSubs4Series,
                  missingCount: counts.missingSubs4Series,
                },
              ]
            ).map((row) => {
              const isValidActive = activeTab === 'watchlist' && statusFilter === row.validKey;
              const isMissingActive = activeTab === 'watchlist' && statusFilter === row.missingKey;
              return (
                <div
                  key={row.validKey}
                  className={`w-full px-2 py-1 rounded-md flex items-center justify-between gap-2 transition-colors ${
                    isValidActive
                      ? 'bg-blue-50 text-blue-800'
                      : isMissingActive
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applySummaryFilter(row.validKey)}
                    className={`flex-1 text-left truncate transition-colors ${
                      isValidActive ? 'font-medium' : ''
                    }`}
                  >
                    {row.label}
                  </button>
                  <div className="flex items-center gap-1 shrink-0 font-mono tabular-nums">
                    <button
                      type="button"
                      onClick={() => applySummaryFilter(row.validKey)}
                      title={`Show ${row.label} with valid link`}
                      className={`font-semibold underline-offset-2 hover:underline ${
                        isValidActive ? 'text-blue-900 underline' : ''
                      }`}
                    >
                      {row.validCount}
                    </button>
                    <button
                      type="button"
                      onClick={() => applySummaryFilter(row.missingKey)}
                      title={`Show ${row.label} with link not found`}
                      className={`underline-offset-2 hover:underline ${
                        isMissingActive
                          ? 'text-red-800 font-semibold underline'
                          : row.missingCount > 0
                          ? 'text-red-600'
                          : 'text-slate-400'
                      }`}
                    >
                      ({row.missingCount})
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hidden lg:flex items-center justify-between gap-3 px-5 py-4 border-t border-slate-200">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 truncate">
              {user.displayName || 'Signed In'}
            </div>
            <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => logoutUser()}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-6">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
              {activeTab === 'watchlist'
                ? 'Series Watchlist'
                : activeTab === 'keep'
                ? 'Google Keep Import & Export'
                : 'Rules & Preferences'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeTab === 'watchlist' && series.length > 0 && (
              <>
                {tvmazeSuggestMode ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        exitTvmazeSuggest('all');
                        showToast('TVmaze suggestions discarded.');
                      }}
                      disabled={savingTvmazeUpdate}
                      className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleTvmazeUpdate}
                      disabled={savingTvmazeUpdate}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{savingTvmazeUpdate ? 'Updating...' : 'TVMaze Update'}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleTvmazeSuggest}
                    disabled={loadingTvmazeSuggest || checkingAll || counts.missingTvmaze === 0}
                    title={
                      counts.missingTvmaze === 0
                        ? 'All series already have valid TVmaze links'
                        : 'Show series missing TVmaze links with the first TVmaze search match'
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{loadingTvmazeSuggest ? 'Searching...' : 'TVMaze Suggest'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCheckAll}
                  disabled={checkingAll || tvmazeSuggestMode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
                  <span>{checkingAll ? 'Checking...' : 'Check All'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingSeries(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Series</span>
            </button>
            <button
              type="button"
              onClick={() => logoutUser()}
              aria-label="Sign out"
              className="lg:hidden p-2 text-slate-500 hover:text-slate-900 rounded-lg border border-slate-200"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto space-y-5">
          {toast && (
            <div
              role="status"
              className="bg-slate-900 text-white text-xs px-4 py-2.5 rounded-lg flex items-center justify-between gap-4"
            >
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-slate-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'watchlist' && (
            <>
              {!loadingSeries && !tvmazeSuggestMode && missedSeries.length > 0 && (
                <section
                  aria-labelledby="missed-episodes-heading"
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-3 bg-amber-50/70 border-b border-amber-100 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <h2
                        id="missed-episodes-heading"
                        className="text-sm font-semibold text-slate-900"
                      >
                        Missed Episodes
                      </h2>
                      <p className="text-xs text-slate-600">
                        Check off each episode to remove it from this list and advance it.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-amber-800 shrink-0">
                      {missedSeries.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {missedSeries.map((item) => (
                      <li
                        key={item.id}
                        className="px-5 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                      >
                        <label className="flex items-center gap-3 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={false}
                            onChange={() => void handleDismissMissed(item)}
                            aria-label={`Mark ${formatDisplayTitle(item.title)} S${String(item.season).padStart(2, '0')}E${item.episodeExpr.replace(/\d+/g, (n) => n.padStart(2, '0'))} watched and advance`}
                            className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer shrink-0"
                          />
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                            <span className="font-semibold text-slate-900 text-[0.9625rem]">
                              {formatDisplayTitle(item.title)}
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-[0.825rem]">
                              <span className="text-red-700">
                                S{String(item.season).padStart(2, '0')}
                              </span>
                              <span className="text-blue-700">
                                E{item.episodeExpr.replace(/\d+/g, (n) => n.padStart(2, '0'))}
                              </span>
                            </span>
                            <span className="text-xs text-slate-500">
                              {formatAiredRelative(item.airDate, todayIso)}
                            </span>
                          </div>
                        </label>
                        {item.subStatus !== 'ok' && (
                          <span
                            className={`text-xs font-mono font-semibold shrink-0 ${
                              item.subStatus === 'star' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {item.subStatus === 'star'
                              ? '*'
                              : '-'.repeat(Math.max(1, item.missingCount))}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Filter & Keep Quick-Copy Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter series..."
                      className="pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 w-56"
                    />
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { key: 'all', label: `All (${counts.total})` },
                        { key: 'upcoming', label: `Upcoming (${counts.upcoming})` },
                        { key: 'ok', label: `Ready (${counts.ok})` },
                        { key: 'missing_subs', label: `Missing Subs (${counts.missingSubs})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          if (tvmazeSuggestMode) exitTvmazeSuggest(tab.key);
                          else setStatusFilter(tab.key);
                        }}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          !tvmazeSuggestMode && statusFilter === tab.key
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {!tvmazeSuggestMode && LINK_FILTER_LABELS[statusFilter] && (
                    <div className="inline-flex items-center gap-2 text-xs text-blue-800">
                      <span>Filtered: {LINK_FILTER_LABELS[statusFilter]}</span>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className="underline underline-offset-2 hover:text-blue-950 font-medium"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {series.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyKeep}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
                  >
                    {copiedAll ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied Keep Note</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy as Keep Note</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {loadingSeries ? (
                <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="px-5 py-4 flex items-center justify-between animate-pulse">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-4 bg-slate-200 rounded" />
                        <div className="w-48 h-4 bg-slate-200 rounded" />
                      </div>
                      <div className="w-24 h-4 bg-slate-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : series.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    Your watchlist is empty
                  </h2>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    Paste your existing Google Keep note to import all your shows at once, or add your first series manually.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('keep')}
                      className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Paste Google Keep Note
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSeries(null);
                        setModalOpen(true);
                      }}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Add Series
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadExamples}
                      className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline whitespace-nowrap"
                    >
                      Load 2 Example Shows
                    </button>
                  </div>
                </div>
              ) : filteredSeries.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  No series match your current filter.
                </div>
              ) : (
                <div className="space-y-5">
                  {tvmazeSuggestMode && (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
                      <span>
                        Check each series with the right TVmaze link, edit any link if needed, then click{' '}
                        <span className="font-semibold">TVMaze Update</span>. Unchecked series keep no suggested link.
                      </span>
                      <span className="font-mono tabular-nums font-semibold shrink-0">
                        {
                          suggestTargetIds.filter((id) => suggestDrafts[id]?.checked).length
                        }{' '}
                        / {suggestTargetIds.length} checked
                      </span>
                    </div>
                  )}

                  {activeFilteredSeries.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                              <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Greek Subs</th>
                              <th className="py-2.5 px-4">Series &amp; Episode</th>
                              <th className="py-2.5 px-4">Schedule &amp; Sources</th>
                              <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {activeFilteredSeries.map(renderSeriesRow)}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {endedFilteredSeries.length > 0 && (
                    <section aria-labelledby="ended-canceled-heading" className="space-y-2.5">
                      <div className="flex items-center justify-between px-1">
                        <h2
                          id="ended-canceled-heading"
                          className="text-sm font-semibold text-slate-700"
                        >
                          Ended &amp; Canceled
                        </h2>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          {endedFilteredSeries.length}
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                                <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                                <th className="py-2.5 px-3 whitespace-nowrap">Greek Subs</th>
                                <th className="py-2.5 px-4">Series &amp; Episode</th>
                                <th className="py-2.5 px-4">Schedule &amp; Sources</th>
                                <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                              {endedFilteredSeries.map(renderSeriesRow)}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}

          {activeTab === 'keep' && (
            <KeepSyncView
              series={sortedSeries}
              trailingStar={preferences.trailingStar}
              autoPromoteFourDashes={preferences.autoPromoteFourDashes}
              onImport={async (entries, mode) => {
                const replaceIds = mode === 'replace' ? series.map((s) => s.id) : [];
                await batchImportSeries(user.uid, entries, replaceIds);
                setActiveTab('watchlist');
                showToast(`Imported ${entries.length} series into your watchlist.`);
              }}
            />
          )}

          {activeTab === 'rules' && (
            <RulesView
              preferences={preferences}
              onUpdatePreferences={async (next) => {
                await savePreferences(user.uid, next);
                showToast('Preferences saved.');
              }}
            />
          )}
        </main>
      </div>

      <SeriesModal
        open={modalOpen}
        editing={editingSeries}
        trailingStar={preferences.trailingStar}
        onSave={async (data) => {
          if (editingSeries) {
            await updateSeriesEntry(user.uid, editingSeries.id, editingSeries, data);
            showToast(`Updated ${data.title}.`);
          } else {
            await createSeriesEntry(user.uid, data);
            showToast(`Added ${data.title}.`);
          }
        }}
        onClose={() => {
          setModalOpen(false);
          setEditingSeries(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Remove ${deleteTarget?.title || 'series'}?`}
        description="This removes the series from your synced watchlist. You can re-add or import it anytime."
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          setDeleteTarget(null);
          await deleteSeriesEntry(user.uid, target.id);
          showToast(`Removed ${target.title}.`);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function resolveExampleDate(day: number, month: number): string {
  const now = new Date();
  const year = now.getFullYear();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
