/**
 * End-to-End Live Endpoint Test Suite
 * Tests all Auth, Tools, Connectors, and Model Presets endpoints.
 */

const {
  BASE_URL,
  TARGET_ENV,
  ADMIN_KEY,
  DEV_CREDENTIALS,
  results,
  printSummary,
} = require('./test-helpers/endpointTestUtils');
const { runHealthTests, runAuthTests } = require('./test-helpers/authTests');
const { runToolsTests } = require('./test-helpers/toolsTests');
const {
  runConnectorTests,
  runPresetTests,
  runCleanup,
} = require('./test-helpers/connectorsPresetsTests');

const TEST_DISPLAY_NAME = `Agent-${Math.random().toString(36).slice(2, 8)}`;

async function run() {
  console.log(`\n======================================================`);
  console.log(`Starting Live Endpoint Verification on [${TARGET_ENV}]`);
  console.log(`======================================================\n`);

  if (!BASE_URL || !DEV_CREDENTIALS.email || !DEV_CREDENTIALS.password || !ADMIN_KEY) {
    console.error(`❌ [ERROR] Missing required test configuration environment variables.`);
    console.error(`Please provide:`);
    console.error(`  - BASE_URL`);
    console.error(`  - TEST_USER_EMAIL`);
    console.error(`  - TEST_USER_PASSWORD`);
    console.error(`  - ADMIN_KEY\n`);
    process.exit(1);
  }

  // 1. Health checks
  await runHealthTests();

  // 2. Auth tests
  const authContext = await runAuthTests(TEST_DISPLAY_NAME);
  const { accessToken, originalDisplayName } = authContext;

  if (!accessToken) {
    console.error('\nCannot continue tests without valid accessToken. Aborting.');
    printSummary();
    process.exit(1);
  }

  // 3. Tools tests
  const { clientToolId, mcpToolId } = await runToolsTests(accessToken);

  // 4. Connector Vault tests
  const { slackCredsStored } = await runConnectorTests(accessToken);

  // 5. Model Presets tests
  const { createdPresetId } = await runPresetTests(accessToken);

  // 6. Cleanup
  await runCleanup({
    accessToken,
    originalDisplayName,
    clientToolId,
    mcpToolId,
    createdPresetId,
    slackCredsStored,
  });

  printSummary();

  const failedCount = results.filter((r) => r.status === 'FAIL').length;
  if (failedCount > 0) {
    process.exit(1);
  }
}

run();
