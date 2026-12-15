// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// Validation for the RJSF demo.
// - mergeSchema: layers validation.json over the unchanged model schema.json
// - makeTransformErrors: turns Ajv errors into readable messages, using the
//   "ui:title" labels from uiSchema.json and optional "x-errorMessage" from the schema.

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Deep merge: objects merge recursively, "required" arrays are united,
// anything else from the overlay wins.
export const mergeSchema = (base, overlay) => {
  if (!isPlainObject(base) || !isPlainObject(overlay)) return overlay ?? base;
  const out = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    if (key === "$comment") continue;
    if (key === "required" && Array.isArray(base.required)) {
      out.required = [...new Set([...base.required, ...value])];
    } else if (isPlainObject(value) && isPlainObject(base[key])) {
      out[key] = mergeSchema(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
};

const humanize = (name) => {
  const text = String(name).replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// ".metadata.creators.0.person_or_org.family_name" -> ["metadata", "creators", "0", ...]
const propertyParts = (property) =>
  (property ?? "")
    .replace(/\[['"]?([^\]'"]+)['"]?\]/g, ".$1")
    .split(".")
    .filter(Boolean);

// Label of a field: "ui:title" from uiSchema, falling back to the humanized key.
const labelFor = (uiSchema, parts) => {
  let ui = uiSchema;
  for (const part of parts) {
    ui = /^\d+$/.test(part) ? ui?.items : ui?.[part];
  }
  const last = [...parts].reverse().find((p) => !/^\d+$/.test(p));
  return ui?.["ui:title"] ?? (last ? humanize(last) : "This field");
};

// Schema node an error comes from, via its schemaPath ("#/properties/…/anyOf").
const schemaNodeFor = (schema, schemaPath) => {
  const parts = (schemaPath ?? "").replace(/^#\/?/, "").split("/").filter(Boolean);
  parts.pop(); // the keyword itself
  return parts.reduce(
    (node, part) => node?.[decodeURIComponent(part.replace(/~1/g, "/").replace(/~0/g, "~"))],
    schema,
  );
};

const messageFor = (error, label) => {
  const p = error.params ?? {};
  switch (error.name) {
    case "required":
      return `${label} is required`;
    case "minLength":
      return p.limit === 1 ? `${label} is required` : `${label} must have at least ${p.limit} characters`;
    case "minItems":
      return `${label}: add at least ${p.limit}`;
    case "maxItems":
      return `${label}: at most ${p.limit} allowed`;
    case "format":
      if (p.format === "date") return `${label}: use the format YYYY-MM-DD`;
      if (p.format === "uri") return `${label} must be a valid URL (https://…)`;
      return `${label} has an invalid format`;
    case "minimum":
      return `${label} must be at least ${p.limit}`;
    case "maximum":
      return `${label} must be at most ${p.limit}`;
    case "enum":
    case "const":
      return `${label} has an invalid value`;
    case "anyOf":
    case "oneOf":
      return `${label}: fill in at least one of the alternatives`;
    default:
      return `${label}: ${error.message}`;
  }
};

// Keywords whose errors only repeat a more specific error from a sub-schema.
const NOISE = new Set(["if", "then", "else"]);

export const makeTransformErrors = (schema, uiSchema) => (errors) =>
  errors
    .filter((error) => !NOISE.has(error.name))
    // anyOf also reports the failed branches' "required" errors — keep only the anyOf one
    .filter(
      (error, _, all) =>
        !(
          error.name === "required" &&
          /\/anyOf\/\d+\//.test(error.schemaPath ?? "") &&
          all.some((e) => e.name === "anyOf")
        ),
    )
    .map((error) => {
      let parts = propertyParts(error.property);
      // RJSF already appends the missing property for "required"; make sure it is there
      const missing = error.params?.missingProperty;
      if (error.name === "required" && missing && parts[parts.length - 1] !== missing) {
        parts = [...parts, missing];
      }
      const custom = schemaNodeFor(schema, error.schemaPath)?.["x-errorMessage"]?.[error.name];
      const message = custom ?? messageFor(error, labelFor(uiSchema, parts));
      return { ...error, message, stack: message };
    });
