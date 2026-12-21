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
  SeriesRecord,
  SubStatus,
  buildNextEpisodeUrl,
  buildSubs4SeriesSearchUrl,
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
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  trailingStar: true,
  autoPromoteFourDashes: true,
};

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
  const cleanMissing = Math.min(4, Math.max(0, Math.round(Number(input.missingCount) || 0)));

  return {
    ownerId: uid,
    title: cleanTitle,
    airDate: cleanAirDate,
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
    if (snap.exists()) {
      await updateDoc(ref, {
        trailingStar: Boolean(prefs.trailingStar),
        autoPromoteFourDashes: Boolean(prefs.autoPromoteFourDashes),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        trailingStar: Boolean(prefs.trailingStar),
        autoPromoteFourDashes: Boolean(prefs.autoPromoteFourDashes),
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
