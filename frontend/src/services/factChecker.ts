/**
 * AI Fact-Checker Service
 *
 * Integration point for LLM-based fact verification.
 * To wire up a real LLM (Anthropic, OpenAI, etc.):
 *   1. Set VITE_FACT_CHECK_API_KEY in your environment
 *   2. Set VITE_FACT_CHECK_MODEL (e.g. "claude-sonnet-5")
 *   3. Replace the mock body below with a real fetch to your backend
 *      (never call LLM APIs directly from the browser in production —
 *       route through your own server to protect the API key)
 */

import type { FactCheckResult, FactVerdict } from "../types";

const FACT_CHECK_ENDPOINT = import.meta.env.VITE_FACT_CHECK_ENDPOINT ?? "";

export interface FactCheckRequest {
  title: string;
  body: string;
}

export async function checkFacts(req: FactCheckRequest): Promise<FactCheckResult> {
  if (FACT_CHECK_ENDPOINT) {
    return callRealApi(req);
  }
  return mockFactCheck(req);
}

// Real API call — replace mock with this when backend is ready
async function callRealApi(req: FactCheckRequest): Promise<FactCheckResult> {
  const res = await fetch(FACT_CHECK_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${localStorage.getItem("auth_token") ?? ""}`,
    },
    body: JSON.stringify({
      title: req.title,
      body: req.body,
      // The backend should prompt the LLM with something like:
      // "You are a fact-checker. Analyze the following claim and respond with
      //  JSON: { verdict: 'VERIFIED'|'INCORRECT'|'UNVERIFIABLE', confidence: 0-100,
      //          explanation: string }"
    }),
  });
  if (!res.ok) throw new Error(`Fact-check API error: ${res.status}`);
  const data = await res.json();
  return {
    verdict: data.verdict as FactVerdict,
    confidence: data.confidence,
    explanation: data.explanation,
    checkedAt: new Date().toISOString(),
  };
}

// Mock implementation — simulates LLM latency and returns plausible results
async function mockFactCheck(req: FactCheckRequest): Promise<FactCheckResult> {
  // Simulate network latency (1.5–3s feels realistic for an LLM call)
  await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));

  const text = `${req.title} ${req.body}`.toLowerCase();

  // Simple heuristic scoring for demo — a real LLM would replace this entirely
  const claimKeywords = {
    hedged: ["claims", "allegedly", "reportedly", "some say", "many believe", "could"],
    strong: ["proves", "confirmed", "100%", "always", "never", "impossible", "definitively"],
    scientific: ["study", "research", "peer-reviewed", "journal", "meta-analysis", "data"],
    myth: ["old wives", "myth", "debunked", "actually false", "misconception"],
    extraordinary: ["94%", "miracle", "cure", "revolution", "breakthrough", "secret"],
  };

  let hedged = claimKeywords.hedged.some((k) => text.includes(k));
  let strong = claimKeywords.strong.some((k) => text.includes(k));
  let hasScience = claimKeywords.scientific.some((k) => text.includes(k));
  let extraordinary = claimKeywords.extraordinary.some((k) => text.includes(k));

  let verdict: FactVerdict;
  let confidence: number;
  let explanation: string;

  if (extraordinary && !hasScience) {
    verdict = "INCORRECT";
    confidence = 72 + Math.floor(Math.random() * 15);
    explanation =
      "The claim makes extraordinary assertions without citing peer-reviewed evidence. AI analysis found the key figures inconsistent with established literature. Independent verification is recommended before sharing.";
  } else if (hedged || (!strong && !hasScience)) {
    verdict = "UNVERIFIABLE";
    confidence = 45 + Math.floor(Math.random() * 20);
    explanation =
      "The claim contains hedged language or lacks sufficient specificity for the AI to verify or refute it definitively. The core assertion may be plausible but cannot be confirmed without additional sourcing.";
  } else if (hasScience) {
    verdict = "VERIFIED";
    confidence = 75 + Math.floor(Math.random() * 18);
    explanation =
      "The claim is consistent with current scientific literature. Key figures and mechanisms cited appear to align with peer-reviewed research. AI found no major factual inconsistencies, though independent review of primary sources is always recommended.";
  } else {
    verdict = "UNVERIFIABLE";
    confidence = 38 + Math.floor(Math.random() * 25);
    explanation =
      "Insufficient information to make a determination. The claim is plausible but lacks verifiable specifics. AI could neither confirm nor deny the core assertion based on available knowledge.";
  }

  return {
    verdict,
    confidence,
    explanation,
    checkedAt: new Date().toISOString(),
  };
}
