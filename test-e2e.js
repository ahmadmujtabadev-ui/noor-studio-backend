#!/usr/bin/env node
/**
 * NoorStudio End-to-End API Test
 * Tests the full 7-stage pipeline for one user.
 *
 * Usage:
 *   node test-e2e.js                          # uses localhost:3001
 *   BASE_URL=https://your-app.railway.app node test-e2e.js
 */

const BASE = process.env.BASE_URL || 'http://localhost:3001';

let TOKEN = '';
let userId, universeId, characterId, kbId, projectId;

// ─── Helpers ─────────────────────────────────────────────────────────────────

const c = {
  green:  s => `\x1b[32m${s}\x1b[0m`,
  red:    s => `\x1b[31m${s}\x1b[0m`,
  yellow: s => `\x1b[33m${s}\x1b[0m`,
  cyan:   s => `\x1b[36m${s}\x1b[0m`,
  bold:   s => `\x1b[1m${s}\x1b[0m`,
};

let passed = 0, failed = 0;

async function req(method, path, body, auth = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && TOKEN) headers['Authorization'] = `Bearer ${TOKEN}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function check(label, condition, info = '') {
  if (condition) {
    console.log(c.green(`  ✓ ${label}`) + (info ? c.yellow(` — ${info}`) : ''));
    passed++;
  } else {
    console.log(c.red(`  ✗ ${label}`) + (info ? c.red(` — ${info}`) : ''));
    failed++;
  }
}

function section(title) {
  console.log('\n' + c.bold(c.cyan(`── ${title} ${'─'.repeat(50 - title.length)}`)));
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── Tests ───────────────────────────────────────────────────────────────────

async function testHealth() {
  section('0. Health Check');
  const { status, data } = await req('GET', '/health', null, false);
  check('Server is up', status === 200, data.status);
}

async function testAuth() {
  section('1. Auth');

  const email = `test_${Date.now()}@noorstudio.test`;
  const password = 'TestPass123!';

  // Register
  const reg = await req('POST', '/api/auth/register', { name: 'Test User', email, password }, false);
  check('Register new user', reg.status === 201, `credits: ${reg.data.user?.credits}`);
  TOKEN = reg.data.token;
  userId = reg.data.user?._id;

  // Login
  const login = await req('POST', '/api/auth/login', { email, password }, false);
  check('Login returns token', login.status === 200 && !!login.data.token);
  TOKEN = login.data.token; // use fresh token

  // Me
  const me = await req('GET', '/api/auth/me');
  check('GET /me returns user', me.status === 200 && me.data.user?.email === email);
}

async function testUniverse() {
  section('2. Universe');

  const create = await req('POST', '/api/universes', {
    name: 'Garden of Patience',
    artStyle: 'pixar-3d',
    colorPalette: ['#4A7BA7', '#D4A574', '#7EC8A4'],
    islamicRules: { hijabAlways: true, noMusic: false, customRules: 'Characters always greet with Salam' },
    seriesBible: 'A series of stories teaching Islamic values through the eyes of Yasmin, a curious 7-year-old.',
  });
  check('Create universe', create.status === 201, create.data.name);
  universeId = create.data._id;

  const list = await req('GET', '/api/universes');
  check('List universes', list.status === 200 && list.data.length > 0);

  const get = await req('GET', `/api/universes/${universeId}`);
  check('Get universe by ID', get.status === 200 && get.data.artStyle === 'pixar-3d');
}

async function testCharacter() {
  section('3. Character');

  const create = await req('POST', '/api/characters', {
    universeId,
    name: 'Yasmin',
    role: 'protagonist',
    ageRange: '7-8 years',
    traits: ['curious', 'kind', 'brave'],
    speakingStyle: 'Simple, warm language. Uses Bismillah and Alhamdulillah naturally.',
    visualDNA: {
      style: 'pixar-3d',
      gender: 'female',
      skinTone: '#D4A574',
      eyeColor: 'warm brown',
      faceShape: 'round',
      hairOrHijab: 'light blue hijab with small flower pattern',
      outfitRules: 'Teal long-sleeve dress, always fully covered',
      accessories: 'small golden bracelet',
      paletteNotes: 'warm earth tones',
    },
    modestyRules: { hijabAlways: true, longSleeves: true, looseClothing: true },
  });
  check('Create character', create.status === 201, create.data.name);
  characterId = create.data._id;

  const list = await req('GET', `/api/characters?universeId=${universeId}`);
  check('List characters by universe', list.status === 200 && list.data.length > 0);

  // Approve character (needed before creating a book — mock portrait)
  const approve = await req('PUT', `/api/characters/${characterId}`, {
    imageUrl: 'https://via.placeholder.com/512x512.png?text=Yasmin+Portrait',
    status: 'approved',
  });
  check('Approve character (mock portrait)', approve.status === 200 && approve.data.status === 'approved');
}

async function testKnowledgeBase() {
  section('4. Knowledge Base');

  const create = await req('POST', '/api/knowledge-bases', {
    universeId,
    name: 'Islamic Values — Ages 6-8',
    islamicValues: ['sabr (patience)', 'tawakkul (trust in Allah)', 'shukr (gratitude)', 'sadaqa (charity)'],
    duas: [
      { arabic: 'بِسْمِ اللَّهِ', transliteration: 'Bismillah', meaning: 'In the name of Allah', context: 'Before starting any action' },
      { arabic: 'الْحَمْدُ لِلَّهِ', transliteration: 'Alhamdulillah', meaning: 'All praise is for Allah', context: 'When grateful' },
    ],
    vocabulary: [
      { word: 'Sabr', definition: 'Patience — staying calm and trusting Allah during difficulty', ageGroup: '6-8' },
      { word: 'Dua', definition: 'A personal prayer or conversation with Allah', ageGroup: '6-8' },
    ],
    illustrationRules: [
      'Characters must always have full Islamic modest dress',
      'No music instruments in illustrations',
      'Masjid domes can appear in backgrounds',
    ],
    avoidTopics: ['Halloween', 'Santa Claus', 'violent imagery', 'dating/romance'],
    customRules: 'All Arabic words must be followed by their English meaning in parentheses.',
  });
  check('Create knowledge base', create.status === 201, create.data.name);
  kbId = create.data._id;

  const get = await req('GET', `/api/knowledge-bases/${kbId}`);
  check('Get knowledge base', get.status === 200 && get.data.duas?.length === 2);
}

async function testProject() {
  section('5. Project Setup');

  const create = await req('POST', '/api/projects', {
    universeId,
    characterIds: [characterId],
    title: 'Yasmin and the Garden of Patience',
    ageRange: '6-8 years',
    chapterCount: 4,
    template: 'moral',
    learningObjective: 'Children will learn that sabr (patience) is a gift from Allah.',
    authorName: 'NoorStudio',
  });
  check('Create project', create.status === 201, create.data.title);
  projectId = create.data._id;

  const get = await req('GET', `/api/projects/${projectId}`);
  check('Get project with populated refs', get.status === 200 && get.data.characterIds?.length > 0);
}

async function testAIStatus() {
  section('6. AI Provider Status');
  const { status, data } = await req('GET', '/api/ai/status');
  check('AI status endpoint', status === 200);
  check('Claude configured', data.claudeConfigured === true, 'required for text');
  console.log(c.yellow(`  ℹ Text provider: ${data.textProvider}`));
  console.log(c.yellow(`  ℹ BFL: ${data.bflConfigured ? '✓' : '✗'}  Replicate: ${data.replicateConfigured ? '✓' : '✗'}  Gemini: ${data.geminiConfigured ? '✓' : '✗'}`));
}

async function testStage1Outline() {
  section('7. Stage 1 — Outline (Claude)');

  const res = await req('POST', '/api/ai/generate', { stage: 'outline', projectId });
  check('Generate outline (server-side context)', res.status === 200, `provider: ${res.data.provider}`);

  if (res.status === 200) {
    const outline = res.data.result;
    check('Outline has bookTitle', !!outline?.bookTitle || !!outline?.book_title);
    check('Outline has chapters array', Array.isArray(outline?.chapters) && outline.chapters.length > 0,
      `${outline?.chapters?.length} chapters`);
    check('Credits deducted', res.data.creditsCharged === 3, `charged: ${res.data.creditsCharged}`);
  }
}

async function testStage2Chapters() {
  section('8. Stage 2 — Chapter Writing (Claude)');

  for (let i = 0; i < 2; i++) { // test first 2 chapters
    const res = await req('POST', '/api/ai/generate', { stage: 'chapter', projectId, chapterIndex: i });
    check(`Chapter ${i + 1} generated`, res.status === 200, `provider: ${res.data.provider}`);

    if (res.status === 200) {
      const ch = res.data.result;
      check(`Chapter ${i + 1} has text`, typeof ch?.text === 'string' && ch.text.length > 100,
        `${ch?.text?.length} chars`);
    }
    await sleep(500); // small delay between calls
  }
}

async function testStage3Humanize() {
  section('9. Stage 3 — Humanize / Polish (Claude)');

  const res = await req('POST', '/api/ai/generate', { stage: 'humanize', projectId, chapterIndex: 0 });
  check('Humanize chapter 1', res.status === 200, `provider: ${res.data.provider}`);

  if (res.status === 200) {
    const h = res.data.result;
    check('Humanized has text', typeof h?.text === 'string' && h.text.length > 100);
    check('Humanized has changesMade', Array.isArray(h?.changesMade));
  }
}

async function testStage4Illustration() {
  section('10. Stage 4 — Illustration (Image AI)');

  // Chapter 1 — anchor image (BFL, no reference)
  const ch1 = await req('POST', '/api/ai/image/generate', {
    task: 'illustration',
    chapterIndex: 0,
    projectId,
    style: 'pixar-3d',
  });
  check('Chapter 1 anchor image (no ref → BFL)', ch1.status === 200, `provider: ${ch1.data.provider}`);
  check('Returns imageUrl', !!ch1.data.imageUrl, ch1.data.imageUrl?.slice(0, 60) + '...');

  // Chapter 2 — with character reference (Replicate if configured)
  const ch2 = await req('POST', '/api/ai/image/generate', {
    task: 'illustration',
    chapterIndex: 1,
    projectId,
    style: 'pixar-3d',
  });
  check('Chapter 2 consistency image (ref → Replicate/BFL)', ch2.status === 200, `provider: ${ch2.data.provider}`);
}

async function testStage5Cover() {
  section('11. Stage 5 — Cover (BFL)');

  const res = await req('POST', '/api/ai/image/generate', { task: 'cover', projectId, style: 'pixar-3d' });
  check('Generate cover image', res.status === 200, `provider: ${res.data.provider}`);
  check('Cover imageUrl present', !!res.data.imageUrl);
}

async function testStage6Layout() {
  section('12. Stage 6 — Layout Engine');

  // Seed mock illustrations first so layout has something to work with
  await req('PUT', `/api/projects/${projectId}`, {
    artifacts: {
      illustrations: [
        { chapterNumber: 1, variants: [{ variantIndex: 0, imageUrl: 'https://via.placeholder.com/1024x768.png', selected: true }], selectedVariantIndex: 0 },
        { chapterNumber: 2, variants: [{ variantIndex: 0, imageUrl: 'https://via.placeholder.com/1024x768.png', selected: true }], selectedVariantIndex: 0 },
        { chapterNumber: 3, variants: [{ variantIndex: 0, imageUrl: 'https://via.placeholder.com/1024x768.png', selected: true }], selectedVariantIndex: 0 },
        { chapterNumber: 4, variants: [{ variantIndex: 0, imageUrl: 'https://via.placeholder.com/1024x768.png', selected: true }], selectedVariantIndex: 0 },
      ],
    },
  });

  const res = await req('POST', `/api/projects/${projectId}/layout`);
  check('Generate layout spreads', res.status === 200, `pages: ${res.data.layout?.pageCount}`);
  check('Layout has spreads array', Array.isArray(res.data.layout?.spreads) && res.data.layout.spreads.length > 0);
}

async function testStage7Export() {
  section('13. Stage 7 — PDF Export');

  const res = await fetch(`${BASE}/api/exports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${TOKEN}` },
    body: JSON.stringify({ projectId }),
  });

  check('Export returns 200', res.status === 200, `status: ${res.status}`);
  check('Content-Type is PDF', res.headers.get('content-type') === 'application/pdf');

  const buf = await res.arrayBuffer();
  check('PDF has content', buf.byteLength > 1000, `${(buf.byteLength / 1024).toFixed(1)} KB`);
}

async function testCreditBalance() {
  section('14. Credit Balance Check');

  const me = await req('GET', '/api/auth/me');
  const credits = me.data.user?.credits;
  check('Credits reduced after pipeline', credits < 50, `remaining: ${credits}`);
  console.log(c.yellow(`  ℹ Started: 50  |  Used: ${50 - credits}  |  Remaining: ${credits}`));

  const txns = await req('GET', '/api/payments/transactions');
  check('Credit transactions recorded', txns.status === 200 && txns.data.transactions?.length > 0,
    `${txns.data.transactions?.length} transactions`);
}

async function testArtifactPersistence() {
  section('15. Artifact Persistence');

  const res = await req('GET', `/api/projects/${projectId}`);
  check('Project fetches ok', res.status === 200);

  const artifacts = res.data.artifacts || {};
  check('artifacts.outline saved', !!artifacts.outline);
  check('artifacts.chapters saved', Array.isArray(artifacts.chapters) || !!artifacts.chapters);
  check('artifacts.humanized saved', !!artifacts.humanized);
  check('artifacts.layout saved', !!artifacts.layout);
  console.log(c.yellow(`  ℹ currentStage: ${res.data.currentStage}`));
}

// ─── Runner ──────────────────────────────────────────────────────────────────

async function run() {
  console.log(c.bold('\n🌙 NoorStudio End-to-End Test'));
  console.log(c.cyan(`   Server: ${BASE}\n`));

  try {
    await testHealth();
    await testAuth();
    await testUniverse();
    await testCharacter();
    await testKnowledgeBase();
    await testProject();
    await testAIStatus();
    await testStage1Outline();
    await testStage2Chapters();
    await testStage3Humanize();
    await testStage4Illustration();
    await testStage5Cover();
    await testStage6Layout();
    await testStage7Export();
    await testCreditBalance();
    await testArtifactPersistence();
  } catch (err) {
    console.error(c.red('\n  Fatal error:'), err.message);
    failed++;
  }

  const total = passed + failed;
  const pct = Math.round((passed / total) * 100);

  console.log('\n' + '─'.repeat(56));
  console.log(c.bold(`  Results: ${c.green(`${passed} passed`)}  ${failed > 0 ? c.red(`${failed} failed`) : '0 failed'}  (${pct}% — ${total} total)`));

  if (failed === 0) {
    console.log(c.green(c.bold('  ✅ Full pipeline working!\n')));
  } else {
    console.log(c.yellow('  ⚠️  Some checks failed. See above for details.\n'));
    process.exit(1);
  }
}

run();