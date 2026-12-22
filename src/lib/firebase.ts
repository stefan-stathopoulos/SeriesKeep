import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_EXT_DOMAIN,
  DEFAULT_EXT_ORDER_SORT,
  DEFAULT_EXT_QUERY_SUFFIX,
  DEFAULT_NEXT_EPISODE_DOMAIN,
  DEFAULT_SUBS_DOMAIN,
  DEFAULT_TVMAZE_DOMAIN,
  EXT_ORDER_SORT_PATTERN,
  SeriesRecord,
  SubStatus,
  buildNextEpisodeUrl,
  buildSubs4SeriesSearchUrl,
  sanitizeDomainName,
} from './keepParser';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export interface UserPreferences {
  trailingStar: boolean;
  autoPromoteFourDashes: boolean;
  extQuerySuffix: string;
  extOrderSort: string;
  includeSeasonEpisodeInSearch: boolean;
  includeSeasonEpisodeInSubs: boolean;
  includeSeasonEpisodeInExt: boolean;
  missingFromSeasonStartGlobal: boolean;
  nextEpisodeDomain: string;
  tvmazeDomain: string;
  subsDomain: string;
  extDomain: string;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  trailingStar: true,
  autoPromoteFourDashes: true,
  extQuerySuffix: DEFAULT_EXT_QUERY_SUFFIX,
  extOrderSort: DEFAULT_EXT_ORDER_SORT,
  includeSeasonEpisodeInSearch: true,
  includeSeasonEpisodeInSubs: true,
  includeSeasonEpisodeInExt: true,
  missingFromSeasonStartGlobal: false,
  nextEpisodeDomain: DEFAULT_NEXT_EPISODE_DOMAIN,
  tvmazeDomain: DEFAULT_TVMAZE_DOMAIN,
  subsDomain: DEFAULT_SUBS_DOMAIN,
  extDomain: DEFAULT_EXT_DOMAIN,
};

function sanitizeExtOrderSort(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_EXT_ORDER_SORT;
  const cleaned = raw.trim().replace(/^[?&]+|[?&]+$/g, '').slice(0, 60);
  return EXT_ORDER_SORT_PATTERN.test(cleaned) ? cleaned : DEFAULT_EXT_ORDER_SORT;
}

function sanitizeSeriesPayload(
  uid: string,
  input: Omit<SeriesRecord, 'id' | 'ownerId'>
) {
  const cleanTitle = input.title.trim().slice(0, 120) || 'Untitled Series';
  const cleanAirDate = /^\d{4}-\d{2}-\d{2}$/.test(input.airDate) ? input.airDate : '';
  const cleanSeason = Math.min(99, Math.max(1, Math.round(Number(input.season) || 1)));
  const rawEp = (input.episodeExpr || '1').trim().replace(/[^0-9_\-]/g, '');
  const cleanEp = /^[0-9]+([_\-][0-9]+)*$/.test(rawEp) ? rawEp.slice(0, 24) : '1';
  const cleanStatus: SubStatus =
    input.subStatus === 'star' || input.subStatus === 'missing' ? input.subStatus : 'ok';
  const cleanMissing = Math.min(40, Math.max(0, Math.round(Number(input.missingCount) || 0)));

  return {
    ownerId: uid,
    title: cleanTitle,
    airDate: cleanAirDate,
    minusOneDay: Boolean(input.minusOneDay),
    season: cleanSeason,
    episodeExpr: cleanEp,
    subStatus: cleanStatus,
    missingCount: cleanStatus === 'star' ? 4 : cleanStatus === 'ok' ? 0 : Math.max(1, cleanMissing),
    fromSeasonStart: Boolean(input.fromSeasonStart),
    nextEpisodeUrl: (input.nextEpisodeUrl || buildNextEpisodeUrl(cleanTitle)).slice(0, 300),
    tvmazeUrl: (input.tvmazeUrl || '').trim().slice(0, 300),
    subsUrl: (input.subsUrl || buildSubs4SeriesSearchUrl(cleanTitle)).slice(0, 300),
    extUrl: (input.extUrl || '').trim().slice(0, 300),
    lastCheckNote: (input.lastCheckNote || '').slice(0, 240),
    lastCheckedAt: (input.lastCheckedAt || '').slice(0, 40),
    showStatus: (input.showStatus || '').trim().slice(0, 40),
    lastAiredDate: /^\d{4}-\d{2}-\d{2}$/.test(input.lastAiredDate || '') ? (input.lastAiredDate || '') : '',
  };
}

export function generateSeriesId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `s_${Date.now()}_${rand}`;
}

export function subscribeToPreferences(
  uid: string,
  onData: (prefs: UserPreferences) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        onData({
          trailingStar: typeof d.trailingStar === 'boolean' ? d.trailingStar : true,
          autoPromoteFourDashes:
            typeof d.autoPromoteFourDashes === 'boolean' ? d.autoPromoteFourDashes : true,
          extQuerySuffix:
            typeof d.extQuerySuffix === 'string'
              ? d.extQuerySuffix.trim().slice(0, 40)
              : DEFAULT_EXT_QUERY_SUFFIX,
          extOrderSort: sanitizeExtOrderSort(d.extOrderSort),
          includeSeasonEpisodeInSearch:
            typeof d.includeSeasonEpisodeInSearch === 'boolean'
              ? d.includeSeasonEpisodeInSearch
              : true,
          includeSeasonEpisodeInSubs:
            typeof d.includeSeasonEpisodeInSubs === 'boolean'
              ? d.includeSeasonEpisodeInSubs
              : true,
          includeSeasonEpisodeInExt:
            typeof d.includeSeasonEpisodeInExt === 'boolean'
              ? d.includeSeasonEpisodeInExt
              : true,
          missingFromSeasonStartGlobal:
            typeof d.missingFromSeasonStartGlobal === 'boolean'
              ? d.missingFromSeasonStartGlobal
              : false,
          nextEpisodeDomain: sanitizeDomainName(
            d.nextEpisodeDomain as string | undefined,
            DEFAULT_NEXT_EPISODE_DOMAIN
          ),
          tvmazeDomain: sanitizeDomainName(
            d.tvmazeDomain as string | undefined,
            DEFAULT_TVMAZE_DOMAIN
          ),
          subsDomain: sanitizeDomainName(
            d.subsDomain as string | undefined,
            DEFAULT_SUBS_DOMAIN
          ),
          extDomain: sanitizeDomainName(
            d.extDomain as string | undefined,
            DEFAULT_EXT_DOMAIN
          ),
        });
      } else {
        onData(DEFAULT_PREFERENCES);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function savePreferences(
  uid: string,
  prefs: UserPreferences
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    const cleanSuffix = (prefs.extQuerySuffix ?? DEFAULT_EXT_QUERY_SUFFIX).trim().slice(0, 40);
    const cleanOrderSort = sanitizeExtOrderSort(prefs.extOrderSort);
    const cleanIncludeSE = Boolean(prefs.includeSeasonEpisodeInSearch);
    const cleanIncludeSubsSE = Boolean(prefs.includeSeasonEpisodeInSubs);
    const cleanIncludeExtSE = Boolean(prefs.includeSeasonEpisodeInExt);
    const cleanGlobalStart = Boolean(prefs.missingFromSeasonStartGlobal);
    const cleanNextDomain = sanitizeDomainName(prefs.nextEpisodeDomain, DEFAULT_NEXT_EPISODE_DOMAIN);
    const cleanTvmazeDomain = sanitizeDomainName(prefs.tvmazeDomain, DEFAULT_TVMAZE_DOMAIN);
    const cleanSubsDomain = sanitizeDomainName(prefs.subsDomain, DEFAULT_SUBS_DOMAIN);
    const cleanExtDomain = sanitizeDomainName(prefs.extDomain, DEFAULT_EXT_DOMAIN);
    if (snap.exists()) {
      await updateDoc(ref, {
        trailingStar: Boolean(prefs.trailingStar),
        autoPromoteFourDashes: Boolean(prefs.autoPromoteFourDashes),
        extQuerySuffix: cleanSuffix,
        extOrderSort: cleanOrderSort,
        includeSeasonEpisodeInSearch: cleanIncludeSE,
        includeSeasonEpisodeInSubs: cleanIncludeSubsSE,
        includeSeasonEpisodeInExt: cleanIncludeExtSE,
        missingFromSeasonStartGlobal: cleanGlobalStart,
        nextEpisodeDomain: cleanNextDomain,
        tvmazeDomain: cleanTvmazeDomain,
        subsDomain: cleanSubsDomain,
        extDomain: cleanExtDomain,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        trailingStar: Boolean(prefs.trailingStar),
        autoPromoteFourDashes: Boolean(prefs.autoPromoteFourDashes),
        extQuerySuffix: cleanSuffix,
        extOrderSort: cleanOrderSort,
        includeSeasonEpisodeInSearch: cleanIncludeSE,
        includeSeasonEpisodeInSubs: cleanIncludeSubsSE,
        includeSeasonEpisodeInExt: cleanIncludeExtSE,
        missingFromSeasonStartGlobal: cleanGlobalStart,
        nextEpisodeDomain: cleanNextDomain,
        tvmazeDomain: cleanTvmazeDomain,
        subsDomain: cleanSubsDomain,
        extDomain: cleanExtDomain,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToSeries(
  uid: string,
  onData: (items: SeriesRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/series`;
  const q = query(
    collection(db, 'users', uid, 'series'),
    where('ownerId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SeriesRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId || uid),
          title: String(d.title || ''),
          airDate: String(d.airDate || ''),
          minusOneDay: Boolean(d.minusOneDay),
          season: Number(d.season || 1),
          episodeExpr: String(d.episodeExpr || '1'),
          subStatus: (d.subStatus === 'star' || d.subStatus === 'missing' ? d.subStatus : 'ok') as SubStatus,
          missingCount: Number(d.missingCount || 0),
          fromSeasonStart: Boolean(d.fromSeasonStart),
          nextEpisodeUrl: String(d.nextEpisodeUrl || ''),
          tvmazeUrl: typeof d.tvmazeUrl === 'string' ? d.tvmazeUrl : '',
          subsUrl: String(d.subsUrl || ''),
          extUrl: typeof d.extUrl === 'string' ? d.extUrl : '',
          lastCheckNote: String(d.lastCheckNote || ''),
          lastCheckedAt: String(d.lastCheckedAt || ''),
          showStatus: typeof d.showStatus === 'string' ? d.showStatus : '',
          lastAiredDate: typeof d.lastAiredDate === 'string' ? d.lastAiredDate : '',
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createSeriesEntry(
  uid: string,
  input: Omit<SeriesRecord, 'id' | 'ownerId'>
): Promise<string> {
  const id = generateSeriesId();
  const path = `users/${uid}/series/${id}`;
  const payload = sanitizeSeriesPayload(uid, input);
  try {
    await setDoc(doc(db, 'users', uid, 'series', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSeriesEntry(
  uid: string,
  seriesId: string,
  current: SeriesRecord,
  patch: Partial<Omit<SeriesRecord, 'id' | 'ownerId'>>
): Promise<void> {
  const path = `users/${uid}/series/${seriesId}`;
  const merged = sanitizeSeriesPayload(uid, { ...current, ...patch });
  try {
    await updateDoc(doc(db, 'users', uid, 'series', seriesId), {
      title: merged.title,
      airDate: merged.airDate,
      minusOneDay: merged.minusOneDay,
      season: merged.season,
      episodeExpr: merged.episodeExpr,
      subStatus: merged.subStatus,
      missingCount: merged.missingCount,
      fromSeasonStart: merged.fromSeasonStart,
      nextEpisodeUrl: merged.nextEpisodeUrl,
      tvmazeUrl: merged.tvmazeUrl,
      subsUrl: merged.subsUrl,
      extUrl: merged.extUrl,
      lastCheckNote: merged.lastCheckNote,
      lastCheckedAt: merged.lastCheckedAt,
      showStatus: merged.showStatus,
      lastAiredDate: merged.lastAiredDate,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSeriesEntry(uid: string, seriesId: string): Promise<void> {
  const path = `users/${uid}/series/${seriesId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'series', seriesId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchImportSeries(
  uid: string,
  entries: Array<Omit<SeriesRecord, 'id' | 'ownerId'>>,
  replaceIds: string[] = []
): Promise<void> {
  const path = `users/${uid}/series`;
  try {
    // Firestore batch limit is 500 ops; chunk cleanly
    const ops: Array<
      | { type: 'delete'; id: string }
      | { type: 'create'; id: string; data: ReturnType<typeof sanitizeSeriesPayload> }
    > = [
      ...replaceIds.map((id) => ({ type: 'delete' as const, id })),
      ...entries.map((entry) => ({
        type: 'create' as const,
        id: generateSeriesId(),
        data: sanitizeSeriesPayload(uid, entry),
      })),
    ];

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + 400);
      for (const op of chunk) {
        const ref = doc(db, 'users', uid, 'series', op.id);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else {
          batch.set(ref, {
            ...op.data,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
