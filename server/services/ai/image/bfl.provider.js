import { AI_CONFIG } from '../ai.config.js';
import { fetchWithTimeout } from '../utils/fetchWithTimeout.js';
import { AIProviderError } from '../../../errors.js';

const BFL_BASE = 'https://api.bfl.ml';

/**
 * BFL FLUX.2 Klein — text-to-image (anchor images & covers).
 * NO reference image support here; use Replicate for img2img.
 * @param {import('../ai.types.js').ImageRequest & { traceId: string }} req
 * @param {number} [retry]
 * @returns {Promise<import('../ai.types.js').ImageResponse>}
 */
export async function bflGenerate(req, retry = 0) {
  if (!AI_CONFIG.keys.bfl) throw new AIProviderError('BFL_API_KEY not configured', 'bfl');

  const body = {
    prompt: req.prompt,
    width:  req.width  || 1024,
    height: req.height || 1024,
    steps:  req.task === 'cover' ? 35 : 30,
    guidance: req.task === 'cover' ? 8.5 : 7.5,
    safety_tolerance: 2,
    ...(req.seed && { seed: req.seed }),
    ...(req.references?.[0] && { image: req.references[0] }),
  };

  try {
    // Step 1 — Submit job
    const submitRes = await fetchWithTimeout(`${BFL_BASE}/v1/flux-pro-1.1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-key': AI_CONFIG.keys.bfl },
      body: JSON.stringify(body),
    }, 30000);

    if (!submitRes.ok) {
      const e = await submitRes.json().catch(() => ({}));
      throw new AIProviderError(`BFL submit error ${submitRes.status}: ${e.message || submitRes.statusText}`, 'bfl');
    }

    const { id: jobId } = await submitRes.json();

    // Step 2 — Poll for result
    const start = Date.now();
    while (Date.now() - start < 120_000) {
      await sleep(3000);
      const pollRes = await fetchWithTimeout(`${BFL_BASE}/v1/get_result?id=${jobId}`, {
        headers: { 'x-key': AI_CONFIG.keys.bfl },
      }, 10000);

      const data = await pollRes.json();
      if (data.status === 'Ready') {
        return {
          imageUrl: data.result?.sample,
          provider: 'bfl',
          providerMeta: { jobId, seed: data.result?.seed, model: 'flux-pro-1.1', processingTime: Date.now() - start },
        };
      }
      if (data.status === 'Error' || data.status === 'Failed') {
        throw new AIProviderError(`BFL job failed: ${data.status}`, 'bfl');
      }
    }
    throw new AIProviderError('BFL job timed out after 120s', 'bfl');
  } catch (err) {
    if (retry < AI_CONFIG.maxRetries) {
      await sleep(Math.pow(2, retry) * 1000);
      return bflGenerate(req, retry + 1);
    }
    throw err instanceof AIProviderError ? err : new AIProviderError(err.message, 'bfl');
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
