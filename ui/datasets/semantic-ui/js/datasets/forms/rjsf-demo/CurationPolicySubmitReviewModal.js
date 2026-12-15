// SPDX-FileCopyrightText: 2026 CESNET z.s.p.o.
// SPDX-License-Identifier: MIT

// Copy of the SubmitReviewModal override from the original form (forms/index.js),
// which cannot be imported here because that module renders the original app.

import React from "react";
import PropTypes from "prop-types";
import { Icon } from "semantic-ui-react";
import { Trans } from "react-i18next";
import { i18next } from "@translations/i18next";
import { SubmitReviewModal } from "@js/invenio_rdm_records";

// Unwrap the Overridable to avoid the override-lookup loop when we render it below.
const RawSubmitReviewModal = SubmitReviewModal.originalComponent;

export const CurationPolicySubmitReviewModal = (props) => {
  const { community } = props;
  const curationPolicyUrl = `${community.links.self_html}/curation-policy`;

  return (
    <RawSubmitReviewModal
      {...props}
      afterContent={() => (
        <p className="mt-10">
          <Icon name="exclamation circle" />
          <Trans i18n={i18next}>
            By submitting, you agree to the community's{" "}
            <a href={curationPolicyUrl} target="_blank" rel="noopener noreferrer">
              curation policy
            </a>
            .
          </Trans>
        </p>
      )}
    />
  );
};

CurationPolicySubmitReviewModal.propTypes = {
  community: PropTypes.shape({
    links: PropTypes.shape({
      self_html: PropTypes.string,
    }),
  }).isRequired,
};
