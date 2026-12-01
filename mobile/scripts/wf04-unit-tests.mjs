import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function source(path) {
  return readFileSync(new URL('../' + path, import.meta.url), 'utf8');
}

function moduleUrl(js) {
  return 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
}

export async function runWf04Tests() {
  const calls = [];
  const transport = {
    session: { sessionId: 'mobile-session-a', accessToken: 'token-a' },
    owner: 'owner-a',
    async get(path, options) {
      calls.push({ path, options });
      if (path === '/api/v1/me') return { userId: this.owner };
      return this.reply(path);
    },
  };
  const testKey = Symbol.for('wf04-mobile-fixture');
  globalThis[testKey] = transport;
  try {
    const api = moduleUrl([
      'const fixture = globalThis[Symbol.for("wf04-mobile-fixture")];',
      'export const apiClient = { get: fixture.get.bind(fixture) };',
      'export const getStoredBackendTokens = async () => fixture.session;',
      'export class ApiError extends Error { constructor(status) { super(String(status)); this.status = status; } }',
      'export class AuthenticationRequiredError extends ApiError { constructor() { super(401); } }',
    ].join('\n'));
    const fixture = await import(api);
    const model = source('src/features/auth/model/reputation.ts').replace('@/shared/api/client', api);
    const { outputText } = ts.transpileModule(model, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
    const reputation = await import(moduleUrl(outputText));
    const signal = new AbortController().signal;
    const metrics = {
      accountStandingScore: 0, contributionAccuracyRate: null, correctClaimCount: 0, incorrectClaimCount: 0,
      reputationPoints: 0, participationStatus: 'Restricted', policyVersion: 'v3-metrics-3', updatedAt: '2026-12-01T12:00:00Z',
      rankLabel: 'Unranked', rankBadge: null, history: [], nextCursor: 'next-page',
    };
    transport.reply = () => metrics;
    assert.deepEqual(await reputation.getOwnerReputation('owner-a', signal), metrics);
    assert.equal(reputation.formatAccuracy(null), 'Chưa đủ dữ liệu');
    assert.equal(reputation.formatAccuracy(0), '0.0%');
    assert.equal(reputation.formatAccuracy(2 / 3), '66.7%');
    assert.equal(calls.at(-1).options.auth, 'required');
    await reputation.getOwnerReputation('owner-a', signal, 'opaque/cursor');
    assert.deepEqual(calls.at(-1).options.params, { limit: 20, cursor: 'opaque/cursor' });
    const row = { id: 'history-a', sourceType: 'StandingSourceCorrected', appliedDelta: 0 };
    const nextRow = { id: 'history-b', sourceType: 'RewardRevoked', appliedDelta: -2 };
    assert.deepEqual(reputation.appendScoreHistory([row], [row, nextRow]), [row, nextRow]);
    assert.equal(reputation.scoreSourceLabel(row.sourceType), 'Hiệu chỉnh điểm uy tín theo nguồn');
    assert.equal(reputation.scoreSourceLabel('FutureType'), 'Cập nhật điểm');
    assert.equal(reputation.scoreSourceLabel('constructor'), 'Cập nhật điểm');

    const status = new fixture.ApiError(503);
    transport.reply = () => { throw status; };
    await assert.rejects(reputation.getOwnerReputation('owner-a', signal), (error) => error === status);
    assert.equal(reputation.reputationError(status), 'unavailable');
    assert.equal(reputation.reputationError(new fixture.ApiError(401)), 'unauthorized');
    transport.reply = () => ({ accountStandingScore: 0 });
    await assert.rejects(reputation.getOwnerReputation('owner-a', signal), /không hợp lệ/);

    const leaderboard = { displayLimit: 20, entries: [{ rank: 1, rankBadge: 'Top1', displayName: 'A', reputationPoints: 0 }] };
    transport.reply = () => leaderboard;
    assert.equal(await reputation.getLeaderboard('owner-a', signal), leaderboard);
    assert.equal(calls.at(-1).path, '/api/v1/leaderboard');
    assert.equal(calls.at(-1).options.params, undefined);
    transport.reply = () => ({ displayLimit: 10, entries: [] });
    assert.deepEqual((await reputation.getLeaderboard('owner-a', signal)).entries, []);
    const session = transport.session;
    transport.session = null;
    const previousCalls = calls.length;
    await assert.rejects(reputation.getLeaderboard('owner-a', signal), fixture.AuthenticationRequiredError);
    assert.equal(calls.length, previousCalls);
    transport.session = session;
    await assert.rejects(reputation.getOwnerReputation('owner-b', signal), fixture.AuthenticationRequiredError);
    transport.reply = () => { transport.session = { sessionId: 'mobile-session-b' }; return metrics; };
    await assert.rejects(reputation.getOwnerReputation('owner-a', signal), fixture.AuthenticationRequiredError);

    const board = source('src/features/auth/ui/LeaderboardModal.tsx');
    assert.doesNotMatch(board, /FALLBACK_LEADERBOARD|demo-user|enable_mock/i);
    assert.match(board, /active && !isGuest/);
    assert.match(board, /board\.data\?\.displayLimit/);
    const mapper = source('src/features/notifications/model/notificationMapper.ts');
    const { outputText: compiledMapper } = ts.transpileModule(mapper, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
    const notifications = await import(moduleUrl(compiledMapper));
    assert.equal(notifications.isWf04Notification({ sourceType: 'UserScoreHistory' }), true);
    assert.equal(notifications.isWf04Notification({ eventType: 'ClaimAssessmentRevised' }), true);
    assert.equal(notifications.isWf04Notification({ eventType: 'ReportStatusChanged', sourceType: 'InaccurateInformationReport' }), false);
    assert.equal(notifications.mapBackendNotification({ eventType: 'SubmissionPublished', sourceType: 'ContributionEvent' }).category, 'submission');
    const history = source('src/entities/contribution/ui/ContributionHistorySheet.tsx');
    assert.doesNotMatch(history, /totalExp|points_awarded|item\.pointsAwarded/);
    assert.match(source('src/features/reports/ui/ReportFormModal.tsx'), /Ghi điểm khi đủ điều kiện/);
    assert.match(source('src/features/contribution/ui/screens/FinalScorecardScreen.tsx'), /Hệ thống ghi điểm sau khi xử lý đóng góp đủ điều kiện/);
    console.log('  WF04 owner metrics, leaderboard, history and session fixtures passed.');
  } finally {
    delete globalThis[testKey];
  }
}
