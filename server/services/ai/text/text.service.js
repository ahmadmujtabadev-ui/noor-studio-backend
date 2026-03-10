import { Project } from '../../../models/Project.js';

// Normalise Mongoose Mixed "array-as-object" { '0': v, '1': v } → real array
function normArr(val) {
  if (!val) return [];
  if (Array.isArray(val)) return [...val];
  const keys = Object.keys(val).map(Number).filter(n => !isNaN(n));
  if (!keys.length) return [];
  const arr = [];
  keys.sort((a, b) => a - b).forEach(k => { arr[k] = val[k]; });
  return arr;
}
import { Universe } from '../../../models/Universe.js';
import { Character } from '../../../models/Character.js';
import { KnowledgeBase } from '../../../models/KnowledgeBase.js';
import { NotFoundError } from '../../../errors.js';
import { generateText } from './text.providers.js';
import { AI_TOKEN_BUDGETS, estimateTokens } from '../policies/tokenBudget.js';

// ─── Context Builder ─────────────────────────────────────────────────────────

/**
 * Fetch all MongoDB documents needed for prompt assembly.
 * @param {string} projectId
 * @param {string} userId
 * @returns {Promise<import('../ai.types.js').UniverseContext>}
 */
export async function buildUniverseContext(projectId, userId) {
  const project = await Project.findOne({ _id: projectId, userId });
  if (!project) throw new NotFoundError('Project not found');

  const universe   = project.universeId ? await Universe.findById(project.universeId) : null;
  const characters = project.characterIds?.length
    ? await Character.find({ _id: { $in: project.characterIds } })
    : [];
  const kb = universe ? await KnowledgeBase.findOne({ universeId: universe._id, userId }) : null;

  return { project, universe, characters, kb };
}

// ─── Prompt Builders ─────────────────────────────────────────────────────────

function universeBlock(universe) {
  if (!universe) return '';
  const rules = universe.islamicRules || {};
  return `
UNIVERSE: ${universe.name}
Series Bible: ${universe.seriesBible || 'N/A'}
Art Style: ${universe.artStyle}
Color Palette: ${(universe.colorPalette || []).join(', ') || 'N/A'}
Islamic Rules: Hijab always=${rules.hijabAlways}, No music=${rules.noMusic}, Custom: ${rules.customRules || 'none'}`.trim();
}

function charactersBlock(characters) {
  if (!characters?.length) return '';
  return characters.map(c => {
    const vd = c.visualDNA || {};
    return `CHARACTER: ${c.name} (${c.role}, ${c.ageRange || 'unknown age'})
Traits: ${(c.traits || []).join(', ')}
Speaking style: ${c.speakingStyle || 'N/A'}
Visual DNA: skin=${vd.skinTone}, eyes=${vd.eyeColor}, face=${vd.faceShape}, hair/hijab=${vd.hairOrHijab}
Outfit: ${vd.outfitRules || 'N/A'} | Accessories: ${vd.accessories || 'none'}`;
  }).join('\n\n');
}

function kbBlock(kb) {
  if (!kb) return '';
  const duas = (kb.duas || []).map(d => `  • ${d.transliteration} — ${d.meaning}`).join('\n');
  const vocab = (kb.vocabulary || []).map(v => `  • ${v.word}: ${v.definition}`).join('\n');
  return `
KNOWLEDGE BASE: ${kb.name}
Islamic Values: ${(kb.islamicValues || []).join(', ')}
Duas:\n${duas || '  (none)'}
Vocabulary:\n${vocab || '  (none)'}
Illustration Rules: ${(kb.illustrationRules || []).join('; ') || 'N/A'}
Avoid Topics: ${(kb.avoidTopics || []).join(', ') || 'none'}
Custom Rules: ${kb.customRules || 'none'}`.trim();
}

// ─── Stage Prompt Factories ──────────────────────────────────────────────────

function buildOutlinePrompt(ctx) {
  const { project, universe, characters, kb } = ctx;
  const system = `You are an expert Islamic children's book author and curriculum designer.
Always output valid JSON only. No markdown fences, no preamble.
${universeBlock(universe)}
${kbBlock(kb)}`;

  const prompt = `Create a ${project.chapterCount}-chapter book outline for:

Title: "${project.title}"
Age Range: ${project.ageRange || '6-8 years'}
Learning Objective: ${project.learningObjective || 'Islamic values'}
Template: ${project.template}
Author: ${project.authorName || 'NoorStudio'}

${charactersBlock(characters)}

Return JSON with this exact shape:
{
  "bookTitle": string,
  "moral": string,
  "chapters": [
    { "title": string, "goal": string, "keyScene": string, "duaHint": string }
  ]
}`;

  return { system, prompt };
}

function buildChapterPrompt(ctx, chapterIndex) {
  const { project, universe, characters, kb } = ctx;
  const outline = project.artifacts?.outline;
  const chapterOutline = outline?.chapters?.[chapterIndex];

  const system = `You are an expert Islamic children's book author.
Write warm, engaging prose for ages ${project.ageRange || '6-8'}.
Always output valid JSON only. No markdown fences, no preamble.
${universeBlock(universe)}
${kbBlock(kb)}`;

  const prompt = `Write Chapter ${chapterIndex + 1} of "${project.title}".

Chapter outline:
- Title: ${chapterOutline?.title || `Chapter ${chapterIndex + 1}`}
- Goal: ${chapterOutline?.goal || ''}
- Key Scene: ${chapterOutline?.keyScene || ''}
- Dua Hint: ${chapterOutline?.duaHint || ''}

${charactersBlock(characters)}

Return JSON:
{
  "chapterNumber": ${chapterIndex + 1},
  "chapterTitle": string,
  "text": string,
  "vocabularyNotes": string[],
  "islamicAdabChecks": string[]
}`;

  return { system, prompt };
}

function buildHumanizePrompt(ctx, chapterIndex) {
  const { project, kb } = ctx;
  // normArr handles both real-array and { '0': v } object storage
  const chaptersArr = normArr(project.artifacts?.chapters);
  const chapter = chaptersArr[chapterIndex];
  const avoidTopics = (kb?.avoidTopics || []).join(', ') || 'none';

  const system = `You are a children's book editor specialising in Islamic content for ages ${project.ageRange || '6-8'}.
Improve naturalness, read-aloud rhythm, and age-appropriateness.
Check for any content matching avoid-topics list.
Output valid JSON only. No markdown fences.`;

  const prompt = `Polish this chapter text. Improve dialogue, sentence rhythm, and vocabulary for young readers.

Chapter: ${chapter?.chapterTitle || `Chapter ${chapterIndex + 1}`}
Text:
${chapter?.text || ''}

Topics to AVOID: ${avoidTopics}

Return JSON:
{
  "chapterNumber": ${chapterIndex + 1},
  "chapterTitle": string,
  "text": string,
  "changesMade": string[]
}`;

  return { system, prompt };
}

// ─── Main Service Entry ──────────────────────────────────────────────────────

const STAGE_BUILDERS = {
  outline:  (ctx) => buildOutlinePrompt(ctx),
  chapter:  (ctx, idx) => buildChapterPrompt(ctx, idx),
  humanize: (ctx, idx) => buildHumanizePrompt(ctx, idx),
};

/**
 * High-level text generation with server-side context building.
 * Automatically saves results to Project.artifacts.
 *
 * @param {{ stage: string, projectId: string, userId: string, chapterIndex?: number }} params
 * @returns {Promise<{ result: any, usage: object, provider: string }>}
 */
export async function generateStageText({ stage, projectId, userId, chapterIndex = 0 }) {
  const ctx = await buildUniverseContext(projectId, userId);
  const budget = AI_TOKEN_BUDGETS[stage] || AI_TOKEN_BUDGETS.chapter;

  const builder = STAGE_BUILDERS[stage];
  if (!builder) throw new Error(`Unknown stage: ${stage}`);

  const { system, prompt } = builder(ctx, chapterIndex);

  const promptTokens = estimateTokens(system + prompt);
  if (promptTokens > budget.maxPromptTokens) {
    throw Object.assign(new Error(`Prompt too large for stage ${stage}`), { code: 'AI_TOKEN_BUDGET_EXCEEDED' });
  }

  const aiRes = await generateText({ system, prompt, maxOutputTokens: budget.maxOutputTokens, stage });

  // Parse & save to artifacts
  let parsed;
  try {
    parsed = JSON.parse(aiRes.text);
  } catch {
    parsed = { raw: aiRes.text };
  }

  // Build update — always write arrays as full arrays (not dot-notation paths)
  // to prevent Mongoose Mixed from storing { '0': v } objects instead of [v].
  const freshProject = await Project.findById(projectId);
  const setFields = {};
  let newStage = stage;

  if (stage === 'outline') {
    setFields['artifacts.outline'] = parsed;
    newStage = 'outline';
  } else if (stage === 'chapter') {
    const chapters = normArr(freshProject.artifacts?.chapters);
    chapters[chapterIndex] = parsed;
    setFields['artifacts.chapters'] = chapters;
    newStage = 'chapters';
  } else if (stage === 'humanize') {
    const humanized = normArr(freshProject.artifacts?.humanized);
    humanized[chapterIndex] = parsed;
    setFields['artifacts.humanized'] = humanized;
    newStage = 'humanized';
  }

  setFields.currentStage = newStage;
  setFields[`aiUsage.stages.${stage}`] = {
    inputTokens: aiRes.usage?.inputTokens,
    outputTokens: aiRes.usage?.outputTokens,
    updatedAt: new Date(),
  };

  await Project.findByIdAndUpdate(projectId, {
    $set: setFields,
    $inc: {
      'aiUsage.totalInputTokens':  aiRes.usage?.inputTokens  || 0,
      'aiUsage.totalOutputTokens': aiRes.usage?.outputTokens || 0,
    },
  });

  return { result: parsed, usage: aiRes.usage, provider: aiRes.provider };
}
