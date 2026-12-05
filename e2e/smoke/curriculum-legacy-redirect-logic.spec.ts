import { expect, test } from '@playwright/test';
import {
  LIST_URL,
  curriculumIdOfGrade,
  gradeIdOfLevel,
  legacyParam,
  lookupFailedText,
  workspaceTarget,
} from '../../src/app/modules/curriculum/legacy-redirect-logic';

/** Where the old Grade and Level addresses go (legacy-redirect-logic.ts), in Node. Ids are invented. */
test.describe('the address of a grade or module in the workspace', () => {
  test('a grade: the curriculum\'s workspace with ?node=grade:<id>', () => {
    expect(workspaceTarget('c-school', 'grade', 'g1')).toEqual({ commands: ['/curriculum', 'workspace', 'c-school'], queryParams: { node: 'grade:g1' } });
  });
  test('a module: ?node=level:<id>', () => {
    expect(workspaceTarget('c-school', 'level', 'm1')).toEqual({ commands: ['/curriculum', 'workspace', 'c-school'], queryParams: { node: 'level:m1' } });
  });
  test('the list address and the parameters of the old edit addresses', () => {
    expect(LIST_URL).toBe('/curriculum/index');
    expect(legacyParam('grade')).toBe('gradeid');
    expect(legacyParam('level')).toBe('levelid');
  });
});

test.describe('reading the answers of the lookups', () => {
  test('a grade answer holds its curriculum; a module answer its grade', () => {
    expect(curriculumIdOfGrade({ error: false, data: { gradeid: 'g1', curriculumid: 'c1' } })).toBe('c1');
    expect(gradeIdOfLevel({ error: false, data: { levelid: 'm1', gradeid: 'g1' } })).toBe('g1');
  });
  test('an answer without the id (empty, null, a number, a blank) is none', () => {
    for (const bad of [null, undefined, {}, { data: null }, { data: {} }, { data: { curriculumid: '' } }, { data: { curriculumid: 7 } }, 'x']) {
      expect(curriculumIdOfGrade(bad)).toBeNull();
      expect(gradeIdOfLevel(bad)).toBeNull();
    }
  });
});

test.describe('the notice of a lookup that failed', () => {
  test('a missing grade or module (400, 404) is "not found"', () => {
    expect(lookupFailedText('grade', 404)).toBe('That grade could not be found.');
    expect(lookupFailedText('grade', 400)).toBe('That grade could not be found.');
    expect(lookupFailedText('level', 404)).toBe('That module could not be found.');
    expect(lookupFailedText('level', 400)).toBe('That module could not be found.');
  });
  test('a refused read (403) says so in its own words', () => {
    expect(lookupFailedText('grade', 403)).toBe("You don't have access to that grade.");
    expect(lookupFailedText('level', 403)).toBe("You don't have access to that module.");
  });
  test('anything else says it could not be opened', () => {
    expect(lookupFailedText('level', 500)).toBe('That module could not be opened. Check the connection and try again.');
    expect(lookupFailedText('grade', undefined)).toBe('That grade could not be opened. Check the connection and try again.');
  });
});
