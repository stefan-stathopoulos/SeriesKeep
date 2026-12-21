/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  DEFAULT_PREFERENCES,
  UserPreferences,
  signInWithGoogle,
  subscribeAuth,
  subscribeToPreferences,
  subscribeToSeries,
} from './lib/firebase';
import { SeriesRecord } from './lib/keepParser';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { WatchlistWorkspace } from './components/WatchlistWorkspace';

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [series, setSeries] = useState<SeriesRecord[]>([]);
  const [loadingSeries, setLoadingSeries] = useState(true);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  useEffect(() => {
    const unsub = subscribeAuth((currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setSeries([]);
        setLoadingSeries(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    setLoadingSeries(true);

    const unsubSeries = subscribeToSeries(
      user.uid,
      (items) => {
        setSeries(items);
        setLoadingSeries(false);
      },
      (err) => {
        setLoadingSeries(false);
        setFatalError(err);
      }
    );

    const unsubPrefs = subscribeToPreferences(
      user.uid,
      (prefs) => {
        setPreferences(prefs);
      },
      (err) => {
        setFatalError(err);
      }
    );

    return () => {
      unsubSeries();
      unsubPrefs();
    };
  }, [authReady, user]);

  if (fatalError) {
    throw fatalError;
  }

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google sign-in error:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsSigningIn(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading SeriesKeep...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        isSigningIn={isSigningIn}
        notice={authNotice}
      />
    );
  }

  return (
    <WatchlistWorkspace
      user={user}
      series={series}
      loadingSeries={loadingSeries}
      preferences={preferences}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
