import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

interface CheckRequest {
  title: string;
  season?: number;
  episodeExpr?: string;
  nextEpisodeUrl?: string;
  tvmazeUrl?: string;
}

interface NextEpisodeResult {
  status: 'found' | 'not_found' | 'tbd' | 'manual_required';
  airDate: string;
  lastAiredDate?: string;
  season?: number;
  episodeExpr?: string;
  episodeTitle?: string;
  showStatus?: string;
  showUrl: string;
  tvmazeUrl?: string;
  source: 'direct' | 'tvmaze' | 'gemini_search' | 'none';
  note: string;
  citations?: Array<{ title?: string; url: string }>;
}

interface SubsResult {
  status: 'found' | 'not_found' | 'manual_required';
  matchedReleases: Array<{ label: string; url: string }>;
  searchUrl: string;
  note: string;
}

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,el;q=0.8',
};

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function fetchWithTimeout(url: string, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: BROWSER_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function parseNaturalDateToIso(text: string): string {
  if (!text) return '';
  const isoMatch = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  // e.g. "Sun Dec 20, 2026" or "December 20, 2026" or "20 Dec 2026"
  const mdy = text.match(/([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (mdy) {
    const m = MONTHS[mdy[1].toLowerCase()];
    if (m) {
      return `${mdy[3]}-${String(m).padStart(2, '0')}-${String(parseInt(mdy[2], 10)).padStart(2, '0')}`;
    }
  }
  const dmy = text.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}),?\s+(\d{4})/);
  if (dmy) {
    const m = MONTHS[dmy[2].toLowerCase()];
    if (m) {
      return `${dmy[3]}-${String(m).padStart(2, '0')}-${String(parseInt(dmy[1], 10)).padStart(2, '0')}`;
    }
  }
  return '';
}

function parseNextEpisodeHtml(html: string, showUrl: string): NextEpisodeResult | null {
  if (!html || html.includes('Just a moment...') || html.includes('cf-browser-verification')) {
    return null;
  }
  const $ = cheerio.load(html);
  const nextSection = $('#next_episode').text().replace(/\s+/g, ' ').trim();
  const prevSection = $('#previous_episode').text().replace(/\s+/g, ' ').trim();
  const statusText = $('#middle_section').text().replace(/\s+/g, ' ');

  if (!nextSection && !prevSection) {
    return null;
  }

  let airDate = '';
  let season: number | undefined;
  let episodeExpr: string | undefined;
  let episodeTitle: string | undefined;

  if (nextSection && !/no upcoming/i.test(nextSection) && !/sorry/i.test(nextSection)) {
    airDate = parseNaturalDateToIso(nextSection);
    const seMatch = nextSection.match(/Season:\s*(\d+)[\s\S]*?Episode:\s*(\d+)/i)
      || nextSection.match(/(\d+)x(\d+)/i);
    if (seMatch) {
      season = parseInt(seMatch[1], 10);
      episodeExpr = seMatch[2];
    }
    const nameMatch = nextSection.match(/Name:\s*([^]+?)(?:Date:|Season:|Summary:|$)/i);
    if (nameMatch) {
      episodeTitle = nameMatch[1].trim().slice(0, 100);
    }
  }

  const statusMatch = statusText.match(/Status:\s*([A-Za-z\s]+)/i);
  const showStatus = statusMatch ? statusMatch[1].trim().slice(0, 40) : undefined;
  const lastAiredDate = prevSection ? parseNaturalDateToIso(prevSection) : '';

  if (airDate) {
    return {
      status: 'found',
      airDate,
      lastAiredDate: lastAiredDate || undefined,
      season,
      episodeExpr,
      episodeTitle,
      showStatus,
      showUrl,
      source: 'direct',
      note: episodeTitle ? `Next: ${episodeTitle}` : 'Next air date synced from next-episode.net',
    };
  }

  return {
    status: 'tbd',
    airDate: '',
    lastAiredDate: lastAiredDate || undefined,
    season,
    episodeExpr,
    showStatus,
    showUrl,
    source: 'direct',
    note: showStatus ? `Status on next-episode.net: ${showStatus} (no upcoming date)` : 'No upcoming air date listed yet',
  };
}

function sanitizeNextEpisodeUrl(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname !== 'next-episode.net' && parsed.hostname !== 'www.next-episode.net') {
      return null;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath === '/') return null;
    return `https://next-episode.net${cleanPath}`;
  } catch {
    return null;
  }
}

function extractYearHint(title: string, url?: string): number | null {
  const fromUrl = url?.match(/(?:^|-)((?:19|20)\d{2})(?:$|\/)/);
  if (fromUrl) return parseInt(fromUrl[1], 10);
  const fromTitle = title.match(/\b((?:19|20)\d{2})\b/);
  if (fromTitle) return parseInt(fromTitle[1], 10);
  return null;
}

function formatGeminiError(err: unknown): string {
  const e = err as { statusCode?: number; status?: number; message?: string };
  const status = e?.statusCode ?? e?.status;
  const raw = typeof e?.message === 'string' ? e.message : String(err);
  if (status === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return 'Gemini API quota exceeded (429). Check your plan or key in Settings > Secrets.';
  }
  if (status === 401 || status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(raw)) {
    return 'Gemini API key error. Verify your key in Settings > Secrets.';
  }
  return raw.replace(/\s+/g, ' ').slice(0, 160);
}

interface TvmazeEpisode {
  season: number;
  number: number;
  name?: string;
  airdate?: string;
}

function extractTvmazeShowId(rawUrl?: string): number | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname !== 'tvmaze.com' && parsed.hostname !== 'www.tvmaze.com') {
      return null;
    }
    const match = parsed.pathname.match(/^\/shows\/(\d+)(?:\/|$)/);
    if (!match) return null;
    const id = parseInt(match[1], 10);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function sanitizeTvmazeSearchTitle(title: string): string {
  const cleaned = title
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/g, ' ')
    .replace(/\b\d{1,2}[xX]\d+(?:[_\-\/]\d+)*[_\-\/]?/g, ' ')
    .replace(/[-/*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || title.trim();
}

async function lookupTvmaze(
  title: string,
  directUrl: string,
  currentSeason?: number,
  currentEpisodeExpr?: string,
  customTvmazeUrl?: string
): Promise<NextEpisodeResult | null> {
  const yearHint = extractYearHint(title, directUrl);
  const cleanTitle = sanitizeTvmazeSearchTitle(title);

  try {
    let targetShowId = extractTvmazeShowId(customTvmazeUrl);

    if (!targetShowId) {
      const searchRes = await fetchWithTimeout(
        `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(cleanTitle)}`,
        5000
      );
      if (!searchRes.ok) return null;
      const results = (await searchRes.json()) as Array<{
        score: number;
        show: { id: number; name: string; premiered?: string; status?: string; url?: string };
      }>;
      if (!Array.isArray(results) || results.length === 0) return null;

      const scored = results.map((r) => {
        const showYear = r.show.premiered ? parseInt(r.show.premiered.slice(0, 4), 10) : null;
        let bonus = 0;
        if (yearHint && showYear === yearHint) bonus += 100;
        if (yearHint && showYear && showYear !== yearHint) bonus -= 20;
        if (r.show.status === 'Running' || r.show.status === 'In Development') bonus += 5;
        return { ...r, total: r.score + bonus };
      });
      scored.sort((a, b) => b.total - a.total);
      targetShowId = scored[0].show.id;
    }

    const showRes = await fetchWithTimeout(
      `https://api.tvmaze.com/shows/${targetShowId}?embed[]=episodes&embed[]=nextepisode`,
      5000
    );
    if (!showRes.ok) return null;
    const showData = (await showRes.json()) as {
      name: string;
      status?: string;
      url?: string;
      _embedded?: {
        episodes?: TvmazeEpisode[];
        nextepisode?: TvmazeEpisode;
      };
    };

    const episodes = showData._embedded?.episodes ?? [];
    const nextEp = showData._embedded?.nextepisode;
    const todayIso = new Date().toISOString().slice(0, 10);

    const airedEpisodes = episodes
      .filter((ep) => ep.airdate && /^\d{4}-\d{2}-\d{2}$/.test(ep.airdate) && ep.airdate <= todayIso)
      .sort((a, b) => {
        const dateCmp = (b.airdate || '').localeCompare(a.airdate || '');
        if (dateCmp !== 0) return dateCmp;
        if (b.season !== a.season) return b.season - a.season;
        return (b.number || 0) - (a.number || 0);
      });
    const lastAiredEp = airedEpisodes[0];
    const lastAiredDate = lastAiredEp?.airdate || undefined;

    // If user is tracking a specific season/episode, check if it or the next upcoming matches
    const upcomingOnDate = (targetDate: string) =>
      episodes.filter((ep) => ep.airdate === targetDate).sort((a, b) => a.number - b.number);

    const currentFirstEp = currentEpisodeExpr
      ? parseInt(currentEpisodeExpr.split(/[_\-]/)[0] || '', 10)
      : NaN;
    const isAheadOf = (
      sA?: number,
      eA?: number,
      sB?: number,
      eB?: number
    ): boolean => {
      if (!sA || !Number.isFinite(eA) || !sB || !Number.isFinite(eB)) return false;
      if (sA !== sB) return sA > sB;
      return (eA as number) > (eB as number);
    };

    // If user already advanced past TVmaze's nextepisode (e.g. checked off S06E05 -> S06E06),
    // stay on their tracked episode and fetch its scheduled airdate instead of reverting.
    // Never return an already-past airdate when TVmaze has no upcoming nextepisode (e.g. Beef).
    if (
      currentSeason &&
      Number.isFinite(currentFirstEp) &&
      (nextEp ? isAheadOf(currentSeason, currentFirstEp, nextEp.season, nextEp.number) : true)
    ) {
      const targetEp = episodes
        .filter((ep) => typeof ep.number === 'number' && ep.airdate)
        .sort((a, b) => (a.season !== b.season ? a.season - b.season : a.number - b.number))
        .find((ep) => {
          const matchesOrAfter =
            (ep.season === currentSeason && ep.number >= currentFirstEp) ||
            ep.season > currentSeason;
          if (!matchesOrAfter) return false;
          return nextEp ? true : (ep.airdate as string) >= todayIso;
        });
      if (targetEp && targetEp.airdate) {
        const sameDay = upcomingOnDate(targetEp.airdate).filter((ep) => ep.season === targetEp.season);
        const expr =
          sameDay.length > 1
            ? sameDay.map((ep) => ep.number).join('_')
            : String(targetEp.number);
        return {
          status: 'found',
          airDate: targetEp.airdate,
          lastAiredDate,
          season: targetEp.season,
          episodeExpr: expr,
          episodeTitle: targetEp.name?.slice(0, 100),
          showStatus: showData.status,
          showUrl: directUrl,
          tvmazeUrl: showData.url,
          source: 'tvmaze',
          note: '',
          citations: showData.url ? [{ title: `TVmaze: ${showData.name}`, url: showData.url }] : undefined,
        };
      }
    }

    if (nextEp && nextEp.airdate) {
      const sameDay = upcomingOnDate(nextEp.airdate).filter((ep) => ep.season === nextEp.season);
      const expr =
        sameDay.length > 1
          ? sameDay.map((ep) => ep.number).join('_')
          : String(nextEp.number);
      return {
        status: 'found',
        airDate: nextEp.airdate,
        lastAiredDate,
        season: nextEp.season,
        episodeExpr: expr,
        episodeTitle: nextEp.name?.slice(0, 100),
        showStatus: showData.status,
        showUrl: directUrl,
        tvmazeUrl: showData.url,
        source: 'tvmaze',
        note: '',
        citations: showData.url ? [{ title: `TVmaze: ${showData.name}`, url: showData.url }] : undefined,
      };
    }

    // Look for any future episode from the episodes array
    const futureEp = episodes.find((ep) => ep.airdate && ep.airdate >= todayIso);
    if (futureEp && futureEp.airdate) {
      const sameDay = upcomingOnDate(futureEp.airdate).filter((ep) => ep.season === futureEp.season);
      const expr =
        sameDay.length > 1
          ? sameDay.map((ep) => ep.number).join('_')
          : String(futureEp.number);
      return {
        status: 'found',
        airDate: futureEp.airdate,
        lastAiredDate,
        season: futureEp.season,
        episodeExpr: expr,
        episodeTitle: futureEp.name?.slice(0, 100),
        showStatus: showData.status,
        showUrl: directUrl,
        tvmazeUrl: showData.url,
        source: 'tvmaze',
        note: '',
        citations: showData.url ? [{ title: `TVmaze: ${showData.name}`, url: showData.url }] : undefined,
      };
    }

    // No upcoming air date scheduled -> return tbd so UI clears date to --/--
    const normalizedStatus = (showData.status || '').trim().toLowerCase();
    const isEndedOrCanceled =
      normalizedStatus === 'ended' ||
      normalizedStatus === 'canceled' ||
      normalizedStatus === 'cancelled';
    const trackedSeason =
      isEndedOrCanceled && lastAiredEp
        ? lastAiredEp.season
        : currentSeason ?? (episodes.length > 0 ? episodes[episodes.length - 1].season : undefined);
    const trackedExpr =
      isEndedOrCanceled && lastAiredEp && typeof lastAiredEp.number === 'number'
        ? String(lastAiredEp.number)
        : currentEpisodeExpr ?? undefined;
    return {
      status: 'tbd',
      airDate: '',
      lastAiredDate,
      season: trackedSeason,
      episodeExpr: trackedExpr,
      showStatus: showData.status,
      showUrl: directUrl,
      tvmazeUrl: showData.url,
      source: 'tvmaze',
      note: '',
      citations: showData.url ? [{ title: `TVmaze: ${showData.name}`, url: showData.url }] : undefined,
    };
  } catch {
    return null;
  }
}

async function lookupNextEpisode(
  title: string,
  currentSeason?: number,
  currentEpisodeExpr?: string,
  customNextEpisodeUrl?: string,
  customTvmazeUrl?: string
): Promise<NextEpisodeResult> {
  const slug = slugifyTitle(title);
  const directUrl = sanitizeNextEpisodeUrl(customNextEpisodeUrl) || `https://next-episode.net/${slug}`;

  try {
    const res = await fetchWithTimeout(directUrl);
    if (res.ok) {
      const html = await res.text();
      const parsed = parseNextEpisodeHtml(html, res.url || directUrl);
      if (parsed) return parsed;
    }

    // Search fallback on next-episode.net
    const searchUrl = `https://next-episode.net/search/?name=${encodeURIComponent(title)}`;
    const searchRes = await fetchWithTimeout(searchUrl);
    if (searchRes.ok) {
      const searchHtml = await searchRes.text();
      if (!searchHtml.includes('Just a moment...')) {
        const $ = cheerio.load(searchHtml);
        const firstLink = $('a[href^="https://next-episode.net/"], a[href^="/"]').filter((_, el) => {
          const href = $(el).attr('href') || '';
          return /^(\/|https:\/\/next-episode\.net\/)[a-z0-9-]+$/.test(href)
            && !/(search|calendar|popular|upcoming|about|privacy|contact)/i.test(href);
        }).first().attr('href');

        if (firstLink) {
          const resolvedUrl = firstLink.startsWith('http') ? firstLink : `https://next-episode.net${firstLink}`;
          const showRes = await fetchWithTimeout(resolvedUrl);
          if (showRes.ok) {
            const showHtml = await showRes.text();
            const parsed = parseNextEpisodeHtml(showHtml, resolvedUrl);
            if (parsed) return parsed;
          }
        }
      }
    }
  } catch {
    // Fall through to TVmaze / Gemini search grounding
  }

  // Real TV schedule API fallback when next-episode.net blocks automated fetch (403/Cloudflare)
  const tvmazeResult = await lookupTvmaze(title, directUrl, currentSeason, currentEpisodeExpr, customTvmazeUrl);
  if (tvmazeResult) {
    return tvmazeResult;
  }

  // Gemini Google Search grounding fallback when direct & TVmaze lookups find no match
  let geminiFailureNote: string | null = null;
  if (ai) {
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Today is ${todayIso}. Look up the TV series "${title}" specifically at ${directUrl} on next-episode.net (currently tracking Season ${currentSeason ?? '?'} Episode ${currentEpisodeExpr ?? '?'}). If there is no confirmed air date set for the next episode yet, return airDate as an empty string "". Find the exact next upcoming episode air date (YYYY-MM-DD), season number, episode number, episode title, and next-episode.net page URL. Reply ONLY with JSON in this exact format: {"airDate":"YYYY-MM-DD or empty","season":number_or_null,"episodeExpr":"string_or_null","episodeTitle":"string_or_null","showUrl":"https://next-episode.net/...","note":"brief 1-line summary"}`,
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const citations: Array<{ title?: string; url: string }> = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url) {
                  citations.push({ title: ann.title, url: ann.url });
                }
              }
            }
          }
        }
      }

      const rawText = interaction.output_text || '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const data = JSON.parse(jsonMatch[0]);
        const airDate = typeof data.airDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.airDate) ? data.airDate : '';
        return {
          status: airDate ? 'found' : 'tbd',
          airDate,
          season: typeof data.season === 'number' ? data.season : undefined,
          episodeExpr: typeof data.episodeExpr === 'string' ? data.episodeExpr : undefined,
          episodeTitle: typeof data.episodeTitle === 'string' ? data.episodeTitle.slice(0, 100) : undefined,
          showUrl: typeof data.showUrl === 'string' && data.showUrl.startsWith('http') ? data.showUrl : directUrl,
          source: 'gemini_search',
          note: typeof data.note === 'string' ? data.note.slice(0, 180) : 'Schedule checked via web search',
          citations: citations.slice(0, 3),
        };
      }
    } catch (err) {
      geminiFailureNote = formatGeminiError(err);
      console.warn('Gemini schedule lookup skipped:', geminiFailureNote);
    }
  }

  return {
    status: 'manual_required',
    airDate: '',
    showUrl: directUrl,
    source: 'none',
    note: geminiFailureNote || 'TVmaze lookup returned no match — open link to verify manually.',
  };
}

async function lookupSubs4Series(title: string, season = 1, episodeExpr = '1'): Promise<SubsResult> {
  const searchUrl = `https://www.subs4series.com/search_report.php?search=${encodeURIComponent(title.trim())}&searchType=1`;
  const firstEp = parseInt((episodeExpr || '1').split(/[_\-]/)[0] || '1', 10) || 1;
  const sxxExx = `s${String(season).padStart(2, '0')}e${String(firstEp).padStart(2, '0')}`;
  const altSxE = `${season}x${String(firstEp).padStart(2, '0')}`;
  const altSxERaw = `${season}x${firstEp}`;

  try {
    const res = await fetchWithTimeout(searchUrl);
    const html = await res.text();
    if (
      !res.ok ||
      html.includes('Just a moment...') ||
      html.includes('cf-browser-verification') ||
      html.includes('Attention Required!') ||
      html.includes('Making sure you&#39;re not a bot') ||
      html.includes("Making sure you're not a bot") ||
      html.includes('/.within.website/')
    ) {
      return {
        status: 'manual_required',
        matchedReleases: [],
        searchUrl,
        note: 'subs4series.com requires browser verification — click link to open search.',
      };
    }

    const $ = cheerio.load(html);
    const seriesLinks: string[] = [];
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const text = $(el).text().trim().toLowerCase();
      if (
        (href.includes('/tv-series/') || href.includes('subs4series.com/')) &&
        text.includes(title.toLowerCase().slice(0, Math.min(8, title.length)))
      ) {
        const full = href.startsWith('http') ? href : `https://www.subs4series.com/${href.replace(/^\//, '')}`;
        if (!seriesLinks.includes(full)) seriesLinks.push(full);
      }
    });

    const matchedReleases: Array<{ label: string; url: string }> = [];
    const targetUrl = seriesLinks[0] || searchUrl;
    let pageHtml = html;

    if (seriesLinks[0]) {
      const seriesRes = await fetchWithTimeout(seriesLinks[0]);
      if (seriesRes.ok) {
        pageHtml = await seriesRes.text();
      }
    }

    const $p = cheerio.load(pageHtml);
    $p('a[href]').each((_, el) => {
      const label = $p(el).text().replace(/\s+/g, ' ').trim();
      const lower = label.toLowerCase();
      const href = $p(el).attr('href') || '';
      if (
        label &&
        (lower.includes(sxxExx) || lower.includes(altSxE) || lower.includes(altSxERaw)) &&
        (href.includes('subtitles') || href.includes('get_sub') || href.includes('.html') || href.includes('download'))
      ) {
        const full = href.startsWith('http') ? href : `https://www.subs4series.com/${href.replace(/^\//, '')}`;
        if (matchedReleases.length < 5) {
          matchedReleases.push({ label: label.slice(0, 120), url: full });
        }
      }
    });

    if (matchedReleases.length > 0) {
      return {
        status: 'found',
        matchedReleases,
        searchUrl: targetUrl,
        note: `Found ${matchedReleases.length} Greek subtitle match(es) for ${sxxExx.toUpperCase()}.`,
      };
    }

    return {
      status: 'not_found',
      matchedReleases: [],
      searchUrl: targetUrl,
      note: `No Greek subtitle found yet for ${sxxExx.toUpperCase()} on subs4series.com.`,
    };
  } catch {
    return {
      status: 'manual_required',
      matchedReleases: [],
      searchUrl,
      note: 'Could not reach subs4series.com automatically — open link to check manually.',
    };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.post('/api/check-series', async (req, res) => {
    try {
      const body = req.body as CheckRequest;
      const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
      if (!title) {
        res.status(400).json({ error: 'Series title is required.' });
        return;
      }
      const season = typeof body?.season === 'number' && body.season >= 1 && body.season <= 99 ? body.season : 1;
      const episodeExpr = typeof body?.episodeExpr === 'string' ? body.episodeExpr.trim().slice(0, 24) : '1';
      const nextEpisodeUrl = typeof body?.nextEpisodeUrl === 'string' ? body.nextEpisodeUrl.trim().slice(0, 300) : undefined;
      const tvmazeUrl = typeof body?.tvmazeUrl === 'string' ? body.tvmazeUrl.trim().slice(0, 300) : undefined;

      const [nextEpisode, subtitles] = await Promise.all([
        lookupNextEpisode(title, season, episodeExpr, nextEpisodeUrl, tvmazeUrl),
        lookupSubs4Series(title, season, episodeExpr),
      ]);

      res.json({
        nextEpisode,
        subtitles,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Error in /api/check-series:', err);
      res.status(500).json({ error: 'Failed to check series schedule and subtitles.' });
    }
  });

  type SuggestSite = 'next_episode' | 'tvmaze' | 'subs4series' | 'ext';

  interface SiteSuggestion {
    id: string;
    url: string;
    showName: string;
    premieredYear: string;
    status: string;
    meta?: string;
  }

  const ALLOWED_SUGGEST_SITES = new Set<SuggestSite>([
    'next_episode',
    'tvmaze',
    'subs4series',
    'ext',
  ]);

  interface SuggestItem {
    id: string;
    title: string;
    season?: number;
    episodeExpr?: string;
  }

  const formatSeasonEpisodeSearchTag = (season?: number, episodeExpr?: string): string => {
    if (!season || !Number.isFinite(season) || season < 1 || !episodeExpr) return '';
    const firstEpMatch = String(episodeExpr).match(/(\d+)/);
    if (!firstEpMatch) return '';
    const s = String(Math.min(99, Math.max(1, Math.round(season)))).padStart(2, '0');
    const e = String(parseInt(firstEpMatch[1], 10)).padStart(2, '0');
    return `S${s}E${e}`;
  };

  const sanitizeSuggestItems = (raw: unknown): SuggestItem[] => {
    const rawItems = Array.isArray(raw) ? raw : [];
    return rawItems
      .slice(0, 50)
      .map((entry: unknown) => {
        const obj = entry as {
          id?: unknown;
          title?: unknown;
          season?: unknown;
          episodeExpr?: unknown;
        };
        const seasonNum =
          typeof obj?.season === 'number' && obj.season >= 1 && obj.season <= 99
            ? Math.round(obj.season)
            : undefined;
        const episodeExpr =
          typeof obj?.episodeExpr === 'string' && obj.episodeExpr.trim()
            ? obj.episodeExpr.trim().slice(0, 24)
            : undefined;
        return {
          id: typeof obj?.id === 'string' ? obj.id.trim().slice(0, 120) : '',
          title: typeof obj?.title === 'string' ? obj.title.trim().slice(0, 120) : '',
          season: seasonNum,
          episodeExpr,
        };
      })
      .filter((entry: SuggestItem) => Boolean(entry.id && entry.title));
  };

  const isAllowedHost = (rawUrl: string, hosts: string[]): boolean => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
      return hosts.includes(host);
    } catch {
      return false;
    }
  };

  const fetchTvmazeSuggestion = async (item: { id: string; title: string }): Promise<SiteSuggestion> => {
    const cleanTitle = sanitizeTvmazeSearchTitle(item.title);
    try {
      const searchRes = await fetchWithTimeout(
        `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(cleanTitle)}`,
        5000
      );
      if (!searchRes.ok) {
        return { id: item.id, url: '', showName: '', premieredYear: '', status: '', meta: 'TVmaze error' };
      }
      const results = (await searchRes.json()) as Array<{
        show?: { name?: string; premiered?: string; status?: string; url?: string };
      }>;
      const first = Array.isArray(results) ? results[0]?.show : undefined;
      const rawUrl = typeof first?.url === 'string' ? first.url.trim() : '';
      const validUrl = extractTvmazeShowId(rawUrl) ? rawUrl.slice(0, 300) : '';
      return {
        id: item.id,
        url: validUrl,
        showName: typeof first?.name === 'string' ? first.name.slice(0, 120) : '',
        premieredYear:
          typeof first?.premiered === 'string' && /^\d{4}/.test(first.premiered)
            ? first.premiered.slice(0, 4)
            : '',
        status: typeof first?.status === 'string' ? first.status.slice(0, 40) : '',
      };
    } catch {
      return { id: item.id, url: '', showName: '', premieredYear: '', status: '', meta: 'TVmaze error' };
    }
  };

  const fetchNextEpisodeSuggestion = async (item: { id: string; title: string }): Promise<SiteSuggestion> => {
    const cleanTitle = sanitizeTvmazeSearchTitle(item.title);
    const slug = slugifyTitle(cleanTitle);
    const fallbackUrl = slug ? `https://next-episode.net/${slug}`.slice(0, 300) : '';
    if (!fallbackUrl) {
      return {
        id: item.id,
        url: '',
        showName: '',
        premieredYear: '',
        status: '',
        meta: 'Next-episode error',
      };
    }
    try {
      const resp = await fetchWithTimeout(fallbackUrl, 3500);
      if (resp.ok) {
        const html = await resp.text();
        if (
          html &&
          !html.includes('Just a moment...') &&
          !html.includes('cf-browser-verification')
        ) {
          const $ = cheerio.load(html);
          if ($('#next_episode').length > 0 || $('#previous_episode').length > 0) {
            const verifiedUrl = (sanitizeNextEpisodeUrl(resp.url) || fallbackUrl).slice(0, 300);
            const heading = $('h1').first().text().replace(/\s+/g, ' ').trim().slice(0, 120);
            return {
              id: item.id,
              url: verifiedUrl,
              showName: heading,
              premieredYear: '',
              status: '',
              meta: 'Verified on next-episode.net',
            };
          }
        }
      }
    } catch {
      // Blocked or timed out — fall through to slug guess
    }
    return {
      id: item.id,
      url: fallbackUrl,
      showName: '',
      premieredYear: '',
      status: '',
      meta: 'Next-episode error',
    };
  };

  const fetchSubs4SeriesSuggestion = async (
    item: SuggestItem,
    includeSeasonEpisode = false
  ): Promise<SiteSuggestion> => {
    const cleanTitle = sanitizeTvmazeSearchTitle(item.title);
    const tag = includeSeasonEpisode
      ? formatSeasonEpisodeSearchTag(item.season, item.episodeExpr)
      : '';
    const query = tag ? `${cleanTitle} ${tag}` : cleanTitle;
    const searchUrl = `https://www.subs4series.com/search_report.php?search=${encodeURIComponent(
      query
    )}&searchType=1`.slice(0, 300);
    try {
      const resp = await fetchWithTimeout(searchUrl, 3500);
      if (resp.ok) {
        const html = await resp.text();
        const isBotCheck =
          !html ||
          /anubis|making sure you['’]?re not a bot|just a moment\.\.\.|cf-browser-verification/i.test(
            html
          );
        if (!isBotCheck) {
          const $ = cheerio.load(html);
          let matchedUrl = '';
          let matchedName = '';
          $('a[href*="/tv-series/"]').each((_idx, el) => {
            if (matchedUrl) return;
            const href = $(el).attr('href')?.trim();
            if (!href) return;
            try {
              const resolved = new URL(href, 'https://www.subs4series.com').toString();
              if (isAllowedHost(resolved, ['subs4series.com']) && !resolved.includes('search_report.php')) {
                matchedUrl = resolved.slice(0, 300);
                matchedName = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 120);
              }
            } catch {
              // ignore malformed href
            }
          });
          if (matchedUrl) {
            return {
              id: item.id,
              url: matchedUrl,
              showName: matchedName,
              premieredYear: '',
              status: '',
              meta: 'Matched on subs4series.com',
            };
          }
        }
      }
    } catch {
      // Blocked or timed out — fall through to search URL
    }
    return {
      id: item.id,
      url: searchUrl,
      showName: '',
      premieredYear: '',
      status: '',
      meta: 'Subs4series error',
    };
  };

  const DEFAULT_EXT_QUERY_SUFFIX = '720p';
  const DEFAULT_EXT_ORDER_SORT = 'order=age&sort=desc';
  const EXT_ORDER_SORT_PATTERN =
    /^(|[a-zA-Z0-9_]+=[a-zA-Z0-9_-]+(&[a-zA-Z0-9_]+=[a-zA-Z0-9_-]+)*)$/;

  const fetchExtSuggestion = async (
    item: SuggestItem,
    querySuffix: string = DEFAULT_EXT_QUERY_SUFFIX,
    orderSort: string = DEFAULT_EXT_ORDER_SORT,
    includeSeasonEpisode = false
  ): Promise<SiteSuggestion> => {
    const cleanTitle = sanitizeTvmazeSearchTitle(item.title);
    const parts: string[] = [cleanTitle];
    const tag = includeSeasonEpisode
      ? formatSeasonEpisodeSearchTag(item.season, item.episodeExpr)
      : '';
    if (tag && !new RegExp(`\\b${tag}\\b`, 'i').test(cleanTitle)) {
      parts.push(tag);
    }
    const suffix = querySuffix.trim().slice(0, 40);
    if (suffix) {
      const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const alreadyIncluded = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i').test(cleanTitle);
      if (!alreadyIncluded) {
        parts.push(suffix);
      }
    }
    const query = parts.join(' ');
    const cleanOrderSort = orderSort.trim().replace(/^[?&]+|[?&]+$/g, '').slice(0, 60);
    const params =
      cleanOrderSort && EXT_ORDER_SORT_PATTERN.test(cleanOrderSort) ? `&${cleanOrderSort}` : '';
    const searchUrl = `https://ext.to/search/?q=${encodeURIComponent(query)}${params}`.slice(0, 300);
    try {
      const resp = await fetchWithTimeout(searchUrl, 3500);
      if (resp.ok) {
        const html = await resp.text();
        const isBotCheck =
          !html ||
          /just a moment\.\.\.|cf-browser-verification|checking your browser/i.test(html);
        if (!isBotCheck) {
          const $ = cheerio.load(html);
          let matchedUrl = '';
          let matchedName = '';
          $('a[href]').each((_idx, el) => {
            if (matchedUrl) return;
            const href = $(el).attr('href')?.trim();
            if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
            try {
              const resolved = new URL(href, 'https://ext.to');
              const resolvedStr = resolved.toString();
              if (
                isAllowedHost(resolvedStr, ['ext.to', 'ext2.to', 'extto.com']) &&
                /^\/(series|shows)\/[^/]+/i.test(resolved.pathname)
              ) {
                matchedUrl = resolvedStr.slice(0, 300);
                matchedName = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 120);
              }
            } catch {
              // ignore malformed href
            }
          });
          if (matchedUrl) {
            return {
              id: item.id,
              url: matchedUrl,
              showName: matchedName,
              premieredYear: '',
              status: '',
              meta: 'Matched on ext.to',
            };
          }
        }
      }
    } catch {
      // Blocked or timed out — fall through to search URL
    }
    return {
      id: item.id,
      url: searchUrl,
      showName: '',
      premieredYear: '',
      status: '',
      meta: 'Ext.to error',
    };
  };

  const runSuggestBatches = async (
    items: SuggestItem[],
    fetcher: (item: SuggestItem) => Promise<SiteSuggestion>
  ): Promise<SiteSuggestion[]> => {
    const suggestions: SiteSuggestion[] = [];
    const batchSize = 5;
    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      const batchResults = await Promise.all(batch.map(fetcher));
      suggestions.push(...batchResults);
    }
    return suggestions;
  };

  app.post('/api/tvmaze-suggest', async (req, res) => {
    try {
      const items = sanitizeSuggestItems(req.body?.items);
      if (items.length === 0) {
        res.json({ suggestions: [] });
        return;
      }
      const suggestions = await runSuggestBatches(items, fetchTvmazeSuggestion);
      res.json({ suggestions });
    } catch (err) {
      console.error('Error in /api/tvmaze-suggest:', err);
      res.status(500).json({ error: 'Failed to fetch TVmaze suggestions.' });
    }
  });

  app.post('/api/site-suggest', async (req, res) => {
    try {
      const rawSite = typeof req.body?.site === 'string' ? req.body.site.trim() : '';
      if (!ALLOWED_SUGGEST_SITES.has(rawSite as SuggestSite)) {
        res.status(400).json({ error: 'Invalid site parameter.' });
        return;
      }
      const site = rawSite as SuggestSite;
      const items = sanitizeSuggestItems(req.body?.items);
      if (items.length === 0) {
        res.json({ site, suggestions: [] });
        return;
      }

      const extQuerySuffix =
        typeof req.body?.extQuerySuffix === 'string'
          ? req.body.extQuerySuffix.trim().slice(0, 40)
          : DEFAULT_EXT_QUERY_SUFFIX;
      const rawOrderSort =
        typeof req.body?.extOrderSort === 'string'
          ? req.body.extOrderSort.trim().replace(/^[?&]+|[?&]+$/g, '').slice(0, 60)
          : DEFAULT_EXT_ORDER_SORT;
      const extOrderSort = EXT_ORDER_SORT_PATTERN.test(rawOrderSort)
        ? rawOrderSort
        : DEFAULT_EXT_ORDER_SORT;
      const DOMAIN_PATTERN =
        /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
      const cleanDomain = (raw: unknown, fallback: string): string => {
        if (typeof raw !== 'string') return fallback;
        const cleaned = raw
          .trim()
          .replace(/^https?:\/\//i, '')
          .replace(/\/.*$/, '')
          .toLowerCase()
          .slice(0, 100);
        return DOMAIN_PATTERN.test(cleaned) ? cleaned : fallback;
      };
      const rewriteHost = (rawUrl: string, targetHost: string): string => {
        if (!rawUrl) return '';
        try {
          const u = new URL(rawUrl);
          u.hostname = targetHost;
          return u.toString().slice(0, 300);
        } catch {
          return rawUrl;
        }
      };

      const domainMap: Record<SuggestSite, string> = {
        next_episode: cleanDomain(req.body?.nextEpisodeDomain, 'next-episode.net'),
        tvmaze: cleanDomain(req.body?.tvmazeDomain, 'www.tvmaze.com'),
        subs4series: cleanDomain(req.body?.subsDomain, 'www.subs4series.com'),
        ext: cleanDomain(req.body?.extDomain, 'ext.to'),
      };

      const fetcherMap: Record<
        SuggestSite,
        (item: SuggestItem) => Promise<SiteSuggestion>
      > = {
        next_episode: fetchNextEpisodeSuggestion,
        tvmaze: fetchTvmazeSuggestion,
        subs4series: (item) => fetchSubs4SeriesSuggestion(item, false),
        ext: (item) => fetchExtSuggestion(item, extQuerySuffix, extOrderSort, false),
      };

      const rawSuggestions = await runSuggestBatches(items, fetcherMap[site]);
      const targetHost = domainMap[site];
      const suggestions = rawSuggestions.map((s) => ({
        ...s,
        url: rewriteHost(s.url, targetHost),
      }));
      res.json({ site, suggestions });
    } catch (err) {
      console.error('Error in /api/site-suggest:', err);
      res.status(500).json({ error: 'Failed to fetch site suggestions.' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SeriesKeep server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
