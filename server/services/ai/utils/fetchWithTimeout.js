import { AI_CONFIG } from '../ai.config.js';

/**
 * fetch() wrapper that aborts after timeoutMs.
 * @param {string} url
 * @param {RequestInit} options
 * @param {number} [timeoutMs]
 */
export async function fetchWithTimeout(url, options, timeoutMs = AI_CONFIG.timeoutMs) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}
