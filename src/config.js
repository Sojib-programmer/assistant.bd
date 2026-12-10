// Environment configuration. Production fails closed: no API key or no
// explicit origin allowlist means the server must not start serving traffic.
const split = (v = "") => String(v).split(",").map((s) => s.trim()).filter(Boolean);
const bool = (v, d = false) => v === undefined ? d : /^(1|true|yes)$/i.test(String(v));
const int = (v, d, min, max) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const config = {
    production,
    port: int(env.PORT, 3000, 1, 65535),
    apiKey: env.ASSISTANT_API_KEY || "",
    allowedOrigins: split(env.ALLOWED_ORIGINS),
    bodyLimitBytes: int(env.BODY_LIMIT_BYTES, 65536, 1024, 1048576),
    rateLimitPerMinute: int(env.RATE_LIMIT_PER_MINUTE, 120, 1, 10000),
    crawlMaxPages: int(env.CRAWL_MAX_PAGES, 20, 1, 50),
    crawlTimeoutMs: int(env.CRAWL_TIMEOUT_MS, 8000, 1000, 30000),
    supabaseEnabled: bool(env.SUPABASE_ENABLED),
    supabaseUrl: env.SUPABASE_URL || "",
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY || "",
    aws: {
      bedrockEnabled: bool(env.AWS_BEDROCK_ENABLED),
      s3Enabled: bool(env.AWS_S3_ENABLED),
      sqsEnabled: bool(env.AWS_SQS_ENABLED),
      sesEnabled: bool(env.AWS_SES_ENABLED),
      region: env.AWS_REGION || "",
      bedrockModelId: env.AWS_BEDROCK_MODEL_ID || "",
      maxCostPerConversationUsd: Number(env.AWS_MAX_COST_PER_CONVERSATION_USD || 0.02),
      monthlyBudgetUsd: Number(env.AWS_MONTHLY_BUDGET_USD || 5),
    },
  };
  config.errors = validateConfig(config);
  return config;
}

export function validateConfig(config) {
  const errors = [];
  if (config.production) {
    if (!config.apiKey || config.apiKey.length < 32) errors.push("ASSISTANT_API_KEY must be set (32+ chars) in production");
    if (!config.allowedOrigins.length) errors.push("ALLOWED_ORIGINS must list explicit origins in production");
    if (config.allowedOrigins.includes("*")) errors.push("ALLOWED_ORIGINS must not contain * in production");
    for (const origin of config.allowedOrigins) {
      try { const u = new URL(origin); if (!["https:", "http:"].includes(u.protocol)) errors.push(`bad origin: ${origin}`); }
      catch { errors.push(`bad origin: ${origin}`); }
    }
    if (!config.supabaseEnabled) errors.push("SUPABASE_ENABLED must be true in production (persistence adapter is flag-off by default)");
    if (!config.supabaseUrl || !config.supabaseServiceRoleKey) errors.push("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required in production (in-memory store is not production persistence)");
  }
  if (!(config.aws.maxCostPerConversationUsd > 0)) errors.push("AWS_MAX_COST_PER_CONVERSATION_USD must be positive");
  if (!(config.aws.monthlyBudgetUsd > 0)) errors.push("AWS_MONTHLY_BUDGET_USD must be positive");
  return errors;
}

export function assertConfig(config) {
  if (config.errors?.length) throw new Error(`config fail-closed: ${config.errors.join("; ")}`);
  return config;
}
