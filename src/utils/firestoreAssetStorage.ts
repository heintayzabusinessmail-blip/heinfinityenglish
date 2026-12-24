import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { auth, db, isFirestoreQuotaError } from '../firebase/config';
import {
  estimateSnapshotReadUnits,
  isAutomaticFirestorePaused,
  markQuotaExceeded,
  recordSessionReadUnits,
  recordSessionWriteUnits,
  withExponentialBackoff,
} from './firestoreQuotaGuard';

export const FIRESTORE_ASSET_URL_PREFIX = 'https://heinfinityenglish.app/firestore-asset/';

// Maximum base64 characters per Firestore chunk document (~450 KB binary, well below Firestore's 1 MiB document limit)
const CHUNK_BASE64_LENGTH = 600_000;
export const MAX_VOICE_RECORDING_BYTES = 2 * 1024 * 1024; // 2 MB cap for student/teacher voice recordings
export const MAX_PAYMENT_SCREENSHOT_BYTES = 3 * 1024 * 1024; // 3 MB input cap (compressed to <= 180 KB JPEG)
export const MAX_INLINE_IMAGE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB cap for images

export function isBlockedFirestoreMediaFile(file: { name?: string; type?: string }): 'video' | 'pdf_or_slides' | null {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (
    mime.startsWith('video/') ||
    /\.(mp4|mov|m4v|avi|mkv|wmv|flv)$/i.test(name) ||
    (name.endsWith('.webm') && mime.startsWith('video/'))
  ) {
    return 'video';
  }
  if (
    mime === 'application/pdf' ||
    mime.includes('presentation') ||
    mime.includes('powerpoint') ||
    /\.(pdf|ppt|pptx|key|odp)$/i.test(name)
  ) {
    return 'pdf_or_slides';
  }
  return null;
}

export function getBlockedFirestoreFileMessage(kind: 'video' | 'pdf_or_slides' | 'other'): string {
  if (kind === 'video') {
    return 'Videos are not stored in the database. Please upload your video to YouTube or Google Drive and paste the link instead.';
  }
  if (kind === 'pdf_or_slides') {
    return 'PDFs and slides are not stored in the database. Please upload them to Google Drive and paste the share link instead.';
  }
  return 'Large files are not stored in the database. Please upload to Google Drive and paste the share link instead.';
}
const ASSET_IDB_NAME = 'heinfinity_asset_cache_v1';
const ASSET_IDB_STORE = 'files';

export interface UploadedAssetMetaDoc {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  lessonId?: string;
  classId?: string;
  scope?: string;
  uploadedByUid: string;
  createdAt: string;
}

export interface UploadedAssetChunkDoc {
  id: string;
  assetId: string;
  index: number;
  data: string;
  createdAt: string;
}

export interface ResolvedAssetState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  url: string;
  error?: string;
}

interface CachedAssetRecord {
  assetId: string;
  mimeType: string;
  fileName: string;
  blob: Blob;
  cachedAt: number;
}

const resolvedBlobUrlCache = new Map<string, string>();
const inFlightResolutions = new Map<string, Promise<ResolvedAssetState>>();

// ==========================================
// On-device IndexedDB persistence for uploaded files
// ==========================================

function openAssetCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(ASSET_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(ASSET_IDB_STORE)) {
          idb.createObjectStore(ASSET_IDB_STORE, { keyPath: 'assetId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readAssetFromDeviceCache(assetId: string): Promise<string | null> {
  const memCached = resolvedBlobUrlCache.get(assetId);
  if (memCached) return memCached;

  const idb = await openAssetCacheDb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(ASSET_IDB_STORE, 'readonly');
      const store = tx.objectStore(ASSET_IDB_STORE);
      const req = store.get(assetId);
      req.onsuccess = () => {
        const rec = req.result as CachedAssetRecord | undefined;
        if (rec?.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const blobUrl = URL.createObjectURL(rec.blob);
          resolvedBlobUrlCache.set(assetId, blobUrl);
          resolve(blobUrl);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeAssetToDeviceCache(
  assetId: string,
  blob: Blob,
  mimeType: string,
  fileName: string
): Promise<void> {
  const idb = await openAssetCacheDb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(ASSET_IDB_STORE, 'readwrite');
      const store = tx.objectStore(ASSET_IDB_STORE);
      const rec: CachedAssetRecord = {
        assetId,
        mimeType,
        fileName,
        blob,
        cachedAt: Date.now(),
      };
      store.put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAssetDeviceCache(): Promise<void> {
  resolvedBlobUrlCache.forEach((blobUrl) => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore
    }
  });
  resolvedBlobUrlCache.clear();
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    try {
      const req = window.indexedDB.deleteDatabase(ASSET_IDB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isFirestoreAssetUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith(FIRESTORE_ASSET_URL_PREFIX) ||
    trimmed.startsWith('firestore-asset://') ||
    /^https?:\/\/[^/]+\/firestore-asset\/[^/]+/i.test(trimmed) ||
    trimmed.startsWith('/firestore-asset/')
  );
}

export function extractFirestoreAssetId(url?: string | null): string | null {
  if (!url || !isFirestoreAssetUrl(url)) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith(FIRESTORE_ASSET_URL_PREFIX)) {
    const rest = trimmed.slice(FIRESTORE_ASSET_URL_PREFIX.length);
    const assetId = rest.split('/')[0]?.trim();
    return assetId || null;
  }
  if (trimmed.startsWith('firestore-asset://')) {
    const rest = trimmed.slice('firestore-asset://'.length);
    const assetId = rest.split('/')[0]?.trim();
    return assetId || null;
  }
  const pathMatch = trimmed.match(/\/firestore-asset\/([^/?#]+)/i);
  return pathMatch?.[1]?.trim() || null;
}

export function inferMimeTypeFromFileName(fileName: string, fallback = 'application/octet-stream'): string {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  return fallback;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const step = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += step) {
    const sub = bytes.subarray(i, i + step);
    parts.push(String.fromCharCode.apply(null, Array.from(sub)));
  }
  return btoa(parts.join(''));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Stores small allowed media (voice recordings up to 2 MB, small images up to 1.5 MB)
 * in Firestore chunks when Firebase Cloud Storage is unavailable.
 * New PDFs, slides, videos, and large documents are strictly blocked — use a Google Drive or YouTube link instead.
 * Existing older uploadedAssets in Firestore remain readable via resolveFirestoreAssetDetailed.
 */
export async function uploadFileToFirestoreChunks(params: {
  file: File;
  lessonId?: string;
  classId?: string;
  scope?: string;
  onProgress?: (percent: number) => void;
}): Promise<{
  url: string;
  assetId: string;
  fileName: string;
  fileSizeBytes: number;
  fileMimeType: string;
  storagePath: string;
}> {
  const { file, lessonId, classId, scope, onProgress } = params;
  const blockedKind = isBlockedFirestoreMediaFile(file);
  if (blockedKind) {
    throw new Error(getBlockedFirestoreFileMessage(blockedKind));
  }

  const inferredMime = (file.type || inferMimeTypeFromFileName(file.name)).toLowerCase();
  const isAudio =
    inferredMime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|webm)$/i.test(file.name.toLowerCase());
  const isImage =
    inferredMime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name.toLowerCase());

  if (!isAudio && !isImage) {
    throw new Error(getBlockedFirestoreFileMessage('other'));
  }

  if (isAudio && file.size > MAX_VOICE_RECORDING_BYTES) {
    throw new Error(
      `Voice recording "${file.name}" is over the 2 MB limit. Please record a shorter clip (up to ~3 minutes) or paste a Google Drive link.`
    );
  }
  if (isImage && file.size > MAX_INLINE_IMAGE_BYTES) {
    throw new Error(
      `Image "${file.name}" is over the 1.5 MB limit. Please choose a smaller screenshot or paste a Google Drive link.`
    );
  }

  onProgress?.(8);

  const buffer = await file.arrayBuffer();
  const fullBase64 = arrayBufferToBase64(buffer);
  const chunks: string[] = [];
  for (let offset = 0; offset < fullBase64.length; offset += CHUNK_BASE64_LENGTH) {
    chunks.push(fullBase64.slice(offset, offset + CHUNK_BASE64_LENGTH));
  }
  if (chunks.length === 0) {
    chunks.push('');
  }

  const rand = Math.random().toString(36).slice(2, 8);
  const assetId = `asset_${Date.now()}_${rand}`;
  const mimeType = file.type || inferMimeTypeFromFileName(file.name);
  const nowIso = new Date().toISOString();

  const metaDoc: UploadedAssetMetaDoc = {
    id: assetId,
    fileName: file.name,
    mimeType,
    sizeBytes: file.size,
    chunkCount: chunks.length,
    ...(lessonId ? { lessonId } : {}),
    ...(classId ? { classId } : {}),
    ...(scope ? { scope } : {}),
    uploadedByUid: auth.currentUser?.uid || 'staff',
    createdAt: nowIso,
  };

  await setDoc(doc(db, 'uploadedAssets', assetId), metaDoc);
  recordSessionWriteUnits(1, `uploadedAssets:${scope || 'media'}`);
  onProgress?.(15);

  const batchSize = 3;
  for (let i = 0; i < chunks.length; i += batchSize) {
    const slice = chunks.slice(i, i + batchSize);
    await Promise.all(
      slice.map((chunkData, offsetIdx) => {
        const chunkIndex = i + offsetIdx;
        const chunkId = `chunk_${String(chunkIndex).padStart(4, '0')}`;
        const chunkDoc: UploadedAssetChunkDoc = {
          id: chunkId,
          assetId,
          index: chunkIndex,
          data: chunkData,
          createdAt: nowIso,
        };
        recordSessionWriteUnits(Math.max(1, Math.ceil(chunkData.length / 1024)), `uploadedAssetsChunk:${scope || 'media'}`);
        return setDoc(doc(db, 'uploadedAssets', assetId, 'chunks', chunkId), chunkDoc);
      })
    );
    const completedChunks = Math.min(chunks.length, i + slice.length);
    const pct = 15 + Math.round((completedChunks / chunks.length) * 84);
    onProgress?.(Math.min(99, pct));
  }

  // Cache local Object URL & IndexedDB copy immediately for instant 0-read preview
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const localBlobUrl = URL.createObjectURL(file);
      resolvedBlobUrlCache.set(assetId, localBlobUrl);
    } catch {
      // Ignore if environment does not support createObjectURL
    }
  }
  void writeAssetToDeviceCache(assetId, file, mimeType, file.name);

  const safeEncodedName = encodeURIComponent(file.name.replace(/[^a-zA-Z0-9._-]/g, '_'));
  const canonicalUrl = `${FIRESTORE_ASSET_URL_PREFIX}${assetId}/${safeEncodedName}`;

  onProgress?.(100);
  return {
    url: canonicalUrl,
    assetId,
    fileName: file.name,
    fileSizeBytes: file.size,
    fileMimeType: mimeType,
    storagePath: `uploadedAssets/${assetId}`,
  };
}

export async function resolveFirestoreAssetDetailed(
  rawUrl?: string | null
): Promise<ResolvedAssetState> {
  if (!rawUrl) return { status: 'error', url: '', error: 'Missing file URL.' };
  if (!isFirestoreAssetUrl(rawUrl)) {
    return { status: 'ready', url: rawUrl };
  }

  const assetId = extractFirestoreAssetId(rawUrl);
  if (!assetId) {
    return { status: 'error', url: '', error: 'Invalid uploaded file reference.' };
  }

  // 1. Check in-memory and IndexedDB device cache first (0 Firestore reads!)
  const cachedOnDevice = await readAssetFromDeviceCache(assetId);
  if (cachedOnDevice) {
    return { status: 'ready', url: cachedOnDevice };
  }

  if (isAutomaticFirestorePaused()) {
    return {
      status: 'error',
      url: '',
      error: 'Automatic file loading is temporarily paused to protect daily usage. Please try again shortly.',
    };
  }

  const existingPromise = inFlightResolutions.get(assetId);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<ResolvedAssetState> => {
    try {
      const metaSnap = await withExponentialBackoff(
        () => getDoc(doc(db, 'uploadedAssets', assetId)),
        { maxRetries: 3, baseDelayMs: 600, context: `uploadedAssets/${assetId}` }
      );
      recordSessionReadUnits(1, `uploadedAssets/${assetId}`);
      const meta = metaSnap.exists() ? (metaSnap.data() as UploadedAssetMetaDoc) : null;
      const chunksSnap = await withExponentialBackoff(
        () => getDocs(collection(db, 'uploadedAssets', assetId, 'chunks')),
        { maxRetries: 3, baseDelayMs: 600, context: `uploadedAssets/${assetId}/chunks` }
      );
      recordSessionReadUnits(estimateSnapshotReadUnits(chunksSnap, 25), `uploadedAssets/${assetId}/chunks`);
      if (chunksSnap.empty) {
        console.warn('[FirestoreAssetStorage] Uploaded file chunks not found:', assetId);
        return {
          status: 'error',
          url: '',
          error: 'This uploaded file could not be found in storage. Please ask your teacher to re-upload it.',
        };
      }
      const sortedChunks = chunksSnap.docs
        .map((d) => d.data() as UploadedAssetChunkDoc)
        .sort((a, b) => a.index - b.index);
      const fullBase64 = sortedChunks.map((c) => c.data).join('');
      const bytes = base64ToUint8Array(fullBase64);
      const mimeType =
        meta?.mimeType ||
        inferMimeTypeFromFileName(meta?.fileName || rawUrl, 'application/pdf');
      const blob = new Blob([bytes as unknown as BlobPart], { type: mimeType });
      const blobUrl = URL.createObjectURL(blob);
      resolvedBlobUrlCache.set(assetId, blobUrl);
      void writeAssetToDeviceCache(assetId, blob, mimeType, meta?.fileName || assetId);
      return { status: 'ready', url: blobUrl };
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        markQuotaExceeded();
      }
      const code = (err as { code?: string })?.code || '';
      console.warn('[FirestoreAssetStorage] Failed to resolve Firestore asset:', assetId, err);
      const friendly =
        code === 'permission-denied'
          ? 'Sign in with a verified account to view this file.'
          : code === 'resource-exhausted' || isFirestoreQuotaError(err)
            ? 'Daily file storage quota reached. Please try again later.'
            : 'Could not load this uploaded file right now. Tap Try again.';
      return { status: 'error', url: '', error: friendly };
    } finally {
      inFlightResolutions.delete(assetId);
    }
  })();

  inFlightResolutions.set(assetId, promise);
  return promise;
}

/**
 * Resolves a `https://heinfinityenglish.app/firestore-asset/{assetId}/{fileName}` URL
 * into a browser `blob:...` Object URL (checks IndexedDB cache first, then Firestore chunks).
 * Returns `''` if chunks cannot be loaded.
 */
export async function resolveFirestoreAssetUrl(rawUrl?: string | null): Promise<string> {
  const res = await resolveFirestoreAssetDetailed(rawUrl);
  return res.status === 'ready' ? res.url : '';
}

/**
 * React hook that tracks on-demand loading / ready / error status for Firestore-chunked assets.
 * When `lazy` is true (default for lesson views), only files already cached on this device load
 * automatically (0 Firestore reads); uncached files wait until the user taps to open them.
 */
export function useResolvedAssetStates(
  urls: Array<string | undefined | null>,
  retryNonce = 0,
  options?: { lazy?: boolean; requestedUrls?: Set<string> }
): Record<string, ResolvedAssetState> {
  const lazy = options?.lazy ?? false;
  const requestedUrls = options?.requestedUrls;
  const [stateMap, setStateMap] = useState<Record<string, ResolvedAssetState>>({});
  const [authUid, setAuthUid] = useState<string>(() => auth.currentUser?.uid || '');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUid(user?.uid || '');
    });
    return () => unsub();
  }, []);

  const keySignature = urls
    .filter((u): u is string => Boolean(u && isFirestoreAssetUrl(u)))
    .join('|');
  const requestedSignature = requestedUrls ? Array.from(requestedUrls).sort().join('|') : '';

  useEffect(() => {
    let cancelled = false;
    const firestoreUrls = Array.from(
      new Set(urls.filter((u): u is string => Boolean(u && isFirestoreAssetUrl(u))))
    );
    if (firestoreUrls.length === 0) return;

    firestoreUrls.forEach((u) => {
      const aid = extractFirestoreAssetId(u);
      const isExplicitlyRequested = !lazy || Boolean(requestedUrls?.has(u));

      // Always check on-device IndexedDB cache first (0 Firestore reads!)
      void (async () => {
        if (aid) {
          const cached = await readAssetFromDeviceCache(aid);
          if (!cancelled && cached) {
            setStateMap((prev) =>
              prev[u]?.status === 'ready' && prev[u]?.url === cached
                ? prev
                : { ...prev, [u]: { status: 'ready', url: cached } }
            );
            return;
          }
        }

        if (!isExplicitlyRequested) {
          if (!cancelled) {
            setStateMap((prev) =>
              prev[u] ? prev : { ...prev, [u]: { status: 'idle', url: '' } }
            );
          }
          return;
        }

        if (!cancelled) {
          setStateMap((prev) =>
            prev[u]?.status === 'loading' ? prev : { ...prev, [u]: { status: 'loading', url: '' } }
          );
        }

        const res = await resolveFirestoreAssetDetailed(u);
        if (!cancelled) {
          setStateMap((prev) => {
            const cur = prev[u];
            if (cur && cur.status === res.status && cur.url === res.url && cur.error === res.error) {
              return prev;
            }
            return { ...prev, [u]: res };
          });
        }
      })();
    });

    return () => {
      cancelled = true;
    };
  }, [keySignature, requestedSignature, lazy, authUid, retryNonce]);

  return stateMap;
}

/**
 * React hook that resolves an array of candidate URLs (including `firestore-asset` URLs)
 * into browser-renderable `blob:...` URLs. Never returns unresolved virtual marker URLs.
 */
export function useResolvedAssetUrlMap(
  urls: Array<string | undefined | null>,
  options?: { lazy?: boolean }
): Record<string, string> {
  const states = useResolvedAssetStates(urls, 0, { lazy: options?.lazy ?? false });
  const out: Record<string, string> = {};
  for (const [raw, st] of Object.entries(states)) {
    if (st.status === 'ready' && st.url) {
      out[raw] = st.url;
    }
  }
  return out;
}
