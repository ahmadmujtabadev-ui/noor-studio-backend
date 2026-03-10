import { AI_CONFIG } from '../ai.config.js';

/**
 * Returns a status map of all configured AI providers.
 * Used by the /api/ai/status endpoint.
 */
export function getProviderStatus() {
  return {
    textProvider:         AI_CONFIG.textProvider,
    imageProvider:        AI_CONFIG.imageProvider,
    claudeConfigured:     !!AI_CONFIG.keys.claude,
    bflConfigured:        !!AI_CONFIG.keys.bfl,
    replicateConfigured:  !!AI_CONFIG.keys.replicate,
    geminiConfigured:     !!AI_CONFIG.keys.google,
    nanobananaConfigured: !!AI_CONFIG.keys.nanobanana,
    openaiDisabled:       true,
    routing: {
      'pose-sheet':              'gemini',
      'illustration (no refs)':  'bfl → mock',
      'illustration (with refs)':'replicate → bfl → mock',
      'cover':                   'bfl → nanobanana → mock',
      'portrait':                'bfl → mock',
    },
  };
}
