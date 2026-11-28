import { useCallback, useMemo, useState } from 'react';
import { isApiError } from '../api/client';
import {
  changedFields,
  errorSentence,
  validateContact,
  type ContactField,
  type ContactFormValues,
  type FieldErrors,
} from './form';

/**
 * Form state for create and edit:
 *  - client errors appear on the first submit attempt, then update live as the user types and
 *    clear once fixed. Not on blur: an error appearing on blur shifts the layout, and can move
 *    the Save button out from under a click in progress.
 *  - server errors (422 details, 409 duplicate email) attach to their fields and clear as the user edits
 *  - `dirty` compares against the last loaded or saved values, to warn before leaving with unsaved changes
 */
export function useContactForm(initial: ContactFormValues) {
  const [values, setValues] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [submitAttempts, setSubmitAttempts] = useState(0);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [generalError, setGeneralError] = useState<unknown>(null);

  const clientErrors = useMemo(() => validateContact(values), [values]);

  const errors = useMemo(() => {
    const out: FieldErrors = {};
    for (const f of Object.keys(values) as ContactField[]) {
      const shown = serverErrors[f] ?? (submitAttempts > 0 ? clientErrors[f] : undefined);
      if (shown) out[f] = shown;
    }
    return out;
  }, [values, serverErrors, submitAttempts, clientErrors]);

  const setField = useCallback((field: ContactField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setServerErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
  }, []);

  /** Records a submit attempt. Returns true if the values pass client validation. */
  const attemptSubmit = useCallback(() => {
    setSubmitAttempts((n) => n + 1);
    setGeneralError(null);
    return Object.keys(clientErrors).length === 0;
  }, [clientErrors]);

  /** Shows a failed save: field errors for 422/409, a general alert for anything else. */
  const showSubmitError = useCallback((err: unknown) => {
    if (isApiError(err) && (err.status === 422 || err.status === 409)) {
      const fieldErrors: FieldErrors = {};
      for (const [field, message] of Object.entries(err.fieldErrors())) {
        fieldErrors[field as ContactField] = errorSentence(field, message);
      }
      setServerErrors(fieldErrors);
      setSubmitAttempts((n) => n + 1); // refocus the error summary
    } else {
      setGeneralError(err);
    }
  }, []);

  const reset = useCallback((next: ContactFormValues) => {
    setValues(next);
    setBaseline(next);
    setSubmitAttempts(0);
    setServerErrors({});
    setGeneralError(null);
  }, []);

  return {
    values,
    errors,
    submitAttempts,
    generalError,
    dirty: changedFields(values, baseline).length > 0,
    setField,
    attemptSubmit,
    showSubmitError,
    reset,
  };
}

export type ContactFormState = ReturnType<typeof useContactForm>;
