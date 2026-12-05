// test-api.mjs
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
const canton = process.env.CANTON ?? "ZH";
const terminal = createInterface({ input: stdin, output: stdout });

async function post(endpoint, options) {
  const start = Date.now();
  const response = await fetch(new URL(endpoint, baseUrl), {
    method: "POST",
    ...options,
  });

  const text = await response.text();
  console.log(`POST ${endpoint} → HTTP ${response.status} (${Date.now() - start} ms)`);

  if (!response.ok) {
    throw new Error(`${endpoint}: ${text.slice(0, 1000)}`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`A rota deveria retornar JSON. Recebido: ${text.slice(0, 300)}`);
  }
}

async function testConsultation(question, image, expectImmediateResult = false) {
  console.log(`\nPergunta: ${question}`);

  const form = new FormData();
  form.append("question", question);
  form.append("canton", canton);
  form.append("image", image, "test.png");

  let reply = await post("/api/validate", { body: form });
  let rounds = 0;

  while (true) {
    if (typeof reply?.result === "string" && reply.result.trim()) {
      console.log(`Resposta: ${reply.result}`);
      return rounds;
    }

    if (!Array.isArray(reply?.questions) || !reply.questions.length || !reply.context) {
      throw new Error("Resposta inesperada: faltou result ou questions/context.");
    }

    if (expectImmediateResult) {
      throw new Error("A pergunta geral retornou perguntas adicionais; esperado: result.");
    }

    if (++rounds > 3) {
      throw new Error("O backend ainda pede esclarecimentos após três rodadas.");
    }

    const answers = {};
    for (const q of reply.questions) {
      if (typeof q.id !== "string" || typeof q.text !== "string") {
        throw new Error("Pergunta recebida sem id ou text.");
      }
      let answer = "";
      while (!answer) {
        answer = (await terminal.question(`${q.text}\n> `)).trim();
      }
      answers[q.id] = answer;
    }

    reply = await post("/api/complete", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ context: reply.context, answers }),
    });
  }
}

try {
  const bytes = await readFile(new URL("./test.png", import.meta.url));
  const image = new Blob([bytes], { type: "image/png" });

  const cases = [
    {
      question: `Qual é a regra geral no cantão ${canton} para vacinação contra gripe em farmácia?`,
      immediate: true,
    },
    {
      question: "Qual foi a data mais recente de vacinação contra tétano registrada nesta carteirinha?",
    },
    {
      question: "Além das doses da carteirinha, recebi outra dose de tétano depois. Qual é a data da minha última dose, incluindo essa dose adicional?",
    },
  ];

  let completionCalls = 0;
  for (const test of cases) {
    completionCalls += await testConsultation(test.question, image, test.immediate);
  }

  console.log(`\nConcluído. Chamadas a /api/complete: ${completionCalls}.`);
  if (completionCalls === 0) {
    console.log("O backend respondeu diretamente nos três casos. A rota /api/complete ficou sem teste.");
  }
} catch (error) {
  console.error("\nFalha:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  terminal.close();
}