// AWS adapters: scaffolded and flag-off by default. Enabling a flag without
// scoped IAM wiring still fails closed; nothing here spends money or sends mail.
export function awsStatus(config) {
  const a = config.aws;
  return {
    bedrock: { enabled: a.bedrockEnabled, wired: false, modelConfigured: Boolean(a.bedrockModelId) },
    s3: { enabled: a.s3Enabled, wired: false },
    sqs: { enabled: a.sqsEnabled, wired: false },
    ses: { enabled: a.sesEnabled, wired: false },
    guardrails: { maxCostPerConversationUsd: a.maxCostPerConversationUsd, monthlyBudgetUsd: a.monthlyBudgetUsd, creditOnly: true },
  };
}
function disabled(name) { throw new Error(`${name} adapter is flag-off / not wired; scoped IAM + cost proof required`); }
export async function bedrockReply(config) { if (!config.aws.bedrockEnabled) disabled("Bedrock"); disabled("Bedrock"); }
export async function s3Put(config) { if (!config.aws.s3Enabled) disabled("S3"); disabled("S3"); }
export async function sqsEnqueue(config) { if (!config.aws.sqsEnabled) disabled("SQS"); disabled("SQS"); }
export async function sesSend(config) { if (!config.aws.sesEnabled) disabled("SES"); disabled("SES"); }
export function assertWithinCostGuardrail(config, estimatedUsd) {
  if (!(estimatedUsd >= 0) || estimatedUsd > config.aws.maxCostPerConversationUsd)
    throw new Error("estimated cost exceeds per-conversation guardrail");
  return true;
}
