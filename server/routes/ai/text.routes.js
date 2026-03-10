import { Router } from 'express';
import { generateText } from '../../services/ai/text/text.providers.js';
import { generateStageText } from '../../services/ai/text/text.service.js';
import { AI_TOKEN_BUDGETS, estimateTokens } from '../../services/ai/policies/tokenBudget.js';
import { requireCredits, deductCredits } from '../../middleware/credits.js';
import { logAIUsage } from '../../services/ai/ai.telemetry.js';
import { STAGE_CREDIT_COSTS } from '../../services/ai/ai.billing.js';
import { ValidationError } from '../../errors.js';

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/ai/generate
// Server-side context builder — recommended for all production use.
// Fetches Universe + Characters + KnowledgeBase from MongoDB, builds prompts,
// calls AI, and saves artifacts atomically.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/generate', async (req, res, next) => {
  const { stage, projectId, chapterIndex = 0 } = req.body;

  if (!stage || !projectId) {
    return next(new ValidationError('stage and projectId are required'));
  }

  const cost = STAGE_CREDIT_COSTS[stage] ?? 1;
  if (req.user.credits < cost) {
    return res.status(402).json({ error: { code: 'INSUFFICIENT_CREDITS', message: `Need ${cost} credits, have ${req.user.credits}` } });
  }

  const start = Date.now();
  try {
    const { result, usage, provider } = await generateStageText({
      stage, projectId, userId: req.user._id.toString(), chapterIndex: parseInt(chapterIndex, 10),
    });

    await deductCredits(req.user._id, cost, `AI Stage: ${stage}`, 'project', projectId);

    logAIUsage({
      userId: req.user._id, projectId, provider, stage,
      requestType: 'text',
      tokensIn:  usage?.inputTokens,
      tokensOut: usage?.outputTokens,
      creditsCharged: cost,
      success: true,
      durationMs: Date.now() - start,
    });

    res.json({ result, usage, provider, creditsCharged: cost });
  } catch (err) {
    logAIUsage({
      userId: req.user._id, projectId, provider: 'unknown', stage,
      requestType: 'text', creditsCharged: 0, success: false,
      errorCode: err.code || 'GENERATE_FAILED',
    });
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/ai/text
// Raw text endpoint — caller supplies system + prompt.
// Used by advanced flows or direct integrations.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/text', async (req, res, next) => {
  const { system, prompt, maxOutputTokens, stage = 'outline', projectId, attemptId } = req.body;

  if (!prompt || !system) return next(new ValidationError('prompt and system are required'));

  const budget = AI_TOKEN_BUDGETS[stage];
  const promptTokens = estimateTokens(system + prompt);

  if (budget && promptTokens > budget.maxPromptTokens) {
    return res.status(400).json({
      error: { code: 'AI_TOKEN_BUDGET_EXCEEDED', message: `Prompt too large for ${stage}: ${promptTokens} > ${budget.maxPromptTokens} tokens` },
    });
  }

  const maxOut = Math.min(maxOutputTokens || 1000, budget?.maxOutputTokens || 2000);
  const cost   = STAGE_CREDIT_COSTS[stage] ?? 1;

  if (req.user.credits < cost) {
    return res.status(402).json({ error: { code: 'INSUFFICIENT_CREDITS', message: `Need ${cost} credits` } });
  }

  const start = Date.now();
  try {
    const aiRes = await generateText({ system, prompt, maxOutputTokens: maxOut, stage });

    await deductCredits(req.user._id, cost, `AI Text: ${stage}`, 'project', projectId);

    logAIUsage({
      userId: req.user._id, projectId, provider: aiRes.provider, stage,
      requestType: 'text',
      tokensIn:  aiRes.usage?.inputTokens  || promptTokens,
      tokensOut: aiRes.usage?.outputTokens,
      creditsCharged: cost,
      success: true,
      durationMs: Date.now() - start,
      metadata: { attemptId },
    });

    res.json(aiRes);
  } catch (err) {
    logAIUsage({
      userId: req.user._id, projectId, provider: 'unknown', stage,
      requestType: 'text', creditsCharged: 0, success: false,
      errorCode: err.code || 'TEXT_GENERATION_FAILED',
      metadata: { attemptId },
    });
    next(err);
  }
});

export default router;
