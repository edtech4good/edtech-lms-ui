import { expect, test } from '@playwright/test';
import {
  GENERIC_INVALID_MESSAGE,
  MAX_REFUSAL_MESSAGES,
  badRequestNotice,
  refusalFieldText,
} from '../../src/app/interceptors/refusal-text';
import { escapeHtml } from '../../src/app/models/media-library';

/**
 * What the notice for a 400 says (refusal-text.ts), in Node. Central answers a refused change with the catalogue's generic
 * line and puts the real sentence on `fields[].message`. The notice in a browser is in refusal-reason-toast.spec.ts.
 */
const SENTENCE = 'This question is used in the quiz of Reading Basics. Remove it there first.';
const body = (fields: unknown, over: Record<string, unknown> = {}) => ({
  error: true,
  code: 'INVALID_INPUT',
  errormessage: GENERIC_INVALID_MESSAGE,
  fields,
  ...over,
});

test.describe('the field messages of a generic 400', () => {
  test('are shown in place of the generic line', () => {
    expect(refusalFieldText(body([{ field: 'questionid', message: SENTENCE }]))).toBe(SENTENCE);
  });

  test('are shown only when the top line is the generic one and the code is INVALID_INPUT', () => {
    const fields = [{ field: 'x', message: SENTENCE }];
    expect(refusalFieldText(body(fields, { errormessage: 'That grade has points.' }))).toBeNull();
    expect(refusalFieldText(body(fields, { code: 'ALREADY_EXISTS' }))).toBeNull();
    expect(refusalFieldText(body(fields, { code: undefined }))).toBeNull();
  });

  test('keep Khmer and typed marks exactly as sent', () => {
    const khmer = 'សំណួរ «សុខា ចាន់» ត្រូវបានប្រើក្នុងកម្រងសំណួរ។';
    expect(refusalFieldText(body([{ field: 'x', message: khmer }]))).toBe(khmer);
  });

  test('list each different message once', () => {
    const fields = [{ message: 'One.' }, { message: 'Two.' }, { message: 'One.' }, { message: ' Two. ' }];
    expect(refusalFieldText(body(fields))).toBe('One. Two.');
  });

  test('stop at three, then count the rest', () => {
    expect(MAX_REFUSAL_MESSAGES).toBe(3);
    const five = ['A.', 'B.', 'C.', 'D.', 'E.'].map((message) => ({ message }));
    expect(refusalFieldText(body(five))).toBe('A. B. C. (and 2 more)');
    expect(refusalFieldText(body(five.slice(0, 4)))).toBe('A. B. C. (and 1 more)');
    expect(refusalFieldText(body(five.slice(0, 3)))).toBe('A. B. C.');
  });

  test('one message is exactly as sent; several each end like a sentence', () => {
    expect(refusalFieldText(body([{ message: 'No stop here' }]))).toBe('No stop here');
    expect(refusalFieldText(body([{ message: 'No stop here' }, { message: 'Ends well!' }, { message: 'Is it?' }]))).toBe('No stop here. Ends well! Is it?');
    // A Khmer message already ends with its own full stop: none is added.
    const khmer = 'សំណួរនេះត្រូវបានប្រើក្នុងកម្រងសំណួរ។';
    expect(refusalFieldText(body([{ message: khmer }, { message: 'No stop here' }]))).toBe(`${khmer} No stop here.`);
    expect(refusalFieldText(body([{ message: khmer }]))).toBe(khmer);
  });

  test('ignore blank and non-text messages, and give way to the generic line when none is left', () => {
    expect(refusalFieldText(body([{ message: '  ' }, { message: 7 }, { message: null }, null, 'x', {}, { message: 'Real.' }]))).toBe('Real.');
    expect(refusalFieldText(body([{ message: '  ' }, { message: 7 }, null]))).toBeNull();
    expect(refusalFieldText(body([]))).toBeNull();
    expect(refusalFieldText(body('not a list'))).toBeNull();
    expect(refusalFieldText({ code: 'INVALID_INPUT', errormessage: GENERIC_INVALID_MESSAGE })).toBeNull();
  });

  test('never carry a message that quotes the value that was sent', () => {
    const quoted = 'Password with value "hunter22x" fails to match the required pattern: /^[a-z]+$/';
    const curly = 'Code with value “abc123” fails to match the alphanumeric pattern';
    expect(refusalFieldText(body([{ message: quoted }]))).toBeNull();
    expect(refusalFieldText(body([{ message: curly }]))).toBeNull();
    expect(refusalFieldText(body([{ message: quoted }, { message: SENTENCE }]))).toBe(SENTENCE);
    // An ordinary sentence that merely uses the words is kept.
    expect(refusalFieldText(body([{ message: 'A class with value in it is fine.' }]))).toBe('A class with value in it is fine.');
  });

  test('never throw on a body that is not an object', () => {
    for (const odd of [null, undefined, 'plain text', 7, true, [], '<html>bad gateway</html>']) {
      expect(refusalFieldText(odd)).toBeNull();
      expect(badRequestNotice(odd)).toBe(escapeHtml(GENERIC_INVALID_MESSAGE));
    }
  });
});

test.describe('the notice for a 400', () => {
  test('is the API\'s own message when it is not the generic one, escaped so it is text', () => {
    expect(badRequestNotice({ code: 'INVALID_INPUT', errormessage: "The request body isn't valid." })).toBe('The request body isn&#39;t valid.');
    expect(badRequestNotice({ errormessage: 'Use <b>this</b> & that.' })).toBe('Use &lt;b&gt;this&lt;/b&gt; &amp; that.');
  });

  test('is the generic line for a generic 400 without readable fields, or with no message at all', () => {
    expect(badRequestNotice(body([]))).toBe(escapeHtml(GENERIC_INVALID_MESSAGE));
    expect(badRequestNotice({ errormessage: '  ' })).toBe(escapeHtml(GENERIC_INVALID_MESSAGE));
    expect(badRequestNotice({})).toBe(escapeHtml(GENERIC_INVALID_MESSAGE));
  });

  test('shows a typed name as text, never as an element', () => {
    const typed = 'Remove "<b>x</b> & A < C" first. It\'s used.';
    const html = badRequestNotice(body([{ message: typed }]));
    expect(html).not.toContain('<');
    expect(html).toBe('Remove &quot;&lt;b&gt;x&lt;/b&gt; &amp; A &lt; C&quot; first. It&#39;s used.');
  });

  test('escaping leaves Khmer and plain text alone', () => {
    expect(escapeHtml('សុខា ចាន់ and Reading Basics.')).toBe('សុខា ចាន់ and Reading Basics.');
  });
});
