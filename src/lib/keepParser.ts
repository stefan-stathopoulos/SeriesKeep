export type SubStatus = 'ok' | 'missing' | 'star';

export interface SeriesRecord {
  id: string;
  ownerId: string;
  title: string;
  airDate: string; // YYYY-MM-DD or ''
  minusOneDay?: boolean;
  season: number;
  episodeExpr: string; // e.g., '12', '5_6', '1-8'
  subStatus: SubStatus;
  missingCount: number; // 0..4
  fromSeasonStart: boolean;
  nextEpisodeUrl: string;
  tvmazeUrl?: string;
  subsUrl: string;
  extUrl?: string;
  lastCheckNote: string;
  lastCheckedAt: string;
  showStatus?: string;
  lastAiredDate?: string; // YYYY-MM-DD or ''
}

export interface ParsedKeepLine {
  raw: string;
  airDate: string; // YYYY-MM-DD or ''
  displayDate: string; // DD/MM or --/--
  title: string;
  season: number;
  episodeExpr: string;
  subStatus: SubStatus;
  missingCount: number;
  fromSeasonStart: boolean;
  promotedFromFourDashes: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Resolves a DD/MM string to the closest YYYY-MM-DD relative to referenceDate
 * (preferring [-120 days, +245 days] so Dec -> Jan wraps cleanly into next year).
 */
export function resolveDayMonthToIso(day: number, month: number, referenceDate = new Date()): string {
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  const refYear = referenceDate.getFullYear();
  const refMs = Date.UTC(refYear, referenceDate.getMonth(), referenceDate.getDate());
  const candidates = [refYear - 1, refYear, refYear + 1];

  let bestIso = '';
  let bestScore = Number.POSITIVE_INFINITY;

  for (const year of candidates) {
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) continue;
    const diffDays = (dt.getTime() - refMs) / 86_400_000;
    // Prefer dates in [-90, +275] window
    const penalty = diffDays < -90 || diffDays > 275 ? 1000 : 0;
    const score = Math.abs(diffDays) + penalty;
    if (score < bestScore) {
      bestScore = score;
      bestIso = `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }
  return bestIso;
}

export function formatIsoToDayMonth(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '--/--';
  const [, mm, dd] = isoDate.split('-');
  return `${dd}/${mm}`;
}

export const DEFAULT_NEXT_EPISODE_DOMAIN = 'next-episode.net';
export const DEFAULT_TVMAZE_DOMAIN = 'www.tvmaze.com';
export const DEFAULT_SUBS_DOMAIN = 'www.subs4series.com';
export const DEFAULT_EXT_DOMAIN = 'ext.to';

export const DOMAIN_PATTERN =
  /^(|[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+)$/;

export function sanitizeDomainName(raw: string | undefined, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase()
    .slice(0, 100);
  if (!cleaned) return fallback;
  return DOMAIN_PATTERN.test(cleaned) ? cleaned : fallback;
}

export function displayDomainLabel(domain: string): string {
  return domain.replace(/^www\./i, '');
}

export function buildNextEpisodeUrl(
  title: string,
  domain: string = DEFAULT_NEXT_EPISODE_DOMAIN
): string {
  const host = sanitizeDomainName(domain, DEFAULT_NEXT_EPISODE_DOMAIN);
  const slug = title
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `https://${host}/${slug}` : `https://${host}/`;
}

export function sanitizeTvmazeSearchTitle(title: string): string {
  const cleaned = title
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/g, ' ')
    .replace(/\b\d{1,2}[xX]\d+(?:[_\-\/]\d+)*[_\-\/]?/g, ' ')
    .replace(/[-/*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || title.trim();
}

export function buildTvmazeSearchUrl(
  title: string,
  domain: string = DEFAULT_TVMAZE_DOMAIN
): string {
  const host = sanitizeDomainName(domain, DEFAULT_TVMAZE_DOMAIN);
  return `https://${host}/search?q=${encodeURIComponent(sanitizeTvmazeSearchTitle(title))}`;
}

export function formatSeasonEpisodeSearchTag(
  season?: number,
  episodeExpr?: string,
  lowercase = false
): string {
  if (!season || !Number.isFinite(season) || season < 1 || !episodeExpr) return '';
  const firstEpMatch = String(episodeExpr).match(/(\d+)/);
  if (!firstEpMatch) return '';
  const s = String(Math.min(99, Math.max(1, Math.round(season)))).padStart(2, '0');
  const e = String(parseInt(firstEpMatch[1], 10)).padStart(2, '0');
  return lowercase ? `s${s}e${e}` : `S${s}E${e}`;
}

export function buildSubs4SeriesSearchUrl(
  title: string,
  season?: number,
  episodeExpr?: string,
  includeSeasonEpisode = false,
  domain: string = DEFAULT_SUBS_DOMAIN
): string {
  const host = sanitizeDomainName(domain, DEFAULT_SUBS_DOMAIN);
  const base = includeSeasonEpisode ? sanitizeTvmazeSearchTitle(title) : title.trim();
  const tag = includeSeasonEpisode
    ? formatSeasonEpisodeSearchTag(season, episodeExpr, true)
    : '';
  const query = tag ? `${base} ${tag}` : base;
  return `https://${host}/search_report.php?search=${encodeURIComponent(query)}&searchType=1`;
}

export const DEFAULT_EXT_QUERY_SUFFIX = '720p';
export const DEFAULT_EXT_ORDER_SORT = 'order=age&sort=desc';
export const EXT_ORDER_SORT_PATTERN =
  /^(|[a-zA-Z0-9_]+=[a-zA-Z0-9_-]+(&[a-zA-Z0-9_]+=[a-zA-Z0-9_-]+)*)$/;

export function buildExtToSearchUrl(
  title: string,
  querySuffix: string = DEFAULT_EXT_QUERY_SUFFIX,
  orderSort: string = DEFAULT_EXT_ORDER_SORT,
  season?: number,
  episodeExpr?: string,
  includeSeasonEpisode = false,
  domain: string = DEFAULT_EXT_DOMAIN
): string {
  const host = sanitizeDomainName(domain, DEFAULT_EXT_DOMAIN);
  const cleanTitle = sanitizeTvmazeSearchTitle(title);
  const parts: string[] = [cleanTitle];
  const suffix = querySuffix.trim().slice(0, 40);
  if (suffix) {
    const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alreadyIncluded = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i').test(cleanTitle);
    if (!alreadyIncluded) {
      parts.push(suffix);
    }
  }
  const tag = includeSeasonEpisode ? formatSeasonEpisodeSearchTag(season, episodeExpr, true) : '';
  if (tag && !new RegExp(`\\b${tag}\\b`, 'i').test(cleanTitle)) {
    parts.push(tag);
  }
  const query = parts.join(' ');
  const cleanOrderSort = orderSort.trim().replace(/^[?&]+|[?&]+$/g, '').slice(0, 60);
  const params =
    cleanOrderSort && EXT_ORDER_SORT_PATTERN.test(cleanOrderSort) ? `&${cleanOrderSort}` : '';
  return `https://${host}/search/?q=${encodeURIComponent(query)}${params}`;
}

/**
 * Parses a single Google Keep note line such as:
 *   20/12 * The Simpsons 38x12 *
 *   21/12 - Only Murders in the Building 6x5_6
 *   24/12 ---- Severance 2x1-8
 */
export function parseKeepLine(rawLine: string, autoPromoteFourDashes = true, referenceDate = new Date()): ParsedKeepLine | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  let rest = trimmed;
  let airDate = '';

  // 1. Leading date DD/MM, DD/MM/YY(YY), --/--, ??/??, TBD, or ?
  const dateMatch = rest.match(/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\s+(.*)$/);
  if (dateMatch) {
    const day = parseInt(dateMatch[1], 10);
    const month = parseInt(dateMatch[2], 10);
    const rawYear = dateMatch[3];
    if (rawYear) {
      const fullYear = rawYear.length === 2 ? 2000 + parseInt(rawYear, 10) : parseInt(rawYear, 10);
      airDate = `${fullYear}-${pad2(month)}-${pad2(day)}`;
    } else {
      airDate = resolveDayMonthToIso(day, month, referenceDate);
    }
    rest = dateMatch[4].trim();
  } else {
    const tbdMatch = rest.match(/^(?:--\/--|\?\?\/\?\?|TBD|\?|-)\s+(.*)$/i);
    if (tbdMatch && !/^-{1,6}\s/.test(rest)) {
      rest = tbdMatch[1].trim();
    }
  }

  // 2. Trailing * marker (e.g., "20/12 * The Simpsons 38x12 *" or "Wednesday 3x1*")
  let hasTrailingStar = false;
  if (/\*+\s*$/.test(rest)) {
    hasTrailingStar = true;
    rest = rest.replace(/[\s/]*\*+\s*$/, '').trim();
  }

  // 3. Leading status marker (* or -, --, ---, ----)
  let subStatus: SubStatus = 'ok';
  let missingCount = 0;
  let promotedFromFourDashes = false;

  const starLead = rest.match(/^\*+\s*(.+)$/);
  const dashLead = rest.match(/^(-{1,6})\s*(.+)$/);

  if (starLead) {
    subStatus = 'star';
    missingCount = 4;
    rest = starLead[1].trim();
  } else if (dashLead) {
    const dashes = dashLead[1].length;
    rest = dashLead[2].trim();
    if (dashes >= 4 && autoPromoteFourDashes) {
      subStatus = 'star';
      missingCount = 4;
      promotedFromFourDashes = true;
    } else {
      subStatus = 'missing';
      missingCount = Math.min(40, dashes);
    }
  } else if (hasTrailingStar) {
    subStatus = 'star';
    missingCount = 4;
  }

  // 4. Trailing season & episode expression: 38x12, 6x5_6, 2x1-8, 2x1_, or 1-8
  let season = 1;
  let episodeExpr = '1';
  let title = rest;

  const sxeMatch = rest.match(/^(.*?)\s+(\d{1,2})[xX](\d+(?:[_\-]\d+)*)[_\-\/\s*]*$/);
  if (sxeMatch) {
    title = sxeMatch[1].trim();
    season = Math.min(99, Math.max(1, parseInt(sxeMatch[2], 10)));
    episodeExpr = sxeMatch[3];
  } else {
    const epOnlyMatch = rest.match(/^(.*?)\s+(\d+(?:[_\-]\d+)+)[_\-\/\s*]*$/);
    if (epOnlyMatch) {
      title = epOnlyMatch[1].trim();
      episodeExpr = epOnlyMatch[2];
    }
  }

  // Clean stray leading/trailing *, -, / markers from title
  title = title.replace(/^[\s*\-/]+|[\s*\-/]+$/g, '').trim();
  if (!title) return null;

  // Infer fromSeasonStart if episode starts at 1 (e.g. "1", "1-4", "1_2") or >=4 missing
  const firstEpNum = parseInt(episodeExpr.split(/[_\-]/)[0] || '1', 10);
  const fromSeasonStart = subStatus === 'star' || (subStatus === 'missing' && firstEpNum <= missingCount + 1);

  return {
    raw: trimmed,
    airDate,
    displayDate: formatIsoToDayMonth(airDate),
    title,
    season,
    episodeExpr,
    subStatus,
    missingCount,
    fromSeasonStart,
    promotedFromFourDashes,
  };
}

export function parseKeepNote(text: string, autoPromoteFourDashes = true, referenceDate = new Date()): ParsedKeepLine[] {
  return text
    .split(/\r?\n/)
    .map((line) => parseKeepLine(line, autoPromoteFourDashes, referenceDate))
    .filter((item): item is ParsedKeepLine => item !== null);
}

export function shiftIsoDate(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getEffectiveAirDate(
  item: Pick<SeriesRecord, 'airDate' | 'minusOneDay'>
): string {
  if (!item.airDate) return '';
  return item.minusOneDay ? shiftIsoDate(item.airDate, -1) : item.airDate;
}

export function formatEntryToKeepLine(
  entry: Pick<SeriesRecord, 'airDate' | 'minusOneDay' | 'title' | 'season' | 'episodeExpr' | 'subStatus' | 'missingCount'>,
  trailingStar = true
): string {
  const effectiveDate = getEffectiveAirDate(entry);
  const datePart = effectiveDate ? formatIsoToDayMonth(effectiveDate) : '--/--';
  const epPart = `${entry.season}x${entry.episodeExpr}`;

  if (entry.subStatus === 'star') {
    return trailingStar
      ? `${datePart} * ${entry.title} ${epPart} *`
      : `${datePart} * ${entry.title} ${epPart}`;
  }

  if (entry.subStatus === 'missing' && entry.missingCount > 0) {
    const dashes = '-'.repeat(Math.min(40, Math.max(1, entry.missingCount)));
    return `${datePart} ${dashes} ${entry.title} ${epPart}`;
  }

  return `${datePart} ${entry.title} ${epPart}`;
}

export function isSeriesEndedOrCanceled(item: Pick<SeriesRecord, 'showStatus'>): boolean {
  const s = (item.showStatus || '').trim().toLowerCase();
  return s === 'ended' || s === 'canceled' || s === 'cancelled';
}

export function isSeriesUpcoming(
  item: Pick<SeriesRecord, 'airDate' | 'minusOneDay' | 'showStatus'>,
  todayIso = new Date().toISOString().slice(0, 10)
): boolean {
  if (isSeriesEndedOrCanceled(item)) return false;
  const effectiveDate = getEffectiveAirDate(item);
  return Boolean(effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) && effectiveDate >= todayIso);
}

export function getRecentEpisodeDate(
  item: Pick<SeriesRecord, 'airDate' | 'minusOneDay' | 'lastAiredDate'>,
  todayIso = new Date().toISOString().slice(0, 10)
): string {
  const effectiveDate = getEffectiveAirDate(item);
  const pastAirDate =
    effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) && effectiveDate <= todayIso
      ? effectiveDate
      : '';
  const lastAired =
    item.lastAiredDate && /^\d{4}-\d{2}-\d{2}$/.test(item.lastAiredDate)
      ? item.lastAiredDate
      : '';
  if (pastAirDate && lastAired) {
    return pastAirDate > lastAired ? pastAirDate : lastAired;
  }
  return lastAired || pastAirDate || '';
}

export function sortSeriesList<
  T extends Pick<SeriesRecord, 'airDate' | 'minusOneDay' | 'title' | 'showStatus' | 'lastAiredDate'>
>(items: T[], todayIso = new Date().toISOString().slice(0, 10)): T[] {
  const getGroup = (item: T): number => {
    if (isSeriesEndedOrCanceled(item)) return 2;
    if (isSeriesUpcoming(item, todayIso)) return 0;
    return 1;
  };

  return [...items].sort((a, b) => {
    const ga = getGroup(a);
    const gb = getGroup(b);
    if (ga !== gb) return ga - gb;

    // Group 0: Upcoming series sorted soonest date first
    if (ga === 0) {
      const cmp = getEffectiveAirDate(a).localeCompare(getEffectiveAirDate(b));
      if (cmp !== 0) return cmp;
      return a.title.localeCompare(b.title);
    }

    // Group 1 (no upcoming episode / season ended) & Group 2 (canceled/ended):
    // Sort by most recent episode first (descending). Do NOT sort by name.
    const recentA = getRecentEpisodeDate(a, todayIso);
    const recentB = getRecentEpisodeDate(b, todayIso);
    if (recentA && recentB) {
      return recentB.localeCompare(recentA);
    }
    if (recentA && !recentB) return -1;
    if (!recentA && recentB) return 1;
    return 0;
  });
}

export function exportSeriesToKeepText(
  items: SeriesRecord[],
  trailingStar = true
): string {
  return sortSeriesList(items)
    .map((item) => formatEntryToKeepLine(item, trailingStar))
    .join('\n');
}

export function getNextEpisodeExpr(episodeExpr: string): string {
  const parts = episodeExpr.split(/[_\-]/).map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n));
  if (parts.length === 0) return '1';
  const last = parts[parts.length - 1];
  return String(last + 1);
}

export function countEpisodesInExpr(episodeExpr: string): number {
  const clean = (episodeExpr || '').trim();
  if (!clean) return 1;
  // Range like 1-8
  const rangeMatch = clean.match(/^(\d+)-(\d+)$/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    return end >= start ? Math.min(99, end - start + 1) : 1;
  }
  // Underscore list like 5_6
  const parts = clean.split(/[_\-]/).filter((p) => /^\d+$/.test(p));
  return Math.max(1, parts.length);
}

export function applyMissingSubIncrement(
  entry: Pick<SeriesRecord, 'subStatus' | 'missingCount' | 'fromSeasonStart' | 'episodeExpr'>,
  autoPromoteFourDashes = true,
  increment = 1,
  globalFromSeasonStart = false
): { subStatus: SubStatus; missingCount: number; fromSeasonStart: boolean; promotedToStar: boolean } {
  if (entry.subStatus === 'star') {
    return { subStatus: 'star', missingCount: 4, fromSeasonStart: true, promotedToStar: false };
  }

  const nextCount = Math.min(40, entry.missingCount + Math.max(1, increment));
  const firstEp = parseInt(entry.episodeExpr.split(/[_\-]/)[0] || '1', 10);
  const startsEarly =
    globalFromSeasonStart || entry.fromSeasonStart || (firstEp <= 4 && nextCount >= firstEp);

  if (nextCount >= 4 && (startsEarly || autoPromoteFourDashes)) {
    return {
      subStatus: 'star',
      missingCount: 4,
      fromSeasonStart: startsEarly,
      promotedToStar: true,
    };
  }

  return {
    subStatus: 'missing',
    missingCount: nextCount,
    fromSeasonStart: startsEarly,
    promotedToStar: false,
  };
}

export function formatEpisodeLabel(season: number, episodeExpr: string): string {
  return `${season}x${episodeExpr}`;
}

export function formatSxxExx(season: number, episodeExpr: string): string {
  const firstEp = episodeExpr.split(/[_\-]/)[0] || '1';
  return `S${pad2(season)}E${pad2(parseInt(firstEp, 10) || 1)}`;
}
