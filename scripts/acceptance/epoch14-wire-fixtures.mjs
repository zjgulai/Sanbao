/**
 * Django fixture-seeding helpers for the Epoch 1.4 wire acceptance script.
 */
import { execFileSync } from 'node:child_process'

import { resolvePythonExecutable } from './epoch14-xstack-harness.mjs'

function buildDjangoProcessEnv({ dest, dbName, dbPort, secretKey, mediaRoot }) {
  const keep = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'USER', 'LOGNAME', 'SHELL', 'SSL_CERT_FILE', 'SSL_CERT_DIR']
  const env = {}
  for (const key of keep) if (process.env[key] !== undefined) env[key] = process.env[key]
  return {
    ...env,
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
    DJANGO_SETTINGS_MODULE: 'backend.settings',
    SAGE_ENV: 'test',
    SAGE_SECRET_KEY: secretKey,
    SAGE_ALLOWED_HOSTS: '127.0.0.1,localhost',
    SAGE_DB_NAME: dbName,
    SAGE_DB_USER: 'postgres',
    SAGE_DB_PASSWORD: '',
    SAGE_DB_HOST: '127.0.0.1',
    SAGE_DB_PORT: String(dbPort),
    SAGE_MEDIA_ROOT: mediaRoot,
  }
}

const EXTRA_SEED_SCRIPT = String.raw`
import hashlib
import json
import os
import sys
from datetime import timedelta

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
import django
django.setup()

from django.contrib.auth import get_user_model
from django.contrib.sessions.backends.db import SessionStore
from django.db import transaction
from django.utils import timezone
from backend.desktop_governance.models import ConnectorConnection
from backend.models import BillingAccount, StoreApiKey

params = json.loads(sys.argv[1])
User = get_user_model()
owner = User.objects.get(pk=int(params['ownerUserId']))
owner_account = BillingAccount.objects.get(pk=params['ownerAccountId'])
now = timezone.now()
with transaction.atomic():
    connector, _ = ConnectorConnection.objects.get_or_create(
        account=owner_account,
        connector_type='shopify',
        external_account_id='h4-wire-shop',
        defaults={
            'display_name': 'H4 Wire Shop',
            'config_state': 'configured',
            'auth_state': 'authorized',
            'runtime_state': 'healthy',
            'permission_tier': 'read_only',
        },
    )
    token = params['apiToken']
    key_hash = hashlib.sha256(token.encode('ascii')).hexdigest()
    api_key, created_key = StoreApiKey.objects.get_or_create(
        key_hash=key_hash,
        defaults={
            'account': owner_account,
            'name': 'h4-wire-key',
            'display_prefix': 'sk-sage-' + owner_account.pk.hex[:4] + '-',
            'last4': token[-4:],
            'workflows': [],
            'monthly_budget': 10000,
            'per_run_cap': 1000,
            'validity_days': 30,
            'expires_at': now + timedelta(days=30),
            'source': 'manual',
            'client_name': 'h4-wire',
            'created_by': owner,
        },
    )
    session = SessionStore()
    session['_auth_user_id'] = str(owner.pk)
    session['_auth_user_backend'] = 'django.contrib.auth.backends.ModelBackend'
    session['_auth_user_hash'] = owner.get_session_auth_hash()
    session['active_account_id'] = str(owner_account.pk)
    session['_csrf_token'] = params['csrfSecret']
    session.create()
result = {
    'connectorId': str(connector.connection_id),
    'apiKeyId': str(api_key.pk),
    'apiKeyCreated': bool(created_key),
    'sessionKey': session.session_key,
    'ownerUserId': str(owner.pk),
    'ownerAccountId': str(owner_account.pk),
}
print('__H4_RESULT__=' + json.dumps(result))
`

function runExtraSeed({ dest, dbName, dbPort, secretKey, mediaRoot, payload }) {
  const env = buildDjangoProcessEnv({ dest, dbName, dbPort, secretKey, mediaRoot })
  const stdout = execFileSync(
    resolvePythonExecutable(),
    ['-c', EXTRA_SEED_SCRIPT, JSON.stringify(payload)],
    { cwd: dest, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 },
  )
  const line = stdout.split(/\r?\n/u).reverse().find((item) => item.startsWith('__H4_RESULT__='))
  if (!line) throw new Error('extra seed result marker missing')
  return JSON.parse(line.slice('__H4_RESULT__='.length))
}


export { runExtraSeed }
