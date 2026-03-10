import { Project } from '../../../models/Project.js';
import { Character } from '../../../models/Character.js';
import { NotFoundError } from '../../../errors.js';

function normArr(val) {
  if (!val) return [];
  if (Array.isArray(val)) return [...val];
  const keys = Object.keys(val).map(Number).filter(n => !isNaN(n));
  if (!keys.length) return [];
  const arr = [];
  keys.sort((a, b) => a - b).forEach(k => { arr[k] = val[k]; });
  return arr;
}
import { generateImage } from './image.providers.js';

/**
 * High-level image generation for a specific project stage.
 * Auto-fetches character imageUrl and poseSheetUrl from MongoDB.
 * Saves results back to Project.artifacts.
 *
 * @param {{
 *   task: string,
 *   chapterIndex?: number,
 *   projectId: string,
 *   userId: string,
 *   customPrompt?: string,
 *   seed?: number,
 *   style?: string,
 *   traceId?: string,
 * }} params
 */
export async function generateStageImage({ task, chapterIndex = 0, projectId, userId, customPrompt, seed, style, traceId }) {
  const project = await Project.findOne({ _id: projectId, userId });
  if (!project) throw new NotFoundError('Project not found');

  // Build prompt from outline key scene if no custom prompt provided
  const keyScene = project.artifacts?.outline?.chapters?.[chapterIndex]?.keyScene;
  const chTitle  = project.artifacts?.outline?.chapters?.[chapterIndex]?.title;
  const bookTitle = project.artifacts?.outline?.bookTitle || project.title;
  const prompt = customPrompt || buildImagePrompt(task, { bookTitle, chTitle, keyScene, project });

  // Auto-fetch character references from MongoDB
  const references = [];
  if (project.characterIds?.length) {
    const protagonist = await Character.findOne({
      _id: { $in: project.characterIds },
      role: 'protagonist',
    });

    if (task === 'pose-sheet' && protagonist?.imageUrl) {
      references.push(protagonist.imageUrl);
    } else if (task === 'illustration' && chapterIndex > 0) {
      // Use Chapter 1 output as identity reference for consistency
      const ch1IllUrl = project.artifacts?.illustrations?.[0]?.variants?.[0]?.imageUrl;
      if (ch1IllUrl) references.push(ch1IllUrl);
      if (protagonist?.poseSheetUrl) references.push(protagonist.poseSheetUrl);
    } else if (task === 'cover' && protagonist?.imageUrl) {
      references.push(protagonist.imageUrl);
    }
  }

  const trId = traceId || `trace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const result = await generateImage({ task, prompt, references, style, seed, projectId, traceId: trId });

  // Save to artifacts
  const setFields = {};
  if (task === 'illustration') {
    const illustrations = normArr(project.artifacts?.illustrations);
    const existing = illustrations[chapterIndex] || { chapterNumber: chapterIndex + 1, variants: [], selectedVariantIndex: 0 };
    const variantIndex = existing.variants.length;
    existing.variants.push({ variantIndex, imageUrl: result.imageUrl, prompt, seed: seed || null, selected: variantIndex === 0 });
    illustrations[chapterIndex] = existing;
    setFields['artifacts.illustrations'] = illustrations;
  } else if (task === 'cover') {
    setFields['artifacts.cover'] = { ...(project.artifacts?.cover || {}), frontUrl: result.imageUrl, prompt };
  }
  // portrait is saved to Character model directly, not project

  if (Object.keys(setFields).length) {
    await Project.findByIdAndUpdate(projectId, { $set: setFields });
  }

  return { ...result, traceId: trId };
}

function buildImagePrompt(task, { bookTitle, chTitle, keyScene, project }) {
  const universe = project.universeId;
  const base = task === 'cover'
    ? `Children's book cover for "${bookTitle}". Main character in garden, morning light, portrait orientation.`
    : `Children's book illustration for "${bookTitle}", ${chTitle || ''}. Scene: ${keyScene || 'character in a garden'}.`;
  return base;
}
