import Replicate from 'replicate';
import { AI_CONFIG, getServerBaseUrl } from '../ai.config.js';
import { buildStyleEnhancedPrompt } from '../utils/stylePrompt.js';
import { AIProviderError } from '../../../errors.js';

// FLUX Pulid for character-consistent img2img
const MODEL = 'zsxkib/flux-pulid:8baa7ef2255075b46f4d91cd238c21d31181b3e6e64d1e3c7f8e4b4f2c5f0d77';

let _client = null;
function getClient() {
  if (!AI_CONFIG.keys.replicate) throw new AIProviderError('REPLICATE_API_TOKEN not configured', 'replicate');
  if (!_client) _client = new Replicate({ auth: AI_CONFIG.keys.replicate });
  return _client;
}

function toAbsoluteUrl(url) {
  if (!url || !url.startsWith('/')) return url;
  return `${getServerBaseUrl()}${url}`;
}

/**
 * Replicate img2img — for illustration Chapters 2–N using Ch1 as identity reference.
 * @param {import('../ai.types.js').ImageRequest & { traceId: string }} req
 * @param {number} [retry]
 * @returns {Promise<import('../ai.types.js').ImageResponse>}
 */
export async function replicateGenerate(req, retry = 0) {
  const client = getClient();

  const defaultSize = req.task === 'cover' ? { width: 1024, height: 1536 } : { width: 1024, height: 768 };
  const width  = req.width  || defaultSize.width;
  const height = req.height || defaultSize.height;

  const negPrompt = req.task === 'cover'
    ? 'text, words, letters, numbers, watermark, blurry, distorted, low quality, deformed, revealing clothing'
    : 'different face, changed appearance, wrong skin tone, missing hijab, text, watermark, blurry, distorted, deformed, revealing clothing';

  const characterRef = toAbsoluteUrl(req.references?.[0]);
  const styledPrompt = buildStyleEnhancedPrompt(req.prompt, req.style || 'pixar-3d');

  try {
    const start = Date.now();
    const output = await client.run(MODEL, {
      input: {
        prompt: styledPrompt,
        negative_prompt: negPrompt,
        width,
        height,
        num_outputs: req.count || 1,
        guidance_scale: req.task === 'cover' ? 8.5 : 7.5,
        num_inference_steps: req.task === 'cover' ? 35 : 30,
        ...(characterRef && { id_image: characterRef, id_weight: req.referenceStrength || 0.8 }),
        ...(req.seed && { seed: req.seed }),
      },
    });

    const imageUrl = Array.isArray(output) ? output[0] : output;

    return {
      imageUrl: String(imageUrl),
      provider: 'replicate',
      providerMeta: {
        model: MODEL,
        processingTime: Date.now() - start,
        characterReference: characterRef ? 'used' : 'none',
      },
    };
  } catch (err) {
    if (retry < AI_CONFIG.maxRetries) {
      await sleep(Math.pow(2, retry) * 1000);
      return replicateGenerate(req, retry + 1);
    }
    throw new AIProviderError(err.message, 'replicate');
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
