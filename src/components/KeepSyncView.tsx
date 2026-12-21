import { useMemo, useState } from 'react';
import { Check, Copy, Download, Upload } from 'lucide-react';
import {
  SeriesRecord,
  buildNextEpisodeUrl,
  buildSubs4SeriesSearchUrl,
  exportSeriesToKeepText,
  parseKeepNote,
} from '../lib/keepParser';
import { ConfirmDialog } from './ConfirmDialog';

interface KeepSyncViewProps {
  series: SeriesRecord[];
  trailingStar: boolean;
  autoPromoteFourDashes: boolean;
  onImport: (
    entries: Array<Omit<SeriesRecord, 'id' | 'ownerId'>>,
    mode: 'merge' | 'replace'
  ) => Promise<void>;
}

const SAMPLE_KEEP_NOTE = `20/12 * The Simpsons 38x12 *
21/12 - Only Murders in the Building 6x5_6
23/12 ---- Severance 2x1-8`;

export function KeepSyncView({
  series,
  trailingStar,
  autoPromoteFourDashes,
  onImport,
}: KeepSyncViewProps) {
  const [rawInput, setRawInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);

  const parsedPreview = useMemo(
    () => parseKeepNote(rawInput, autoPromoteFourDashes),
    [rawInput, autoPromoteFourDashes]
  );

  const exportedText = useMemo(
    () => exportSeriesToKeepText(series, trailingStar),
    [series, trailingStar]
  );

  const handleCopyExport = async () => {
    try {
      await navigator.clipboard.writeText(exportedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const runImport = async (mode: 'merge' | 'replace') => {
    if (parsedPreview.length === 0) return;
    setImporting(true);
    setImportNotice(null);
    try {
      const entries = parsedPreview.map((item) => ({
        title: item.title,
        airDate: item.airDate,
        season: item.season,
        episodeExpr: item.episodeExpr,
        subStatus: item.subStatus,
        missingCount: item.missingCount,
        fromSeasonStart: item.fromSeasonStart,
        nextEpisodeUrl: buildNextEpisodeUrl(item.title),
        subsUrl: buildSubs4SeriesSearchUrl(item.title),
        lastCheckNote: item.promotedFromFourDashes
          ? 'Imported from Keep (4 dashes promoted to *)'
          : 'Imported from Google Keep format',
        lastCheckedAt: '',
      }));
      await onImport(entries, mode);
      setRawInput('');
      setImportNotice(
        `${mode === 'replace' ? 'Replaced watchlist with' : 'Added'} ${entries.length} series.`
      );
    } catch (err) {
      setImportNotice(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
      setConfirmReplaceOpen(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Import from Google Keep
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Paste lines from your Keep note. Dates, dashes (- to ----), *, and episode formats (38x12, 6x5_6, 1-8) are parsed automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRawInput(SAMPLE_KEEP_NOTE)}
            className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            Load Example
          </button>
        </div>

        <textarea
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          rows={8}
          placeholder={`20/12 * The Simpsons 38x12 *\n21/12 - Only Murders in the Building 6x5_6`}
          className="w-full p-3.5 text-xs font-mono leading-6 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
        />

        {parsedPreview.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-medium text-slate-700">
              <span>Parsed Preview ({parsedPreview.length})</span>
              {parsedPreview.some((p) => p.promotedFromFourDashes) && (
                <span className="text-amber-700">---- auto-converted to *</span>
              )}
            </div>
            <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
              {parsedPreview.map((item, idx) => (
                <div
                  key={`${item.title}-${idx}`}
                  className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono tabular-nums text-slate-500 w-11 shrink-0">
                      {item.displayDate}
                    </span>
                    <span className="font-mono w-8 shrink-0 text-slate-700">
                      {item.subStatus === 'star'
                        ? '*'
                        : item.subStatus === 'missing'
                        ? '-'.repeat(item.missingCount)
                        : 'ok'}
                    </span>
                    <span className="font-medium text-slate-900 truncate">{item.title}</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-600 shrink-0">
                    {item.season}x{item.episodeExpr}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={parsedPreview.length === 0 || importing}
              onClick={() => runImport('merge')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {importing ? 'Importing...' : `Merge (${parsedPreview.length})`}
            </button>
            <button
              type="button"
              disabled={parsedPreview.length === 0 || importing}
              onClick={() => setConfirmReplaceOpen(true)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              Replace All
            </button>
          </div>
          {importNotice && (
            <span className="text-xs text-emerald-700 font-medium">{importNotice}</span>
          )}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 flex flex-col">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Export to Google Keep Format
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Sorted chronologically by next air date with your exact dash and star notation.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyExport}
            disabled={!exportedText}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Keep Note
              </>
            )}
          </button>
        </div>

        <pre className="flex-1 min-h-[220px] p-4 bg-slate-900 text-slate-100 rounded-lg font-mono text-xs leading-6 overflow-x-auto whitespace-pre-wrap">
          {exportedText || 'No series in your watchlist yet.'}
        </pre>

        <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
          <span>{series.length} series sorted by date</span>
          {exportedText && (
            <a
              href={`data:text/plain;charset=utf-8,${encodeURIComponent(exportedText)}`}
              download="series-keep-backup.txt"
              className="inline-flex items-center gap-1.5 text-slate-700 hover:text-slate-900 font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Download .txt
            </a>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={confirmReplaceOpen}
        title="Replace entire watchlist?"
        description={`This will delete your existing ${series.length} series and replace them with the ${parsedPreview.length} imported entries.`}
        confirmLabel="Replace Watchlist"
        destructive
        onConfirm={() => runImport('replace')}
        onCancel={() => setConfirmReplaceOpen(false)}
      />
    </div>
  );
}
