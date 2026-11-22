const fs = require('fs');

const BASE_URL = process.env.BASE_URL || '';

const TARGET_ENV =
  process.env.ENVIRONMENT ||
  (BASE_URL.includes('prod') ? 'production' : BASE_URL.includes('dev') ? 'dev' : 'unknown');

const ADMIN_KEY = process.env.ADMIN_KEY || '';

const DEV_CREDENTIALS = {
  email: process.env.TEST_USER_EMAIL || '',
  password: process.env.TEST_USER_PASSWORD || '',
};

const results = [];

function logPass(name, detail = '') {
  console.log(`✅ [PASS] ${name}${detail ? ` - ${detail}` : ''}`);
  results.push({ name, status: 'PASS', detail });
}

function logFail(name, error) {
  console.error(`❌ [FAIL] ${name}:`, error);
  results.push({ name, status: 'FAIL', error: String(error) });
}

async function request(path, options = {}, retries = 2) {
  const url = `${BASE_URL}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  try {
    const res = await fetch(url, {
      ...options,
      headers,
    });
    let body;
    try {
      body = await res.json();
    } catch {
      body = await res.text();
    }
    return { status: res.status, body };
  } catch (err) {
    if (retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return request(path, options, retries - 1);
    }
    throw err;
  }
}

function printSummary() {
  const passedCount = results.filter((r) => r.status === 'PASS').length;
  const failedCount = results.filter((r) => r.status === 'FAIL').length;

  console.log(`\n======================================================`);
  console.log(`Summary: ${passedCount} Passed, ${failedCount} Failed`);
  console.log(`======================================================\n`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    const summaryLines = [
      `### 🧪 Live End-to-End Endpoint Test Results`,
      `**Target Environment:** \`${TARGET_ENV}\``,
      ``,
      `| Status | Test Endpoint / Feature | Details / Notes |`,
      `| :---: | :--- | :--- |`,
      ...results.map(
        (r) =>
          `| ${r.status === 'PASS' ? '✅ **PASS**' : '❌ **FAIL**'} | \`${r.name}\` | ${
            r.detail || r.error || '-'
          } |`,
      ),
      ``,
      `---`,
      `**Total Tests:** ${results.length} | **Passed:** ${passedCount} | **Failed:** ${failedCount}`,
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryLines.join('\n') + '\n');
  }
}

module.exports = {
  BASE_URL,
  TARGET_ENV,
  ADMIN_KEY,
  DEV_CREDENTIALS,
  results,
  logPass,
  logFail,
  request,
  printSummary,
};
