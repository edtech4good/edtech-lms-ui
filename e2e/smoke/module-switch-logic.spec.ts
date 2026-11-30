import { expect, test } from '@playwright/test';
import {
  ModuleRow,
  SWITCH_FAILED_FALLBACK,
  confirmText,
  failureText,
  formatPoints,
  isOnlyModuleOn,
  onlyOnReason,
  pointsAfter,
  successText,
} from '../../src/app/modules/level/level-index/module-switch';

/**
 * The words and the numbers of the module switch on the Level list (module-switch.ts), in Node. The confirmation says what the
 * switch does to the grade's points, because a learner's overall percentage is worked out of that total. The list in a browser,
 * against mocked answers, is in module-switch.spec.ts.
 */
const row = (over: Partial<ModuleRow> = {}): ModuleRow => ({
  levelid: 'l1',
  levelname: 'Module 2',
  levelstatus: true,
  gradeid: 'g1',
  gradename: 'Programme One',
  points: 1200,
  gradepoints: 5000,
  ...over,
});

test.describe('points', () => {
  test('are written with thousands separators', () => {
    expect([0, 7, 999, 1000, 5000, 1234567].map(formatPoints)).toEqual(['0', '7', '999', '1,000', '5,000', '1,234,567']);
  });

  test('after a switch off are the grade total less the module, after a switch on the total plus it', () => {
    const r = row() as ModuleRow & { points: number; gradepoints: number };
    expect(pointsAfter(r, 'off')).toBe(3800);
    expect(pointsAfter(r, 'on')).toBe(6200);
  });

  test('never go below zero when the stored total is behind the module', () => {
    expect(pointsAfter(row({ points: 900, gradepoints: 600 }) as ModuleRow & { points: number; gradepoints: number }, 'off')).toBe(0);
  });
});

test.describe('the confirmation', () => {
  test('for a switch off says what learners lose and the new total, with the same total twice', () => {
    expect(confirmText(row())).toBe(
      "Switch off Module 2? After you publish, learners won't see it. Programme One will be worth 3,800 points instead of 5,000, and learners' overall percentage will be worked out of 3,800.",
    );
  });

  test('for a switch on says what learners gain and the new total', () => {
    expect(confirmText(row({ levelstatus: false, points: 3800, gradepoints: 1200 }))).toBe(
      "Switch on Module 2? After you publish, learners will see it. Programme One will be worth 5,000 points instead of 1,200, and learners' overall percentage will be worked out of 5,000.",
    );
  });

  test('keeps the question and drops the numbers when the API sent none', () => {
    expect(confirmText(row({ points: undefined, gradepoints: undefined }))).toBe("Switch off Module 2? After you publish, learners won't see it.");
  });
});

test.describe('the notices', () => {
  test('a success says the switch and that the curriculum must be published', () => {
    expect(successText(row(), 'off')).toBe('Module 2 is switched off. Publish the curriculum for learners to see the change.');
    expect(successText(row(), 'on')).toBe('Module 2 is switched on. Publish the curriculum for learners to see the change.');
  });

  test('a failure is the API sentence on the field, else its message, else the fallback', () => {
    const sentence = 'This is the only module switched on in Programme One. Switch another module on first.';
    expect(failureText({ error: { errormessage: "Some of the information isn't valid.", fields: [{ field: 'levelid', message: sentence }] } })).toBe(sentence);
    expect(failureText({ error: { errormessage: 'The service is temporarily unavailable.' } })).toBe('The service is temporarily unavailable.');
    for (const e of [null, undefined, 'x', {}, { error: null }, { error: { errormessage: '  ' } }, { error: { fields: [null, { message: 3 }] } }]) {
      expect(failureText(e)).toBe(SWITCH_FAILED_FALLBACK);
    }
    expect(SWITCH_FAILED_FALLBACK).toBe('The module was not switched.');
  });

  test('the reason the last module cannot go off names its grade', () => {
    expect(onlyOnReason('Programme One')).toBe('The only module switched on in Programme One. Switch another on first.');
  });
});

test.describe('the last module on in its grade', () => {
  const a = row({ levelid: 'a', gradeid: 'g1' });
  const b = row({ levelid: 'b', gradeid: 'g1', levelstatus: false });
  const c = row({ levelid: 'c', gradeid: 'g2' });
  const whole = { pageIndex: 1, pageSize: 100, total: 3, searching: false };

  test('is found from the rows the list holds', () => {
    expect(isOnlyModuleOn(a, { ...whole, rows: [a, b, c] })).toBe(true);
    expect(isOnlyModuleOn(c, { ...whole, rows: [a, b, c] })).toBe(true);
  });

  test('is not found while another module of the grade is on, and never for a module that is off', () => {
    const on = row({ levelid: 'd', gradeid: 'g1' });
    expect(isOnlyModuleOn(a, { ...whole, rows: [a, b, on, c], total: 4 })).toBe(false);
    expect(isOnlyModuleOn(b, { ...whole, rows: [a, b, c] })).toBe(false);
  });

  test('a module on in another grade does not count', () => {
    expect(isOnlyModuleOn(a, { ...whole, rows: [a, c] })).toBe(true);
  });

  test('is not claimed when the page may cut the grade, or a search hides part of it', () => {
    // second page that opens with the grade: its earlier modules are on the first page
    expect(isOnlyModuleOn(a, { ...whole, rows: [a, b], pageIndex: 2, total: 150 })).toBe(false);
    // first page that ends with the grade, more pages follow
    expect(isOnlyModuleOn(a, { ...whole, rows: [c, a, b], pageIndex: 1, pageSize: 3, total: 4 })).toBe(false);
    // the same grade in the middle of a page is whole
    expect(isOnlyModuleOn(a, { ...whole, rows: [c, a, b, row({ levelid: 'e', gradeid: 'g3' })], pageIndex: 2, pageSize: 4, total: 9 })).toBe(true);
    expect(isOnlyModuleOn(a, { ...whole, rows: [a, b, c], searching: true })).toBe(false);
  });
});
