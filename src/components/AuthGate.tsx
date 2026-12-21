import { CalendarDays, FileText, Subtitles } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function AuthGate({ onSignIn, isSigningIn, notice }: AuthGateProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            SeriesKeep
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Schedule &amp; Greek Subtitle Tracker
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto w-full px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <h1 className="font-display text-4xl font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
            Automate your series schedule and Greek subtitle watchlist.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Import your existing Google Keep note, keep episodes sorted by next air date, check{' '}
            <span className="font-medium text-slate-800">next-episode.net</span> and{' '}
            <span className="font-medium text-slate-800">subs4series.com</span>, and automatically
            promote four missing subtitles (<span className="font-mono">----</span>) to{' '}
            <span className="font-mono">*</span>.
          </p>

          <div className="pt-2 space-y-4">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-lg shadow-xs hover:bg-slate-50 hover:border-slate-400 active:bg-slate-100 transition-colors text-sm font-medium text-slate-800 disabled:opacity-60 whitespace-nowrap"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-5 h-5 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>

            {notice && (
              <p className="text-sm text-red-600" role="alert">
                {notice}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Example Keep Format Supported
          </h2>
          <div className="bg-slate-900 text-slate-100 rounded-lg p-4 font-mono text-xs leading-6 space-y-1">
            <div>20/12 * The Simpsons 38x12 *</div>
            <div>21/12 - Only Murders in the Building 6x5_6</div>
            <div>24/12 -- Shrinking 3x1-8</div>
          </div>

          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-3 flex items-start gap-3">
              <CalendarDays className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-slate-900">Auto-sorted schedule</div>
                <div className="text-slate-500 text-xs mt-0.5">
                  Syncs upcoming dates from next-episode.net and keeps rows ordered chronologically.
                </div>
              </div>
            </div>
            <div className="py-3 flex items-start gap-3">
              <Subtitles className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-slate-900">Greek subtitle tracking</div>
                <div className="text-slate-500 text-xs mt-0.5">
                  Checks subs4series.com, increments dashes per missing episode, and converts 4 dashes to *.
                </div>
              </div>
            </div>
            <div className="py-3 flex items-start gap-3">
              <FileText className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-slate-900">1-click Keep import &amp; export</div>
                <div className="text-slate-500 text-xs mt-0.5">
                  Paste your note in anytime and copy back an updated Keep-formatted list.
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-5xl mx-auto w-full px-6 py-6 text-xs text-slate-400">
        Sign in to store and sync your series list across devices.
      </footer>
    </div>
  );
}
