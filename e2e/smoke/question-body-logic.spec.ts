import { expect, test } from '@playwright/test';
import { QUESTION_UPDATE_KEYS, questionUpdateBody } from '../../src/app/modules/question/services/question-body';

/** What a question update sends (question-body.ts), in Node. Ids are invented. */
const read = {
  questionid: 'q1',
  organisationid: 'o-1',
  questionidentifier: 'សំណួរ-1',
  questiontext: 'តើអ្វីជាមួយ?',
  templatetypeid: 1,
  questioncorrectvalue: 0,
  questionheading: { headingtext: 'ក' },
  questionoptions: [{ questionoptiontext: 'ក', questionoptioniscorrect: true }],
  questionfeedback: null,
  questionstatus: true,
  isdeleted: false,
  questiontags: ['ក'],
  lastupdated: 'x',
};

test('the body holds the fields central takes and nothing of the read row beyond them', () => {
  const body = questionUpdateBody(read as never);
  expect(Object.keys(body).sort()).toEqual(['questioncorrectvalue', 'questionfeedback', 'questionheading', 'questionidentifier', 'questionoptions', 'templatetypeid', 'questiontext'].sort());
  for (const key of ['organisationid', 'questionid', 'questionstatus', 'isdeleted', 'questiontags', 'lastupdated']) expect(body).not.toHaveProperty(key);
});
test('a field the question does not have is left out, a null one is kept', () => {
  const body = questionUpdateBody({ questionidentifier: 'abc', templatetypeid: 8, questionfeedback: null, questionfile: undefined } as never);
  expect(Object.keys(body).sort()).toEqual(['questionfeedback', 'questionidentifier', 'templatetypeid']);
});
test('the list is the nine fields', () => {
  expect(QUESTION_UPDATE_KEYS).toHaveLength(9);
});
