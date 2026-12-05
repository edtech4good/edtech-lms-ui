import { expect, test } from '@playwright/test';
import { returnTarget } from '../../src/app/modules/question/question-update/question-return-logic';

/** Where saving a question goes back to (question-return-logic.ts), in Node. Ids are invented. */
test.describe('where saving a question returns to', () => {
  test('a lesson\'s page: the lesson address, which goes to the workspace', () => {
    expect(returnTarget({ lesson: 's1' })).toEqual(['/lesson', 'update', 's1']);
  });
  test('the other places a question screen was opened from', () => {
    expect(returnTarget({ link: 'z1' })).toEqual(['/lesson', 'quiz', 'question', 'z1']);
    expect(returnTarget({ practice: 'p1' })).toEqual(['/lesson', 'practice', 'question', 'p1']);
    expect(returnTarget({ level: 'm1' })).toEqual(['/level', 'quiz', 'm1']);
  });
  test('none, or more than one, is the question list', () => {
    expect(returnTarget({})).toEqual(['question', 'index']);
    expect(returnTarget({ lesson: 's1', link: 'z1' })).toEqual(['question', 'index']);
    expect(returnTarget({ lesson: '', link: null, practice: undefined })).toEqual(['question', 'index']);
  });
});
