/** The fixed answer envelope of every structured job (plan §9.4, check 4). */
import { type JsonSchema, stripOptionalNulls, toStrictSchema, validateSchema } from "./schema";

export type Envelope<T> = { status: "ok"; result: T } | { status: "cannot_answer"; reason: string };

/** Goes first in every system prompt (fixed prefix → DeepSeek prompt cache hits). */
export const ENVELOPE_INSTRUCTION =
  'Answer with a JSON object {"status": "ok", "result": …, "reason": null}. ' +
  "If you cannot or will not do this task completely and correctly, for any reason, answer only with " +
  '{"status": "cannot_answer", "result": null, "reason": "<short reason>"}. Never return a partial or invented result.';

/** Strict envelope schema around a job's result schema (accepted by DeepSeek strict mode and Gemini). */
export function envelopeSchema(resultSchema: object): JsonSchema {
  const strict = toStrictSchema(resultSchema);
  const defs = { $defs: strict.$defs, definitions: strict.definitions };
  delete strict.$defs;
  delete strict.definitions;
  const env: JsonSchema = {
    type: "object",
    properties: {
      status: { type: "string", enum: ["ok", "cannot_answer"] },
      result: { anyOf: [strict, { type: "null" }] },
      reason: { anyOf: [{ type: "string" }, { type: "null" }] },
    },
    required: ["status", "result", "reason"],
    additionalProperties: false,
  };
  if (defs.$defs) env.$defs = defs.$defs;
  if (defs.definitions) env.definitions = defs.definitions;
  return env;
}

export type EnvelopeCheck<T> =
  | { kind: "ok"; value: T }
  | { kind: "declined"; reason: string }
  | { kind: "invalid"; error: string };

/** Checks the parsed model output: envelope shape, then the result against the job's ORIGINAL schema. */
export function checkEnvelope<T>(resultSchema: object, data: unknown): EnvelopeCheck<T> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { kind: "invalid", error: "$: expected the envelope object" };
  const env = data as Record<string, unknown>;
  if (env.status === "cannot_answer") {
    const reason = typeof env.reason === "string" && env.reason.trim() ? env.reason.trim() : "no reason given";
    return { kind: "declined", reason };
  }
  if (env.status !== "ok") return { kind: "invalid", error: `$.status: must be "ok" or "cannot_answer"` };
  if (env.result === null || env.result === undefined) return { kind: "invalid", error: "$.result: missing for status ok" };
  const value = stripOptionalNulls(resultSchema, env.result);
  const errors = validateSchema(resultSchema, value);
  if (errors.length) return { kind: "invalid", error: errors.map((e) => e.replace(/^\$/, "$.result")).join("; ") };
  return { kind: "ok", value: value as T };
}
