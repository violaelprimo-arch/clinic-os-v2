import { initializeApp, getApps, getApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore'
import { getStorage } from 'firebase/storage'

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCbOVSJnSlnY1MA00Er5hJ_Lb7uZ6G97vo',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'clinic-os-d2d1b.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'clinic-os-d2d1b',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'clinic-os-d2d1b.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '772855945552',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:772855945552:web:e77eab224b19b8155c7455'
}

// Initialize Firebase only if it hasn't been initialized already
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp()
const auth = getAuth(app)

// In the browser, keep Firestore data and pending writes in IndexedDB so the
// clinic screens still read their last data and save changes while the
// internet is down; Firestore uploads queued writes by itself when it returns.
// Shared across tabs. Falls back to the default memory cache where IndexedDB
// is unavailable (server rendering, private mode, old browsers).
function createDb(): Firestore {
  if (typeof window === 'undefined') return getFirestore(app)
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    })
  } catch {
    return getFirestore(app)
  }
}
const db = createDb()

/**
 * Removes the Firestore data cached on this device (on logout). The Firestore
 * instance stops working afterwards, so call it right before leaving the page.
 * It is skipped while other tabs of the app are still open or while writes
 * made offline have not reached the server yet.
 */
export async function clearFirestoreDeviceCache(): Promise<void> {
  if (typeof window === 'undefined') return
  try {
    // Never drop changes that are still waiting to upload.
    const flushed = await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000)),
    ])
    if (!flushed) return
    await terminate(db)
    await clearIndexedDbPersistence(db)
  } catch {
    // Another tab still uses the cache; it is cleared on a later logout.
  }
}
const storage = getStorage(app)

export { app, auth, db, storage }
