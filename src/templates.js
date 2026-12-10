// Mini lightweight template registry. Each mini lives on its own subdomain
// under assistant.bd and is a candidate to strip down, not a live claim.
export const MINI_TEMPLATES = [
  { id: "shop", subdomain: "shop.assistant.bd", category: "ecommerce", sourceProject: "1shop.bd", sourceProjectId: "2928395e-ae4d-46a6-a1f8-384db330dadc", features: ["catalogue", "cod_faq", "support_widget", "lead_capture"], status: "candidate_unverified_size" },
  { id: "fashion", subdomain: "fashion.assistant.bd", category: "fashion", sourceProject: "outfits.bd", sourceProjectId: "8b615402-ca6b-4524-8f45-7ca7d85ed3cc", features: ["lookbook", "size_faq", "return_faq", "support_widget"], status: "candidate_unverified_size" },
  { id: "food", subdomain: "food.assistant.bd", category: "food", sourceProject: "kitchen", sourceProjectId: "f8071860-6600-4427-b30b-5a508a34fe13", features: ["menu", "order_faq", "support_widget"], status: "candidate_unverified_size" },
  { id: "resale", subdomain: "resale.assistant.bd", category: "resale", sourceProject: "Resale Hub BD", sourceProjectId: "059613fb-cf04-446b-9c02-6d06c2d4fe63", features: ["listings", "inspect_at_handover_faq", "support_widget"], status: "candidate_unverified_size", guardrail: "no warranty, no escrow, inspect and pay at handover" },
  { id: "support", subdomain: "support.assistant.bd", category: "support", sourceProject: "Assistant.bd", sourceProjectId: "9aee2f2f-50b2-458a-88b4-62b0ba910820", features: ["faq", "knowledge_review", "human_handoff", "inbox"], status: "candidate_unverified_size" },
];
export const templateBySubdomain = (host = "") => MINI_TEMPLATES.find((t) => t.subdomain === String(host).toLowerCase()) || null;
