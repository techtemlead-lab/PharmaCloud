from __future__ import annotations

import json
from typing import Any

SUPPORTED_PROVIDERS = {
    'sslcommerz',
    'eps',
    'bkash',
    'nagad',
    'aamarpay',
    'shurjopay',
    'uddoktapay',
    'stripe',
    'manual',
}

PROVIDER_SPECS: dict[str, dict[str, str]] = {
    'sslcommerz': {
        'name': 'SSLCommerz',
        'sandbox_endpoint': 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php',
        'live_endpoint': 'https://securepay.sslcommerz.com/gwprocess/v4/api.php',
    },
    'eps': {
        'name': 'EPS Payment',
        'sandbox_endpoint': 'https://sandboxpgapi.eps.com.bd/v1/Auth/GetToken',
        'live_endpoint': 'https://pgapi.eps.com.bd/v1/Auth/GetToken',
    },
    'bkash': {
        'name': 'bKash Tokenized',
        'sandbox_endpoint': 'https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout',
        'live_endpoint': 'https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized/checkout',
    },
    'nagad': {
        'name': 'Nagad Merchant',
        'sandbox_endpoint': 'https://sandbox.mynagad.com:10080/remote-payment-gateway-1.0',
        'live_endpoint': 'https://api.mynagad.com/api/dfs',
    },
    'aamarpay': {
        'name': 'aamarPay',
        'sandbox_endpoint': 'https://sandbox.aamarpay.com/jsonpost.php',
        'live_endpoint': 'https://secure.aamarpay.com/jsonpost.php',
    },
    'shurjopay': {
        'name': 'ShurjoPay',
        'sandbox_endpoint': 'https://sandbox.shurjopayment.com/api/get_token',
        'live_endpoint': 'https://engine.shurjopayment.com/api/get_token',
    },
    'uddoktapay': {
        'name': 'UddoktaPay',
        'sandbox_endpoint': 'https://sandbox.uddoktapay.com/api/checkout-v2',
        'live_endpoint': 'https://pay.yourdomain.com/api/checkout-v2',
    },
    'stripe': {
        'name': 'Stripe',
        'sandbox_endpoint': 'https://api.stripe.com/v1',
        'live_endpoint': 'https://api.stripe.com/v1',
    },
    'manual': {
        'name': 'Manual / Bank Transfer',
        'sandbox_endpoint': 'Offline Verification Queue',
        'live_endpoint': 'Offline Verification Queue',
    },
}


def normalize_provider(provider: str) -> str:
    key = (provider or '').strip().lower()
    if key == 'manual_bank':
        return 'manual'
    return key


def get_provider_spec(provider: str) -> dict[str, str]:
    key = normalize_provider(provider)
    return PROVIDER_SPECS.get(
        key,
        {
            'name': key.upper() or 'Unknown Gateway',
            'sandbox_endpoint': '',
            'live_endpoint': '',
        },
    )


def parse_credentials_dict(raw: Any) -> dict[str, str]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw) if raw.strip() else {}
        except Exception:
            raw = {}
    if not isinstance(raw, dict):
        return {}
    return {str(k): str(v or '').strip() for k, v in raw.items() if v is not None}


GATEWAY_REQUIRED_FIELDS: dict[str, tuple[str, ...]] = {
    'sslcommerz': ('store_id', 'store_passwd'),
    'eps': ('merchant_id', 'store_id', 'username', 'password', 'hash_key'),
    'bkash': ('app_key', 'app_secret', 'username', 'password'),
    'nagad': ('merchant_id', 'merchant_number', 'public_key', 'private_key'),
    'aamarpay': ('store_id', 'signature_key'),
    'shurjopay': ('username', 'password', 'prefix'),
    'uddoktapay': ('api_key', 'base_url'),
    'stripe': ('publishable_key', 'secret_key'),
    'manual': ('account_title', 'instructions'),
}

GATEWAY_SECRET_FIELDS: dict[str, tuple[str, ...]] = {
    'sslcommerz': ('store_passwd',),
    'eps': ('password', 'hash_key'),
    'bkash': ('app_secret', 'password'),
    'nagad': ('private_key',),
    'aamarpay': ('signature_key',),
    'shurjopay': ('password',),
    'uddoktapay': ('api_key',),
    'stripe': ('secret_key', 'webhook_secret'),
    'manual': (),
}


def mask_secret(value: str) -> str:
    text = str(value or '').strip()
    if not text:
        return ''
    if len(text) <= 6:
        return '•' * len(text)
    return f'{text[:3]}••••{text[-3:]}'


def merge_credentials(provider: str, existing_creds: dict | None, incoming_creds: dict | None) -> dict:
    """Merge new credentials with existing credentials, preserving saved secrets when blank."""
    provider_key = normalize_provider(provider)
    secrets = set(GATEWAY_SECRET_FIELDS.get(provider_key, ()))
    merged: dict[str, str] = {}
    if isinstance(existing_creds, dict):
        for k, v in existing_creds.items():
            if v is not None:
                merged[str(k)] = str(v).strip()

    if isinstance(incoming_creds, dict):
        for k, v in incoming_creds.items():
            key = str(k)
            val = str(v or '').strip()
            if key in secrets:
                if val:
                    merged[key] = val
            else:
                merged[key] = val
    return merged


def get_configured_fields(creds: dict | None) -> list[str]:
    if not isinstance(creds, dict):
        return []
    return [k for k, v in creds.items() if str(v or '').strip()]


def extract_public_credentials(provider: str, creds: dict | None) -> dict[str, str]:
    """Return non-secret fields plainly and masked previews for secret fields."""
    if not isinstance(creds, dict):
        return {}
    provider_key = normalize_provider(provider)
    secrets = set(GATEWAY_SECRET_FIELDS.get(provider_key, ()))
    out: dict[str, str] = {}
    for k, v in creds.items():
        val = str(v or '').strip()
        if not val:
            continue
        out[k] = mask_secret(val) if k in secrets else val
    return out


def is_gateway_configured(provider: str, creds: dict | None) -> bool:
    provider_key = normalize_provider(provider)
    required = GATEWAY_REQUIRED_FIELDS.get(provider_key, ())
    if not isinstance(creds, dict):
        return len(required) == 0
    return all(bool(str(creds.get(f) or '').strip()) for f in required)


def validate_gateway_credentials(provider: str, creds: Any, mode: str = 'sandbox') -> dict[str, Any]:
    """Validate required gateway fields and environment prefixes (e.g. Stripe pk_/sk_ test vs live)."""
    provider_key = normalize_provider(provider)
    norm_mode = (mode or 'sandbox').strip().lower()
    spec = get_provider_spec(provider_key)
    endpoint = (
        spec.get('live_endpoint', '') if norm_mode == 'live' else spec.get('sandbox_endpoint', '')
    )

    if provider_key not in SUPPORTED_PROVIDERS:
        return {
            'ok': False,
            'status': 'failed',
            'message': f'Unsupported payment provider: {provider_key}',
            'missing_fields': [],
            'endpoint': endpoint,
        }

    data = parse_credentials_dict(creds)
    required = GATEWAY_REQUIRED_FIELDS.get(provider_key, ())
    missing = [f for f in required if not str(data.get(f) or '').strip()]
    if missing:
        return {
            'ok': False,
            'status': 'failed',
            'message': f'Missing required fields: {", ".join(missing)}',
            'missing_fields': missing,
            'endpoint': endpoint,
        }

    if provider_key == 'stripe':
        pk = str(data.get('publishable_key') or '').strip()
        sk = str(data.get('secret_key') or '').strip()
        if norm_mode == 'live':
            if not (pk.startswith('pk_live_') and sk.startswith('sk_live_')):
                return {
                    'ok': False,
                    'status': 'failed',
                    'message': 'Live Stripe mode requires pk_live_ and sk_live_ keys.',
                    'missing_fields': [],
                    'endpoint': endpoint,
                }
        else:
            if not (pk.startswith('pk_test_') and sk.startswith('sk_test_')):
                return {
                    'ok': False,
                    'status': 'failed',
                    'message': 'Sandbox Stripe mode requires pk_test_ and sk_test_ keys.',
                    'missing_fields': [],
                    'endpoint': endpoint,
                }

    if provider_key == 'uddoktapay':
        base_url = str(data.get('base_url') or '').strip()
        if not base_url.startswith(('http://', 'https://')):
            return {
                'ok': False,
                'status': 'failed',
                'message': 'UddoktaPay Base URL must start with http:// or https://.',
                'missing_fields': [],
                'endpoint': endpoint,
            }
        endpoint = f"{base_url.rstrip('/')}/api/checkout-v2"

    return {
        'ok': True,
        'status': 'passed',
        'message': f'{spec["name"]} ({norm_mode.upper()}) credentials validated successfully.',
        'missing_fields': [],
        'endpoint': endpoint,
    }
