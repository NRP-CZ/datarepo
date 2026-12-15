// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// Adapter that renders a whole original ccmm-invenio section (CCMMFiles,
// CCMMCommunityAndAccess, ...) in place of an RJSF form, unchanged: its
// component() is called with the same tabConfig oarepo-ui's TabContent passes.
//
// These sections are mostly Redux already:
//   - files: UppyUploader -> state.files + invenio file actions
//   - community: CommunityHeader -> editorState.selectedCommunity (changeSelectedCommunity);
//     the save action then creates/updates the community review request
// Formik is used for the draft itself, so unlike the field adapters this Formik form
// holds the WHOLE draft, kept equal to the RJSF form data in both directions:
//   - UppyUploader passes it to RDMUppyUploaderPlugin (saves a new draft before upload)
//     and the metadata-only toggle writes files.enabled + access.files
//   - AccessRightField reads/writes access.* and reads files.enabled

import React from "react";
import _set from "lodash/set";
import { useSelector } from "react-redux";
import { Formik, useFormikContext } from "formik";
import { useFormConfig, useInitialRecord } from "@js/oarepo_ui/forms";

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// [{fieldPath: "files.enabled", message}] -> {files: {enabled: message}}
const toFormikErrors = (errors) =>
  errors.reduce((acc, e) => _set(acc, e.fieldPath, e.message), {});

const RjsfBridge = ({ data, setData, errors }) => {
  const { values, setValues, setErrors } = useFormikContext();
  const lastSent = React.useRef(data);

  // Formik -> RJSF data
  React.useEffect(() => {
    if (same(values, lastSent.current)) return;
    lastSent.current = values;
    setData(values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values]);

  // RJSF data -> Formik (e.g. the record reloaded after save)
  React.useEffect(() => {
    if (same(data, lastSent.current)) return;
    lastSent.current = data;
    setValues(data, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // backend errors of the section's paths
  React.useEffect(() => {
    setErrors(toFormikErrors(errors));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(errors)]);

  return null;
};

export const OriginalSection = ({ original, data, setData, errors = [], tabProps = {} }) => {
  const record = useSelector((state) => state.deposit.record);
  const formConfig = useFormConfig();
  const { initialRecord } = useInitialRecord();
  // Formik only receives the draft once; later updates go through RjsfBridge.
  const initialValues = React.useMemo(() => data, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Formik initialValues={initialValues} onSubmit={() => {}} validateOnChange={false} validateOnBlur={false}>
      <>
        <RjsfBridge data={data} setData={setData} errors={errors} />
        {original.component({ record, formConfig, initialRecord, ...tabProps })}
      </>
    </Formik>
  );
};

// TabForm's handling of the section options, with RJSF data in place of Formik values.
export const originalSectionCompletion = (original, data, reduxState) =>
  original.sectionCompletion({
    formikValues: data,
    reduxState,
    includesPaths: original.includesPaths,
  });

export const originalLockTabChange = (original, data, reduxState) =>
  !!original.lockTabChange?.({ values: data }, reduxState);

export const originalSaveOnTabChange = (original, data, reduxState, dirty) =>
  typeof original.saveOnTabChange === "function"
    ? !!original.saveOnTabChange({ formikValues: data, reduxState, dirty })
    : !!original.saveOnTabChange;
