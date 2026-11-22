const { DEV_CREDENTIALS, logPass, logFail, request } = require('./endpointTestUtils');

async function runHealthTests() {
  try {
    const res = await request('/health');
    if (res.status === 200 && res.body.status === 'ok') {
      logPass('GET /health', `DB latency: ${res.body.databases?.[0]?.latencyMs}ms`);
    } else {
      logFail('GET /health', JSON.stringify(res.body));
    }
  } catch (err) {
    logFail('GET /health', err.message);
  }

  try {
    const res = await request('/health/db');
    if (res.status === 200 && res.body.status === 'connected') {
      logPass('GET /health/db', `Status: ${res.body.status}`);
    } else {
      logFail('GET /health/db', JSON.stringify(res.body));
    }
  } catch (err) {
    logFail('GET /health/db', err.message);
  }
}

async function runAuthTests(testDisplayName) {
  let accessToken = '';
  let refreshToken = '';
  let originalDisplayName = '';

  try {
    const signupRes = await request('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: DEV_CREDENTIALS.email,
        password: DEV_CREDENTIALS.password,
        first_name: 'Agent',
        last_name: 'Tester',
      }),
    });
    if (signupRes.status === 201) {
      logPass('POST /auth/signup', 'User registered successfully');
    } else if (signupRes.status === 409) {
      logPass('POST /auth/signup', 'User already registered (expected 409)');
    } else {
      logFail('POST /auth/signup', JSON.stringify(signupRes.body));
    }
  } catch (err) {
    logFail('POST /auth/signup', err.message);
  }

  try {
    const loginRes = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: DEV_CREDENTIALS.email,
        password: DEV_CREDENTIALS.password,
      }),
    });
    if (loginRes.status === 200 && loginRes.body.accessToken) {
      accessToken = loginRes.body.accessToken;
      refreshToken = loginRes.body.refreshToken;
      logPass('POST /auth/login', 'Received accessToken & refreshToken');
    } else {
      logFail('POST /auth/login', JSON.stringify(loginRes.body));
    }
  } catch (err) {
    logFail('POST /auth/login', err.message);
  }

  if (!accessToken) {
    return { accessToken: '', refreshToken: '', originalDisplayName: '' };
  }

  try {
    const meRes = await request('/auth/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (meRes.status === 200 && meRes.body.email === DEV_CREDENTIALS.email) {
      originalDisplayName = meRes.body.display_name || meRes.body.first_name || 'Agent';
      logPass('GET /auth/me', `User: ${meRes.body.email} (${meRes.body.first_name})`);
    } else {
      logFail('GET /auth/me', JSON.stringify(meRes.body));
    }
  } catch (err) {
    logFail('GET /auth/me', err.message);
  }

  try {
    const patchMeRes = await request('/auth/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ display_name: testDisplayName }),
    });
    if (patchMeRes.status === 200 && patchMeRes.body.display_name === testDisplayName) {
      logPass('PATCH /auth/me', `display_name updated to: ${patchMeRes.body.display_name}`);
    } else {
      logFail(
        'PATCH /auth/me',
        `Expected display_name "${testDisplayName}", got: ${JSON.stringify(patchMeRes.body)}`,
      );
    }
  } catch (err) {
    logFail('PATCH /auth/me', err.message);
  }

  try {
    const refreshRes = await request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
    if (refreshRes.status === 200 && refreshRes.body.accessToken) {
      accessToken = refreshRes.body.accessToken;
      refreshToken = refreshRes.body.refreshToken;
      logPass('POST /auth/refresh', 'Successfully rotated refresh token and issued new access token');
    } else {
      logFail('POST /auth/refresh', JSON.stringify(refreshRes.body));
    }
  } catch (err) {
    logFail('POST /auth/refresh', err.message);
  }

  return { accessToken, refreshToken, originalDisplayName };
}

module.exports = {
  runHealthTests,
  runAuthTests,
};
