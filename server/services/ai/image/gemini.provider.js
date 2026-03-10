import { AI_CONFIG } from '../ai.config.js';
import { fetchWithTimeout } from '../utils/fetchWithTimeout.js';
import { AIProviderError } from '../../../errors.js';

const GEMINI_IMAGE_URL = 'https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-001:predict';

/**
 * Gemini Imagen — ONLY for pose sheet generation (multi-pose grid from reference).
 * @param {import('../ai.types.js').ImageRequest & { traceId: string }} req
 * @param {number} [retry]
 * @returns {Promise<import('../ai.types.js').ImageResponse>}
 */
export async function geminiGenerate(req, retry = 0) {
  if (!AI_CONFIG.keys.google) throw new AIProviderError('GOOGLE_API_KEY not configured', 'gemini');

  const referenceUrl = req.references?.[0];
  let referenceBase64 = null;

  // Fetch reference image as base64 if provided
  if (referenceUrl) {
    try {
      const imgRes = await fetchWithTimeout(referenceUrl, {}, 15000);
      const buf = await imgRes.arrayBuffer();
      referenceBase64 = Buffer.from(buf).toString('base64');
    } catch {
      console.warn('[Gemini] Could not fetch reference image, proceeding without it');
    }
  }

  const parts = [];
  if (referenceBase64) {
    parts.push({ inlineData: { mimeType: 'image/png', data: referenceBase64 } });
  }
  parts.push({ text: req.prompt });

  try {
    const start = Date.now();
    const res = await fetchWithTimeout(`${GEMINI_IMAGE_URL}?key=${AI_CONFIG.keys.google}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: [{ prompt: req.prompt, ...(referenceBase64 && { referenceImage: { referenceType: 'STYLE', referenceImage: { bytesBase64Encoded: referenceBase64 } } }) }],
        parameters: { sampleCount: 1, aspectRatio: '1:1' },
      }),
    }, 60000);

    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      throw new AIProviderError(`Gemini error ${res.status}: ${JSON.stringify(e)}`, 'gemini');
    }

    const data = await res.json();
    const b64 = data.predictions?.[0]?.bytesBase64Encoded;
    if (!b64) throw new AIProviderError('No image in Gemini response', 'gemini');

    const imageUrl = `data:image/png;base64,${b64}`;

    return {
      imageUrl,
      provider: 'gemini',
      providerMeta: { model: 'imagen-3.0', processingTime: Date.now() - start },
    };
  } catch (err) {
    if (retry < AI_CONFIG.maxRetries) {
      await sleep(Math.pow(2, retry) * 1000);
      return geminiGenerate(req, retry + 1);
    }
    throw err instanceof AIProviderError ? err : new AIProviderError(err.message, 'gemini');
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
