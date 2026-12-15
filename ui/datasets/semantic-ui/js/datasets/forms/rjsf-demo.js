// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// RJSF demo of the datasets deposit form (webpack entry).
//
// Same app as the original form (forms/index.js): oarepo-ui DepositFormApp with its
// Redux store, API client, services and contexts, and the invenio_rdm_records actions
// (save, publish, preview, …). Only the Formik part is replaced: DepositFormApp's
// "FormApp.layout" (DepositBootstrap + Formik + TabForm) is overridden by
// RjsfDepositForm below, which keeps the form data in RJSF and dispatches the same
// Redux actions DepositBootstrap would.
//
// - ./rjsf-demo/schema.json     model schema, unchanged copy of
//                               https://datarepo.eosc.cz/.well-known/repository/schema/datasets-v1.1.0.json
// - ./rjsf-demo/uiSchema.json   labels, widgets, hidden fields, vocabularies, modals
// - ./rjsf-demo/sections.json   which record paths belong to which wizard section
// - ./rjsf-demo/validation.json validation rules layered over schema.json (see validation.js)
// - ./rjsf-demo/fields.js       custom RJSF fields used by uiSchema.json
// - ./rjsf-demo/api.js          record serializer for the store, Redux errors -> RJSF
// - ./rjsf-demo/OriginalSection.js tabs rendered by ccmm-invenio's original section
//                               components instead of an RJSF form (files, community+access)
// Form data is the record itself (metadata.*, files.*) — no mapping needed.

import React from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "react-error-boundary";
import { useDispatch, useSelector } from "react-redux";
import Form from "@rjsf/semantic-ui";
import validator from "@rjsf/validator-ajv8";
import _get from "lodash/get";
import _set from "lodash/set";
import _cloneDeep from "lodash/cloneDeep";
import {
  Button,
  Grid,
  Icon,
  Label,
  Menu,
  Message,
  Segment,
  Step,
  Transition,
} from "semantic-ui-react";
import {
  DepositFormApp,
  FormFeedbackPanel,
  FormFeedbackProvider,
  FormTabsProvider,
  parseFormAppConfig,
} from "@js/oarepo_ui/forms";
import {
  preview,
  publish,
  save,
} from "@js/invenio_rdm_records/src/deposit/state/actions";
import {
  DRAFT_PREVIEW_STARTED,
  DRAFT_PUBLISH_STARTED,
  DRAFT_SAVE_STARTED,
} from "@js/invenio_rdm_records/src/deposit/state/types";
import { createPublishRequest } from "@js/oarepo_ui/forms/state/deposit/actions";
import { DRAFT_PUBLISH_REQUEST_STARTED } from "@js/oarepo_ui/forms/state/deposit/types";
import modelSchema from "./rjsf-demo/schema.json";
import validationJson from "./rjsf-demo/validation.json";
import { mergeSchema, makeTransformErrors } from "./rjsf-demo/validation";
import uiSchemaJson from "./rjsf-demo/uiSchema.json";
import sectionsJson from "./rjsf-demo/sections.json";
import { fields } from "./rjsf-demo/fields";
import {
  PassThroughSerializer,
  errorsForPaths,
  flattenErrors,
  toErrorSchema,
} from "./rjsf-demo/api";
import {
  OriginalSection,
  originalLockTabChange,
  originalSaveOnTabChange,
  originalSectionCompletion,
} from "./rjsf-demo/OriginalSection";
import { CCMMFiles } from "@js/ccmm_invenio/forms/CCMMFiles";
import { CCMMCommunityAndAccess } from "@js/ccmm_invenio/forms/CCMMCommunityAndAccess";
import { SubmitReviewModal } from "@js/invenio_rdm_records";
import { submitReview } from "@js/invenio_rdm_records/src/deposit/state/actions";
import {
  DRAFT_SUBMIT_REVIEW_STARTED,
} from "@js/invenio_rdm_records/src/deposit/state/types";
import { DepositStatus } from "@js/invenio_rdm_records/src/deposit/state/reducers/deposit";
import { CurationPolicySubmitReviewModal } from "./rjsf-demo/CurationPolicySubmitReviewModal";

const { rootEl, config, ...rest } = parseFormAppConfig();
// config/record are also used by the Formik adapter around ccmm-invenio's locations field.
const formContext = { vocabularies: config?.vocabularies ?? {}, config, record: rest.record };

// model schema + validation rules (schema.json itself stays an exact copy of the model)
const schema = mergeSchema(modelSchema, validationJson);

// Hide RJSF's own submit button; actions live in the form-actions-row.
const uiSchema = { ...uiSchemaJson, "ui:submitButtonOptions": { norender: true } };

// Sub-schema containing only the given dotted paths, e.g. ["metadata.title", "files.enabled"].
// Properties keep the order of `paths`, so RJSF renders them in that order.
// "required" is carried over only for picked properties, so a section never
// reports errors for fields that live in another section.
const pickSchema = (root, paths) => {
  const picked = { type: "object", properties: {} };
  for (const path of paths) {
    let src = root;
    let dst = picked;
    const parts = path.split(".");
    parts.forEach((part, i) => {
      const srcChild = src.properties?.[part];
      if (!srcChild) throw new Error(`sections.json: "${path}" is not in schema.json`);
      if (src.required?.includes(part) && !dst.required?.includes(part)) {
        dst.required = [...(dst.required ?? []), part];
      }
      if (i === parts.length - 1) {
        dst.properties[part] = srcChild;
      } else {
        dst.properties[part] ??= { type: "object", properties: {} };
        src = srcChild;
        dst = dst.properties[part];
      }
    });
  }
  return picked;
};

// Sections drawn by the original ccmm-invenio component (sections.json key -> section).
// Their paths (access, files.enabled) are system fields, not part of the model
// schema, so they get no RJSF schema; the backend validates them, as in the original.
const originalSections = {
  files: CCMMFiles,
  "community-and-access": CCMMCommunityAndAccess,
};

const sections = sectionsJson.sections.map((s) => {
  const original = originalSections[s.key];
  const sectionSchema = original
    ? { type: "object", properties: {} }
    : pickSchema(schema, s.fields);
  return {
    ...s,
    original,
    // oarepo-ui name of the same thing (FormFeedbackPanel uses it to jump to a section)
    includesPaths: s.fields,
    schema: sectionSchema,
    transformErrors: makeTransformErrors(sectionSchema, uiSchema),
  };
});
const sectionKeys = sections.map((s) => s.key);

// Copy the section's paths from the section form's data into the whole record.
const mergeSection = (data, section, sectionData) => {
  const next = _cloneDeep(data);
  for (const path of section.fields) _set(next, path, _get(sectionData, path));
  return next;
};

// Store record -> form data (Formik's initialValues in the original).
const toFormData = (record) => {
  const data = _cloneDeep(record ?? {});
  data.metadata ??= {};
  data.files ??= { enabled: true };
  // deserializedDefault of "access" in the RDM serializer; AccessRightField needs it
  data.access ??= { record: "public", files: "public" };
  return data;
};

// ".metadata.creators.0" / "metadata.creators[0]" -> "metadata.creators.0"
const normalizePath = (p) =>
  String(p ?? "").replace(/\[['"]?([^\]'"]+)['"]?\]/g, ".$1").replace(/^\./, "");

const isFilled = (value) => {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.values(value).some(isFilled);
  return true;
};

// Same idea as computeSectionCompletion: share of the section's paths that are filled.
const sectionCompletion = (section, data) => {
  if (section.fields.length === 0) return 1;
  return section.fields.filter((p) => isFilled(_get(data, p))).length / section.fields.length;
};

const sectionErrors = (section, data) =>
  validator.validateFormData(data, section.schema, undefined, section.transformErrors, uiSchema)
    .errors ?? [];

// Client (JSON schema) and backend errors of a section, counted once per field.
const sectionErrorCount = (section, data, backendErrors) =>
  new Set([
    ...sectionErrors(section, data).map((e) => normalizePath(e.property)),
    ...errorsForPaths(backendErrors, section.fields).map((e) => e.fieldPath),
  ]).size;

const COMPLETION_THRESHOLD = 0.8;

const SectionCompletionBar = ({ ratio }) => {
  const percentage = Math.round(ratio * 100);
  if (percentage === 0) return null;
  const color = ratio < COMPLETION_THRESHOLD ? "orange" : "green";
  return (
    <div
      className="section-completion-bar"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percentage}
      aria-valuetext={`${percentage}% of this section is filled`}
    >
      <div
        className={`section-completion-bar-fill ${color}`}
        style={{ width: `${percentage}%` }}
      />
    </div>
  );
};

// Same fallback as oarepo-ui's TabContent: an error inside one section does not
// unmount the whole form.
const TabErrorFallback = ({ error, resetErrorBoundary }) => (
  <Message negative icon>
    <Icon name="exclamation triangle" />
    <Message.Content>
      <Message.Header>Something went wrong in this section</Message.Header>
      <p>{error?.message}</p>
      <Button basic color="red" size="small" onClick={resetErrorBoundary}>
        <Icon name="refresh" />
        Try again
      </Button>
    </Message.Content>
  </Message>
);

const TabErrors = ({ count }) =>
  count > 0 ? (
    <Label size="mini" circular className="tab-error error mr-5">
      {count}
    </Label>
  ) : null;

const initialStepFromUrl = () => {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return Math.max(sectionKeys.indexOf(tab), 0);
};

// Publish flow of oarepo-ui's PublishButton: a publish request (oarepo-requests)
// when the record offers one, otherwise invenio's direct publish.
const PUBLISH_REQUEST_TYPES = ["publish_draft", "publish_changed_metadata", "publish_new_version"];
const publishRequestType = (record, selectedCommunity) => {
  const requestType = record?.expanded?.request_types?.find(
    (rt) => PUBLISH_REQUEST_TYPES.includes(rt.type_id) && rt.links?.actions?.create,
  );
  const useRequestFlow =
    !!requestType && (requestType.type_id !== "publish_draft" || !selectedCommunity);
  return useRequestFlow ? requestType.type_id : null;
};

// --- Replacement of DepositBootstrap + Formik + TabForm ----------------------------

const RjsfDepositForm = () => {
  const dispatch = useDispatch();
  const record = useSelector((state) => state.deposit.record);
  const storeErrors = useSelector((state) => state.deposit.errors);
  const actionState = useSelector((state) => state.deposit.actionState);
  const selectedCommunity = useSelector((state) => state.deposit.editorState?.selectedCommunity);
  const canPublish = useSelector((state) => state.deposit.permissions?.can_publish);
  const reduxState = useSelector((state) => state);
  const actionStateExtra = useSelector((state) => state.deposit.actionStateExtra);
  const editorUi = useSelector((state) => state.deposit.editorState?.ui ?? {});
  const canManage = useSelector((state) => state.deposit.permissions?.can_manage);
  const publishModalExtra = useSelector((state) => state.deposit.config?.publish_modal_extra);
  const [reviewModalOpen, setReviewModalOpen] = React.useState(false);

  // Form data lives here (Formik's values in the original). Like Formik's
  // enableReinitialize, it is reset whenever the store's record changes, i.e. after
  // a save: then it carries the new id/links (and the user's values when the
  // backend reported errors — invenio's save merges them back).
  const [data, setData] = React.useState(() => toFormData(record));
  React.useEffect(() => setData(toFormData(record)), [record]);

  const backendErrors = React.useMemo(() => flattenErrors(storeErrors), [storeErrors]);

  const [activeStep, setActiveStep] = React.useState(initialStepFromUrl);
  const [pendingStep, setPendingStep] = React.useState(null);
  const [contentVisible, setContentVisible] = React.useState(true);
  // like hasBeenSavedInSession in the original: client errors are shown after the
  // first save, or right away when the draft was loaded with errors
  const [hasBeenSaved, setHasBeenSaved] = React.useState(backendErrors.length > 0);
  // dismissing FormFeedbackPanel; reset by every new action (as in TabForm)
  const [feedbackDismissed, setFeedbackDismissed] = React.useState(false);
  React.useEffect(() => setFeedbackDismissed(false), [actionState]);
  // the RJSF form of the active section — used to show its errors on demand
  const formRef = React.useRef(null);

  const section = sections[activeStep];
  // options of the original sections, as TabForm applies them:
  // lockTabChange (files: no tab change while uploading), sectionCompletion
  // (files: has a file; community: access + selected community)
  const tabsLocked = !!section.original && originalLockTabChange(section.original, data, reduxState);
  const completion = (s) =>
    s.original?.sectionCompletion
      ? originalSectionCompletion(s.original, data, reduxState)
      : sectionCompletion(s, data);
  const dirty = JSON.stringify(data) !== JSON.stringify(toFormData(record));
  const busy = [
    DRAFT_SAVE_STARTED,
    DRAFT_PUBLISH_STARTED,
    DRAFT_PREVIEW_STARTED,
    DRAFT_PUBLISH_REQUEST_STARTED,
    DRAFT_SUBMIT_REVIEW_STARTED,
  ].includes(actionState);

  const errorCounts = React.useMemo(
    () =>
      Object.fromEntries(sections.map((s) => [s.key, sectionErrorCount(s, data, backendErrors)])),
    [data, backendErrors],
  );

  // backend errors of the visible section, as RJSF extraErrors
  const extraErrors = React.useMemo(
    () => toErrorSchema(errorsForPaths(backendErrors, section.fields)),
    [backendErrors, section],
  );

  // Validate the visible section now and render its errors (liveValidate alone
  // would only show them after the next change).
  const showSectionErrors = () => formRef.current?.validateForm();

  // Dispatch a deposit action with the current form data — what DepositBootstrap's
  // onFormSubmit does. Invenio's actions put their result (actionState, errors,
  // the saved record) into the store and re-throw on failure; FormFeedbackPanel
  // and the fields show it from there.
  const runAction = async (action) => {
    setHasBeenSaved(true);
    try {
      await dispatch(action);
    } catch (error) {
      console.debug("Deposit action failed", error);
    }
    showSectionErrors();
  };

  const saveDraft = () => runAction(save(data));

  // Same flow as TabForm.handleSetStep: save when dirty, sync ?tab=, fade out → switch → fade in.
  const handleSetStep = (index) => {
    if (index < 0 || index >= sections.length) return;
    if (index === activeStep && pendingStep === null) return;
    if (tabsLocked) return;
    // saveOnTabChange: the community selection lives in Redux, not in the form
    // data, so the community section saves on leaving even when not dirty
    const saveOnLeave =
      !!section.original && originalSaveOnTabChange(section.original, data, reduxState, dirty);
    if (dirty || saveOnLeave) saveDraft();
    const url = new URL(window.location);
    url.searchParams.set("tab", sectionKeys[index]);
    window.history.replaceState({}, "", url);
    setPendingStep(index);
    setContentVisible(false);
  };

  const commitPendingStep = () => {
    if (pendingStep !== null) {
      setActiveStep(pendingStep);
      setPendingStep(null);
    }
    setContentVisible(true);
  };

  React.useEffect(() => {
    const url = new URL(window.location);
    if (!url.searchParams.get("tab")) {
      url.searchParams.set("tab", sectionKeys[activeStep]);
      window.history.replaceState({}, "", url);
    }
    const onPopState = () => {
      const idx = sectionKeys.indexOf(new URLSearchParams(window.location.search).get("tab"));
      if (idx >= 0) setActiveStep(idx);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // After the first save, a newly opened section shows its errors right away.
  React.useEffect(() => {
    if (hasBeenSaved && contentVisible) showSectionErrors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep, contentVisible]);

  // BaseFormLayout: warn about unsaved changes
  React.useEffect(() => {
    const onBeforeUnload = (e) => {
      if (dirty && !busy) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, busy]);

  const requestType = publishRequestType(record, selectedCommunity);

  // Which publish button the original shows (oarepo PublishButton, falling back to
  // invenio's SubmitReviewOrPublishButton): publish request / submit for review to
  // the selected community / publish without community (review declined) / publish.
  const variant = requestType
    ? "request"
    : editorUi.showSubmitForReviewButton
      ? "review"
      : editorUi.showChangeCommunityButton
        ? "withoutCommunity"
        : "publish";
  const directPublish = !!editorUi.showDirectPublishButton;
  const showPublishButton =
    canPublish ||
    variant === "request" ||
    (editorUi.showSubmitForReviewButton && !editorUi.showDirectPublishButton);

  // isDisabled of the original buttons: files enabled but none uploaded, or unfinished uploads
  const filesNotReady = (() => {
    const entries = Object.values(reduxState.files?.entries ?? {});
    if (data.files?.enabled && entries.length === 0) return true;
    return !entries.every((f) => f.status === "finished");
  })();
  const publishDisabled =
    busy ||
    filesNotReady ||
    (variant === "review" &&
      (editorUi.disableSubmitForReviewButton || (!!record.id && !canManage)));

  // client-side check first (jumps to the first invalid section); the backend validates again
  const clientCheckPassed = () => {
    const firstInvalid = sections.findIndex((s) => sectionErrors(s, data).length > 0);
    if (firstInvalid < 0) return true;
    setHasBeenSaved(true);
    if (firstInvalid === activeStep) showSectionErrors();
    else handleSetStep(firstInvalid);
    return false;
  };

  const handlePublish = () => {
    if (!clientCheckPassed()) return;
    if (variant === "review") {
      setReviewModalOpen(true); // -> submitReview from the modal's onSubmit
      return;
    }
    runAction(
      variant === "request"
        ? createPublishRequest(data, requestType)
        : publish(data, { removeSelectedCommunity: variant === "withoutCommunity" }),
    );
  };

  const publishLabel = {
    request: "Submit publish request",
    review: directPublish
      ? "Publish to community"
      : record.status === DepositStatus.IN_REVIEW
        ? "Submitted for review"
        : "Submit for review",
    withoutCommunity: "Publish without community",
    publish: "Publish",
  }[variant];

  const formTabsValue = React.useMemo(
    () => ({
      activeStep,
      setActiveStep: handleSetStep,
      next: () => handleSetStep(activeStep + 1),
      back: () => handleSetStep(activeStep - 1),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeStep, dirty, pendingStep, data, tabsLocked],
  );
  const formFeedbackValue = React.useMemo(
    () => ({ dismissed: feedbackDismissed, setDismissed: setFeedbackDismissed }),
    [feedbackDismissed],
  );

  return (
    <FormTabsProvider value={formTabsValue}>
      <FormFeedbackProvider value={formFeedbackValue}>
        <Grid stackable className="tab-form container rel-mt-1" data-testid="tab-form">
          {/* Mobile/Tablet: horizontal steps on top */}
          <Grid.Row className="mobile tablet only" centered>
            <Grid.Column className="steps-container" width={16}>
              <div className="form-steps-container">
                <Step.Group fluid size="mini" unstackable role="tablist">
                  {sections.map((s, index) => (
                    <Step
                      key={s.key}
                      id={`form-step-${s.key}`}
                      active={index === activeStep}
                      completed={index < activeStep}
                      onClick={() => handleSetStep(index)}
                      link
                      role="tab"
                      aria-selected={index === activeStep}
                    >
                      <Step.Content>
                        <Step.Title>
                          {hasBeenSaved && <TabErrors count={errorCounts[s.key]} />}
                          {s.label}
                        </Step.Title>
                      </Step.Content>
                      <SectionCompletionBar ratio={completion(s)} />
                    </Step>
                  ))}
                </Step.Group>
              </div>
            </Grid.Column>
          </Grid.Row>

          <Grid.Row>
            {/* Desktop: vertical tabs on left */}
            <Grid.Column className="computer only form-tabs-column" width={5}>
              <Menu className="form form-tabs" fluid vertical tabular role="tablist">
                {sections.map((s, index) => (
                  <Menu.Item
                    key={s.key}
                    id={`form-tab-${s.key}`}
                    as="a"
                    active={index === activeStep}
                    onClick={() => handleSetStep(index)}
                    role="tab"
                    aria-selected={index === activeStep}
                  >
                    <div className="flex align-items-center ">
                      {hasBeenSaved && <TabErrors count={errorCounts[s.key]} />}
                      <span className="rel-ml-1">{s.label}</span>
                    </div>
                    <div>
                      <Icon name="chevron right" />
                    </div>
                    <SectionCompletionBar ratio={completion(s)} />
                  </Menu.Item>
                ))}
              </Menu>
            </Grid.Column>

            {/* Content: full width on mobile/tablet, 11 cols on desktop */}
            <Grid.Column
              computer={11}
              tablet={16}
              mobile={16}
              className="tab-content-column pl-0 pr-0"
            >
              <Transition
                visible={contentVisible}
                animation="fade"
                duration={100}
                onHide={commitPendingStep}
                unmountOnHide
              >
                <div>
                  <Segment className="tab-content borderless shadowless">
                    {/* oarepo-ui's own feedback banner, fed from the Redux store */}
                    <FormFeedbackPanel sections={sections} />
                    <div
                      className="tab-content-body"
                      role="tabpanel"
                      aria-labelledby={section.key}
                    >
                      <ErrorBoundary FallbackComponent={TabErrorFallback} resetKeys={[section.key]}>
                      {section.original ? (
                        <OriginalSection
                          original={section.original}
                          data={data}
                          setData={setData}
                          errors={errorsForPaths(backendErrors, section.fields)}
                          tabProps={{ activeStep, ...formTabsValue }}
                        />
                      ) : (
                      <Form
                        ref={formRef}
                        // remount per section so RJSF internal state resets cleanly
                        key={section.key}
                        schema={section.schema}
                        uiSchema={uiSchema}
                        formData={data}
                        validator={validator}
                        fields={fields}
                        formContext={formContext}
                        transformErrors={section.transformErrors}
                        extraErrors={extraErrors}
                        liveValidate={hasBeenSaved}
                        // no errors exist before the first save/validateForm, so "top" is safe
                        showErrorList="top"
                        onChange={({ formData }) =>
                          setData((d) => mergeSection(d, section, formData))
                        }
                      />
                      )}
                      </ErrorBoundary>
                    </div>
                    {dirty && (
                      <Message info>
                        <Message.Content>
                          <Icon name="info circle" />
                          Your draft contains unsaved changes.
                        </Message.Content>
                      </Message>
                    )}
                  </Segment>
                </div>
              </Transition>

              {/* TabFormActions */}
              <Grid.Row className="form-actions-row">
                <Button
                  type="button"
                  icon="eye"
                  labelPosition="left"
                  content="Preview"
                  disabled={busy}
                  loading={actionState === DRAFT_PREVIEW_STARTED}
                  onClick={() => runAction(preview(data))}
                />
                <Button
                  type="button"
                  icon="save"
                  labelPosition="left"
                  content="Save draft"
                  disabled={busy}
                  loading={actionState === DRAFT_SAVE_STARTED}
                  onClick={saveDraft}
                />
                {showPublishButton && (
                  <div className="publish-button-container">
                    <Button
                      type="button"
                      primary
                      icon="upload"
                      labelPosition="left"
                      content={publishLabel}
                      disabled={publishDisabled}
                      loading={
                        actionState === DRAFT_PUBLISH_STARTED ||
                        actionState === DRAFT_PUBLISH_REQUEST_STARTED ||
                        actionState === DRAFT_SUBMIT_REVIEW_STARTED
                      }
                      onClick={handlePublish}
                    />
                  </div>
                )}
                {/* invenio's SubmitReviewModal (datarepo's curation-policy override applies) */}
                {reviewModalOpen && (
                  <SubmitReviewModal
                    isConfirmModalOpen
                    initialReviewComment={actionStateExtra?.reviewComment}
                    community={selectedCommunity}
                    directPublish={directPublish}
                    publishModalExtraContent={publishModalExtra}
                    onClose={() => setReviewModalOpen(false)}
                    onSubmit={({ reviewComment }) => {
                      setReviewModalOpen(false);
                      runAction(submitReview(data, { reviewComment, directPublish }));
                    }}
                  />
                )}
              </Grid.Row>
            </Grid.Column>
          </Grid.Row>
        </Grid>
      </FormFeedbackProvider>
    </FormTabsProvider>
  );
};

// --- App: the original DepositFormApp, with the Formik layout overridden ----------

const recordSerializer = new PassThroughSerializer(
  config.default_locale,
  config.custom_fields?.vocabularies,
);

createRoot(rootEl).render(
  <DepositFormApp
    config={config}
    {...rest}
    sections={[]}
    recordSerializer={recordSerializer}
    componentOverrides={{
      [`${config.overridableIdPrefix}.FormApp.layout`]: RjsfDepositForm,
      // same override as the original form (forms/index.js)
      "InvenioRdmRecords.SubmitReviewModal.container": CurationPolicySubmitReviewModal,
    }}
    useWizardForm
  />,
);
