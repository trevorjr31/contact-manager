import { describe, expect, it } from 'vitest';
import {
  changedFields,
  EMPTY_FORM,
  toContactInput,
  toFormValues,
  validateContact,
} from '../src/contacts/form';

const valid = { ...EMPTY_FORM, firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' };

describe('toContactInput', () => {
  it('trims, strips phone formatting, de-duplicates tags and omits a blank phone', () => {
    expect(
      toContactInput({
        firstName: '  Ada ',
        lastName: 'Lovelace ',
        email: ' ada@example.com ',
        phone: '+44 (20) 7946-0958',
        tags: ' vip, math , vip,, ',
      }),
    ).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      phone: '+442079460958',
      tags: ['vip', 'math'],
    });
    expect(toContactInput({ ...valid, phone: '   ' })).not.toHaveProperty('phone');
  });

  it('round-trips a contact through the form', () => {
    const contact = {
      id: 'x',
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      phone: '+441234567890',
      tags: ['a', 'b'],
      version: 1,
      createdAt: '',
      updatedAt: '',
    };
    expect(toContactInput(toFormValues(contact))).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      phone: '+441234567890',
      tags: ['a', 'b'],
    });
  });
});

describe('validateContact (same schema and wording as the API)', () => {
  it('accepts a valid contact', () => {
    expect(validateContact(valid)).toEqual({});
  });

  it.each([
    [{ firstName: 'A' }, 'firstName', 'First name must be at least 2 characters'],
    [{ lastName: 'x'.repeat(51) }, 'lastName', 'Last name must be at most 50 characters'],
    [{ email: 'nope' }, 'email', 'Email must be a valid email address'],
    [{ phone: '07700 900123' }, 'phone', 'Phone must be in E.164 format, e.g. +14155552671'],
    [{ tags: `ok, ${'x'.repeat(31)}` }, 'tags', 'Tag 2 must be at most 30 characters'],
  ])('%j → %s: %s', (patch, field, message) => {
    expect(validateContact({ ...valid, ...patch })).toEqual({ [field]: message });
  });

  it('reports every invalid field at once', () => {
    expect(Object.keys(validateContact(EMPTY_FORM)).sort()).toEqual([
      'email',
      'firstName',
      'lastName',
    ]);
  });

  it('does not count whitespace-only input as content (it is trimmed first)', () => {
    expect(validateContact({ ...valid, firstName: '   ' }).firstName).toBe(
      'First name must be at least 2 characters',
    );
  });
});

describe('changedFields', () => {
  it('lists the fields that differ', () => {
    expect(changedFields(valid, { ...valid, lastName: 'Byron', tags: 'x' })).toEqual([
      'lastName',
      'tags',
    ]);
    expect(changedFields(valid, valid)).toEqual([]);
  });
});
