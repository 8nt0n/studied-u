/**
 * Tiny JSON-schema validator for the subset the AI jobs use. No dependency on purpose: ajv compiles validators
 * with `new Function` (blocked by strict CSPs, ~120 kB), and we only need a few keywords:
 * type (string or list, incl. "null"), enum, const, properties, required, additionalProperties (bool | schema),
 * items, anyOf / oneOf (treated as anyOf), minimum, maximum, exclusiveMinimum, exclusiveMaximum, minLength,
 * maxLength, pattern, minItems, maxItems, $ref to "#/$defs/x" or "#/definitions/x". Unknown keywords are ignored.
 */

export type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  definitions?: Record<string, JsonSchema>;
  description?: string;
  [k: string]: unknown;
};

const typeOf = (v: unknown): string => {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
};

const typeMatches = (v: unknown, t: string): boolean => {
  const actual = typeOf(v);
  return actual === t || (t === "number" && actual === "integer");
};

function resolveRef(root: JsonSchema, ref: string): JsonSchema | null {
  const m = /^#\/(\$defs|definitions|\$def)\/(.+)$/.exec(ref);
  if (!m) return null;
  const defs = (root[m[1]!] ?? null) as Record<string, JsonSchema> | null;
  return defs?.[m[2]!] ?? null;
}

/** Returns a list of "path: problem" strings; empty = valid. */
export function validateSchema(schema: object, value: unknown, maxErrors = 20): string[] {
  const root = schema as JsonSchema;
  const errors: string[] = [];
  const walk = (s: JsonSchema, v: unknown, path: string, depth: number): void => {
    if (errors.length >= maxErrors) return;
    if (depth > 64) return void errors.push(`${path}: schema nested too deep`);
    if (s.$ref) {
      const target = resolveRef(root, s.$ref);
      if (!target) return void errors.push(`${path}: unresolved $ref ${s.$ref}`);
      walk(target, v, path, depth + 1);
    }
    const alts = s.anyOf ?? s.oneOf;
    if (alts) {
      const ok = alts.some((alt) => {
        const sub = validateSchemaFrom(root, alt, v);
        return sub.length === 0;
      });
      if (!ok) errors.push(`${path}: matches none of the allowed shapes`);
    }
    if (s.type !== undefined) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some((t) => typeMatches(v, t))) return void errors.push(`${path}: expected ${types.join("|")}, got ${typeOf(v)}`);
    }
    if (s.enum && !s.enum.some((e) => e === v)) errors.push(`${path}: must be one of ${JSON.stringify(s.enum)}`);
    if ("const" in s && s.const !== v) errors.push(`${path}: must be ${JSON.stringify(s.const)}`);
    if (typeof v === "number") {
      if (s.minimum !== undefined && v < s.minimum) errors.push(`${path}: must be >= ${s.minimum}`);
      if (s.maximum !== undefined && v > s.maximum) errors.push(`${path}: must be <= ${s.maximum}`);
      if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) errors.push(`${path}: must be > ${s.exclusiveMinimum}`);
      if (s.exclusiveMaximum !== undefined && v >= s.exclusiveMaximum) errors.push(`${path}: must be < ${s.exclusiveMaximum}`);
    }
    if (typeof v === "string") {
      if (s.minLength !== undefined && [...v].length < s.minLength) errors.push(`${path}: shorter than ${s.minLength}`);
      if (s.maxLength !== undefined && [...v].length > s.maxLength) errors.push(`${path}: longer than ${s.maxLength}`);
      if (s.pattern !== undefined && !new RegExp(s.pattern, "u").test(v)) errors.push(`${path}: does not match ${s.pattern}`);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) errors.push(`${path}: fewer than ${s.minItems} items`);
      if (s.maxItems !== undefined && v.length > s.maxItems) errors.push(`${path}: more than ${s.maxItems} items`);
      if (s.items) v.forEach((item, i) => walk(s.items!, item, `${path}[${i}]`, depth + 1));
    }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>;
      for (const key of s.required ?? []) if (!(key in obj)) errors.push(`${path}: missing property "${key}"`);
      const props = s.properties ?? {};
      for (const [key, val] of Object.entries(obj)) {
        const p = props[key];
        if (p) walk(p, val, `${path}.${key}`, depth + 1);
        else if (s.additionalProperties === false) errors.push(`${path}: unexpected property "${key}"`);
        else if (s.additionalProperties && typeof s.additionalProperties === "object")
          walk(s.additionalProperties, val, `${path}.${key}`, depth + 1);
      }
    }
  };
  walk(root, value, "$", 0);
  return errors;
}

function validateSchemaFrom(root: JsonSchema, sub: JsonSchema, value: unknown): string[] {
  // Sub-schemas resolve $refs against the original root.
  const withDefs: JsonSchema = { ...sub, $defs: root.$defs, definitions: root.definitions, $def: root.$def };
  return validateSchema(withDefs, value, 1);
}

/** Keywords DeepSeek's strict mode rejects (they are still checked locally against the original schema). */
const STRICT_UNSUPPORTED = ["minLength", "maxLength", "minItems", "maxItems", "default", "examples", "title"];

const isObjectSchema = (s: JsonSchema): boolean =>
  s.type === "object" || (Array.isArray(s.type) && s.type.includes("object")) || (!!s.properties && s.type === undefined);

/**
 * Makes a schema acceptable for DeepSeek strict tool calls: every object lists all properties in `required` and has
 * `additionalProperties: false`; optional properties become required-but-nullable (strip the nulls again with
 * `stripOptionalNulls` before validating against the original). Unsupported keywords are dropped.
 */
export function toStrictSchema(schema: object): JsonSchema {
  const conv = (s: JsonSchema): JsonSchema => {
    const out: JsonSchema = {};
    for (const [k, v] of Object.entries(s)) if (!STRICT_UNSUPPORTED.includes(k)) out[k] = v;
    if (s.items) out.items = conv(s.items);
    if (s.anyOf) out.anyOf = s.anyOf.map(conv);
    if (s.oneOf) {
      out.anyOf = s.oneOf.map(conv);
      delete out.oneOf;
    }
    for (const defKey of ["$defs", "definitions"] as const) {
      const defs = s[defKey];
      if (defs) out[defKey] = Object.fromEntries(Object.entries(defs).map(([k, d]) => [k, conv(d)]));
    }
    if (isObjectSchema(s)) {
      const props = s.properties ?? {};
      const req = new Set(s.required ?? []);
      out.properties = Object.fromEntries(
        Object.entries(props).map(([k, p]) => [k, req.has(k) ? conv(p) : { anyOf: [conv(p), { type: "null" }] }]),
      );
      out.required = Object.keys(props);
      out.additionalProperties = false;
    }
    return out;
  };
  return conv(schema as JsonSchema);
}

/** Removes `null` values of properties that are optional in `schema` (undoes the nullable trick of toStrictSchema). */
export function stripOptionalNulls(schema: object, value: unknown): unknown {
  const root = schema as JsonSchema;
  const walk = (s: JsonSchema | undefined, v: unknown, depth: number): unknown => {
    if (!s || depth > 64) return v;
    if (s.$ref) s = resolveRef(root, s.$ref) ?? s;
    if (Array.isArray(v)) return v.map((x) => walk(s!.items, x, depth + 1));
    if (v && typeof v === "object") {
      const alts = s.anyOf ?? s.oneOf;
      if (alts && !s.properties) {
        const match = alts.find((a) => validateSchemaFrom(root, toStrictSchema(a), v).length === 0) ?? alts.find((a) => a.properties);
        return match ? walk(match, v, depth + 1) : v;
      }
      const props = s.properties ?? {};
      const req = new Set(s.required ?? []);
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (val === null && props[k] && !req.has(k)) continue;
        out[k] = walk(props[k], val, depth + 1);
      }
      return out;
    }
    return v;
  };
  return walk(root, value, 0);
}
