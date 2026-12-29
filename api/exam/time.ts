interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader?: (name: string, value: string) => void;
  json: (body: unknown) => void;
}

/**
 * Authoritative server clock endpoint for the Exam Portal.
 * Uses zero Firebase Admin SDK calls (works on Starter Tier).
 * Real time-limit enforcement is handled in firestore.rules with request.time.
 */
export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  }
  const nowMs = Date.now();
  res.status(200).json({
    ok: true,
    nowMs,
    iso: new Date(nowMs).toISOString(),
  });
}
