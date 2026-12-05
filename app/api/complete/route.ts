import { NextResponse } from "next/server";
import {
  runConsultation,
  type Confirmation,
  type FollowUp,
  type PendingContext,
} from "../../../consultation";

export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFollowUp(value: unknown): value is FollowUp {
  return (
    isRecord(value) &&
    typeof value.id === "string" && value.id.trim().length > 0 &&
    typeof value.text === "string" && value.text.trim().length > 0
  );
}

function isConfirmation(value: unknown): value is Confirmation {
    return (
      isFollowUp(value) &&
      "answer" in value &&
      typeof value.answer === "string" &&
      value.answer.trim().length > 0
    );
  }

function isPendingContext(value: unknown): value is PendingContext {
  return (
    isRecord(value) &&
    typeof value.question === "string" && value.question.trim().length > 0 &&
    typeof value.canton === "string" && /^[A-Z]{2}$/.test(value.canton) &&
    "ocrData" in value &&
    Array.isArray(value.pending) && value.pending.length > 0 &&
    value.pending.every(isFollowUp) &&
    Array.isArray(value.confirmations) &&
    value.confirmations.every(isConfirmation)
  );
}

export async function POST(req: Request): Promise<Response> {
  const body: unknown = await req.json().catch(() => null);

  if (
    !isRecord(body) ||
    !isPendingContext(body.context) ||
    !isRecord(body.answers)
  ) {
    return NextResponse.json(
      { error: "Envie context e answers em JSON." },
      { status: 400 },
    );
  }

  const { context, answers } = body;
  const confirmations = [...context.confirmations];

  for (const pending of context.pending) {
    const answer = answers[pending.id];

    if (typeof answer !== "string" || !answer.trim()) {
      return NextResponse.json(
        { error: `Falta a resposta para: ${pending.text}` },
        { status: 400 },
      );
    }

    confirmations.push({ ...pending, answer: answer.trim() });
  }

  try {
    const reply = await runConsultation({
      question: context.question,
      canton: context.canton,
      ocrData: context.ocrData,
      confirmations,
    });

    return NextResponse.json(reply);
  } catch (error) {
    console.error("[complete] Falha em runConsultation:", error);
    return NextResponse.json(
      { error: "Não foi possível completar a consulta." },
      { status: 500 },
    );
  }
}