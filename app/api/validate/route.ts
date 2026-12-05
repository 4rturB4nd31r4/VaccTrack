import { NextRequest, NextResponse } from "next/server";
import { extractText } from "../../../firstValidation";
import {extractBookletFromBuffer as startOCR } from "../../../vision_ocr/extractor";
import { runConsultation } from "../../../consultation";

export const runtime = "nodejs";

export async function POST(req: NextRequest): Promise<Response> {
  const form = await req.formData().catch(() => null);
  const question = form?.get("question");
  const canton = form?.get("canton");
  const image = form?.get("image");

  if (
    typeof question !== "string" ||
    !question.trim() ||
    typeof canton !== "string" ||
    !/^[a-z]{2}$/i.test(canton.trim()) ||
    !(image instanceof File) ||
    !image.type.startsWith("image/") ||
    image.size === 0
  ) {
    return NextResponse.json(
      { error: "Envie question, canton e uma imagem válida." },
      { status: 400 },
    );
  }

  try {
    const ocrPromise = image
      .arrayBuffer()
      .then((bytes) => startOCR(Buffer.from(bytes)))
      .then(
        (data) => ({ ok: true as const, data }),
        (error: unknown) => ({ ok: false as const, error }),
      );

    const cleanQuestion = question.trim();
    const code = canton.trim().toUpperCase();
    const firstResult = await extractText(cleanQuestion, code);

    if (firstResult.startsWith("0 | ")) {
      return NextResponse.json({ result: firstResult.slice(4) });
    }

    if (firstResult !== "1") {
      throw new Error("Formato inesperado de extractText.");
    }

    const ocr = await ocrPromise;
    if (!ocr.ok) throw ocr.error;

    const reply = await runConsultation({
      question: cleanQuestion,
      canton: code,
      ocrData: ocr.data,
      confirmations: [],
    });

    return NextResponse.json(reply);
  } catch {
    return NextResponse.json(
      { error: "Não foi possível processar a pergunta." },
      { status: 500 },
    );
  }
}