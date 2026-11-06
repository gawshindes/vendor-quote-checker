'use strict';
/*
 * All settings come from environment variables (or a .env file in development).
 * See .env.example for the full list with explanations.
 */
const os = require('node:os');
const path = require('node:path');
require('dotenv').config({ quiet: true });

const env = (name, fallback = '') => {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
};
const num = (name, fallback) => {
  const n = Number(env(name, ''));
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const bool = (name, fallback) => {
  const v = env(name, '').toLowerCase();
  if (v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v);
};

const provider = env('LLM_PROVIDER', 'mock').toLowerCase();
const baseUrl = env('BASE_URL', 'http://localhost:3000');

/** "https://Example.com/path/" -> "https://example.com". Returns '' if it is not an http(s) URL. */
function toOrigin(value) {
  try {
    const u = new URL(String(value).trim());
    return /^https?:$/.test(u.protocol) ? u.origin : '';
  } catch {
    return '';
  }
}
const allowedOriginsRaw = env('ALLOWED_ORIGINS', '').split(',').map((s) => s.trim()).filter(Boolean);

const config = {
  port: num('PORT', 3000),
  baseUrl,
  // Other sites whose pages may post the form to /api/review (CORS). The app's own origin is always allowed.
  allowedOrigins: allowedOriginsRaw.map(toOrigin).filter(Boolean),
  // Use Cloudflare's CF-Connecting-IP header as the visitor's IP. Only safe when every request comes through Cloudflare.
  trustCfConnectingIp: bool('TRUST_CF_CONNECTING_IP', false),
  // When set, GET / redirects here (301) instead of showing the form page.
  homeRedirectUrl: env('HOME_REDIRECT_URL', ''),
  // Where the "try again" link in emails points.
  formUrl: env('FORM_URL', baseUrl),
  // "~/vqc-data" means a folder in the home directory, which survives redeploys on shared hosting.
  dataDir: path.resolve(env('DATA_DIR', path.join(__dirname, '..', 'data')).replace(/^~(?=$|\/)/, os.homedir())),
  trustProxy: bool('TRUST_PROXY', true),

  brand: {
    toolName: env('TOOL_NAME', 'Vendor quote checker'),
    aiName: env('AI_NAME', 'AI CTO'),
    ownerName: env('OWNER_NAME', 'Siddharth Gawshinde'),
    siteUrl: env('SITE_URL', 'https://gawshinde.com').replace(/\/+$/, ''),
    contactEmail: env('CONTACT_EMAIL', 'siddharth@gawshinde.com'),
    mailingAddress: env('MAILING_ADDRESS', ''),
    repoUrl: env('REPO_URL', 'https://github.com/'),
    privacyUrl: env('PRIVACY_URL', ''),
  },

  llm: {
    provider, // openai | anthropic | gemini | mock
    model: env('LLM_MODEL', ''),
    inputMode: env('LLM_INPUT', 'auto').toLowerCase(), // auto | text | pdf
    // Reasoning ("thinking") models count their thinking toward this limit, so leave headroom.
    maxOutputTokens: num('LLM_MAX_OUTPUT_TOKENS', 16000),
    timeoutMs: num('LLM_TIMEOUT_SECONDS', 240) * 1000,
    keys: {
      openai: env('OPENAI_API_KEY'),
      anthropic: env('ANTHROPIC_API_KEY'),
      gemini: env('GEMINI_API_KEY'),
    },
  },

  email: {
    transport: env('EMAIL_TRANSPORT', 'resend').toLowerCase(), // resend | smtp | log
    resendKey: env('RESEND_API_KEY'),
    from: env('EMAIL_FROM', 'AI CTO by Siddharth Gawshinde <reviews@gawshinde.com>'),
    replyTo: env('EMAIL_REPLY_TO', env('CONTACT_EMAIL', 'siddharth@gawshinde.com')),
    bcc: env('EMAIL_BCC', ''),
    smtp: {
      host: env('SMTP_HOST'),
      port: num('SMTP_PORT', 465),
      secure: bool('SMTP_SECURE', true),
      user: env('SMTP_USER'),
      pass: env('SMTP_PASS'),
    },
  },

  limits: {
    maxFileMb: num('MAX_FILE_MB', 20),
    maxPages: num('MAX_PAGES', 60),
    maxTextChars: num('MAX_TEXT_CHARS', 150000),
    perEmailPerDay: num('LIMIT_PER_EMAIL_PER_DAY', 3),
    perIpPerDay: num('LIMIT_PER_IP_PER_DAY', 5),
    totalPerDay: num('LIMIT_TOTAL_PER_DAY', 100),
    concurrency: num('QUEUE_CONCURRENCY', 1),
    maxAttempts: num('MAX_ATTEMPTS', 2),
  },

  turnstile: {
    siteKey: env('TURNSTILE_SITE_KEY'),
    secret: env('TURNSTILE_SECRET_KEY'),
  },

  saveSubscribers: bool('SAVE_SUBSCRIBERS', true),
};

config.paths = {
  jobs: path.join(config.dataDir, 'jobs'),
  subscribers: path.join(config.dataDir, 'subscribers.csv'),
  prompts: path.join(__dirname, '..', 'prompts'),
  fonts: path.join(__dirname, '..', 'assets', 'fonts'),
  public: path.join(__dirname, '..', 'public'),
};

function checkConfig() {
  const problems = [];
  const { llm, email } = config;
  if (!['openai', 'anthropic', 'gemini', 'mock'].includes(llm.provider)) {
    problems.push(`LLM_PROVIDER must be openai, anthropic, gemini or mock (got "${llm.provider}").`);
  }
  if (llm.provider !== 'mock') {
    if (!llm.model) problems.push('LLM_MODEL is not set.');
    if (!llm.keys[llm.provider]) problems.push(`The API key for ${llm.provider} is not set.`);
  }
  if (!['auto', 'text', 'pdf'].includes(llm.inputMode)) problems.push('LLM_INPUT must be auto, text or pdf.');
  if (!['resend', 'smtp', 'log'].includes(email.transport)) problems.push('EMAIL_TRANSPORT must be resend, smtp or log.');
  if (email.transport === 'resend' && !email.resendKey) problems.push('RESEND_API_KEY is required when EMAIL_TRANSPORT=resend.');
  if (email.transport !== 'log' && /@example\.(com|org|net)>?$/i.test(email.from.trim().replace(/"$/, ''))) {
    problems.push('EMAIL_FROM still uses example.com. Use an address on a domain you verified in Resend.');
  }
  if (email.transport === 'smtp' && (!email.smtp.host || !email.smtp.user || !email.smtp.pass)) {
    problems.push('SMTP_HOST, SMTP_USER and SMTP_PASS are required when EMAIL_TRANSPORT=smtp.');
  }
  for (const o of allowedOriginsRaw) {
    if (!toOrigin(o)) problems.push(`ALLOWED_ORIGINS has "${o}", which is not an origin like https://example.com.`);
  }
  if (config.homeRedirectUrl) {
    if (!toOrigin(config.homeRedirectUrl)) {
      problems.push('HOME_REDIRECT_URL must be a full http(s) URL.');
    } else if (toOrigin(config.homeRedirectUrl) === toOrigin(config.baseUrl) && new URL(config.homeRedirectUrl).pathname === '/') {
      problems.push('HOME_REDIRECT_URL points at this app\'s own home page, which would redirect forever.');
    }
  }
  if (!toOrigin(config.formUrl)) problems.push('FORM_URL must be a full http(s) URL.');
  return problems;
}

module.exports = { config, checkConfig, toOrigin };
