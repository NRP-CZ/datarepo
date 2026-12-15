// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// "locations" field: adapter that renders ccmm-invenio's original
// LocationsInputField (Formik-based) inside the RJSF form.
//
// The original component reads and writes its value through Formik and expects the
// oarepo-ui form contexts, so this field provides a small Formik form holding only
// metadata.locations and keeps it in sync with RJSF in both directions:
//   Formik -> RJSF: every change of values.metadata.locations is sent to onChange
//   RJSF   -> Formik: a new formData from outside (e.g. a reload) replaces the value
//   RJSF errors     -> Formik errors, so the original inputs show them
//
// Leaflet CSS comes from the ccmm_invenio_forms_locations_css bundle, which the
// deposit templates (deposit_create/css.html, deposit_edit/css.html) already load.

import React from "react";
import _get from "lodash/get";
import { Formik, useFormikContext } from "formik";
import { FormConfigProvider, FieldDataProvider } from "@js/oarepo_ui/forms";
import { LocationsInputField } from "@js/ccmm_invenio/forms/LocationsInputField/components/LocationsInputField";

const FIELD_PATH = "metadata.locations";

// RJSF v6 field onChange takes the field path as 2nd argument, v5 does not.
const emitChange = (props, value) =>
  props.fieldPathId
    ? props.onChange(value, props.fieldPathId.path)
    : props.onChange(value);

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// RJSF errorSchema ({features: {0: {place: {__errors: [...]}}}}) -> Formik errors
// ({features: [{place: "..."}]}) and the matching "touched" flags.
const toFormik = (node) => {
  if (!node || typeof node !== "object") return [undefined, undefined];
  const own = (node.__errors ?? []).join(", ") || undefined;
  const keys = Object.keys(node).filter((k) => k !== "__errors");
  if (!keys.length) return [own, own ? true : undefined];
  const isArray = keys.every((k) => /^\d+$/.test(k));
  const errors = isArray ? [] : {};
  const touched = isArray ? [] : {};
  keys.forEach((k) => {
    const [e, t] = toFormik(node[k]);
    if (e !== undefined) {
      errors[k] = e;
      touched[k] = t;
    }
  });
  return Object.keys(errors).length ? [errors, touched] : [own, own ? true : undefined];
};

// Lives inside <Formik>: bridges Formik state and the RJSF field.
const RjsfBridge = ({ formData, errorSchema, onChange }) => {
  const { values, setFieldValue, setErrors, setTouched } = useFormikContext();
  const value = _get(values, FIELD_PATH);
  const lastSent = React.useRef(formData);

  // Formik -> RJSF (the original component sets null when the last location is removed)
  React.useEffect(() => {
    if (same(value, lastSent.current)) return;
    lastSent.current = value;
    onChange(value ?? undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value ?? null)]);

  // RJSF -> Formik (value changed outside this field)
  React.useEffect(() => {
    if (same(formData, lastSent.current)) return;
    lastSent.current = formData;
    setFieldValue(FIELD_PATH, formData, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(formData ?? null)]);

  // RJSF validation errors -> Formik, so react-invenio-forms inputs display them
  React.useEffect(() => {
    const [errors, touched] = toFormik(errorSchema);
    setErrors(errors ? { metadata: { locations: errors } } : {});
    setTouched(touched ? { metadata: { locations: touched } } : {}, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(errorSchema ?? {})]);

  return null;
};

export const LocationsField = (props) => {
  const { formData, errorSchema, uiSchema = {}, registry } = props;
  const formContext = registry?.formContext ?? {};
  const options = uiSchema["ui:options"] ?? {};

  // Same values DepositFormApp puts into FormConfigProvider (the parts the
  // original fields use: config.ui_model for labels, config.vocabularies).
  const formConfig = React.useMemo(
    () => ({ config: formContext.config ?? {}, record: formContext.record }),
    [formContext.config, formContext.record],
  );
  const identifiersScheme = _get(formContext.vocabularies, options.identifiersVocabulary);

  // Formik only receives the value once; later updates go through RjsfBridge.
  const initialValues = React.useMemo(() => ({ metadata: { locations: formData } }), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <FormConfigProvider value={formConfig}>
      <FieldDataProvider>
        <Formik initialValues={initialValues} onSubmit={() => {}} validateOnChange={false} validateOnBlur={false}>
          <>
            <RjsfBridge
              formData={formData}
              errorSchema={errorSchema}
              onChange={(value) => emitChange(props, value)}
            />
            <LocationsInputField
              fieldPath={FIELD_PATH}
              label={uiSchema["ui:title"] ?? "Geographic locations"}
              icon="map marker alternate"
              identifiersScheme={identifiersScheme}
            />
          </>
        </Formik>
      </FieldDataProvider>
    </FormConfigProvider>
  );
};
