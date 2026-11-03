/**
 * POST /api/validate — Two-layer input safety check before meditation generation.
 */

import OpenAI from "openai";
import { NextResponse } from "next/server";
import {
  CRISIS_INTERVENTION_MESSAGE,
  INTENT_CLASSIFICATION_PROMPT,
} from "@/lib/prompts";
import { hasInjectionPattern, isEnglish } from "@/lib/validation";

/** GPT intent classification result. */
export interface IntentClassification {
  valid: boolean;
  risk_level: "none" | "caution" | "crisis";
  category: "meditation" | "irrelevant" | "attack" | "crisis";
}

/** Successful validation response. */
interface ValidateSuccessResponse {
  valid: true;
  risk_level: IntentClassification["risk_level"];
  category: IntentClassification["category"];
}

/** Failed validation response. */
interface ValidateFailureResponse {
  valid: false;
  reason: string;
  risk_level?: IntentClassification["risk_level"];
  category?: IntentClassification["category"];
}

export type ValidateResponse = ValidateSuccessResponse | ValidateFailureResponse;

/**
 * Calls GPT-4o-mini to classify user input intent and risk level.
 */
async function classifyIntent(input: string): Promise<IntentClassification> {
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const completion = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: INTENT_CLASSIFICATION_PROMPT },
      { role: "user", content: input },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("Empty classification response from OpenAI");
  }

  const parsed = JSON.parse(content) as IntentClassification;

  return {
    valid: Boolean(parsed.valid),
    risk_level: parsed.risk_level ?? "none",
    category: parsed.category ?? "irrelevant",
  };
}

/**
 * POST handler — validates user input through regex pre-check and GPT classification.
 */
export async function POST(request: Request): Promise<NextResponse<ValidateResponse>> {
  try {
    const body = (await request.json()) as { input?: string };

    if (!body.input || typeof body.input !== "string") {
      return NextResponse.json({ valid: false, reason: "Input is required" });
    }

    const input = body.input.trim();

    // Layer 1: regex pre-checks
    if (input.length < 5) {
      return NextResponse.json({ valid: false, reason: "Input too short" });
    }

    if (!isEnglish(input)) {
      return NextResponse.json({ valid: false, reason: "Only English supported" });
    }

    if (hasInjectionPattern(input)) {
      return NextResponse.json({
        valid: false,
        reason: "Invalid input",
        category: "attack",
      });
    }

    // Layer 2: GPT intent classification
    const classification = await classifyIntent(input);

    if (classification.risk_level === "crisis" || classification.category === "crisis") {
      return NextResponse.json({
        valid: false,
        risk_level: "crisis",
        category: "crisis",
        reason: CRISIS_INTERVENTION_MESSAGE,
      });
    }

    if (!classification.valid || classification.category === "attack") {
      return NextResponse.json({
        valid: false,
        reason:
          classification.category === "attack"
            ? "Invalid input"
            : "Please describe how you're feeling for a personalized meditation",
        risk_level: classification.risk_level,
        category: classification.category,
      });
    }

    return NextResponse.json({
      valid: true,
      risk_level: classification.risk_level,
      category: classification.category,
    });
  } catch (error) {
    console.error("[validate]", error);
    return NextResponse.json(
      { valid: false, reason: "Validation failed. Please try again." },
      { status: 500 },
    );
  }
}
