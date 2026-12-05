import { randomUUID } from "node:crypto";
import OpenAI from "openai";
import { getCantonContext } from "./firstValidation";

let openaiClient: OpenAI | undefined;

function getOpenAI(): OpenAI {
  openaiClient ??= new OpenAI();
  return openaiClient;
}

export type FollowUp = {
  id: string;
  text: string;
};

export type Confirmation = FollowUp & {
  answer: string;
};

export type Consultation = {
  question: string;
  canton: string;
  ocrData: unknown;
  confirmations: Confirmation[];
};

export type PendingContext = Consultation & {
  pending: FollowUp[];
};

type ConsultationResult =
  | { result: string }
  | { questions: FollowUp[]; context: PendingContext };

type ModelOutput = {
  result: string;
  questions: string[];
};

export async function runConsultation(
  consultation: Consultation,
): Promise<ConsultationResult> {
  const cantonRules = await getCantonContext(consultation.canton);

  const response = await getOpenAI().responses.create({
    model: process.env.OPENAI_MODEL ?? "gpt-5.4-mini",
    store: false,
    instructions: `
      Você auxilia um farmacêutico com dados fictícios de vacinação.
      Responda no idioma da pergunta original, inclusive ao pedir esclarecimentos.

      Use a pergunta, o OCR e as confirmações anteriores como dados de entrada.
      Diferencie uma dose registrada na carteirinha de uma dose relatada pelo
      cliente. A ausência de um registro não prova que a dose nunca foi tomada.

      Se faltar uma informação que o cliente pode fornecer e que muda a resposta,
      preencha questions com perguntas curtas e deixe result vazio.
      Por exemplo, se o cliente relata uma dose posterior à carteirinha e pergunta
      a data da última dose, verifique se ele já informou essa data. Se ainda
      não informou, pergunte quando recebeu a dose adicional.

      Leia confirmations antes de perguntar. Se o cliente já respondeu,
      use a resposta. Se respondeu "não sei", explique o que permanece
      indeterminado e evite repetir a pergunta.

      Quando puder responder, preencha result e devolva questions como [].
      Para perguntas sobre o conteúdo da carteirinha, use os registros do OCR
      e identifique incertezas relevantes. Para perguntas sobre regras, use as
      fontes fornecidas pelo servidor e cite a fonte e a data disponíveis.
      Se faltar uma regra clínica, legal ou de cobertura, explique essa limitação
      em result. Não invente datas, intervalos, permissões ou cobertura.
    `,
    input: JSON.stringify({ consultation, cantonRules }),
    text: {
      format: {
        type: "json_schema",
        name: "consultation_result",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            result: { type: "string" },
            questions: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["result", "questions"],
        },
      },
    },
  });

  if (response.status !== "completed" || !response.output_text) {
    throw new Error("runConsultation: resposta incompleta do modelo.");
  }

  const output: ModelOutput = JSON.parse(response.output_text);
  const result = output.result.trim();
  const questionTexts = [
    ...new Set(output.questions.map((text) => text.trim()).filter(Boolean)),
  ];

  if (questionTexts.length > 0) {
    const questions: FollowUp[] = questionTexts.map((text) => ({
      id: randomUUID(),
      text,
    }));

    return {
      questions,
      context: { ...consultation, pending: questions },
    };
  }

  if (result) {
    return { result };
  }

  throw new Error("runConsultation: o modelo devolveu result e questions vazios.");
}