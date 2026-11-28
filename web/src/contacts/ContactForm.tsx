import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Link, useBlocker } from 'react-router';
import { EMAIL_MAX, NAME_MAX, TAG_MAX, TAGS_MAX, type ContactInput } from '@contacts/shared';
import { isApiError } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorSummary } from '../components/ErrorSummary';
import { Field } from '../components/Field';
import { FIELD_LABELS, toContactInput, type ContactField } from './form';
import type { ContactFormState } from './useContactForm';

interface Props {
  form: ContactFormState;
  submitLabel: string;
  pending: boolean;
  cancelTo: string;
  /** Called only once client validation passes. */
  onValidSubmit(input: ContactInput): void;
  /** Set true right before navigating away after a successful save, so the unsaved-changes guard lets it through. */
  allowLeaveRef: React.RefObject<boolean>;
  disabled?: boolean;
  /** Extra content above the form, e.g. the edit conflict panel. */
  banner?: ReactNode;
}

export function ContactForm({
  form,
  submitLabel,
  pending,
  cancelTo,
  onValidSubmit,
  allowLeaveRef,
  disabled = false,
  banner,
}: Props) {
  const summaryRef = useRef<HTMLDivElement>(null);

  // After a failed submit, move focus to the error summary so it's announced.
  useEffect(() => {
    if (form.submitAttempts > 0 && Object.keys(form.errors).length > 0) summaryRef.current?.focus();
    // Only when an attempt is made, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.submitAttempts]);

  // Warn before leaving with unsaved changes: in-app navigation (dialog) and tab close or reload (browser prompt).
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      form.dirty && !allowLeaveRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!form.dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [form.dirty]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (pending || disabled) return; // a double click or a second Enter mustn't send a second request
    if (!form.attemptSubmit()) return;
    onValidSubmit(toContactInput(form.values));
  };

  const fieldProps = (name: ContactField) => ({
    name,
    label: FIELD_LABELS[name],
    value: form.values[name],
    error: form.errors[name],
    disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => form.setField(name, e.target.value),
  });

  const summary = (Object.keys(form.errors) as ContactField[]).map((f) => ({
    field: f,
    label: FIELD_LABELS[f],
    message: form.errors[f] ?? '',
  }));

  const general = form.generalError;

  return (
    <>
      {banner}
      {general != null && (
        <div className="alert alert--error" role="alert">
          <h2>Couldn't save</h2>
          <p>{isApiError(general) ? general.message : 'Something went wrong.'}</p>
          {isApiError(general) && general.correlationId && (
            <p className="muted small">
              Reference: <code>{general.correlationId}</code>
            </p>
          )}
        </div>
      )}
      <form className="form" onSubmit={onSubmit} noValidate>
        {form.submitAttempts > 0 && <ErrorSummary ref={summaryRef} errors={summary} />}
        <div className="form__row">
          <Field
            {...fieldProps('firstName')}
            required
            autoComplete="given-name"
            maxLength={NAME_MAX}
          />
          <Field
            {...fieldProps('lastName')}
            required
            autoComplete="family-name"
            maxLength={NAME_MAX}
          />
        </div>
        <Field
          {...fieldProps('email')}
          required
          type="email"
          inputMode="email"
          autoComplete="email"
          maxLength={EMAIL_MAX}
          spellCheck={false}
        />
        <Field
          {...fieldProps('phone')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          hint="International format with country code, e.g. +44 20 7946 0958"
        />
        <Field
          {...fieldProps('tags')}
          hint={`Separate tags with commas. Up to ${TAGS_MAX} tags, each up to ${TAG_MAX} characters.`}
          autoComplete="off"
        />
        <div className="form__actions">
          <button
            type="submit"
            className="btn btn--primary"
            disabled={pending || disabled}
            aria-busy={pending}
          >
            {pending ? 'Saving…' : submitLabel}
          </button>
          <Link to={cancelTo} className="btn">
            Cancel
          </Link>
        </div>
      </form>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard unsaved changes?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        danger
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      >
        <p>You have changes that haven't been saved. If you leave now, they'll be lost.</p>
      </ConfirmDialog>
    </>
  );
}
