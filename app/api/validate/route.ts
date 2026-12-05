import { apiJson } from "@/server/http";

export function POST(): Response {
  return apiJson({ error: "route_retired", extract: "/api/v1/extract", evaluate: "/api/v1/evaluate" }, 410, performance.now());
}
