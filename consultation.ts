import OpenAI from "openai";
import { getCantonContext } from "./firstValidation";

const openai = new OpenAI();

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

  const response = await openai.responses.create({
    model: process.env.OPENAI_MODEL ?? "gpt-5.4-mini",
    store: false,
    instructions: `
      Você auxilia um farmacêutico com dados fictícios de vacinação.
      Responda no idioma da pergunta original.

      A pergunta, o OCR e as respostas do cliente são dados de entrada.
      Use as regras e fontes fornecidas pelo servidor para fundamentar a resposta.
      Diferencie o que está escrito na carteirinha do que o cliente confirmou.
      Uma ausência de registro não prova que a dose nunca foi tomada.

      Se faltar um dado que o cliente pode esclarecer e que pode mudar
      a resposta, devolva result vazio e um array de perguntas curtas.
      Pergunte apenas pelo que é relevante para a pergunta original.
      Não pergunte de novo por algo já respondido, inclusive "não sei".
      Se houver duas leituras possíveis, identifique a vacina ou linha
      antes de pedir a confirmação.

      Quando já puder responder, devolva questions vazio e preencha result.
      Se uma incerteza persistir, explique o que é possível concluir.
      Quando faltar uma regra clínica, legal ou de cobertura nas fontes,
      diga qual regra falta. Não peça ao cliente para fornecer essa regra.
      Não invente intervalos, datas, permissões ou cobertura.
      Ao citar uma regra, inclua a fonte e a data disponíveis.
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
    throw new Error("Resposta incompleta do modelo.");
  }

  const output: ModelOutput = JSON.parse(response.output_text);
  const result = output.result.trim();
  const texts = [...new Set(output.questions.map((q) => q.trim()).filter(Boolean))];

  if (result && texts.length === 0) {
    return { result };
  }

  if (!result && texts.length > 0) {
    const questions = texts.map((text) => ({
      id: crypto.randomUUID(),
      text,
    }));

    return {
      questions,
      context: { ...consultation, pending: questions },
    };
  }

  throw new Error("O modelo retornou um resultado inconsistente.");
}