export interface ImageHostConfig {
  enabled: boolean;
  mode: 'picgo' | 'custom';
  endpoint: string;
  token?: string;
  fieldName?: string;
  responsePath?: string;
}

export interface ImageHostUploadResult {
  uploaded: boolean;
  url?: string;
  error?: string;
}

function readJsonPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath.trim()) return undefined;
  const parts = dotPath
    .split('.')
    .map((p) => p.trim())
    .filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (Number.isNaN(idx)) return undefined;
      cur = cur[idx];
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function extractUrlFromPayload(payload: unknown, customPath?: string): string | null {
  if (typeof payload === 'string' && /^https?:\/\//i.test(payload.trim())) {
    return payload.trim();
  }
  if (!payload || typeof payload !== 'object') return null;

  const candidatePaths = [
    ...(customPath ? [customPath] : []),
    'result.0',
    'data.url',
    'data.links.url',
    'data.0.url',
    'url',
    'link',
    'src',
  ];

  for (const p of candidatePaths) {
    const val = readJsonPath(payload, p);
    if (typeof val === 'string' && /^https?:\/\//i.test(val.trim())) {
      return val.trim();
    }
  }
  return null;
}

/**
 * Uploads an image file to a configured external image host (PicGo local server or custom multipart webhook).
 */
export async function uploadImageToHost(
  file: File,
  config: ImageHostConfig
): Promise<ImageHostUploadResult> {
  if (!config.enabled) {
    return { uploaded: false };
  }

  const endpoint = (
    config.endpoint?.trim() ||
    (config.mode === 'picgo' ? 'http://127.0.0.1:36677/upload' : '')
  ).trim();

  if (!/^https?:\/\//i.test(endpoint)) {
    return { uploaded: false, error: '图床上传地址无效（需以 http:// 或 https:// 开头）' };
  }

  try {
    const formData = new FormData();
    const fieldName = (config.fieldName || (config.mode === 'picgo' ? 'list' : 'file')).trim();
    formData.append(fieldName, file, file.name || `image-${Date.now()}.png`);

    const headers: Record<string, string> = {};
    if (config.token?.trim()) {
      headers.Authorization = config.token.trim().startsWith('Bearer ')
        ? config.token.trim()
        : `Bearer ${config.token.trim()}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      return { uploaded: false, error: `图床返回错误 HTTP ${response.status}` };
    }

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text();
    const url = extractUrlFromPayload(data, config.responsePath);
    if (!url) {
      return { uploaded: false, error: '图床响应中未找到有效的图片 URL，请检查响应字段路径' };
    }
    return { uploaded: true, url };
  } catch (err) {
    const message = err instanceof Error ? err.message : '网络请求失败';
    return { uploaded: false, error: `图床上传失败：${message}` };
  }
}
