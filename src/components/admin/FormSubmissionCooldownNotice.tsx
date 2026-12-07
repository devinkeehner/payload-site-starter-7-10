'use client'

import React from 'react'

const FormSubmissionCooldownNotice: React.FC = () => {
  return (
    <div style={{ fontSize: '0.875rem', lineHeight: '1.4' }}>
      <strong>Cooldown policy</strong>
      <p style={{ marginTop: '0.35rem' }}>
        The third submission attempt from the same email or IP within 15 minutes starts a 15-minute
        lockout across all sites. Each new lockout within 24 hours of the previous one adds 30 minutes.
        Attempts during a lockout do not extend it.
      </p>
      <p style={{ marginTop: '0.35rem' }}>
        Exemptions: FORM_SUBMISSION_COOLDOWN_EXEMPT_IPS and FORM_SUBMISSION_COOLDOWN_EXEMPT_EMAIL_DOMAINS.
      </p>
    </div>
  )
}

export { FormSubmissionCooldownNotice }
