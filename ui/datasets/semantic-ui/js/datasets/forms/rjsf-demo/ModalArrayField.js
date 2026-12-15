// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// Custom RJSF field ("ui:field": "modalArray") that mimics CreatibutorsField /
// FundingField / RelatedResourceField: the list shows a summary of each item,
// adding or editing an item happens in a modal with its own nested RJSF form.
// The item is written into the outer form only after "Save" — "Cancel" discards it.
//
// ui:options (all JSON, see uiSchema.json):
//   itemLabel: ["path", ...]          summary line — values at the paths, empty ones skipped
//   itemLabelSeparator: ", "
//   itemDescription: ["path", ...]    secondary line (optional); array values are flattened
//   itemDescriptionSeparator: " · "
//   addLabel, modalTitleAdd, modalTitleEdit, icon
//   (itemLabel / itemDescription may also be functions item => string when used from JS)

import React from "react";
import Form from "@rjsf/semantic-ui";
import validator from "@rjsf/validator-ajv8";
import { Button, Icon, Label, List, Modal } from "semantic-ui-react";
import { makeTransformErrors } from "./validation";

// Values at a dotted path; arrays along the way are mapped over,
// so "affiliations.name" yields every affiliation name.
const pathValues = (value, parts) => {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value) && !/^\d+$/.test(parts[0] ?? "")) {
    return value.flatMap((v) => pathValues(v, parts));
  }
  if (parts.length === 0) return [value];
  return pathValues(value[parts[0]], parts.slice(1));
};

// Objects in a summary: vocabulary {id} -> id, i18n {en: "..."} -> first text.
const displayValue = (v) => {
  if (v && typeof v === "object") return v.id ?? Object.values(v).find((x) => typeof x === "string");
  return v;
};

// Renders a summary from a list of field paths (or calls a function).
const formatItem = (item, spec, separator = ", ") => {
  if (!spec) return "";
  if (typeof spec === "function") return spec(item);
  return []
    .concat(spec)
    .flatMap((path) => pathValues(item, path.split(".")))
    .map(displayValue)
    .filter((v) => v !== "" && v !== null && v !== undefined)
    .join(separator);
};

export const ModalArrayField = (props) => {
  const {
    schema,
    uiSchema = {},
    formData,
    errorSchema,
    disabled,
    readonly,
    required,
    name,
    fieldPathId,
  } = props;
  const options = uiSchema["ui:options"] ?? {};
  const items = Array.isArray(formData) ? formData : [];
  const title = uiSchema["ui:title"] ?? schema.title ?? name;
  const itemLabel = (item) =>
    options.itemLabel
      ? formatItem(item, options.itemLabel, options.itemLabelSeparator)
      : JSON.stringify(item);
  const itemDescription = (item) =>
    formatItem(item, options.itemDescription, options.itemDescriptionSeparator ?? " · ");

  // editing: null = modal closed, -1 = adding a new item, n = editing item n
  const [editing, setEditing] = React.useState(null);
  const modalFormRef = React.useRef(null);

  // RJSF v6 field onChange takes the field path as 2nd argument, v5 does not.
  const emit = (newItems) =>
    fieldPathId
      ? props.onChange(newItems, fieldPathId.path)
      : props.onChange(newItems);

  const saveItem = ({ formData: item }) => {
    emit(
      editing === -1
        ? [...items, item]
        : items.map((existing, i) => (i === editing ? item : existing)),
    );
    setEditing(null);
  };

  const removeItem = (index) => emit(items.filter((_, i) => i !== index));

  const moveItem = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    emit(next);
  };

  const locked = disabled || readonly;
  const itemSchema = { ...schema.items, title: undefined };
  const itemUiSchema = {
    ...(uiSchema.items ?? {}),
    "ui:submitButtonOptions": { norender: true },
  };
  const transformItemErrors = React.useMemo(
    () => makeTransformErrors(itemSchema, itemUiSchema),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, uiSchema],
  );
  const ownErrors = errorSchema?.__errors ?? [];

  return (
    <div className={`field modal-array-field ${ownErrors.length ? "error" : ""}`}>
      <label>
        {options.icon && <Icon name={options.icon} />}
        {title}
        {required && <span className="required"> *</span>}
      </label>
      {ownErrors.length > 0 && (
        <Label basic color="red" className="mb-10">
          {ownErrors.join(", ")}
        </Label>
      )}

      {items.length > 0 && (
        <List divided relaxed>
          {items.map((item, index) => {
            const hasErrors = !!errorSchema?.[index];
            return (
              // eslint-disable-next-line react/no-array-index-key
              <List.Item key={index}>
                <List.Content floated="right">
                  <Button.Group size="mini" basic>
                    <Button
                      type="button"
                      icon="arrow up"
                      disabled={locked || index === 0}
                      onClick={() => moveItem(index, -1)}
                      aria-label="Move up"
                    />
                    <Button
                      type="button"
                      icon="arrow down"
                      disabled={locked || index === items.length - 1}
                      onClick={() => moveItem(index, 1)}
                      aria-label="Move down"
                    />
                    <Button
                      type="button"
                      content="Edit"
                      disabled={locked}
                      onClick={() => setEditing(index)}
                    />
                    <Button
                      type="button"
                      content="Remove"
                      disabled={locked}
                      onClick={() => removeItem(index)}
                    />
                  </Button.Group>
                </List.Content>
                <List.Content>
                  <List.Header>
                    {hasErrors && <Icon name="warning circle" color="red" />}
                    {itemLabel(item) || <em>(empty)</em>}
                  </List.Header>
                  {itemDescription(item) && (
                    <List.Description>{itemDescription(item)}</List.Description>
                  )}
                </List.Content>
              </List.Item>
            );
          })}
        </List>
      )}

      <Button
        type="button"
        icon="add"
        labelPosition="left"
        content={options.addLabel ?? "Add"}
        disabled={locked}
        onClick={() => setEditing(-1)}
      />

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        size="large"
        closeIcon
        closeOnDimmerClick={false}
      >
        <Modal.Header>
          {editing === -1
            ? (options.modalTitleAdd ?? `Add ${title}`)
            : (options.modalTitleEdit ?? `Edit ${title}`)}
        </Modal.Header>
        <Modal.Content>
          {/* The modal is portalled, but React events still bubble through the
              React tree — stop the nested form's submit reaching the outer form. */}
          <div onSubmit={(e) => e.stopPropagation()}>
            <Form
              ref={modalFormRef}
              schema={itemSchema}
              uiSchema={itemUiSchema}
              formData={editing >= 0 ? items[editing] : undefined}
              validator={validator}
              fields={props.registry?.fields}
              formContext={props.registry?.formContext}
              transformErrors={transformItemErrors}
              showErrorList="top"
              onSubmit={saveItem}
            />
          </div>
        </Modal.Content>
        <Modal.Actions>
          <Button type="button" onClick={() => setEditing(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            primary
            icon="checkmark"
            labelPosition="left"
            content="Save"
            onClick={() => modalFormRef.current?.submit()}
          />
        </Modal.Actions>
      </Modal>
    </div>
  );
};

export default ModalArrayField;
