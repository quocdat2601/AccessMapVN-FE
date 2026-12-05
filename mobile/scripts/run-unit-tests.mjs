import {
  runVerificationEngineTests,
} from '../src/features/contribution/__tests__/verificationEngine.test.ts';
import { runTestImageAdapterTests } from '../src/features/contribution/__tests__/testImageAdapter.test.ts';
import { runTagReviewTests } from '../src/features/contribution/__tests__/tagReview.test.ts';
import { runDiscoveryFilterTests } from '../src/features/discovery/__tests__/discoveryFilter.test.ts';
import { runWf04Tests } from './wf04-unit-tests.mjs';
import { runCommentTests } from './comment-unit-tests.mjs';
import { runContributionMapTests } from './contribution-map-tests.mjs';

console.log('====================================================');
console.log('RUNNING CI-SAFE MOBILE UNIT TESTS');
console.log('====================================================\n');

try {
  runVerificationEngineTests();
  console.log('');
  runTestImageAdapterTests();
  console.log('');
  runTagReviewTests();
  console.log('');
  runDiscoveryFilterTests();
  await runWf04Tests();
  runContributionMapTests();
  runCommentTests();
  console.log('\nAll CI-safe mobile unit tests passed.');
} catch (error) {
  console.error('\nUnit test suite failed:', error);
  process.exit(1);
}
