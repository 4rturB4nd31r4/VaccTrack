import { NextRequest, NextResponse } from "next/server";
import { extractText } from "../../../firstValidation";
import { extractBookletFromBuffer as startOCR } from "../../../vision_ocr/extractor";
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

  let etapa = "extractText";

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

    console.info("[validate] Iniciando extractText e OCR em paralelo.");
    const firstResult = await extractText(cleanQuestion, code);

    if (firstResult.startsWith("0 | ")) {
      console.info("[validate] extractText respondeu sem precisar do OCR.");
      return NextResponse.json({ result: firstResult.slice(4) });
    }

    if (firstResult !== "1") {
      throw new Error("Formato inesperado de extractText.");
    }

    etapa = "OCR";
    console.info("[validate] extractText retornou 1. Aguardando OCR.");

    const ocr = await ocrPromise;
    if (ocr.ok === false) throw ocr.error;

    etapa = "runConsultation";
    console.info("[validate] OCR concluído. Iniciando runConsultation.");

    const reply = await runConsultation({
      question: cleanQuestion,
      canton: code,
      ocrData: ocr.data,
      confirmations: [],
    });

    console.info("[validate] runConsultation concluída.");
    return NextResponse.json(reply);
  } catch (error) {
    console.error(`[validate] Falha em ${etapa}:`, error);

    return NextResponse.json(
      { error: "Não foi possível processar a pergunta." },
      { status: 500 },
    );
  }
}