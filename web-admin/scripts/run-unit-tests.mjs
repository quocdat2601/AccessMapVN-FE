import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webAdminRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const ts = require(require.resolve('typescript', { paths: [webAdminRoot, path.resolve(webAdminRoot, '..')] }));

async function importTsModule(relativePath, imports = {}) {
  const fullPath = path.join(webAdminRoot, relativePath);
  let source = fs.readFileSync(fullPath, 'utf8');
  for (const [specifier, url] of Object.entries(imports)) source = source.replace(specifier, url);
  const { outputText } = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const encoded = Buffer.from(outputText, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

console.log('====================================================');
console.log('RUNNING WEB-ADMIN UNIT TESTS');
console.log('====================================================\n');

try {
  const moderationPres = await importTsModule(
    'src/entities/community-moderation/lib/presentation.ts'
  );
  const contributionPres = await importTsModule(
    'src/entities/contribution/lib/presentation.ts'
  );
  const formatLib = await importTsModule('src/shared/lib/format.ts');
  const runtimeCfg = await importTsModule('src/shared/config/runtime.ts');

  // 1. Community moderation ETag, date formatting, and label dictionaries
  assert.strictEqual(moderationPres.formatEtagFromVersion(undefined), undefined);
  assert.strictEqual(moderationPres.formatEtagFromVersion(0), '"0"');
  assert.strictEqual(moderationPres.formatEtagFromVersion(4), '"4"');
  assert.strictEqual(moderationPres.formatAdminDate(undefined), '—');
  assert.strictEqual(moderationPres.formatAdminDate('not-a-date'), 'not-a-date');
  assert.ok(moderationPres.formatAdminDate('2026-05-01T10:30:00Z').length > 4);

  for (const dict of [
    moderationPres.featureLabels,
    moderationPres.publishedStatusLabels,
    moderationPres.disputeStatusLabels,
    moderationPres.disputeDecisionLabels,
    moderationPres.reportStatusLabels,
    moderationPres.reportReasonLabels,
    moderationPres.commentStatusLabels,
  ]) {
    const entries = Object.entries(dict);
    assert.ok(entries.length > 0);
    for (const [k, v] of entries) {
      assert.strictEqual(typeof v, 'string', `Expected label string for ${k}`);
      assert.ok(v.trim().length > 0, `Expected non-empty label for ${k}`);
    }
  }
  assert.ok('WrongAddressOrPin' in moderationPres.reportReasonLabels);
  assert.ok('RecordPublication' in moderationPres.disputeDecisionLabels);
  assert.ok('CreateAdvisory' in moderationPres.disputeDecisionLabels);
  for (const [type, label] of [
    ['AccountStanding', 'Điểm uy tín'],
    ['AccountStandingScore', 'Điểm uy tín'],
    ['ReputationPoints', 'Điểm danh vọng'],
  ]) {
    assert.equal(moderationPres.displayLabel(moderationPres.scoreTypeLabels, type), label);
  }
  for (const [reason, label] of [
    ['Qualified publication source applied under retained event policy.', 'Thưởng đóng góp được công bố đủ điều kiện'],
    ['Reviewed canonical factual report issue applied.', 'Thưởng báo cáo sai lệch đã được xác minh'],
    ['Authorized bounded reward adjustment applied.', 'Đã áp dụng điều chỉnh điểm danh vọng được phê duyệt.'],
    ['Independent reversal of the actual applied standing deduction.', 'Đã đảo hiệu lực khoản trừ điểm uy tín đã áp dụng.'],
    ['Authorized discretionary moderation case deduction.', 'Đã trừ điểm uy tín theo quyết định kiểm duyệt.'],
    ['Explicit reviewed comment conduct source applied.', 'Đã áp dụng xử lý vi phạm bình luận sau khi xem xét.'],
    ['Explicit reviewed report conduct applied.', 'Đã áp dụng xử lý vi phạm báo cáo sau khi xem xét.'],
    ['Explicit source-backed independent Admin conduct decision applied.', 'Đã áp dụng quyết định xử lý vi phạm độc lập của quản trị viên dựa trên minh chứng.'],
    ['Independent review confirmed coordinated vote manipulation.', 'Đã xác nhận hành vi thao túng phiếu bầu có phối hợp qua xem xét độc lập.'],
    ['  Reviewed by the local moderation team.  ', '  Reviewed by the local moderation team.  '],
  ]) {
    assert.equal(moderationPres.displayLabel(moderationPres.scoreReasonLabels, reason), label);
  }
  console.log('  ✅ Community moderation presentation helpers (PASSED)');

  // 2. Contribution waiting time & status metadata
  assert.strictEqual(contributionPres.formatWaitingTime(0), 'Đã hoàn tất');
  assert.strictEqual(contributionPres.formatWaitingTime(45), 'Chờ 45 phút');
  assert.strictEqual(contributionPres.formatWaitingTime(120), 'Chờ 2 giờ');
  assert.strictEqual(contributionPres.formatWaitingTime(135), 'Chờ 2 giờ 15 phút');
  assert.strictEqual(contributionPres.contributionStatusMeta.pending.badge, 'blue');
  assert.strictEqual(contributionPres.contributionStatusMeta.published.badge, 'teal');
  console.log('  ✅ Contribution presentation helpers (PASSED)');

  // 3. Number/percent formatting
  assert.strictEqual(typeof formatLib.formatNumber(12345), 'string');
  assert.strictEqual(typeof formatLib.formatCompactNumber(12345), 'string');
  assert.ok(formatLib.formatPercent(75.5, 1).endsWith('%'));
  console.log('  ✅ Shared format helpers (PASSED)');

  // 4. Runtime config helpers
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevPub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const prevAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    assert.strictEqual(runtimeCfg.isSupabaseConfigured(), false);
    assert.throws(() => runtimeCfg.getSupabasePublicConfig());

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    assert.strictEqual(runtimeCfg.isSupabaseConfigured(), true);
    assert.deepStrictEqual(runtimeCfg.getSupabasePublicConfig(), {
      url: 'https://example.supabase.co',
      publishableKey: 'anon-key',
    });

    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://localhost:5256/';
    assert.strictEqual(runtimeCfg.getApiBaseUrl(), 'http://localhost:5256');
  } finally {
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevPub === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevPub;
    if (prevAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
  console.log('  ✅ Runtime config helpers (PASSED)');

  await runWf04Tests();
  await runClaimAssessmentApprovalTests();
  console.log('\nAll web-admin unit tests passed.');
} catch (error) {
  console.error('\nWeb-admin unit test suite failed:', error);
  process.exit(1);
}

async function runClaimAssessmentApprovalTests() {
  const dataModule = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  const fixtureKey = Symbol.for('wf04-claim-approval-fixture');
  const detail = { id: 'submission-a', place: {}, claims: [] };
  const calls = [];
  globalThis[fixtureKey] = { calls, detail };
  try {
    const { validateClaimAssessment } = await importTsModule('src/features/contribution-moderation/model/claim-assessment.ts');
    const timestamp = '2026-01-02T03:04:05.1234567+00:00';
    const evidence = [
      { id: 'photo-a', type: 'image', assessmentObservedAt: timestamp },
      { id: 'video-a', type: 'video', assessmentObservedAt: timestamp, durationSeconds: 5 },
    ];
    const draft = {
      outcome: 'ConfirmedCorrect',
      observedAt: timestamp,
      reason: '  Minh chứng thể hiện rõ hiện trạng.  ',
      framesByMediaId: { 'photo-a': '', 'video-a': '2.75' },
    };
    const { assessment } = validateClaimAssessment('claim-a', draft, evidence, true);
    assert.deepEqual(assessment, {
      claimId: 'claim-a',
      outcome: 'ConfirmedCorrect',
      observedAt: draft.observedAt,
      reason: draft.reason.trim(),
      evidenceRefs: [
        { mediaId: 'photo-a', frameTimestampSeconds: null },
        { mediaId: 'video-a', frameTimestampSeconds: 2.75 },
      ],
    });
    for (const outcome of ['ConfirmedIncorrect', 'Inconclusive']) {
      const input = { ...draft, outcome };
      assert.ok(validateClaimAssessment('claim-b', input, evidence, true).error);
      assert.equal(validateClaimAssessment('claim-b', input, evidence, false).assessment.outcome, outcome);
    }
    for (const invalid of [
      { observedAt: '2026-02-30T03:04:05Z' },
      { observedAt: '2026-01-02T03:04:05+07:00' },
      { observedAt: '2099-01-01T03:04:05Z' },
      { reason: 'Quá ngắn' },
      { reason: 'Minh chứng đã được xem.\nCần đối chiếu.' },
      { framesByMediaId: {} },
      { framesByMediaId: { 'old-photo': '' } },
      { framesByMediaId: { 'video-a': '' } },
      { framesByMediaId: { 'video-a': '-1' } },
      { framesByMediaId: { 'video-a': '5.01' } },
    ]) {
      assert.ok(validateClaimAssessment('claim-a', { ...draft, ...invalid }, evidence, true).error);
    }
    assert.equal(validateClaimAssessment('claim-a', { ...draft, observedAt: '' }, evidence, true).assessment.observedAt, timestamp);
    assert.ok(validateClaimAssessment('claim-a', draft, [{ ...evidence[0] }, { ...evidence[1], durationSeconds: undefined }], true).error);

    const { backendContributionRepository: repository } = await importTsModule(
      'src/entities/contribution/api/backend-contribution-repository.ts',
      {
        '@/entities/community-moderation/lib/presentation': dataModule('export const displayLabel = () => "";'),
        '@/shared/lib/format': dataModule('export const formatNumber = String;'),
        '../lib/presentation': dataModule('export const mediaAssessmentLabels = {}, scopeKindLabels = {}, submissionStatusLabels = {}, timelineReasonLabels = {};'),
        '../model/types': dataModule('export const ModerationDecision = {};'),
        '@/shared/api/api-client': dataModule(`
          const {calls, detail} = globalThis[Symbol.for('wf04-claim-approval-fixture')];
          export async function apiRequest(path, options) {
            calls.push({path, options});
            return { data: detail, etag: '"review-token"' };
          }
        `),
      },
    );
    await repository.getById(detail.id);
    const input = { claimIds: ['claim-a'], mediaIds: ['photo-a'], note: '  Ghi chú duyệt.  ' };
    await repository.approve(detail.id, { ...input, claimAssessments: [assessment] });
    const assessed = calls.at(-1);
    assert.equal(assessed.path, '/api/v1/admin/submissions/submission-a/approve');
    assert.equal(assessed.options.method, 'POST');
    assert.equal(assessed.options.etag, '"review-token"');
    assert.match(assessed.options.idempotencyKey, /^[0-9a-f-]{36}$/);
    assert.deepEqual(assessed.options.body, {
      approvedClaimIds: input.claimIds,
      reason: 'Ghi chú duyệt.',
      approvedMediaIds: input.mediaIds,
      claimAssessments: [assessment],
    });
    await repository.approve(detail.id, input);
    assert.deepEqual(calls.at(-1).options.body, {
      approvedClaimIds: input.claimIds,
      reason: 'Ghi chú duyệt.',
      approvedMediaIds: input.mediaIds,
    });
    console.log('  WF04 claim assessment validation and approval transport fixtures passed.');
  } finally {
    delete globalThis[fixtureKey];
  }
}

async function runWf04Tests() {
  const fixtureKey = Symbol.for('wf04-admin-fixture');
  const transport = { session: { sessionId: 'portal-a' }, calls: [], reply: () => ({ data: {} }) };
  globalThis[fixtureKey] = transport;
  try {
    const mockJs = [
      'const fixture = globalThis[Symbol.for("wf04-admin-fixture")];',
      'export const getStoredPortalAuth = () => fixture.session;',
      'export const apiRequest = async (path, options) => { fixture.calls.push({ path, options }); return fixture.reply(); };',
      'export class ApiError extends Error { constructor(status, problem = {}) { super(problem.message); Object.assign(this, problem, { status }); } }',
    ].join('\n');
    const mockUrl = 'data:text/javascript;base64,' + Buffer.from(mockJs).toString('base64');
    const { ApiError } = await import(mockUrl);
    const wf04 = await importTsModule('src/entities/community-moderation/api/wf04.ts', { '@/shared/api/api-client': mockUrl });
    const metrics = { userId: 'user-a', profileVersion: 11, accountStandingScore: 0, contributionAccuracyRate: null, reputationPoints: 0 };
    transport.reply = () => ({ data: metrics });
    assert.equal(await wf04.getAdminMetrics('user-a'), metrics);
    assert.equal(transport.calls.at(-1).path, '/api/v1/admin/users/user-a');
    assert.throws(() => wf04.validateAdminMetrics({ userId: 'user-a' }), (err) => err.status === 503);
    const missingMetrics = new ApiError(503, { code: 'ACCOUNT_METRICS_UNAVAILABLE' });
    transport.reply = () => { throw missingMetrics; };
    await assert.rejects(wf04.getAdminMetrics('user-a'), (err) => err === missingMetrics);
    assert.match(wf04.wf04Error(missingMetrics), /Chưa thể tải chỉ số/);
    const adminPage = fs.readFileSync(path.join(webAdminRoot, 'app/(admin)/admin/nguoi-dung-uy-tin/page.tsx'), 'utf8');
    assert.doesNotMatch(adminPage, /\/api\/v1\/leaderboard\?|legacyDelta|useLegacyMode/);

    const target = { subjectUserId: 'user-a', commentId: 'comment-a', reportId: 'report-a' };
    const reportTarget = { subjectUserId: 'user-a', reportId: 'report-a' };
    const decision = { action: 'PenalizeStanding', reason: 'Căn cứ xử lý đầy đủ', hideComment: false, penalty: 30 };
    assert.deepEqual(wf04.caseResolution(decision, target, 5, 11), {
      action: 'PenalizeStanding', reason: decision.reason, standingPenalty: 30, evidenceRefs: [{ sourceType: 'CommunityComment', sourceId: 'comment-a' }],
    });
    assert.deepEqual(wf04.caseResolution(decision, reportTarget, undefined, 11).evidenceRefs, [{ sourceType: 'Report', sourceId: 'report-a' }]);
    assert.throws(() => wf04.caseResolution({ ...decision, penalty: 31 }, target, 5, 11), /1 đến 30/);
    assert.throws(() => wf04.caseResolution({ ...decision, hideComment: true }, target, undefined, 11), /phiên bản bình luận/);
    const suspend = wf04.caseResolution({ ...decision, action: 'SuspendAccount', hideComment: true }, target, 5, 11);
    assert.equal(suspend.expectedCommentVersion, 5);
    assert.equal(suspend.expectedProfileVersion, 11);
    assert.equal(suspend.standingPenalty, undefined);
    assert.throws(() => wf04.caseResolution(decision, { subjectUserId: 'user-a' }, undefined, 11), /bằng chứng/);

    const evidence = [{ voteId: 'own-vote', role: 'Attributed' }, { voteId: 'other-vote', role: 'Corroborating', disputeCaseId: 'dispute' }];
    const pending = { caseId: 'case-a', subjectUserId: 'user-a', status: 'ActionTaken', evidenceVersion: 2, conductEventId: 'event-a', scoreStatus: 'Pending', evidence, relatedCases: [] };
    transport.reply = () => ({ data: pending });
    const open = { subjectUserId: 'user-a', reason: 'Bằng chứng đã được ghi nhận', evidence };
    const created = await wf04.voteCaseApi.open(open, 'key-open');
    assert.equal(created.data, pending);
    assert.deepEqual(transport.calls.at(-1), { path: '/api/v1/admin/user-moderation/cases/vote-manipulation', options: { method: 'POST', body: open, idempotencyKey: 'key-open' } });
    await wf04.voteCaseApi.attach(pending.caseId, { evidence }, 'key-attach');
    assert.equal(transport.calls.at(-1).path, '/api/v1/admin/user-moderation/cases/case-a/vote-evidence');
    const previous = { caseId: 'prior', subjectUserId: 'user-a', confirmed: true, overlappingEvidence: false };
    const overlap = { caseId: 'overlap', subjectUserId: 'user-b', confirmed: true, overlappingEvidence: true };
    const voteCase = { ...pending, status: 'Open', scoreStatus: null, relatedCases: [previous, overlap] };
    assert.throws(() => wf04.confirmVoteCase(voteCase, decision.reason, 'Hành vi độc lập đã được xác minh', []), /vụ việc/);
    const confirmation = wf04.confirmVoteCase(voteCase, decision.reason, 'Hành vi độc lập đã được xác minh', ['prior', 'overlap']);
    assert.deepEqual(confirmation, { action: 'ConfirmVoteManipulation', reason: decision.reason, expectedEvidenceVersion: 2, reviewedPriorCaseIds: ['prior'], distinctActReason: 'Hành vi độc lập đã được xác minh' });
    await wf04.voteCaseApi.confirm(voteCase.caseId, confirmation, 'key-confirm');
    assert.equal(transport.calls.at(-1).path, '/api/v1/admin/user-moderation/cases/case-a/resolve');
    for (const scoreStatus of ['Pending', 'Credited', 'Reversed']) {
      transport.reply = () => ({ data: { ...pending, scoreStatus } });
      assert.equal((await wf04.voteCaseApi.read('case-a')).scoreStatus, scoreStatus);
    }
    assert.match(wf04.wf04Error(new ApiError(409, { code: 'VOTE_CASE_EVIDENCE_CHANGED' })), /Bằng chứng đã thay đổi/);
    assert.match(wf04.wf04Error(new ApiError(422, { code: 'INVALID_VOTE_CASE_EVIDENCE' })), /không hợp lệ/);
    assert.match(wf04.wf04Error(new ApiError(409, { code: 'SOURCE_NOT_READY' })), /chưa sẵn sàng/);
    const dialog = fs.readFileSync(path.join(webAdminRoot, 'app/(admin)/admin/bao-cao-nguoi-dung/vote-case-dialog.tsx'), 'utf8');
    assert.match(dialog, /−6 điểm uy tín/);

    const source = { eventId: 'event-a', subjectUserId: 'user-a', status: 'Credited', version: 9, evidenceRefs: [{ sourceType: 'UserScoreHistory', sourceId: 'history-a' }] };
    for (const type of ['AccountViolationConfirmed', 'ModerationCaseStandingDeduction', 'NewLocationPublished', 'ExistingLocationEnriched']) {
      const reverse = wf04.standingReversal({ ...source, type }, 'user-a', decision.reason);
      assert.deepEqual(reverse, { userId: 'user-a', action: 'ReverseStandingEffect', scoreType: 'AccountStanding', sourceEventId: 'event-a', originalHistoryEntryId: 'history-a', expectedVersion: 9, reason: decision.reason });
    }
    assert.throws(() => wf04.standingReversal({ ...source, type: 'AccountViolationConfirmed' }, 'other-user', decision.reason), /chưa có hiệu lực/);
    const held = { ...source, eventId: 'held-a', status: 'HeldForReview' };
    assert.deepEqual(wf04.heldEventReview(held, 'Release', decision.reason), { decision: 'Release', expectedVersion: 9, reason: decision.reason, evidenceRefs: source.evidenceRefs });
    assert.throws(() => wf04.heldEventReview({ ...held, evidenceRefs: [] }, 'Cancel', decision.reason), /bằng chứng/);
    assert.deepEqual(wf04.appendHeldEvents([held], [held, { ...held, eventId: 'held-b' }]).map((event) => event.eventId), ['held-a', 'held-b']);

    const retries = new wf04.MutationAttempt();
    let originalKey;
    let replayKey;
    await assert.rejects(retries.run('confirm', confirmation, async (key) => { originalKey = key; throw new TypeError('connection lost'); }), TypeError);
    assert.equal(await retries.run('confirm', confirmation, async (key) => { replayKey = key; return true; }), true);
    assert.equal(replayKey, originalKey);
    assert.match(originalKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    let newKey;
    let release;
    const unfinished = retries.run('confirm', { ...confirmation, reason: 'Changed logical decision' }, async (key) => {
      newKey = key;
      return new Promise((resolve) => { release = resolve; });
    });
    assert.equal(await retries.run('confirm', confirmation, () => assert.fail('duplicate send')), undefined);
    release(true);
    await unfinished;
    assert.notEqual(newKey, originalKey);
    console.log('  WF04 Admin metrics, moderation, reversal, review, and exact-retry fixtures passed.');
  } finally {
    delete globalThis[fixtureKey];
  }
}
