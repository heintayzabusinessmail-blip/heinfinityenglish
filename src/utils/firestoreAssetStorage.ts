import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';

export const FIRESTORE_ASSET_URL_PREFIX = 'https://heinfinityenglish.app/firestore-asset/';

// Maximum base64 characters per Firestore chunk document (~450 KB binary, well below Firestore's 1 MiB document limit)
const CHUNK_BASE64_LENGTH = 600_000;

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
  status: 'loading' | 'ready' | 'error';
  url: string;
  error?: string;
}

const resolvedBlobUrlCache = new Map<string, string>();
const inFlightResolutions = new Map<string, Promise<ResolvedAssetState>>();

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
 * Uploads any file (up to 20 MB) directly to Firestore in 600 KB base64 chunks
 * when Firebase Cloud Storage is unavailable or returns `storage/unknown`.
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
        return setDoc(doc(db, 'uploadedAssets', assetId, 'chunks', chunkId), chunkDoc);
      })
    );
    const completedChunks = Math.min(chunks.length, i + slice.length);
    const pct = 15 + Math.round((completedChunks / chunks.length) * 84);
    onProgress?.(Math.min(99, pct));
  }

  // Cache local Object URL immediately for instant preview in the uploader's browser
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const localBlobUrl = URL.createObjectURL(file);
      resolvedBlobUrlCache.set(assetId, localBlobUrl);
    } catch {
      // Ignore if environment does not support createObjectURL
    }
  }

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

async function resolveFirestoreAssetDetailed(rawUrl?: string | null): Promise<ResolvedAssetState> {
  if (!rawUrl) return { status: 'error', url: '', error: 'Missing file URL.' };
  if (!isFirestoreAssetUrl(rawUrl)) {
    return { status: 'ready', url: rawUrl };
  }

  const assetId = extractFirestoreAssetId(rawUrl);
  if (!assetId) {
    return { status: 'error', url: '', error: 'Invalid uploaded file reference.' };
  }

  const cached = resolvedBlobUrlCache.get(assetId);
  if (cached) {
    return { status: 'ready', url: cached };
  }

  const existingPromise = inFlightResolutions.get(assetId);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<ResolvedAssetState> => {
    try {
      const metaSnap = await getDoc(doc(db, 'uploadedAssets', assetId));
      const meta = metaSnap.exists() ? (metaSnap.data() as UploadedAssetMetaDoc) : null;
      const chunksSnap = await getDocs(collection(db, 'uploadedAssets', assetId, 'chunks'));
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
      return { status: 'ready', url: blobUrl };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      console.warn('[FirestoreAssetStorage] Failed to resolve Firestore asset:', assetId, err);
      const friendly =
        code === 'permission-denied'
          ? 'Sign in with a verified account to view this file (or check Firestore rules for uploadedAssets).'
          : code === 'resource-exhausted'
            ? 'Daily file storage limit reached. Please try again later.'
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
 * into a browser `blob:...` Object URL by fetching and reassembling its Firestore chunks.
 * Returns `''` (never the non-resolvable virtual domain URL) if chunks cannot be loaded.
 */
export async function resolveFirestoreAssetUrl(rawUrl?: string | null): Promise<string> {
  const res = await resolveFirestoreAssetDetailed(rawUrl);
  return res.status === 'ready' ? res.url : '';
}

/**
 * React hook that tracks loading / ready / error status for any Firestore-chunked asset URLs.
 * Automatically re-attempts once Firebase Auth finishes hydrating, and supports manual retries.
 */
export function useResolvedAssetStates(
  urls: Array<string | undefined | null>,
  retryNonce = 0
): Record<string, ResolvedAssetState> {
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

  useEffect(() => {
    let cancelled = false;
    const firestoreUrls = Array.from(
      new Set(urls.filter((u): u is string => Boolean(u && isFirestoreAssetUrl(u))))
    );
    if (firestoreUrls.length === 0) return;

    // Seed immediate cached hits and mark uncached entries as loading so UI never mounts the virtual domain URL
    setStateMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const u of firestoreUrls) {
        const aid = extractFirestoreAssetId(u);
        const cached = aid ? resolvedBlobUrlCache.get(aid) : undefined;
        if (cached) {
          if (next[u]?.status !== 'ready' || next[u]?.url !== cached) {
            next[u] = { status: 'ready', url: cached };
            changed = true;
          }
        } else if (!next[u] || (retryNonce > 0 && next[u].status === 'error')) {
          next[u] = { status: 'loading', url: '' };
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    firestoreUrls.forEach((u) => {
      void resolveFirestoreAssetDetailed(u).then((res) => {
        if (!cancelled) {
          setStateMap((prev) => {
            const cur = prev[u];
            if (cur && cur.status === res.status && cur.url === res.url && cur.error === res.error) {
              return prev;
            }
            return { ...prev, [u]: res };
          });
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [keySignature, authUid, retryNonce]);

  return stateMap;
}

/**
 * React hook that resolves an array of candidate URLs (including `firestore-asset` URLs)
 * into browser-renderable `blob:...` URLs. Never returns unresolved virtual marker URLs.
 */
export function useResolvedAssetUrlMap(
  urls: Array<string | undefined | null>
): Record<string, string> {
  const states = useResolvedAssetStates(urls);
  const out: Record<string, string> = {};
  for (const [raw, st] of Object.entries(states)) {
    if (st.status === 'ready' && st.url) {
      out[raw] = st.url;
    }
  }
  return out;
}
