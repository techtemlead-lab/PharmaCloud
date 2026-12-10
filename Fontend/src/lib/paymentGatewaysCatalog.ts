export interface PaymentGatewayField {
  key: string;
  label: string;
  placeholder: string;
  required: boolean;
  isSecret?: boolean;
  inputType?: 'text' | 'textarea';
  helpText?: string;
}

export interface PaymentGatewaySpec {
  provider: string;
  name: string;
  shortCode: string;
  tagline: string;
  description: string;
  group: 'bd_aggregator' | 'mfs' | 'international' | 'manual';
  currencies: string[];
  badgeStyle: string;
  docsUrl: string;
  sandboxEndpoint: string;
  liveEndpoint: string;
  fields: PaymentGatewayField[];
}

export const PAYMENT_GATEWAYS_CATALOG: PaymentGatewaySpec[] = [
  {
    provider: 'sslcommerz',
    name: 'SSLCommerz',
    shortCode: 'SSL',
    tagline: 'Cards, Mobile Banking & Net Banking',
    description:
      "Bangladesh's leading payment gateway supporting Visa, Mastercard, Amex, bKash, Nagad, and Rocket in one unified checkout.",
    group: 'bd_aggregator',
    currencies: ['BDT', 'USD'],
    badgeStyle:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    docsUrl: 'https://developer.sslcommerz.com/',
    sandboxEndpoint: 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php',
    liveEndpoint: 'https://securepay.sslcommerz.com/gwprocess/v4/api.php',
    fields: [
      {
        key: 'store_id',
        label: 'Store ID',
        placeholder: 'e.g. pharmacloud0live',
        required: true,
      },
      {
        key: 'store_passwd',
        label: 'Store Password',
        placeholder: 'Enter SSLCommerz Store Password',
        required: true,
        isSecret: true,
      },
    ],
  },
  {
    provider: 'eps',
    name: 'EPS Payment',
    shortCode: 'EPS',
    tagline: 'Easy Payment System · Bank & MFS',
    description:
      'Bangladesh Bank licensed Payment System Operator supporting instant bank transfers, cards, and MFS wallets.',
    group: 'bd_aggregator',
    currencies: ['BDT'],
    badgeStyle:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
    docsUrl: 'https://eps.com.bd/',
    sandboxEndpoint: 'https://sandboxpgapi.eps.com.bd/v1/Auth/GetToken',
    liveEndpoint: 'https://pgapi.eps.com.bd/v1/Auth/GetToken',
    fields: [
      { key: 'merchant_id', label: 'Merchant ID', placeholder: 'Merchant UUID', required: true },
      { key: 'store_id', label: 'Store ID', placeholder: 'Store UUID', required: true },
      { key: 'username', label: 'API Username', placeholder: 'EPS API username', required: true },
      {
        key: 'password',
        label: 'API Password',
        placeholder: 'Enter EPS API password',
        required: true,
        isSecret: true,
      },
      {
        key: 'hash_key',
        label: 'HMAC Hash Key',
        placeholder: 'Enter EPS HMAC Hash Key',
        required: true,
        isSecret: true,
      },
    ],
  },
  {
    provider: 'bkash',
    name: 'bKash Tokenized',
    shortCode: 'bKash',
    tagline: 'Direct bKash Merchant Wallet API',
    description:
      'Accept instant bKash mobile wallet payments with official Tokenized Checkout API credentials.',
    group: 'mfs',
    currencies: ['BDT'],
    badgeStyle:
      'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800',
    docsUrl: 'https://developer.bka.sh/',
    sandboxEndpoint: 'https://tokenized.sandbox.bka.sh/v1.2.0-beta',
    liveEndpoint: 'https://tokenized.pay.bka.sh/v1.2.0-beta',
    fields: [
      { key: 'app_key', label: 'App Key', placeholder: 'bKash App Key', required: true },
      {
        key: 'app_secret',
        label: 'App Secret',
        placeholder: 'Enter bKash App Secret',
        required: true,
        isSecret: true,
      },
      { key: 'username', label: 'Merchant Username', placeholder: 'bKash Username', required: true },
      {
        key: 'password',
        label: 'Merchant Password',
        placeholder: 'Enter bKash Password',
        required: true,
        isSecret: true,
      },
      {
        key: 'callback_url',
        label: 'Callback URL (Optional)',
        placeholder: 'https://your-domain.com/billing/payment-result',
        required: false,
        helpText: 'Leave blank for default callback; use a whitelisted HTTPS URL if required by bKash.',
      },
    ],
  },
  {
    provider: 'nagad',
    name: 'Nagad Merchant',
    shortCode: 'NGD',
    tagline: 'Direct Nagad e-Commerce API',
    description:
      'Connect your Nagad Merchant account using RSA public/private keys for zero-friction mobile checkout.',
    group: 'mfs',
    currencies: ['BDT'],
    badgeStyle:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
    docsUrl: 'https://nagad.com.bd/',
    sandboxEndpoint: 'https://sandbox.mynagad.com:10080/remote-payment-gateway-1.0',
    liveEndpoint: 'https://api.mynagad.com/api/dfs',
    fields: [
      { key: 'merchant_id', label: 'Merchant ID', placeholder: '683002007104225', required: true },
      {
        key: 'merchant_number',
        label: 'Merchant Mobile No.',
        placeholder: '017XXXXXXXX',
        required: true,
      },
      {
        key: 'public_key',
        label: 'PG Public Key (RSA)',
        placeholder: 'Paste Nagad Public Key',
        required: true,
        inputType: 'textarea',
      },
      {
        key: 'private_key',
        label: 'Merchant Private Key (RSA)',
        placeholder: 'Paste Merchant Private Key',
        required: true,
        isSecret: true,
        inputType: 'textarea',
      },
    ],
  },
  {
    provider: 'aamarpay',
    name: 'aamarPay',
    shortCode: 'aPay',
    tagline: 'Local Cards, MFS & EMI Plans',
    description:
      'Popular Bangladesh gateway supporting cards, MFS wallets, and automated bank verification.',
    group: 'bd_aggregator',
    currencies: ['BDT'],
    badgeStyle:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    docsUrl: 'https://aamarpay.com/developers',
    sandboxEndpoint: 'https://sandbox.aamarpay.com/jsonpost.php',
    liveEndpoint: 'https://secure.aamarpay.com/jsonpost.php',
    fields: [
      { key: 'store_id', label: 'Store ID', placeholder: 'aamarpaytest', required: true },
      {
        key: 'signature_key',
        label: 'Signature Key',
        placeholder: 'Enter Signature Key',
        required: true,
        isSecret: true,
      },
    ],
  },
  {
    provider: 'shurjopay',
    name: 'ShurjoPay',
    shortCode: 'SP',
    tagline: 'Unified BD Cards & Wallets',
    description:
      'Fast settlement payment aggregator supporting local debit/credit cards and mobile wallets.',
    group: 'bd_aggregator',
    currencies: ['BDT'],
    badgeStyle:
      'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
    docsUrl: 'https://shurjopay.com.bd/',
    sandboxEndpoint: 'https://sandbox.shurjopayment.com/api/get_token',
    liveEndpoint: 'https://engine.shurjopayment.com/api/get_token',
    fields: [
      { key: 'username', label: 'API Username', placeholder: 'sp_sandbox', required: true },
      {
        key: 'password',
        label: 'API Password',
        placeholder: 'Enter ShurjoPay Password',
        required: true,
        isSecret: true,
      },
      { key: 'prefix', label: 'Order Prefix', placeholder: 'e.g. PHC', required: true },
    ],
  },
  {
    provider: 'uddoktapay',
    name: 'UddoktaPay',
    shortCode: 'UDP',
    tagline: 'Automated Personal & Merchant MFS',
    description:
      'Self-hosted payment automation supporting bKash, Nagad, Rocket, and Upay with instant verification.',
    group: 'bd_aggregator',
    currencies: ['BDT'],
    badgeStyle:
      'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
    docsUrl: 'https://uddoktapay.com/docs',
    sandboxEndpoint: 'https://sandbox.uddoktapay.com/api/checkout-v2',
    liveEndpoint: 'https://pay.yourdomain.com/api/checkout-v2',
    fields: [
      {
        key: 'api_key',
        label: 'RT-UDDOKTAPAY-API-KEY',
        placeholder: 'Enter UddoktaPay API Key',
        required: true,
        isSecret: true,
      },
      {
        key: 'base_url',
        label: 'Panel Base URL',
        placeholder: 'https://pay.yourdomain.com',
        required: true,
      },
    ],
  },
  {
    provider: 'stripe',
    name: 'Stripe',
    shortCode: 'STR',
    tagline: 'Global Cards, Apple Pay & Google Pay',
    description:
      'Accept international Visa, Mastercard, Amex, and global recurring subscriptions in USD & major currencies.',
    group: 'international',
    currencies: ['USD', 'EUR', 'GBP'],
    badgeStyle:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
    docsUrl: 'https://stripe.com/docs/api',
    sandboxEndpoint: 'https://api.stripe.com/v1 (Test Mode)',
    liveEndpoint: 'https://api.stripe.com/v1 (Live Mode)',
    fields: [
      {
        key: 'publishable_key',
        label: 'Publishable Key',
        placeholder: 'pk_test_... or pk_live_...',
        required: true,
      },
      {
        key: 'secret_key',
        label: 'Secret Key',
        placeholder: 'sk_test_... or sk_live_...',
        required: true,
        isSecret: true,
      },
      {
        key: 'webhook_secret',
        label: 'Webhook Signing Secret',
        placeholder: 'whsec_... (Optional)',
        required: false,
        isSecret: true,
      },
    ],
  },
  {
    provider: 'manual',
    name: 'Manual / Bank Transfer',
    shortCode: 'BNK',
    tagline: 'Direct Bank Deposit & Send Money',
    description:
      'Accept offline bank transfers, personal bKash/Nagad Send Money, or pharmacy desk payments with custom instructions.',
    group: 'manual',
    currencies: ['BDT', 'USD'],
    badgeStyle:
      'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
    docsUrl: 'https://pharmacloud.io/docs/manual-payments',
    sandboxEndpoint: 'Offline Verification Queue',
    liveEndpoint: 'Offline Verification Queue',
    fields: [
      {
        key: 'account_title',
        label: 'Account / Wallet Title',
        placeholder: 'e.g. Dhaka Care Pharmacy - DBBL / bKash Merchant',
        required: true,
      },
      {
        key: 'instructions',
        label: 'Payment Instructions',
        placeholder: 'Account No, Branch or Send Money instructions for customers...',
        required: true,
        inputType: 'textarea',
      },
    ],
  },
];

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== 'object') return fallback;
  const e = err as Record<string, unknown>;
  if (typeof e.message === 'string' && e.message.trim()) return e.message;
  const data = e.data as Record<string, unknown> | undefined;
  if (data) {
    if (typeof data.detail === 'string' && data.detail.trim()) return data.detail;
    const firstKey = Object.keys(data)[0];
    if (firstKey) {
      const val = data[firstKey];
      if (typeof val === 'string') return val;
      if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
    }
  }
  return fallback;
}

export function isPlanLimitError(err: unknown): boolean {
  const msg = extractApiErrorMessage(err, '').toLowerCase();
  return msg.includes('plan') || msg.includes('upgrade') || msg.includes('entitlement');
}
