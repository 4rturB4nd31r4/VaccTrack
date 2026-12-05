import OpenAI from "openai";
import * as XLSX from "xlsx";
import { readFile } from "node:fs/promises";

type TableRow = Record<string, string>;
type LoadedTables = { cantons: TableRow[]; rules: TableRow[] };

let openaiClient: OpenAI | undefined;
let cachedTables: Promise<LoadedTables> | undefined;

function getOpenAI(): OpenAI {
  openaiClient ??= new OpenAI();
  return openaiClient;
}

async function loadTables(): Promise<LoadedTables> {
  const file = await readFile(
    new URL("./GSK_Data_Pack/02_Cantonal_table.xlsx", import.meta.url),
  );
  const workbook = XLSX.read(file, { type: "buffer" });

  function rows(name: string): TableRow[] {
    const sheet = workbook.Sheets[name];
    if (!sheet) throw new Error(`Aba ausente no Excel: ${name}`);
    return XLSX.utils.sheet_to_json<TableRow>(sheet, { defval: "", raw: false });
  }

  return { cantons: rows("Cantons"), rules: rows("Rules") };
}

export async function extractText(question: string, canton: string): Promise<string> {
  cachedTables ??= loadTables().catch((error: unknown) => {
    cachedTables = undefined;
    throw error;
  });

  const { cantons, rules } = await cachedTables;
  const code = canton.trim().toUpperCase();
  const conditions = cantons.find((row) => row.Canton === code);
  const vaccineRules = rules.filter((row) => row.Canton === code);

  if (!conditions || vaccineRules.length === 0) {
    throw new Error(`Cantão ausente na planilha: ${code}`);
  }

  const response = await getOpenAI().responses.create({
    model: process.env.OPENAI_MODEL ?? "gpt-5.4-mini",
    store: false,
    instructions: `
      Responda à pergunta usando apenas os fatos informados pelo usuário
      e as linhas fornecidas da planilha do cantão.

      Se alguma parte da pergunta depender de ler a carteirinha, como
      identificar uma vacina, conferir uma data ou contar doses,
      retorne exatamente a string 1.

      Se conseguir responder agora, retorne "0 | resposta" no idioma
      da pergunta. Preserve as condições e exceções da tabela e cite
      a fonte e a data da linha usada. Uma pergunta sobre a regra geral
      do cantão pode ser respondida sem avaliar o histórico pessoal.

      Se faltar algo que o OCR não pode resolver, use "0 | resposta"
      para indicar objetivamente qual informação ou fonte falta.
      Retorne uma única linha.

      
    `,
    input: JSON.stringify({ question, canton: conditions, rules: vaccineRules }),
  });

  const output = response.output_text.trim();
  if (output === "1" || /^0 \| \S[^\r\n]*$/u.test(output)) return output;

  throw new Error("A API retornou uma resposta fora do formato esperado.");
}

export async function getCantonContext(canton: string) {
  cachedTables ??= loadTables().catch((error: unknown) => {
    cachedTables = undefined;
    throw error;
  });

  const { cantons, rules } = await cachedTables;
  const code = canton.trim().toUpperCase();
  const conditions = cantons.find((row) => row.Canton === code);
  const vaccineRules = rules.filter((row) => row.Canton === code);

  if (!conditions || vaccineRules.length === 0) {
    throw new Error(`Cantão ausente na planilha: ${code}`);
  }

  return { conditions, vaccineRules };
}