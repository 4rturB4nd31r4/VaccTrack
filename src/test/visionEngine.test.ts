// @vitest-environment node
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpVisionEngine, VisionConfigurationError } from "../../vision_ocr/engine";

const openAI = "https://api.openai.com/v1/chat/completions";
const model = "gpt-5.6-sol";
const apiKey = "test-vision-key";

type SchemaNode = {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  required?: string[];
  additionalProperties?: boolean;
  anyOf?: SchemaNode[];
  items?: SchemaNode;
  default?: unknown;
};

function expectStrictSchema(schema: SchemaNode): void {
  expect(schema).not.toHaveProperty("default");
  if (schema.type === "object") {
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required?.slice().sort()).toEqual(Object.keys(schema.properties ?? {}).sort());
  }
  Object.values(schema.properties ?? {}).forEach(expectStrictSchema);
  schema.anyOf?.forEach(expectStrictSchema);
  if (schema.items) expectStrictSchema(schema.items);
}

describe("OpenAI vision transport", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("requires a key for the official endpoint and permits local servers without a key", () => {
    expect(() => new HttpVisionEngine({ apiUrl: openAI, model })).toThrow(/VISION_OCR_API_KEY/);
    expect(() => new HttpVisionEngine({
      apiUrl: "http://127.0.0.1:8080/v1/chat/completions",
      model: "local-model",
    })).not.toThrow();
    for (const apiUrl of [
      "https://example.com/v1/chat/completions",
      "http://api.openai.com/v1/chat/completions",
      "https://api.openai.com/v1/responses",
      "https://api.openai.com/v1/chat/completions?alternate=true",
    ]) {
      expect(() => new HttpVisionEngine({ apiUrl, model, apiKey })).toThrow(VisionConfigurationError);
    }
  });

  it("sends arbitrary valid JPEG or PNG images to OpenAI with store disabled", async () => {
    const photoBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const data = { patient: null, doses: [], image_needs_review: false };
    const fetchMock = vi.fn((_url: URL, _options: RequestInit) => Promise.resolve(Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(data) } }],
    })));
    vi.stubGlobal("fetch", fetchMock);
    const engine = new HttpVisionEngine({ apiUrl: openAI, model, apiKey });

    await expect(engine.transcribe(photoBytes, "image/jpeg")).resolves.toEqual(data);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1].body));
    expect(payload.store).toBe(false);
    expect(payload.messages[1].content[0].image_url.url).toBe(
      "data:image/jpeg;base64," + photoBytes.toString("base64"),
    );
  });

  it("sends a strict Chat Completions request for a verified sample JPEG", async () => {
    const image = await readFile("GSK_Data_Pack/03_Vaccination_booklets/B1_Meier_p1-2.jpg");
    const data = { patient: null, doses: [], image_needs_review: false };
    const fetchMock = vi.fn((_url: URL, _options: RequestInit) => Promise.resolve(Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(data) } }],
    })));
    vi.stubGlobal("fetch", fetchMock);
    const engine = new HttpVisionEngine({ apiUrl: openAI, model, apiKey });

    await expect(engine.transcribe(image, "image/jpeg")).resolves.toEqual(data);
    const [endpoint, options] = fetchMock.mock.calls[0]!;
    expect(String(endpoint)).toBe(openAI);
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer " + apiKey);
    expect(options.redirect).toBe("error");
    const payload = JSON.parse(String(options.body));
    expect(payload).toMatchObject({
      model,
      store: false,
      messages: [
        { role: "developer" },
        { role: "user", content: [{ type: "image_url", image_url: {
          url: "data:image/jpeg;base64," + image.toString("base64"), detail: "high",
        } }] },
      ],
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
    const schema = payload.response_format.json_schema.schema as SchemaNode;
    expect(schema.type).toBe("object");
    expectStrictSchema(schema);
    const region = schema.properties?.doses?.items?.properties?.region;
    expect(region?.anyOf).toContainEqual({ type: "null" });
  });
});
