import { AI_CONFIG } from '../ai.config.js';
import { bflGenerate } from './bfl.provider.js';
import { replicateGenerate } from './replicate.provider.js';
import { geminiGenerate } from './gemini.provider.js';
import { nanobananaGenerate } from './nanobanana.provider.js';
import { mockImageGenerate } from './mockImage.provider.js';
import { claudeLocalGenerate } from './claudeLocal.provider.js';

/**
 * Route to the correct image provider.
 *
 * ROUTING RULES (in priority order):
 *  1. task === 'pose-sheet'                → Gemini  (multi-pose grid from portrait reference)
 *  2. task === 'illustration' && hasRefs   → Replicate (img2img character consistency, Ch 2–N)
 *  3. task === 'illustration' (no refs)    → BFL FLUX  (anchor image, Ch 1)
 *  4. task === 'cover'                     → BFL FLUX  (text-to-image, portrait ref optional)
 *  5. task === 'portrait'                  → BFL FLUX  (text-to-image character portrait)
 *  6. fallback                             → mock/claude-local
 *
 * @param {import('../ai.types.js').ImageRequest & { traceId: string }} req
 * @returns {Promise<import('../ai.types.js').ImageResponse>}
 */
export async function generateImage(req) {
  const hasRefs = Array.isArray(req.references) && req.references.length > 0;

  // Pose sheets — Gemini only
  if (req.task === 'pose-sheet') {
    if (AI_CONFIG.keys.google) return geminiGenerate(req);
    throw Object.assign(new Error('GOOGLE_API_KEY required for pose-sheet generation'), { code: 'GEMINI_NOT_CONFIGURED' });
  }

  // Chapter illustration with identity reference — Replicate img2img
  if (req.task === 'illustration' && hasRefs) {
    if (AI_CONFIG.keys.replicate) return replicateGenerate(req);
    // Graceful fallback order
    if (AI_CONFIG.keys.bfl) return bflGenerate(req);
  }

  // Anchor illustration, cover, portrait — BFL FLUX text-to-image
  if (AI_CONFIG.keys.bfl) return bflGenerate(req);

  // NanaBanana fallback
  if (AI_CONFIG.keys.nanobanana) return nanobananaGenerate(req);

  // Local fallback (dev)
  return mockImageGenerate(req);
}
