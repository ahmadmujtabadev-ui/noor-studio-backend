import { Router } from 'express';
import { generateImage } from '../../services/ai/image/image.providers.js';
import { generateStageImage } from '../../services/ai/image/image.service.js';
import { checkImageLimit } from '../../services/ai/policies/imageLimits.js';
import { STAGE_CREDIT_COSTS } from '../../services/ai/ai.billing.js';
import { deductCredits } from '../../middleware/credits.js';
import { logAIUsage } from '../../services/ai/ai.telemetry.js';
import { ValidationError } from '../../errors.js';
import { estimateTokens } from '../../services/ai/policies/tokenBudget.js';

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/ai/image/generate
// Server-side image generation — auto-fetches character refs from MongoDB.
// Recommended for illustration and cover stages.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/generate', async (req, res, next) => {
  const { task, chapterIndex = 0, projectId, customPrompt, seed, style, traceId } = req.body;

  if (!task || !projectId) return next(new ValidationError('task and projectId are required'));

  const stageMap = { illustration: 'illustrations', cover: 'cover', portrait: 'portrait', 'pose-sheet': 'poseSheet' };
  const creditStage = stageMap[task] || 'illustrations';
  const cost = STAGE_CREDIT_COSTS[creditStage] ?? 4;

  if (req.user.credits < cost) {
    return res.status(402).json({ error: { code: 'INSUFFICIENT_CREDITS', message: `Need ${cost} credits` } });
  }

  const start = Date.now();
  try {
    const result = await generateStageImage({
      task, chapterIndex: parseInt(chapterIndex, 10), projectId,
      userId: req.user._id.toString(), customPrompt, seed, style, traceId,
    });

    await deductCredits(req.user._id, cost, `AI Image: ${task}`, 'project', projectId);

    logAIUsage({
      userId: req.user._id, projectId, provider: result.provider, stage: creditStage,
      requestType: 'image', creditsCharged: cost, success: true,
      durationMs: Date.now() - start,
    });

    res.json(result);
  } catch (err) {
    logAIUsage({
      userId: req.user._id, projectId, provider: 'unknown', stage: task,
      requestType: 'image', creditsCharged: 0, success: false, errorCode: err.code,
    });
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/ai/image
// Raw image endpoint — caller supplies all parameters including references.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/', async (req, res, next) => {
  const { task, prompt, references, style, width, height, count = 1, seed, referenceStrength, projectId, attemptId, traceId } = req.body;

  if (!prompt) return next(new ValidationError('prompt is required'));
  if (!task)   return next(new ValidationError('task is required'));

  const { ok, limit } = checkImageLimit(task, count);
  if (!ok) {
    return res.status(400).json({ error: { code: 'IMAGE_LIMIT_EXCEEDED', message: `Max ${limit} images for ${task}` } });
  }

  const stageMap = { illustration: 'illustrations', cover: 'cover', portrait: 'portrait', 'pose-sheet': 'poseSheet' };
  const creditStage = stageMap[task] || 'illustrations';
  const cost = STAGE_CREDIT_COSTS[creditStage] ?? 4;

  if (req.user.credits < cost) {
    return res.status(402).json({ error: { code: 'INSUFFICIENT_CREDITS', message: `Need ${cost} credits` } });
  }

  const trId = traceId || `trace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const start = Date.now();

  try {
    const result = await generateImage({ task, prompt, references, style, width, height, count, seed, referenceStrength, projectId, traceId: trId });

    await deductCredits(req.user._id, cost, `AI Image: ${task}`, 'project', projectId);

    logAIUsage({
      userId: req.user._id, projectId, provider: result.provider, stage: creditStage,
      requestType: 'image',
      tokensIn: estimateTokens(prompt),
      creditsCharged: cost, success: true,
      durationMs: Date.now() - start,
      metadata: { attemptId, task, traceId: trId },
    });

    res.json(result);
  } catch (err) {
    logAIUsage({
      userId: req.user._id, projectId, provider: 'unknown', stage: task,
      requestType: 'image', creditsCharged: 0, success: false, errorCode: err.code,
      metadata: { attemptId },
    });
    next(err);
  }
});

export default router;
