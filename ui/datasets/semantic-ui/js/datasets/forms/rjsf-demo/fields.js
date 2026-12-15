// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// Custom RJSF fields referenced from uiSchema.json via "ui:field".
// schema.json is the model schema as published by the repository
// (/.well-known/repository/schema/datasets-v1.1.0.json) and is used unchanged,
// so everything presentational lives here and in uiSchema.json.

import React from "react";
import _get from "lodash/get";
import { Dropdown, Form as SForm, Label } from "semantic-ui-react";
import { ModalArrayField } from "./ModalArrayField";
import { LocationsField } from "./LocationsField";
import { RightsField } from "./RightsField";

// RJSF v6 field onChange takes the field path as 2nd argument, v5 does not.
export const emitChange = (props, value) =>
  props.fieldPathId
    ? props.onChange(value, props.fieldPathId.path)
    : props.onChange(value);

const fieldTitle = ({ uiSchema = {}, schema, name }) =>
  uiSchema["ui:title"] ?? schema.title ?? name;

const fieldId = (props) => props.fieldPathId?.$id ?? props.idSchema?.$id;

const FieldLabel = ({ htmlFor, title, required }) => (
  <label htmlFor={htmlFor}>
    {title}
    {required && <span className="required"> *</span>}
  </label>
);

// Errors RJSF attached to this field (and optionally to some of its sub-keys).
export const errorsOf = (errorSchema, ...keys) => [
  ...(errorSchema?.__errors ?? []),
  ...keys.flatMap((k) => errorSchema?.[k]?.__errors ?? []),
];

export const FieldErrors = ({ errors }) =>
  errors.length ? (
    <Label pointing prompt basic color="red">
      {errors.map((e) => (
        <div key={e}>{e}</div>
      ))}
    </Label>
  ) : null;

// --- "hidden": renders nothing (for model fields the deposit form does not edit) ---

export const HiddenField = () => null;

// --- "vocabulary": dropdown over config.vocabularies[ui:options.vocabulary] ---------
// Works for {id} objects (resource_type, role…), arrays of them (languages, rights)
// and plain strings (identifiers.scheme). Without options from the backend it falls
// back to a free-entry dropdown (type an id + Enter).

const optionTitle = (o) =>
  o.type_name
    ? [o.type_name, o.subtype_name].filter(Boolean).join(" / ")
    : (o.text ?? o.title_l10n ?? o.id ?? o.value);

export const VocabularyField = (props) => {
  const { schema, uiSchema = {}, formData, registry, required, disabled, readonly, errorSchema } =
    props;
  const errors = errorsOf(errorSchema, "id");
  const vocabularyPath = uiSchema["ui:options"]?.vocabulary;
  const vocabulary = _get(registry?.formContext?.vocabularies, vocabularyPath);

  const multiple = schema.type === "array";
  const valueType = multiple ? schema.items?.type : schema.type;
  const wrap = (id) => (valueType === "string" ? id : { id });
  const toId = (v) => (v && typeof v === "object" ? v.id : v);

  const currentIds = multiple
    ? (formData ?? []).map(toId).filter(Boolean)
    : toId(formData);

  const known = (Array.isArray(vocabulary) ? vocabulary : []).map((o) => ({
    key: o.id ?? o.value,
    value: o.id ?? o.value,
    text: optionTitle(o),
  }));
  const [added, setAdded] = React.useState([]);
  // keep current / typed-in values selectable even when they are not in the vocabulary
  const extra = [...[].concat(currentIds ?? []), ...added]
    .filter((id, i, all) => id && all.indexOf(id) === i)
    .filter((id) => !known.some((o) => o.value === id))
    .map((id) => ({ key: id, value: id, text: id }));

  const id = fieldId(props);
  return (
    <div className={`field ${errors.length ? "error" : ""}`}>
      <FieldLabel htmlFor={id} title={fieldTitle(props)} required={required} />
      <Dropdown
        id={id}
        fluid
        selection
        search
        clearable
        multiple={multiple}
        allowAdditions={known.length === 0}
        additionLabel="Use id: "
        onAddItem={(e, { value }) => setAdded((a) => [...a, value])}
        options={[...known, ...extra]}
        value={multiple ? currentIds : (currentIds ?? "")}
        placeholder={known.length ? "Select…" : "Type an id and press Enter"}
        disabled={disabled || readonly}
        onChange={(e, { value }) =>
          emitChange(
            props,
            multiple ? value.map(wrap) : value ? wrap(value) : undefined,
          )
        }
      />
      <FieldErrors errors={errors} />
    </div>
  );
};

// --- "personOrOrg": person (family/given name) or organization (name) ----------------
// The model has person_or_org.type as a plain string, so the switch lives here.

export const PersonOrOrgField = (props) => {
  const { formData, disabled, readonly, errorSchema } = props;
  const value = { type: "personal", ...(formData ?? {}) };
  const fieldError = (key) => {
    const errors = errorsOf(errorSchema?.[key]);
    return errors.length ? { content: errors.join(", "), pointing: "above" } : undefined;
  };
  const set = (patch) => emitChange(props, { ...value, ...patch });
  const text = (key) => ({
    value: value[key] ?? "",
    onChange: (e, { value: v }) => set({ [key]: v || undefined }),
    disabled: disabled || readonly,
    error: fieldError(key),
  });

  return (
    <div className="field">
      <FieldLabel title={fieldTitle(props)} />
      <SForm.Group inline>
        <SForm.Radio
          label="Person"
          checked={value.type === "personal"}
          onChange={() => set({ type: "personal", name: undefined })}
        />
        <SForm.Radio
          label="Organization"
          checked={value.type === "organizational"}
          onChange={() =>
            set({ type: "organizational", family_name: undefined, given_name: undefined })
          }
        />
      </SForm.Group>
      <FieldErrors errors={errorsOf(errorSchema, "type")} />
      {value.type === "organizational" ? (
        <SForm.Input label="Organization name" required {...text("name")} />
      ) : (
        <SForm.Group widths="equal">
          <SForm.Input label="Family name" required {...text("family_name")} />
          <SForm.Input label="Given name" {...text("given_name")} />
        </SForm.Group>
      )}
    </div>
  );
};

// --- "i18nText": {lang: text} map edited as a single text input ---------------------
// ui:options.lang selects the language key (default "en").

export const I18nTextField = (props) => {
  const { formData, uiSchema = {}, required, disabled, readonly, errorSchema } = props;
  const lang = uiSchema["ui:options"]?.lang ?? "en";
  const errors = errorsOf(errorSchema, lang);
  const id = fieldId(props);
  return (
    <div className="field">
      <FieldLabel htmlFor={id} title={`${fieldTitle(props)} (${lang})`} required={required} />
      <SForm.Input
        id={id}
        value={formData?.[lang] ?? ""}
        disabled={disabled || readonly}
        onChange={(e, { value }) => {
          const next = { ...(formData ?? {}) };
          if (value) next[lang] = value;
          else delete next[lang];
          emitChange(props, Object.keys(next).length ? next : undefined);
        }}
      />
      <FieldErrors errors={errors} />
    </div>
  );
};

// --- "point": GeoJSON Point geometry edited as latitude / longitude -------------------

export const PointField = (props) => {
  const { formData, disabled, readonly, errorSchema } = props;
  const coordErrors = errorSchema?.coordinates ?? {};
  const errors = errorsOf(errorSchema, "type", "coordinates");
  const axisError = (index) => {
    const e = coordErrors[index]?.__errors ?? [];
    return e.length ? { content: e.join(", "), pointing: "above" } : undefined;
  };
  const [lon, lat] = formData?.type === "Point" ? (formData.coordinates ?? []) : [];
  const [draft, setDraft] = React.useState({ lat: lat ?? "", lon: lon ?? "" });

  const update = (key, raw) => {
    const next = { ...draft, [key]: raw };
    setDraft(next);
    const la = parseFloat(next.lat);
    const lo = parseFloat(next.lon);
    emitChange(
      props,
      Number.isFinite(la) && Number.isFinite(lo)
        ? { type: "Point", coordinates: [lo, la] }
        : undefined,
    );
  };

  return (
    <div className="field">
      <FieldLabel title={fieldTitle(props)} />
      <SForm.Group widths="equal">
        <SForm.Input
          label="Latitude"
          type="number"
          step="any"
          value={draft.lat}
          error={axisError(1)}
          disabled={disabled || readonly}
          onChange={(e, { value }) => update("lat", value)}
        />
        <SForm.Input
          label="Longitude"
          type="number"
          step="any"
          value={draft.lon}
          error={axisError(0)}
          disabled={disabled || readonly}
          onChange={(e, { value }) => update("lon", value)}
        />
      </SForm.Group>
      <FieldErrors errors={errors} />
    </div>
  );
};

export const fields = {
  hidden: HiddenField,
  vocabulary: VocabularyField,
  personOrOrg: PersonOrOrgField,
  i18nText: I18nTextField,
  point: PointField,
  modalArray: ModalArrayField,
  locations: LocationsField,
  rights: RightsField,
};
