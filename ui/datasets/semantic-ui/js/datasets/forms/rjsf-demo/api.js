// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// Glue between the oarepo-ui / invenio_rdm_records Redux deposit store and RJSF.
//
// The store, its API client and its actions (save, publish, preview, …) are used
// unchanged. Only two things differ from the Formik form:
//
//  - PassThroughSerializer: the record serializer given to DepositFormApp. The RDM
//    serializer converts the record into the Formik form shape (e.g. vocabulary
//    {id} objects into plain strings); the RJSF form works directly with the record
//    as described by the model schema, so this one only cleans the record.
//    deserializeErrors is inherited, so state.deposit.errors has the usual shape.
//
//  - toErrorSchema: state.deposit.errors -> RJSF errorSchema (extraErrors).

import _cloneDeep from "lodash/cloneDeep";
import _pick from "lodash/pick";
import { RDMDepositRecordSerializer } from "@js/invenio_rdm_records/src/deposit/api/DepositRecordSerializer";
import { flattenToPathValueArray, isErrorObject } from "@js/oarepo_ui/forms";

// Top-level keys of a draft the API accepts (same list as RDMDepositRecordSerializer.serialize).
const SENT_KEYS = ["access", "metadata", "id", "files", "media_files", "pids", "parent", "custom_fields"];

// Drops null / undefined / "" and empty arrays/objects, recursively. Unlike
// RDMDepositRecordSerializer._removeEmptyValues it keeps 0 and false inside arrays
// (e.g. GeoJSON coordinates [0, 50]).
const removeEmpty = (value) => {
  if (Array.isArray(value)) {
    const items = value.map(removeEmpty).filter((v) => v !== undefined);
    return items.length ? items : undefined;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .map(([k, v]) => [k, removeEmpty(v)])
      .filter(([, v]) => v !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  return value === null || value === undefined || value === "" ? undefined : value;
};

export class PassThroughSerializer extends RDMDepositRecordSerializer {
  // backend record -> store / form data: only drop empty values (new drafts come full of nulls)
  deserialize(record) {
    const { errors, ...rest } = _cloneDeep(record ?? {}); // eslint-disable-line no-unused-vars
    return removeEmpty(rest) ?? {};
  }

  // form data -> API payload
  serialize(record) {
    const payload = removeEmpty(_pick(_cloneDeep(record), SENT_KEYS)) ?? {};
    return {
      ...payload,
      // like the RDM serializer: always send these so the backend does not keep old values
      pids: payload.pids ?? {},
      metadata: payload.metadata ?? {},
      custom_fields: payload.custom_fields ?? {},
    };
  }
}

// state.deposit.errors ({metadata: {title: "…" | {message, severity}}}) -> [{fieldPath, message}]
// Top-level "message" / "_schema" are global messages, shown by FormFeedbackPanel.
export const flattenErrors = (errors) =>
  flattenToPathValueArray(errors ?? {})
    .filter((e) => e.fieldPath !== "message" && e.fieldPath !== "_schema")
    .map((e) => ({
      fieldPath: e.fieldPath,
      message: isErrorObject(e.value) ? e.value.message : String(e.value),
    }));

// Errors whose path lies in one of `paths` (e.g. "metadata.creators").
export const errorsForPaths = (errors, paths) =>
  errors.filter((e) => paths.some((p) => e.fieldPath === p || e.fieldPath.startsWith(`${p}.`)));

// [{fieldPath: "metadata.creators.0.person_or_org.name", message}] -> RJSF errorSchema
//   {metadata: {creators: {0: {person_or_org: {name: {__errors: ["…"]}}}}}}
export const toErrorSchema = (errors) => {
  const schema = {};
  for (const e of errors) {
    let node = schema;
    for (const part of e.fieldPath.split(".").filter(Boolean)) node = node[part] ??= {};
    node.__errors = [...(node.__errors ?? []), e.message];
  }
  return schema;
};
