interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as {
    to?: string;
    subject?: string;
    text?: string;
    html?: string;
  };

  const to = String(body?.to || '').trim();
  const subject = String(body?.subject || 'Heinfinity English Notification').trim();
  const text = String(body?.text || '').trim();

  if (!to || !subject) {
    res.status(400).json({ ok: false, error: 'Missing recipient email (to) or subject.' });
    return;
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) {
    res.status(200).json({
      ok: true,
      status: 'skipped_no_api_key',
      detail: 'RESEND_API_KEY is not configured in environment variables; in-app notification delivered.',
    });
    return;
  }

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || 'Heinfinity English <notifications@heinfinityenglish.com>',
        to: [to],
        subject,
        text: text || subject,
        ...(body?.html ? { html: String(body.html) } : {}),
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      res.status(200).json({
        ok: false,
        status: 'provider_error',
        httpStatus: resp.status,
        detail: errText.slice(0, 300),
      });
      return;
    }

    const data = await resp.json();
    res.status(200).json({ ok: true, status: 'sent', data });
  } catch (err) {
    res.status(200).json({
      ok: false,
      status: 'network_error',
      detail: err instanceof Error ? err.message : 'Failed to send email.',
    });
  }
}
