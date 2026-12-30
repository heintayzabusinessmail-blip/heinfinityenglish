import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const config = {
  maxDuration: 30,
};

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;
const MAX_RANGE_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks keep Vercel responses well under 4.5 MB
const MAX_TOTAL_AUDIO_BYTES = 50 * 1024 * 1024; // 50 MB safety cap
const FETCH_TIMEOUT_MS = 15_000;

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface DriveApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

function isAllowedGoogleHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'drive.google.com' ||
    h === 'drive.usercontent.google.com' ||
    h === 'docs.google.com' ||
    h.endsWith('.googleusercontent.com')
  );
}

function isGoogleLoginUrl(urlStr: string): boolean {
  return /accounts\.google\.com|ServiceLogin|InteractiveLogin|AccountChooser/i.test(urlStr);
}

function getQueryFileId(req: DriveApiRequest): string {
  if (req.query?.id) {
    const val = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
    return String(val || '').trim();
  }
  try {
    const u = new URL(req.url || '', 'http://localhost');
    return (u.searchParams.get('id') || '').trim();
  } catch {
    return '';
  }
}

function clampIncomingRangeHeader(rawRange: string | undefined): string | undefined {
  if (!rawRange) return undefined;
  const m = rawRange.trim().match(/^bytes=(\d+)-(\d*)$/i);
  if (!m) return undefined;
  const start = Number(m[1]);
  if (!Number.isFinite(start) || start < 0) return undefined;
  if (m[2]) {
    const requestedEnd = Number(m[2]);
    if (!Number.isFinite(requestedEnd) || requestedEnd < start) return undefined;
    const cappedEnd = Math.min(requestedEnd, start + MAX_RANGE_CHUNK_BYTES - 1);
    return `bytes=${start}-${cappedEnd}`;
  }
  return `bytes=${start}-${start + MAX_RANGE_CHUNK_BYTES - 1}`;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function extractDriveConfirmUrl(html: string, fallbackId: string): string | null {
  // Modern Google Drive download confirmation form on drive.usercontent.google.com
  const actionMatch = html.match(/action="(https:\/\/drive\.usercontent\.google\.com\/download[^"]*)"/i);
  const confirmMatch =
    html.match(/name="confirm"\s+value="([^"]+)"/i) ||
    html.match(/[?&]confirm=([a-zA-Z0-9_-]+)/i);
  const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
  const atMatch = html.match(/name="at"\s+value="([^"]+)"/i);
  const idMatch = html.match(/name="id"\s+value="([a-zA-Z0-9_-]{10,120})"/i);

  const fileId = idMatch?.[1] || fallbackId;
  if (!DRIVE_ID_RE.test(fileId)) return null;

  if (actionMatch || confirmMatch || uuidMatch) {
    const params = new URLSearchParams();
    params.set('id', fileId);
    params.set('export', 'download');
    params.set('confirm', confirmMatch?.[1] || 't');
    if (uuidMatch?.[1]) params.set('uuid', uuidMatch[1]);
    if (atMatch?.[1]) params.set('at', atMatch[1]);
    return `https://drive.usercontent.google.com/download?${params.toString()}`;
  }
  return null;
}

async function fetchDriveFollowingAllowedRedirects(
  initialUrl: string,
  headers: Record<string, string>
): Promise<{ status: number; resp?: Response; errorStatus?: number; errorMessage?: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop < 6; hop += 1) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return { status: 400, errorStatus: 400, errorMessage: 'Invalid upstream URL.' };
    }
    if (parsed.protocol !== 'https:' || !isAllowedGoogleHost(parsed.hostname)) {
      if (isGoogleLoginUrl(currentUrl)) {
        return {
          status: 403,
          errorStatus: 403,
          errorMessage:
            'This Google Drive file is private. Set sharing to "Anyone with the link" (Viewer).',
        };
      }
      return {
        status: 403,
        errorStatus: 403,
        errorMessage: 'Google Drive redirected to an unsupported address.',
      };
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    let resp: Response;
    try {
      resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers,
      });
    } catch {
      clearTimeout(timer);
      return {
        status: 504,
        errorStatus: 504,
        errorMessage: 'Google Drive took too long to respond. Please try again.',
      };
    }
    clearTimeout(timer);

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location') || '';
      if (!loc) break;
      if (isGoogleLoginUrl(loc)) {
        return {
          status: 403,
          errorStatus: 403,
          errorMessage:
            'This Google Drive file is private. Set sharing to "Anyone with the link" (Viewer).',
        };
      }
      try {
        currentUrl = new URL(loc, currentUrl).toString();
      } catch {
        break;
      }
      continue;
    }

    return { status: resp.status, resp };
  }

  return {
    status: 502,
    errorStatus: 502,
    errorMessage: 'Too many redirects from Google Drive.',
  };
}

function guessAudioContentType(upstreamType: string | null, contentDisposition: string | null): string {
  const ct = (upstreamType || '').split(';')[0].trim().toLowerCase();
  if (ct.startsWith('audio/') || ct === 'video/mp4' || ct === 'application/ogg') {
    return ct;
  }
  const cd = (contentDisposition || '').toLowerCase();
  if (cd.includes('.m4a') || cd.includes('.mp4')) return 'audio/mp4';
  if (cd.includes('.wav')) return 'audio/wav';
  if (cd.includes('.ogg') || cd.includes('.oga')) return 'audio/ogg';
  if (cd.includes('.webm')) return 'audio/webm';
  if (cd.includes('.aac')) return 'audio/aac';
  return 'audio/mpeg';
}

export async function handleDriveAudioRequest(
  req: DriveApiRequest,
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const fileId = getQueryFileId(req);
  if (!DRIVE_ID_RE.test(fileId)) {
    sendJson(res, 400, { error: 'Invalid Google Drive file ID.' });
    return;
  }

  const rawRange =
    typeof req.headers.range === 'string'
      ? req.headers.range
      : Array.isArray(req.headers.range)
        ? req.headers.range[0]
        : undefined;
  const safeRange = clampIncomingRangeHeader(rawRange);

  const reqHeaders: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Accept: 'audio/*,*/*;q=0.8',
    ...(safeRange ? { Range: safeRange } : {}),
  };

  const candidates = [
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(fileId)}`,
  ];

  let finalResp: Response | null = null;
  let lastErrStatus = 502;
  let lastErrMessage = 'Could not load this Google Drive audio file.';

  for (const url of candidates) {
    const attempt = await fetchDriveFollowingAllowedRedirects(url, reqHeaders);
    if (attempt.errorStatus) {
      lastErrStatus = attempt.errorStatus;
      lastErrMessage = attempt.errorMessage || lastErrMessage;
      if (attempt.errorStatus === 403) break;
      continue;
    }
    const resp = attempt.resp;
    if (!resp) continue;

    if (resp.status === 401 || resp.status === 403) {
      lastErrStatus = 403;
      lastErrMessage =
        'This Google Drive file is private. Set sharing to "Anyone with the link" (Viewer).';
      break;
    }
    if (resp.status === 404) {
      lastErrStatus = 404;
      lastErrMessage = 'This Google Drive file was not found or was deleted.';
      break;
    }
    if (resp.status !== 200 && resp.status !== 206) {
      lastErrStatus = resp.status;
      continue;
    }

    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      const html = (await resp.text()).slice(0, 16_000);
      if (/ServiceLogin|Sign in - Google Accounts|accounts\.google\.com/i.test(html)) {
        lastErrStatus = 403;
        lastErrMessage =
          'This Google Drive file is private. Set sharing to "Anyone with the link" (Viewer).';
        break;
      }
      const confirmUrl = extractDriveConfirmUrl(html, fileId);
      if (confirmUrl) {
        const retry = await fetchDriveFollowingAllowedRedirects(confirmUrl, reqHeaders);
        if (retry.resp && (retry.resp.status === 200 || retry.resp.status === 206)) {
          const retryCt = (retry.resp.headers.get('content-type') || '').toLowerCase();
          if (!retryCt.includes('text/html')) {
            finalResp = retry.resp;
            break;
          }
        }
      }
      lastErrStatus = 415;
      lastErrMessage =
        'This Google Drive link returned a web page instead of audio. Make sure it is shared as "Anyone with the link" and is an MP3, M4A, or WAV file.';
      continue;
    }

    finalResp = resp;
    break;
  }

  if (!finalResp) {
    sendJson(res, lastErrStatus, { error: lastErrMessage });
    return;
  }

  const contentLength = Number(finalResp.headers.get('content-length') || '0');
  if (contentLength > MAX_TOTAL_AUDIO_BYTES) {
    sendJson(res, 413, { error: 'Audio file is too large (maximum 50 MB).' });
    return;
  }

  const contentType = guessAudioContentType(
    finalResp.headers.get('content-type'),
    finalResp.headers.get('content-disposition')
  );
  const contentRange = finalResp.headers.get('content-range');

  res.statusCode = finalResp.status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (contentRange) {
    res.setHeader('Content-Range', contentRange);
  }
  if (contentLength > 0) {
    res.setHeader('Content-Length', String(contentLength));
  }

  if (req.method === 'HEAD' || !finalResp.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(finalResp.body as never);
  nodeStream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  nodeStream.pipe(res);
}

export default handleDriveAudioRequest;
