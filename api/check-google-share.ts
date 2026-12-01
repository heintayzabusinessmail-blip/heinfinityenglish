interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
}

async function handleCheckGoogleShare(rawUrl: string) {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return {
      isGoogleUrl: false,
      isPublic: true,
      status: 'empty' as const,
      embedUrl: '',
    };
  }

  const isGoogle =
    /docs\.google\.com\/(presentation|document|spreadsheets|forms)\//i.test(trimmed) ||
    /drive\.google\.com\/(file\/d\/|open\?id=|uc\?)/i.test(trimmed);

  if (!isGoogle) {
    return {
      isGoogleUrl: false,
      isPublic: true,
      status: 'non_google' as const,
      embedUrl: trimmed,
    };
  }

  let checkUrl = trimmed;
  let embedUrl = trimmed;

  const presPubMatch = trimmed.match(/docs\.google\.com\/presentation\/d\/e\/([a-zA-Z0-9_-]+)/i);
  const presMatch = trimmed.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
  const docMatch = trimmed.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
  const driveFileMatch =
    trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
    trimmed.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);

  if (presPubMatch) {
    const pubId = presPubMatch[1];
    embedUrl = `https://docs.google.com/presentation/d/e/${pubId}/embed?start=false&loop=false&delayms=3000`;
    checkUrl = embedUrl;
  } else if (presMatch) {
    const docId = presMatch[1];
    embedUrl = `https://docs.google.com/presentation/d/${docId}/embed?start=false&loop=false&delayms=3000`;
    checkUrl = embedUrl;
  } else if (docMatch) {
    const docId = docMatch[1];
    embedUrl = `https://docs.google.com/document/d/${docId}/preview`;
    checkUrl = embedUrl;
  } else if (driveFileMatch) {
    const fileId = driveFileMatch[1];
    embedUrl = `https://drive.google.com/file/d/${fileId}/preview`;
    checkUrl = embedUrl;
  }

  try {
    let currentUrl = checkUrl;
    for (let hop = 0; hop < 3; hop += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });
      clearTimeout(timer);

      if (resp.status === 401 || resp.status === 403) {
        return {
          isGoogleUrl: true,
          isPublic: false,
          status: 'private' as const,
          httpStatus: resp.status,
          embedUrl,
        };
      }

      if (resp.status === 404) {
        return {
          isGoogleUrl: true,
          isPublic: false,
          status: 'not_found' as const,
          httpStatus: resp.status,
          embedUrl,
        };
      }

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location') || '';
        if (/accounts\.google\.com|ServiceLogin|InteractiveLogin|AccountChooser/i.test(loc)) {
          return {
            isGoogleUrl: true,
            isPublic: false,
            status: 'private' as const,
            httpStatus: resp.status,
            embedUrl,
          };
        }
        if (loc.startsWith('http')) {
          currentUrl = loc;
          continue;
        }
        break;
      }

      if (resp.status === 200) {
        const snippet = (await resp.text()).slice(0, 4000);
        if (
          /accounts\.google\.com\/ServiceLogin|<title>\s*Sign in\s*-\s*Google Accounts/i.test(
            snippet
          )
        ) {
          return {
            isGoogleUrl: true,
            isPublic: false,
            status: 'private' as const,
            httpStatus: 200,
            embedUrl,
          };
        }
        return {
          isGoogleUrl: true,
          isPublic: true,
          status: 'public' as const,
          httpStatus: 200,
          embedUrl,
        };
      }
      break;
    }

    return {
      isGoogleUrl: true,
      isPublic: true,
      status: 'public' as const,
      embedUrl,
    };
  } catch {
    return {
      isGoogleUrl: true,
      isPublic: true,
      status: 'unknown' as const,
      embedUrl,
    };
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const queryUrl =
    typeof req.query?.url === 'string'
      ? req.query.url
      : Array.isArray(req.query?.url)
        ? req.query.url[0] || ''
        : '';
  const parsedBody =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body);
          } catch {
            return {};
          }
        })()
      : (req.body as { url?: string } | undefined);
  const url = queryUrl || (typeof parsedBody?.url === 'string' ? parsedBody.url : '');
  const result = await handleCheckGoogleShare(url);
  res.status(200).json(result);
}
