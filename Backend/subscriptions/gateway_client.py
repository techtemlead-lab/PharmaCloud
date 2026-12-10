from __future__ import annotations

import base64
import hashlib
import hmac
import json
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from subscriptions.gateways import (
    get_provider_spec,
    normalize_provider,
    parse_credentials_dict,
    validate_gateway_credentials,
)


def _http_request(
    url: str,
    method: str = 'GET',
    headers: Optional[Dict[str, str]] = None,
    json_body: Optional[Dict[str, Any]] = None,
    form_body: Optional[Dict[str, Any]] = None,
    timeout: int = 15,
) -> Tuple[int, Dict[str, Any], str]:
    req_headers = {'Accept': 'application/json', 'User-Agent': 'PharmaCloud-SaaS/1.0'}
    if headers:
        req_headers.update(headers)

    data_bytes: Optional[bytes] = None
    if json_body is not None:
        data_bytes = json.dumps(json_body).encode('utf-8')
        req_headers.setdefault('Content-Type', 'application/json')
    elif form_body is not None:
        data_bytes = urllib.parse.urlencode(form_body).encode('utf-8')
        req_headers.setdefault('Content-Type', 'application/x-www-form-urlencoded')

    req = urllib.request.Request(url, data=data_bytes, headers=req_headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw_text = resp.read().decode('utf-8', errors='replace')
            try:
                parsed = json.loads(raw_text) if raw_text.strip() else {}
            except Exception:
                parsed = {}
            if not isinstance(parsed, dict):
                parsed = {'_raw': parsed}
            return int(resp.status), parsed, raw_text
    except urllib.error.HTTPError as err:
        raw_text = err.read().decode('utf-8', errors='replace') if err.fp else str(err)
        try:
            parsed = json.loads(raw_text) if raw_text.strip() else {}
        except Exception:
            parsed = {}
        if not isinstance(parsed, dict):
            parsed = {'_raw': parsed}
        return int(err.code), parsed, raw_text
    except Exception as exc:
        return 0, {'_network_error': str(exc)}, str(exc)


def verify_stripe_webhook_signature(raw_body: bytes, sig_header: str, webhook_secret: str) -> bool:
    if not sig_header or not webhook_secret:
        return False
    parts = [p.strip() for p in sig_header.split(',') if '=' in p]
    timestamp = None
    v1_sigs = []
    for p in parts:
        k, v = p.split('=', 1)
        if k.strip() == 't':
            timestamp = v.strip()
        elif k.strip() == 'v1':
            v1_sigs.append(v.strip())
    if not timestamp or not v1_sigs:
        return False

    signed_payload = f'{timestamp}.'.encode('utf-8') + raw_body
    expected = hmac.new(
        webhook_secret.encode('utf-8'),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in v1_sigs)


def _bkash_base(mode: str) -> str:
    return (
        'https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout'
        if (mode or 'sandbox').lower() == 'sandbox'
        else 'https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized/checkout'
    )


def _shurjopay_base(mode: str) -> str:
    return (
        'https://sandbox.shurjopayment.com'
        if (mode or 'sandbox').lower() == 'sandbox'
        else 'https://engine.shurjopayment.com'
    )


def _eps_base(mode: str) -> str:
    return (
        'https://sandboxpgapi.eps.com.bd'
        if (mode or 'sandbox').lower() == 'sandbox'
        else 'https://pgapi.eps.com.bd'
    )


def _sslcommerz_base(mode: str) -> str:
    return (
        'https://sandbox.sslcommerz.com'
        if (mode or 'sandbox').lower() == 'sandbox'
        else 'https://securepay.sslcommerz.com'
    )


def _sslcommerz_password_candidates(store_id: str, store_passwd: str, mode: str) -> List[str]:
    """Return ordered SSLCommerz store_passwd candidates (including <store_id>@ssl in sandbox mode)."""
    sid = (store_id or '').strip()
    spw = (store_passwd or '').strip()
    candidates: List[str] = []
    if spw:
        candidates.append(spw)
    if (mode or 'sandbox').strip().lower() == 'sandbox' and sid:
        sandbox_api_pw = f'{sid}@ssl'
        if sandbox_api_pw not in candidates:
            candidates.append(sandbox_api_pw)
    return candidates or ([''] if not spw else [])


def _aamarpay_base(mode: str) -> str:
    return (
        'https://sandbox.aamarpay.com'
        if (mode or 'sandbox').lower() == 'sandbox'
        else 'https://secure.aamarpay.com'
    )


def _eps_hash(hash_key: str, data_str: str) -> str:
    digest = hmac.new(
        hash_key.encode('utf-8'),
        data_str.encode('utf-8'),
        hashlib.sha512,
    ).digest()
    return base64.b64encode(digest).decode('utf-8')


def test_gateway_connection(
    provider: str,
    credentials_raw: Any,
    mode: str = 'sandbox',
) -> Dict[str, Any]:
    prov = normalize_provider(provider)
    norm_mode = (mode or 'sandbox').strip().lower()
    fmt = validate_gateway_credentials(prov, credentials_raw, norm_mode)
    if not fmt.get('ok'):
        return fmt

    creds = parse_credentials_dict(credentials_raw)
    spec = get_provider_spec(prov)
    endpoint = fmt.get('endpoint', '')

    if prov == 'manual':
        return fmt

    if prov == 'nagad':
        pub = creds.get('public_key', '')
        if 'BEGIN' not in pub and len(pub) < 64:
            return {
                'ok': False,
                'status': 'failed',
                'message': 'Nagad PG Public Key must be a valid PEM or base64 RSA public key.',
                'missing_fields': [],
                'endpoint': endpoint,
            }
        return {
            'ok': True,
            'status': 'passed',
            'message': f"{spec['name']} ({norm_mode.upper()}) RSA keys formatted correctly.",
            'missing_fields': [],
            'endpoint': endpoint,
        }

    if prov == 'stripe':
        status_code, data, raw = _http_request(
            'https://api.stripe.com/v1/balance',
            method='GET',
            headers={'Authorization': f"Bearer {creds['secret_key']}"},
        )
        if status_code == 0:
            return {
                'ok': False,
                'status': 'failed',
                'message': f"Could not reach Stripe API: {data.get('_network_error')}",
                'missing_fields': [],
                'endpoint': endpoint,
            }
        if status_code == 200:
            return {
                'ok': True,
                'status': 'passed',
                'message': f'Stripe ({norm_mode.upper()}) API authenticated successfully.',
                'missing_fields': [],
                'endpoint': endpoint,
            }
        err_msg = (data.get('error') or {}).get('message') or raw or f'HTTP {status_code}'
        return {
            'ok': False,
            'status': 'failed',
            'message': f'Stripe API error ({status_code}): {err_msg}',
            'missing_fields': [],
            'endpoint': endpoint,
        }

    if prov == 'sslcommerz':
        base = _sslcommerz_base(norm_mode)
        store_id = creds['store_id']
        raw_passwd = creds['store_passwd']
        candidates = _sslcommerz_password_candidates(store_id, raw_passwd, norm_mode)
        last_reason = ''
        for candidate_pw in candidates:
            probe_form = {
                'store_id': store_id,
                'store_passwd': candidate_pw,
                'total_amount': '10.00',
                'currency': 'BDT',
                'tran_id': 'CONN_PROBE',
                'success_url': 'https://example.com/ssl/success',
                'fail_url': 'https://example.com/ssl/fail',
                'cancel_url': 'https://example.com/ssl/cancel',
                'cus_name': 'Connection Probe',
                'cus_email': 'probe@example.com',
                'cus_add1': 'Dhaka',
                'cus_city': 'Dhaka',
                'cus_postcode': '1200',
                'cus_country': 'Bangladesh',
                'cus_phone': '01700000000',
                'shipping_method': 'NO',
                'product_name': 'Gateway Connection Probe',
                'product_category': 'SaaS Subscription',
                'product_profile': 'non-physical-goods',
            }
            status_code, data, raw = _http_request(
                f'{base}/gwprocess/v4/api.php',
                method='POST',
                form_body=probe_form,
            )
            if status_code == 0:
                return {
                    'ok': False,
                    'status': 'failed',
                    'message': f"Could not reach SSLCommerz: {data.get('_network_error')}",
                    'missing_fields': [],
                    'endpoint': endpoint,
                }
            st = str(data.get('status') or '').upper()
            if st == 'SUCCESS' and data.get('GatewayPageURL'):
                used_fallback = candidate_pw != raw_passwd and candidate_pw == f'{store_id}@ssl'
                msg = (
                    f"SSLCommerz (SANDBOX) verified using Store API Password '{store_id}@ssl' and saved automatically."
                    if used_fallback
                    else f'SSLCommerz ({norm_mode.upper()}) store credentials verified.'
                )
                return {
                    'ok': True,
                    'status': 'passed',
                    'message': msg,
                    'resolved_store_passwd': candidate_pw,
                    'missing_fields': [],
                    'endpoint': endpoint,
                }
            reason = str(data.get('failedreason') or data.get('error') or '').strip()
            if not reason and raw and not raw.strip().startswith('{'):
                reason = raw.strip()
            last_reason = reason or f'HTTP {status_code}'

        hint = (
            f" (for SSLCommerz Sandbox, use your Store API Password '{store_id}@ssl', not your Merchant Panel login password)"
            if norm_mode == 'sandbox'
            else ''
        )
        clean_reason = last_reason or 'Invalid Store ID or Store Password'
        return {
            'ok': False,
            'status': 'failed',
            'message': f'SSLCommerz authentication failed: {clean_reason}{hint}',
            'missing_fields': [],
            'endpoint': endpoint,
        }

    if prov == 'aamarpay':
        base = _aamarpay_base(norm_mode)
        qs = urllib.parse.urlencode(
            {
                'request_id': 'CONN_PROBE',
                'store_id': creds['store_id'],
                'signature_key': creds['signature_key'],
                'type': 'json',
            }
        )
        status_code, data, raw = _http_request(
            f'{base}/api/v1/trxcheck/request.php?{qs}',
            method='GET',
        )
        if status_code == 0:
            return {
                'ok': False,
                'status': 'failed',
                'message': f"Could not reach aamarPay: {data.get('_network_error')}",
                'missing_fields': [],
                'endpoint': endpoint,
            }
        low_raw = (raw or '').lower()
        if status_code in (401, 403) or any(
            k in low_raw for k in ('invalid store', 'invalid signature', 'authentication', 'unauthorized')
        ):
            return {
                'ok': False,
                'status': 'failed',
                'message': f"aamarPay authentication failed: {data.get('msg') or data.get('error') or raw}",
                'missing_fields': [],
                'endpoint': endpoint,
            }
        return {
            'ok': True,
            'status': 'passed',
            'message': f'aamarPay ({norm_mode.upper()}) credentials verified.',
            'missing_fields': [],
            'endpoint': endpoint,
        }

    if prov == 'uddoktapay':
        base_url = creds['base_url'].rstrip('/')
        status_code, data, raw = _http_request(
            f'{base_url}/api/verify-payment',
            method='POST',
            headers={'RT-UDDOKTAPAY-API-KEY': creds['api_key']},
            json_body={'invoice_id': 'CONN_PROBE'},
        )
        if status_code == 0:
            return {
                'ok': False,
                'status': 'failed',
                'message': f"Could not reach UddoktaPay: {data.get('_network_error')}",
                'missing_fields': [],
                'endpoint': f'{base_url}/api/checkout-v2',
            }
        msg = str(data.get('message') or raw or '')
        if status_code in (401, 403) or 'api key' in msg.lower() or 'unauthorized' in msg.lower():
            return {
                'ok': False,
                'status': 'failed',
                'message': f'UddoktaPay API key invalid: {msg}',
                'missing_fields': [],
                'endpoint': f'{base_url}/api/checkout-v2',
            }
        return {
            'ok': True,
            'status': 'passed',
            'message': f'UddoktaPay ({norm_mode.upper()}) API connected successfully.',
            'missing_fields': [],
            'endpoint': f'{base_url}/api/checkout-v2',
        }

    if prov == 'bkash':
        base = _bkash_base(norm_mode)
        status_code, data, raw = _http_request(
            f'{base}/token/grant',
            method='POST',
            headers={'username': creds['username'], 'password': creds['password']},
            json_body={'app_key': creds['app_key'], 'app_secret': creds['app_secret']},
        )
        if status_code == 0:
            return {
                'ok': False,
                'status': 'failed',
                'message': f"Could not reach bKash API: {data.get('_network_error')}",
                'missing_fields': [],
                'endpoint': endpoint,
            }
        if data.get('id_token'):
            explicit_cb = str(creds.get('callback_url') or '').strip().split('?')[0]
            if explicit_cb and norm_mode == 'sandbox':
                sc_cr, cr_data, cr_raw = _http_request(
                    f'{base}/create',
                    method='POST',
                    headers={'Authorization': data['id_token'], 'X-APP-Key': creds['app_key']},
                    json_body={
                        'mode': '0011',
                        'payerReference': '01770618575',
                        'callbackURL': explicit_cb,
                        'amount': '1.00',
                        'currency': 'BDT',
                        'intent': 'sale',
                        'merchantInvoiceNumber': 'CONNPROBE01',
                    },
                )
                if sc_cr == 0:
                    return {
                        'ok': False,
                        'status': 'failed',
                        'message': f"Could not reach bKash create endpoint: {cr_data.get('_network_error') or cr_raw}",
                        'missing_fields': [],
                        'endpoint': endpoint,
                    }
                if cr_data.get('bkashURL'):
                    return {
                        'ok': True,
                        'status': 'passed',
                        'message': f'bKash ({norm_mode.upper()}) token grant and Callback URL verified.',
                        'missing_fields': [],
                        'endpoint': endpoint,
                    }
                err_code = str(cr_data.get('statusCode') or cr_data.get('externalCode') or '').strip()
                msg = str(
                    cr_data.get('statusMessage')
                    or cr_data.get('errorMessageEn')
                    or cr_raw
                    or f'HTTP {sc_cr}'
                ).strip()
                low_msg = msg.lower()
                low_raw = (cr_raw or '').lower()
                if '<html' in low_msg or 'request rejected' in low_msg or '<html' in low_raw:
                    msg = 'Request blocked by bKash WAF for configured Callback URL'
                if err_code == '2049' or 'callback' in msg.lower():
                    return {
                        'ok': False,
                        'status': 'failed',
                        'message': (
                            f"bKash token grant succeeded, but bKash rejected Callback URL ({explicit_cb}) "
                            f"[code {err_code or '2049'}: {msg}]. "
                            'bKash validates callbackURL against domains whitelisted on your bKash Merchant App — '
                            'shared public sandbox credentials (such as sandboxTokenizedUser02) do not whitelist '
                            'custom or tunnel domains. Use your own bKash merchant sandbox/live credentials whose '
                            'callback domain is whitelisted with bKash.'
                        ),
                        'missing_fields': [],
                        'endpoint': endpoint,
                    }
                return {
                    'ok': False,
                    'status': 'failed',
                    'message': f'bKash token grant succeeded, but checkout probe failed: {msg}',
                    'missing_fields': [],
                    'endpoint': endpoint,
                }
            return {
                'ok': True,
                'status': 'passed',
                'message': f'bKash ({norm_mode.upper()}) token grant succeeded.',
                'missing_fields': [],
                'endpoint': endpoint,
            }
        return {
            'ok': False,
            'status': 'failed',
            'message': f"bKash authentication failed: {data.get('statusMessage') or data.get('msg') or raw}",
            'missing_fields': [],
            'endpoint': endpoint,
        }

    if prov == 'shurjopay':
        base = _shurjopay_base(norm_mode)
        status_code, data, raw = _http_request(
            f'{base}/api/get_token',
            method='POST',
            json_body={'username': creds['username'], 'password': creds['password']},
        )
        if status_code == 0:
            return {
                'ok': False,
                'status': 'failed',
                'message': f"Could not reach ShurjoPay API: {data.get('_network_error')}",
                'missing_fields': [],
                'endpoint': endpoint,
            }
        if data.get('token'):
            return {
                'ok': True,
                'status': 'passed',
                'message': f'ShurjoPay ({norm_mode.upper()}) token issued successfully.',
                'missing_fields': [],
                'endpoint': endpoint,
            }
        return {
            'ok': False,
            'status': 'failed',
            'message': f"ShurjoPay authentication failed: {data.get('message') or raw}",
            'missing_fields': [],
            'endpoint': endpoint,
        }

    if prov == 'eps':
        base = _eps_base(norm_mode)
        status_code, data, raw = _http_request(
            f'{base}/v1/Auth/GetToken',
            method='POST',
            headers={'x-hash': _eps_hash(creds['hash_key'], creds['username'])},
            json_body={'userName': creds['username'], 'password': creds['password']},
        )
        if status_code == 0:
            return {
                'ok': False,
                'status': 'failed',
                'message': f"Could not reach EPS API: {data.get('_network_error')}",
                'missing_fields': [],
                'endpoint': endpoint,
            }
        if data.get('token'):
            return {
                'ok': True,
                'status': 'passed',
                'message': f'EPS ({norm_mode.upper()}) token issued successfully.',
                'missing_fields': [],
                'endpoint': endpoint,
            }
        return {
            'ok': False,
            'status': 'failed',
            'message': f"EPS authentication failed: {data.get('errorMessage') or data.get('message') or raw}",
            'missing_fields': [],
            'endpoint': endpoint,
        }

    return fmt


def initiate_gateway_checkout(
    *,
    provider: str,
    credentials_raw: Any,
    mode: str,
    amount: Decimal,
    currency: str,
    tx_id: str,
    invoice_id: str,
    invoice_number: str,
    plan_name: str,
    customer_name: str,
    customer_email: str,
    customer_phone: str,
    backend_base_url: str,
    frontend_origin: str,
    callback_base_path: str = '/api/billing/callback',
    ipn_base_path: str = '/api/billing/ipn',
    webhook_base_path: str = '/api/billing/webhooks',
    result_path: str = '/billing/payment-result',
    scope: str = 'platform',
    target_type: str = 'invoice',
) -> Dict[str, str]:
    prov = normalize_provider(provider)
    norm_mode = (mode or 'sandbox').strip().lower()
    fmt = validate_gateway_credentials(prov, credentials_raw, norm_mode)
    if not fmt.get('ok'):
        raise ValueError(fmt.get('message') or f'Invalid {prov} gateway credentials.')

    creds = parse_credentials_dict(credentials_raw)
    be = backend_base_url.rstrip('/')
    fe = frontend_origin.rstrip('/')
    cb_base = '/' + callback_base_path.strip('/')
    ipn_base = '/' + ipn_base_path.strip('/')
    wh_base = '/' + webhook_base_path.strip('/')
    res_path = '/' + result_path.strip('/')
    amt_str = f'{Decimal(str(amount)):.2f}'
    curr = (currency or 'BDT').strip().upper()
    target_param = (
        'order_id'
        if target_type == 'order'
        else 'appointment_id'
        if target_type == 'appointment'
        else 'invoice_id'
    )

    if prov == 'stripe':
        unit_amount = max(1, int(round(Decimal(str(amount)) * 100)))
        success_url = (
            f'{fe}{res_path}?provider=stripe'
            f'&scope={urllib.parse.quote(scope)}'
            f'&target_type={urllib.parse.quote(target_type)}'
            f'&{target_param}={urllib.parse.quote(invoice_id)}'
            f'&invoice_id={urllib.parse.quote(invoice_id)}'
            f'&tx_id={urllib.parse.quote(tx_id)}'
            f'&session_id={{CHECKOUT_SESSION_ID}}'
        )
        cancel_url = (
            f'{fe}{res_path}?provider=stripe'
            f'&scope={urllib.parse.quote(scope)}'
            f'&target_type={urllib.parse.quote(target_type)}'
            f'&{target_param}={urllib.parse.quote(invoice_id)}'
            f'&invoice_id={urllib.parse.quote(invoice_id)}'
            f'&tx_id={urllib.parse.quote(tx_id)}'
            f'&status=cancelled'
        )
        form = {
            'mode': 'payment',
            'line_items[0][price_data][currency]': curr.lower(),
            'line_items[0][price_data][product_data][name]': f'{plan_name} ({invoice_number})',
            'line_items[0][price_data][unit_amount]': str(unit_amount),
            'line_items[0][quantity]': '1',
            'success_url': success_url,
            'cancel_url': cancel_url,
            'client_reference_id': tx_id,
            'metadata[invoice_id]': invoice_id,
            'metadata[target_id]': invoice_id,
            'metadata[target_type]': target_type,
            'metadata[scope]': scope,
            'metadata[transaction_id]': tx_id,
            'metadata[invoice_number]': invoice_number,
        }
        if customer_email:
            form['customer_email'] = customer_email

        status_code, data, raw = _http_request(
            'https://api.stripe.com/v1/checkout/sessions',
            method='POST',
            headers={'Authorization': f"Bearer {creds['secret_key']}"},
            form_body=form,
        )
        if status_code == 0:
            raise ValueError(f"Could not connect to Stripe API: {data.get('_network_error')}")
        if status_code >= 400 or not data.get('url'):
            err_msg = (data.get('error') or {}).get('message') or raw or f'HTTP {status_code}'
            raise ValueError(f'Stripe Checkout creation failed: {err_msg}')
        return {'payment_url': data['url'], 'gateway_session_id': data.get('id', '')}

    if prov == 'sslcommerz':
        base = _sslcommerz_base(norm_mode)
        cb_query = (
            f'?invoice_id={urllib.parse.quote(invoice_id)}'
            f'&tx_id={urllib.parse.quote(tx_id)}'
            f'&scope={urllib.parse.quote(scope)}'
            f'&target_type={urllib.parse.quote(target_type)}'
            f'&frontend_origin={urllib.parse.quote(fe)}'
        )
        candidates = _sslcommerz_password_candidates(creds['store_id'], creds['store_passwd'], norm_mode)
        last_err = ''
        for candidate_pw in candidates:
            form = {
                'store_id': creds['store_id'],
                'store_passwd': candidate_pw,
                'total_amount': amt_str,
                'currency': curr,
                'tran_id': tx_id,
                'success_url': f'{be}{cb_base}/sslcommerz/success/{cb_query}',
                'fail_url': f'{be}{cb_base}/sslcommerz/fail/{cb_query}',
                'cancel_url': f'{be}{cb_base}/sslcommerz/cancel/{cb_query}',
                'ipn_url': f'{be}{ipn_base}/sslcommerz/',
                'cus_name': customer_name or 'Customer',
                'cus_email': customer_email or 'customer@example.com',
                'cus_add1': 'Dhaka',
                'cus_city': 'Dhaka',
                'cus_postcode': '1200',
                'cus_country': 'Bangladesh',
                'cus_phone': customer_phone or '01700000000',
                'shipping_method': 'NO',
                'product_name': plan_name,
                'product_category': 'Healthcare',
                'product_profile': 'non-physical-goods',
                'value_a': invoice_id,
                'value_b': fe,
                'value_c': target_type,
            }
            status_code, data, raw = _http_request(
                f'{base}/gwprocess/v4/api.php',
                method='POST',
                form_body=form,
            )
            if status_code == 0:
                raise ValueError(f"Could not connect to SSLCommerz: {data.get('_network_error')}")
            if str(data.get('status') or '').upper() == 'SUCCESS' and data.get('GatewayPageURL'):
                return {'payment_url': data['GatewayPageURL'], 'gateway_session_id': data.get('sessionkey', '')}
            reason = str(data.get('failedreason') or data.get('error') or raw or f'HTTP {status_code}')
            last_err = reason
            low_reason = reason.lower()
            if not any(k in low_reason for k in ('credential', 'store', 'password', 'authentication', 'invalid')):
                break
        raise ValueError(f'SSLCommerz checkout failed: {last_err}')

    if prov == 'aamarpay':
        base = _aamarpay_base(norm_mode)
        cb_query = (
            f'?invoice_id={urllib.parse.quote(invoice_id)}'
            f'&tx_id={urllib.parse.quote(tx_id)}'
            f'&scope={urllib.parse.quote(scope)}'
            f'&target_type={urllib.parse.quote(target_type)}'
            f'&frontend_origin={urllib.parse.quote(fe)}'
        )
        digits_phone = ''.join(ch for ch in (customer_phone or '') if ch.isdigit()) or '01700000000'
        payload = {
            'store_id': creds['store_id'],
            'signature_key': creds['signature_key'],
            'tran_id': tx_id,
            'amount': amt_str,
            'currency': curr,
            'desc': f'{plan_name} ({invoice_number})',
            'cus_name': customer_name or 'Customer',
            'cus_email': customer_email or 'customer@example.com',
            'cus_add1': 'Dhaka',
            'cus_city': 'Dhaka',
            'cus_state': 'Dhaka',
            'cus_postcode': '1200',
            'cus_country': 'Bangladesh',
            'cus_phone': digits_phone,
            'success_url': f'{be}{cb_base}/aamarpay/success/{cb_query}',
            'fail_url': f'{be}{cb_base}/aamarpay/fail/{cb_query}',
            'cancel_url': f'{be}{cb_base}/aamarpay/cancel/{cb_query}',
            'opt_a': invoice_id,
            'opt_b': fe,
            'opt_c': tx_id,
            'opt_d': target_type,
            'type': 'json',
        }
        status_code, data, raw = _http_request(
            f'{base}/jsonpost.php',
            method='POST',
            json_body=payload,
        )
        if status_code == 0:
            raise ValueError(f"Could not connect to aamarPay: {data.get('_network_error')}")
        if not data.get('payment_url'):
            raise ValueError(
                f"aamarPay checkout failed: {data.get('reason') or data.get('msg') or raw or f'HTTP {status_code}'}"
            )
        return {'payment_url': data['payment_url'], 'gateway_session_id': tx_id}

    if prov == 'uddoktapay':
        base_url = creds['base_url'].rstrip('/')
        payload = {
            'full_name': customer_name or 'Customer',
            'email': customer_email or 'customer@example.com',
            'amount': amt_str,
            'metadata': {
                'invoice_id': invoice_id,
                'target_id': invoice_id,
                'target_type': target_type,
                'scope': scope,
                'transaction_id': tx_id,
                'frontend_origin': fe,
            },
            'redirect_url': (
                f'{fe}{res_path}?provider=uddoktapay'
                f'&scope={urllib.parse.quote(scope)}'
                f'&target_type={urllib.parse.quote(target_type)}'
                f'&{target_param}={urllib.parse.quote(invoice_id)}'
                f'&saas_invoice_id={urllib.parse.quote(invoice_id)}'
                f'&tx_id={urllib.parse.quote(tx_id)}'
            ),
            'return_type': 'GET',
            'cancel_url': (
                f'{fe}{res_path}?provider=uddoktapay'
                f'&scope={urllib.parse.quote(scope)}'
                f'&target_type={urllib.parse.quote(target_type)}'
                f'&{target_param}={urllib.parse.quote(invoice_id)}'
                f'&saas_invoice_id={urllib.parse.quote(invoice_id)}'
                f'&tx_id={urllib.parse.quote(tx_id)}&status=cancelled'
            ),
            'webhook_url': f'{be}{wh_base}/uddoktapay/',
        }
        status_code, data, raw = _http_request(
            f'{base_url}/api/checkout-v2',
            method='POST',
            headers={'RT-UDDOKTAPAY-API-KEY': creds['api_key']},
            json_body=payload,
        )
        if status_code == 0:
            raise ValueError(f"Could not connect to UddoktaPay: {data.get('_network_error')}")
        if not data.get('payment_url'):
            raise ValueError(
                f"UddoktaPay checkout failed: {data.get('message') or raw or f'HTTP {status_code}'}"
            )
        return {'payment_url': data['payment_url'], 'gateway_session_id': ''}

    if prov == 'bkash':
        base = _bkash_base(norm_mode)
        sc_tok, tok_data, tok_raw = _http_request(
            f'{base}/token/grant',
            method='POST',
            headers={'username': creds['username'], 'password': creds['password']},
            json_body={'app_key': creds['app_key'], 'app_secret': creds['app_secret']},
        )
        id_token = tok_data.get('id_token')
        if sc_tok == 0 or not id_token:
            raise ValueError(
                f"bKash token grant failed: {tok_data.get('statusMessage') or tok_data.get('_network_error') or tok_raw}"
            )
        payer_ref = ''.join(ch for ch in (customer_phone or '') if ch.isdigit()) or '01770618575'
        merch_inv = (
            ''.join(ch for ch in (tx_id or invoice_number or '') if ch.isalnum() or ch in ('-', '_'))
            or invoice_number
        )

        def _is_local_origin(url_val: str) -> bool:
            host = (urllib.parse.urlparse(url_val).hostname or '').lower()
            return host in ('localhost', '127.0.0.1', '::1') or host.endswith('.localhost')

        cb_candidates: List[str] = []
        explicit_cb = str(creds.get('callback_url') or '').strip().split('?')[0]
        if explicit_cb:
            cb_candidates.append(explicit_cb)
            stripped_cb = explicit_cb.rstrip('/')
            if stripped_cb and stripped_cb not in cb_candidates:
                cb_candidates.append(stripped_cb)
        else:
            clean_fe = fe.split('?')[0].rstrip('/')
            clean_be = be.split('?')[0].rstrip('/')
            if clean_fe and not _is_local_origin(clean_fe):
                cb_candidates.append(f'{clean_fe}{res_path}')
            if clean_be and not _is_local_origin(clean_be):
                cb_candidates.append(f'{clean_be}{cb_base}/bkash/return/')
            local_fe = clean_fe.replace('://127.0.0.1', '://localhost') if clean_fe else ''
            for local_cb in (
                f'{local_fe}{res_path}' if local_fe else '',
                f'http://localhost{res_path}',
            ):
                if local_cb and local_cb not in cb_candidates:
                    cb_candidates.append(local_cb)

        last_err = ''
        last_code = ''
        callback_rejected = False
        for cb_url in cb_candidates:
            sc_cr, cr_data, cr_raw = _http_request(
                f'{base}/create',
                method='POST',
                headers={'Authorization': id_token, 'X-APP-Key': creds['app_key']},
                json_body={
                    'mode': '0011',
                    'payerReference': payer_ref,
                    'callbackURL': cb_url,
                    'amount': amt_str,
                    'currency': 'BDT',
                    'intent': 'sale',
                    'merchantInvoiceNumber': merch_inv,
                },
            )
            if sc_cr == 0:
                raise ValueError(
                    f"Could not connect to bKash API: {cr_data.get('_network_error') or cr_raw}"
                )
            if cr_data.get('bkashURL'):
                return {
                    'payment_url': cr_data['bkashURL'],
                    'gateway_session_id': cr_data.get('paymentID', ''),
                }
            err_code = str(cr_data.get('statusCode') or cr_data.get('externalCode') or '').strip()
            msg = str(
                cr_data.get('statusMessage')
                or cr_data.get('errorMessageEn')
                or cr_raw
                or f'HTTP {sc_cr}'
            ).strip()
            low_msg = msg.lower()
            low_raw = (cr_raw or '').lower()
            if '<html' in low_msg or 'request rejected' in low_msg or '<html' in low_raw:
                msg = 'Request blocked by bKash WAF for local callback URL'
                last_err = msg
                last_code = err_code
                callback_rejected = True
                continue
            last_err = msg
            last_code = err_code
            if err_code == '2049' or 'callback' in low_msg:
                callback_rejected = True
                continue
            break

        if callback_rejected:
            if explicit_cb:
                raise ValueError(
                    f"bKash rejected the configured Callback URL ({explicit_cb}) "
                    f"[code {last_code or '2049'}: {last_err}]. "
                    'bKash validates callbackURL against domains whitelisted on your bKash Merchant App — '
                    'shared public sandbox credentials (such as sandboxTokenizedUser02) do not whitelist '
                    'custom or tunnel domains. Use bKash merchant credentials whose callback domain is '
                    'whitelisted with bKash.'
                )
            raise ValueError(
                f'bKash payment creation failed: {last_err}. '
                'bKash rejected local callback URLs; configure a public HTTPS Callback URL '
                'whitelisted on your bKash Merchant App under Payment Gateways -> bKash.'
            )
        raise ValueError(f'bKash payment creation failed: {last_err}')

    if prov == 'shurjopay':
        base = _shurjopay_base(norm_mode)
        sc_tok, tok_data, tok_raw = _http_request(
            f'{base}/api/get_token',
            method='POST',
            json_body={'username': creds['username'], 'password': creds['password']},
        )
        token = tok_data.get('token')
        execute_url = tok_data.get('execute_url') or f'{base}/api/secret-pay'
        store_id = tok_data.get('store_id')
        if sc_tok == 0 or not token:
            raise ValueError(
                f"ShurjoPay auth failed: {tok_data.get('message') or tok_data.get('_network_error') or tok_raw}"
            )
        cb_q = (
            f'?invoice_id={urllib.parse.quote(invoice_id)}'
            f'&tx_id={urllib.parse.quote(tx_id)}'
            f'&scope={urllib.parse.quote(scope)}'
            f'&target_type={urllib.parse.quote(target_type)}'
            f'&frontend_origin={urllib.parse.quote(fe)}'
        )
        ret_url = f'{be}{cb_base}/shurjopay/success/{cb_q}'
        can_url = f'{be}{cb_base}/shurjopay/cancel/{cb_q}'
        sc_pay, pay_data, pay_raw = _http_request(
            execute_url,
            method='POST',
            headers={'Authorization': f'Bearer {token}'},
            json_body={
                'prefix': creds['prefix'],
                'token': token,
                'return_url': ret_url,
                'cancel_url': can_url,
                'store_id': store_id,
                'amount': amt_str,
                'order_id': tx_id,
                'currency': curr,
                'customer_name': customer_name or 'Customer',
                'customer_address': 'Dhaka',
                'customer_phone': customer_phone or '01700000000',
                'customer_city': 'Dhaka',
                'customer_email': customer_email or 'customer@example.com',
                'client_ip': '127.0.0.1',
            },
        )
        if sc_pay == 0 or not pay_data.get('checkout_url'):
            raise ValueError(
                f"ShurjoPay checkout failed: {pay_data.get('message') or pay_data.get('_network_error') or pay_raw}"
            )
        return {'payment_url': pay_data['checkout_url'], 'gateway_session_id': pay_data.get('sp_order_id', '')}

    if prov == 'eps':
        base = _eps_base(norm_mode)
        sc_tok, tok_data, tok_raw = _http_request(
            f'{base}/v1/Auth/GetToken',
            method='POST',
            headers={'x-hash': _eps_hash(creds['hash_key'], creds['username'])},
            json_body={'userName': creds['username'], 'password': creds['password']},
        )
        token = tok_data.get('token')
        if sc_tok == 0 or not token:
            raise ValueError(
                f"EPS auth failed: {tok_data.get('errorMessage') or tok_data.get('_network_error') or tok_raw}"
            )
        q_common = (
            f'?invoice_id={urllib.parse.quote(invoice_id)}&tx_id={urllib.parse.quote(tx_id)}'
            f'&scope={urllib.parse.quote(scope)}&target_type={urllib.parse.quote(target_type)}'
            f'&frontend_origin={urllib.parse.quote(fe)}'
        )
        digits_phone = ''.join(ch for ch in (customer_phone or '') if ch.isdigit()) or '01700000000'
        sc_init, init_data, init_raw = _http_request(
            f'{base}/v1/EPSEngine/InitializeEPS',
            method='POST',
            headers={
                'Authorization': f'Bearer {token}',
                'x-hash': _eps_hash(creds['hash_key'], tx_id),
            },
            json_body={
                'merchantId': creds['merchant_id'],
                'storeId': creds['store_id'],
                'CustomerOrderId': tx_id,
                'merchantTransactionId': tx_id,
                'financialEntityId': 0,
                'transitionStatusId': 0,
                'transactionTypeId': 1,
                'totalAmount': float(Decimal(str(amount))),
                'ipAddress': '127.0.0.1',
                'version': '1',
                'successUrl': f'{be}{cb_base}/eps/success/{q_common}',
                'failUrl': f'{be}{cb_base}/eps/fail/{q_common}',
                'cancelUrl': f'{be}{cb_base}/eps/cancel/{q_common}',
                'customerName': customer_name or 'Customer',
                'customerEmail': customer_email or 'customer@example.com',
                'customerAddress': 'Dhaka',
                'customerAddress2': 'Dhaka',
                'customerCity': 'Dhaka',
                'customerState': 'Dhaka',
                'customerPostcode': '1200',
                'customerCountry': 'BD',
                'customerPhone': digits_phone,
                'shipmentName': customer_name or 'Customer',
                'shipmentAddress': 'Dhaka',
                'shipmentAddress2': 'Dhaka',
                'shipmentCity': 'Dhaka',
                'shipmentState': 'Dhaka',
                'shipmentPostcode': '1200',
                'shipmentCountry': 'BD',
                'valueA': invoice_id,
                'valueB': tx_id,
                'valueC': fe,
                'valueD': invoice_number,
                'shippingMethod': 'NO',
                'noOfItem': '1',
                'productName': plan_name,
                'productProfile': 'general',
                'productCategory': 'Healthcare',
            },
        )
        redirect_url = init_data.get('RedirectURL') or init_data.get('redirectURL')
        if sc_init == 0 or not redirect_url:
            raise ValueError(
                f"EPS initialization failed: {init_data.get('ErrorMessage') or init_data.get('_network_error') or init_raw}"
            )
        return {'payment_url': redirect_url, 'gateway_session_id': tx_id}

    if prov == 'nagad':
        raise ValueError(
            'Nagad direct RSA checkout requires the cryptography package or use SSLCommerz/aamarPay/Manual MFS.'
        )

    raise ValueError(f'Unsupported online payment gateway: {prov}')


def verify_gateway_payment(
    *,
    provider: str,
    credentials_raw: Any,
    mode: str,
    tx_id: str,
    session_id: str = '',
    val_id: str = '',
    extra: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    prov = normalize_provider(provider)
    norm_mode = (mode or 'sandbox').strip().lower()
    creds = parse_credentials_dict(credentials_raw)
    extra = extra or {}

    if prov == 'stripe':
        if not session_id:
            return {'paid': False, 'status': 'pending', 'message': 'Missing Stripe Checkout session_id.', 'gateway_ref': ''}
        sc, data, raw = _http_request(
            f'https://api.stripe.com/v1/checkout/sessions/{urllib.parse.quote(session_id)}',
            method='GET',
            headers={'Authorization': f"Bearer {creds.get('secret_key', '')}"},
        )
        if sc == 0 or sc >= 400:
            err = (data.get('error') or {}).get('message') or data.get('_network_error') or raw
            return {'paid': False, 'status': 'failed', 'message': f'Stripe verification failed: {err}', 'gateway_ref': session_id}
        pay_status = str(data.get('payment_status') or '').lower()
        sess_status = str(data.get('status') or '').lower()
        if pay_status == 'paid':
            meta = data.get('metadata') if isinstance(data.get('metadata'), dict) else {}
            return {
                'paid': True,
                'status': 'paid',
                'message': 'Stripe Checkout payment verified.',
                'gateway_ref': str(data.get('payment_intent') or session_id),
                'merchant_tx_id': str(
                    data.get('client_reference_id') or meta.get('transaction_id') or tx_id
                ),
                'target_id': str(meta.get('target_id') or meta.get('invoice_id') or ''),
            }
        if sess_status == 'expired':
            return {'paid': False, 'status': 'failed', 'message': 'Stripe Checkout session expired.', 'gateway_ref': session_id}
        return {'paid': False, 'status': 'pending', 'message': f'Stripe payment status: {pay_status or sess_status}', 'gateway_ref': session_id}

    if prov == 'sslcommerz':
        base = _sslcommerz_base(norm_mode)
        store_id = creds.get('store_id', '')
        candidates = _sslcommerz_password_candidates(store_id, creds.get('store_passwd', ''), norm_mode)

        if val_id:
            last_res: Dict[str, Any] = {'paid': False, 'status': 'failed', 'message': 'SSLCommerz validation failed.', 'gateway_ref': val_id}
            for candidate_pw in candidates:
                qs = urllib.parse.urlencode(
                    {
                        'val_id': val_id,
                        'store_id': store_id,
                        'store_passwd': candidate_pw,
                        'format': 'json',
                    }
                )
                sc, data, raw = _http_request(f'{base}/validator/api/validationserverAPI.php?{qs}', method='GET')
                api_conn = str(data.get('APIConnect') or '').upper()
                st = str(data.get('status') or '').upper()
                if sc == 200 and st in ('VALID', 'VALIDATED'):
                    return {
                        'paid': True,
                        'status': 'paid',
                        'message': 'SSLCommerz payment validated.',
                        'gateway_ref': val_id,
                        'merchant_tx_id': str(data.get('tran_id') or tx_id),
                        'target_id': str(data.get('value_a') or ''),
                    }
                last_res = {'paid': False, 'status': 'failed', 'message': f'SSLCommerz validation returned {st or raw}.', 'gateway_ref': val_id}
                if api_conn not in ('FAILED', 'INVALID_REQUEST', 'INACTIVE') and st != 'FAILED':
                    break
            return last_res

        last_res = {'paid': False, 'status': 'failed', 'message': 'SSLCommerz validation failed.', 'gateway_ref': tx_id}
        for candidate_pw in candidates:
            query_params = {
                'store_id': store_id,
                'store_passwd': candidate_pw,
                'format': 'json',
            }
            if session_id:
                query_params['sessionkey'] = session_id
            else:
                query_params['tran_id'] = tx_id
            qs = urllib.parse.urlencode(query_params)
            sc, data, raw = _http_request(
                f'{base}/validator/api/merchantTransIDvalidationAPI.php?{qs}',
                method='GET',
            )
            if sc == 0:
                return {'paid': False, 'status': 'pending', 'message': f"Could not reach SSLCommerz: {data.get('_network_error')}", 'gateway_ref': tx_id}
            api_conn = str(data.get('APIConnect') or '').upper()
            if api_conn in ('FAILED', 'INVALID_REQUEST', 'INACTIVE'):
                last_res = {'paid': False, 'status': 'failed', 'message': f'SSLCommerz API connection {api_conn}.', 'gateway_ref': tx_id}
                continue
            elements = data.get('element') if isinstance(data.get('element'), list) else []
            candidates_rows = elements if elements else ([data] if isinstance(data, dict) else [])
            for row in candidates_rows:
                if not isinstance(row, dict):
                    continue
                st = str(row.get('status') or '').upper()
                if sc == 200 and st in ('VALID', 'VALIDATED'):
                    ref = str(row.get('val_id') or row.get('bank_tran_id') or tx_id)
                    return {
                        'paid': True,
                        'status': 'paid',
                        'message': 'SSLCommerz transaction verified.',
                        'gateway_ref': ref,
                        'merchant_tx_id': str(row.get('tran_id') or data.get('tran_id') or tx_id),
                        'target_id': str(row.get('value_a') or data.get('value_a') or ''),
                    }
            top_st = str((candidates_rows[0].get('status') if candidates_rows and isinstance(candidates_rows[0], dict) else '') or data.get('status') or '').upper()
            if top_st in ('PENDING', 'PROCESSING'):
                return {'paid': False, 'status': 'pending', 'message': f'SSLCommerz payment status: {top_st}.', 'gateway_ref': tx_id}
            return {'paid': False, 'status': 'failed', 'message': f'SSLCommerz validation returned {top_st or raw}.', 'gateway_ref': tx_id}
        return last_res

    if prov == 'aamarpay':
        base = _aamarpay_base(norm_mode)
        qs = urllib.parse.urlencode(
            {
                'request_id': tx_id,
                'store_id': creds.get('store_id', ''),
                'signature_key': creds.get('signature_key', ''),
                'type': 'json',
            }
        )
        sc, data, raw = _http_request(f'{base}/api/v1/trxcheck/request.php?{qs}', method='GET')
        pay_st = str(data.get('pay_status') or '').lower()
        if sc == 200 and (pay_st == 'successful' or str(data.get('status_code') or '') == '2'):
            return {
                'paid': True,
                'status': 'paid',
                'message': 'aamarPay transaction verified.',
                'gateway_ref': str(data.get('pg_txnid') or tx_id),
                'merchant_tx_id': str(data.get('mer_txnid') or tx_id),
                'target_id': str(data.get('opt_a') or ''),
            }
        if norm_mode == 'sandbox' and (
            str(extra.get('pay_status') or '').lower() == 'successful'
            or str(extra.get('status_code') or '') == '2'
        ):
            return {
                'paid': True,
                'status': 'paid',
                'message': 'aamarPay sandbox payment verified via callback.',
                'gateway_ref': str(extra.get('pg_txnid') or tx_id),
                'merchant_tx_id': str(extra.get('mer_txnid') or tx_id),
                'target_id': str(extra.get('opt_a') or ''),
            }
        return {'paid': False, 'status': 'failed', 'message': f'aamarPay verification failed: {pay_st or raw}', 'gateway_ref': tx_id}

    if prov == 'uddoktapay':
        base_url = creds.get('base_url', '').rstrip('/')
        inv_ref = str(extra.get('invoice_id_gateway') or session_id or tx_id)
        sc, data, raw = _http_request(
            f'{base_url}/api/verify-payment',
            method='POST',
            headers={'RT-UDDOKTAPAY-API-KEY': creds.get('api_key', '')},
            json_body={'invoice_id': inv_ref},
        )
        st = str(data.get('status') or '').upper()
        if sc == 200 and st == 'COMPLETED':
            meta = data.get('metadata') if isinstance(data.get('metadata'), dict) else {}
            return {
                'paid': True,
                'status': 'paid',
                'message': 'UddoktaPay payment verified.',
                'gateway_ref': str(data.get('transaction_id') or inv_ref),
                'merchant_tx_id': str(meta.get('transaction_id') or tx_id),
                'target_id': str(meta.get('target_id') or meta.get('invoice_id') or ''),
            }
        return {'paid': False, 'status': 'pending' if st == 'PENDING' else 'failed', 'message': f'UddoktaPay status: {st or raw}', 'gateway_ref': inv_ref}

    if prov == 'bkash':
        base = _bkash_base(norm_mode)
        payment_id = str(extra.get('paymentID') or session_id or '')
        if not payment_id:
            return {'paid': False, 'status': 'failed', 'message': 'Missing bKash paymentID.', 'gateway_ref': tx_id}
        sc_tok, tok_data, _ = _http_request(
            f'{base}/token/grant',
            method='POST',
            headers={'username': creds.get('username', ''), 'password': creds.get('password', '')},
            json_body={'app_key': creds.get('app_key', ''), 'app_secret': creds.get('app_secret', '')},
        )
        id_token = tok_data.get('id_token')
        if sc_tok == 0 or not id_token:
            return {'paid': False, 'status': 'failed', 'message': 'bKash token grant failed during verification.', 'gateway_ref': payment_id}
        sc_ex, ex_data, ex_raw = _http_request(
            f'{base}/execute',
            method='POST',
            headers={'Authorization': id_token, 'X-APP-Key': creds.get('app_key', '')},
            json_body={'paymentID': payment_id},
        )
        if sc_ex == 200 and str(ex_data.get('transactionStatus') or '').lower() == 'completed':
            return {
                'paid': True,
                'status': 'paid',
                'message': 'bKash payment executed and verified.',
                'gateway_ref': str(ex_data.get('trxID') or payment_id),
                'merchant_tx_id': str(ex_data.get('merchantInvoiceNumber') or tx_id),
            }
        sc_st, st_data, st_raw = _http_request(
            f'{base}/payment/status',
            method='POST',
            headers={'Authorization': id_token, 'X-APP-Key': creds.get('app_key', '')},
            json_body={'paymentID': payment_id},
        )
        if sc_st == 200 and str(st_data.get('transactionStatus') or '').lower() == 'completed':
            return {
                'paid': True,
                'status': 'paid',
                'message': 'bKash payment status verified.',
                'gateway_ref': str(st_data.get('trxID') or payment_id),
                'merchant_tx_id': str(st_data.get('merchantInvoiceNumber') or tx_id),
            }
        return {
            'paid': False,
            'status': 'failed',
            'message': f"bKash execute failed: {ex_data.get('statusMessage') or st_data.get('statusMessage') or ex_raw or st_raw}",
            'gateway_ref': payment_id,
        }

    if prov == 'shurjopay':
        base = _shurjopay_base(norm_mode)
        order_id = str(
            extra.get('order_id') or extra.get('sp_order_id') or session_id or tx_id
        ).strip()
        sc_tok, tok_data, _ = _http_request(
            f'{base}/api/get_token',
            method='POST',
            json_body={'username': creds.get('username', ''), 'password': creds.get('password', '')},
        )
        token = tok_data.get('token')
        if sc_tok == 0 or not token:
            return {'paid': False, 'status': 'failed', 'message': 'ShurjoPay auth failed during verification.', 'gateway_ref': order_id}
        sc_v, v_data, v_raw = _http_request(
            f'{base}/api/verification',
            method='POST',
            headers={'Authorization': f'Bearer {token}'},
            json_body={'order_id': order_id},
        )
        raw_list = v_data.get('_raw')
        data_field = v_data.get('data')
        if isinstance(raw_list, list) and raw_list and isinstance(raw_list[0], dict):
            row = raw_list[0]
        elif isinstance(data_field, list) and data_field and isinstance(data_field[0], dict):
            row = data_field[0]
        elif isinstance(data_field, dict):
            row = data_field
        else:
            row = v_data
        sp_code = str(row.get('sp_code') or '').strip()
        bank_st = str(row.get('bank_status') or '').strip().lower()
        tx_st = str(row.get('transaction_status') or '').strip().lower()
        sp_msg = str(row.get('sp_message') or row.get('sp_massage') or '').strip().lower()
        if sc_v == 200 and (
            sp_code == '1000'
            or bank_st in ('completed', 'success', 'successful', 'valid')
            or tx_st in ('completed', 'success', 'successful')
            or sp_msg in ('success', 'successful')
        ):
            return {
                'paid': True,
                'status': 'paid',
                'message': 'ShurjoPay payment verified.',
                'gateway_ref': str(row.get('bank_trx_id') or row.get('order_id') or order_id),
                'merchant_tx_id': str(row.get('customer_order_id') or ''),
                'gateway_session_id': str(row.get('order_id') or order_id),
            }
        return {
            'paid': False,
            'status': 'failed',
            'message': f"ShurjoPay verification failed: {row.get('sp_message') or row.get('sp_massage') or row.get('message') or v_raw}",
            'gateway_ref': order_id,
        }

    if prov == 'eps':
        base = _eps_base(norm_mode)
        sc_tok, tok_data, _ = _http_request(
            f'{base}/v1/Auth/GetToken',
            method='POST',
            headers={'x-hash': _eps_hash(creds.get('hash_key', ''), creds.get('username', ''))},
            json_body={'userName': creds.get('username', ''), 'password': creds.get('password', '')},
        )
        token = tok_data.get('token')
        if sc_tok == 0 or not token:
            return {'paid': False, 'status': 'failed', 'message': 'EPS auth failed during verification.', 'gateway_ref': tx_id}
        qs = urllib.parse.urlencode({'merchantTransactionId': tx_id})
        sc_v, v_data, v_raw = _http_request(
            f'{base}/v1/EPSEngine/CheckMerchantTransactionStatus?{qs}',
            method='GET',
            headers={'Authorization': f'Bearer {token}', 'x-hash': _eps_hash(creds.get('hash_key', ''), tx_id)},
        )
        eps_status = str(v_data.get('Status') or v_data.get('status') or '').lower()
        if sc_v == 200 and eps_status == 'success':
            return {
                'paid': True,
                'status': 'paid',
                'message': 'EPS payment verified.',
                'gateway_ref': str(
                    v_data.get('EPSTransactionId') or v_data.get('FinancialEntity') or tx_id
                ),
                'merchant_tx_id': str(
                    v_data.get('MerchantTransactionId') or v_data.get('merchantTransactionId') or tx_id
                ),
            }
        return {
            'paid': False,
            'status': 'failed',
            'message': f"EPS status: {v_data.get('Status') or v_data.get('status') or v_raw}",
            'gateway_ref': tx_id,
        }

    return {'paid': False, 'status': 'failed', 'message': f'Verification not supported for {prov}.', 'gateway_ref': tx_id}
