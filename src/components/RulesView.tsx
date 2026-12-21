import { UserPreferences } from '../lib/firebase';

interface RulesViewProps {
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => Promise<void>;
}

export function RulesView({ preferences, onUpdatePreferences }: RulesViewProps) {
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
