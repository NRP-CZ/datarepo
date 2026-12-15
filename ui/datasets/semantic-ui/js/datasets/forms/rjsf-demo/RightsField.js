// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// "rights" field: adapter that renders the original invenio_rdm_records LicenseField
// (the same component and search config as CCMMGeneralInformation) inside the RJSF form.
//
// LicenseField works on Formik (FieldArray), so this field provides a small Formik
// form holding only metadata.rights, the same pattern as LocationsField.
//
// Value shapes (what RightsVocabularyField in the RDM serializer does in the original):
//   API / RJSF formData: standard {id: "cc-by-4.0", title: {en: ...}, ...}
//                        custom   {title: {cs: "..."}, description: {cs: "..."}, link}
//   Formik / LicenseField: standard {id} (titles come from record.ui.rights)
//                          custom   {title: "...", description: "...", link}
// RJSF receives standard licenses as {id} only; the backend fills in the rest.
//
// The outer DndProvider: LicenseField renders its own DndProvider inside a FieldArray
// render function, so it remounts on every Formik render. react-dnd 11 drops its
// global drag-and-drop manager when the last provider unmounts, and the next mount
// then sets up a second HTML5 backend -> "Cannot have two HTML5 backends at the same
// time" (blank page after save). In the original form other drag-and-drop fields
// (creators, ...) keep the manager alive; here this stable provider does.

import React from "react";
import _get from "lodash/get";
import { useSelector } from "react-redux";
import { Formik, useFormikContext } from "formik";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { LicenseField } from "@js/invenio_rdm_records";

const FIELD_PATH = "metadata.rights";

// Same search config as ccmm-invenio CCMMGeneralInformation.
const SEARCH_CONFIG = {
  searchApi: {
    axios: {
      headers: { Accept: "application/vnd.inveniordm.v1+json" },
      url: "/api/vocabularies/licenses",
      withCredentials: false,
    },
  },
  initialQueryState: {
    filters: [["tags", "recommended"]],
    sortBy: "bestmatch",
    sortOrder: "asc",
    layout: "list",
    page: 1,
    size: 12,
  },
};

const serializeLicenses = (result) => ({
  title: result.title_l10n,
  description: result.description_l10n,
  id: result.id,
  link: result.props.url,
});

// RJSF v6 field onChange takes the field path as 2nd argument, v5 does not.
const emitChange = (props, value) =>
  props.fieldPathId
    ? props.onChange(value, props.fieldPathId.path)
    : props.onChange(value);

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// {cs: "...", en: "..."} -> string in the given locale (or the first one)
const localized = (value, locale) => {
  if (value == null || typeof value === "string") return value || undefined;
  return value[locale] ?? Object.values(value)[0];
};

// API -> Formik (RightsVocabularyField.deserialize)
const toFormik = (rights, locale) =>
  (rights ?? []).map((right) => {
    if (right.id) {
      // keep plain-string titles of licenses just picked in the modal
      return typeof right.title === "string" ? right : { id: right.id };
    }
    const custom = { title: localized(right.title, locale) };
    const description = localized(right.description, locale);
    if (description) custom.description = description;
    if (right.link) custom.link = right.link;
    return custom;
  });

// Formik -> API (RightsVocabularyField.serialize)
const toApi = (rights, locale) => {
  const result = (rights ?? []).map((right) => {
    if (right.id) return { id: right.id };
    const custom = { title: { [locale]: right.title } };
    if (right.description) custom.description = { [locale]: right.description };
    if (right.link) custom.link = right.link;
    return custom;
  });
  return result.length ? result : undefined;
};

// All messages in an RJSF errorSchema subtree, as one string for FeedbackLabel.
const collectErrors = (node) => {
  if (!node || typeof node !== "object") return [];
  return [
    ...(node.__errors ?? []),
    ...Object.entries(node)
      .filter(([k]) => k !== "__errors")
      .flatMap(([, child]) => collectErrors(child)),
  ];
};

// Lives inside <Formik>: bridges Formik state and the RJSF field.
const RjsfBridge = ({ formData, errorSchema, uiRights, locale, onChange }) => {
  const { values, setFieldValue, setErrors, setTouched } = useFormikContext();
  const value = _get(values, FIELD_PATH);
  // last value both sides agree on, in the API shape RJSF holds
  const lastSent = React.useRef(toApi(toFormik(formData, locale), locale));

  // Formik -> RJSF
  React.useEffect(() => {
    const api = toApi(value, locale);
    if (same(api, lastSent.current)) return;
    lastSent.current = api;
    onChange(api);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value ?? null)]);

  // RJSF -> Formik (value changed outside this field, e.g. reload after save)
  React.useEffect(() => {
    const api = toApi(toFormik(formData, locale), locale);
    if (same(api, lastSent.current)) return;
    lastSent.current = api;
    setFieldValue(FIELD_PATH, toFormik(formData, locale), false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(formData ?? null)]);

  // license titles of the saved record (LicenseField reads them from ui.rights)
  React.useEffect(() => {
    setFieldValue("ui.rights", uiRights ?? [], false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(uiRights ?? null)]);

  // RJSF validation + backend errors -> Formik, so LicenseField shows them
  React.useEffect(() => {
    const message = collectErrors(errorSchema).join(", ");
    setErrors(message ? { metadata: { rights: message } } : {});
    setTouched(message ? { metadata: { rights: true } } : {}, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(errorSchema ?? {})]);

  return null;
};

export const RightsField = (props) => {
  const { formData, errorSchema, uiSchema = {}, registry, required } = props;
  const formContext = registry?.formContext ?? {};
  const locale = formContext.config?.default_locale ?? "en";
  const uiRights = useSelector((state) => state.deposit?.record?.ui?.rights);

  // Formik only receives the value once; later updates go through RjsfBridge.
  const initialValues = React.useMemo(
    () => ({ metadata: { rights: toFormik(formData, locale) }, ui: { rights: uiRights ?? [] } }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <DndProvider backend={HTML5Backend}>
    <Formik initialValues={initialValues} onSubmit={() => {}} validateOnChange={false} validateOnBlur={false}>
      <>
        <RjsfBridge
          formData={formData}
          errorSchema={errorSchema}
          uiRights={uiRights}
          locale={locale}
          onChange={(value) => emitChange(props, value)}
        />
        <LicenseField
          fieldPath={FIELD_PATH}
          label={uiSchema["ui:title"] ?? "Licenses"}
          required={!!required}
          searchConfig={SEARCH_CONFIG}
          serializeLicenses={serializeLicenses}
        />
      </>
    </Formik>
    </DndProvider>
  );
};
