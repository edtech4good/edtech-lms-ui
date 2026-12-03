import { expect, test } from '@playwright/test';
import {
  ModuleRow,
  SWITCH_FAILED_FALLBACK,
  confirmText,
  failureText,
  formatPoints,
  pointsAfter,
  successText,
  switchLabel,
  wouldBeWorthZero,
  zeroPointsReason,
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
    const sentence = 'Programme One would be worth 0 points with Module 2 switched off. Switch on another module that has lessons first.';
    expect(failureText({ error: { errormessage: "Some of the information isn't valid.", fields: [{ field: 'levelid', message: sentence }] } })).toBe(sentence);
    expect(failureText({ error: { errormessage: 'The service is temporarily unavailable.' } })).toBe('The service is temporarily unavailable.');
    for (const e of [null, undefined, 'x', {}, { error: null }, { error: { errormessage: '  ' } }, { error: { fields: [null, { message: 3 }] } }]) {
      expect(failureText(e)).toBe(SWITCH_FAILED_FALLBACK);
    }
    expect(SWITCH_FAILED_FALLBACK).toBe('The module was not switched.');
  });

});

test.describe('a module worth 0 points', () => {
  test('stays worth the same grade total, said in one sentence, whichever way it is switched', () => {
    expect(confirmText(row({ points: 0 }))).toBe("Switch off Module 2? After you publish, learners won't see it. Programme One stays worth 5,000 points.");
    expect(confirmText(row({ points: 0, levelstatus: false }))).toBe('Switch on Module 2? After you publish, learners will see it. Programme One stays worth 5,000 points.');
  });
});

test.describe('a switch off that would leave its grade worth 0 points', () => {
  test('is found from the module and its grade total alone: on, and the total less its points is 0 or below', () => {
    expect(wouldBeWorthZero(row({ points: 5000, gradepoints: 5000 }))).toBe(true);
    expect(wouldBeWorthZero(row({ points: 5200, gradepoints: 5000 }))).toBe(true);
    expect(wouldBeWorthZero(row({ points: 4999, gradepoints: 5000 }))).toBe(false);
    expect(wouldBeWorthZero(row({ points: 1200, gradepoints: 5000 }))).toBe(false);
  });

  test('is not found for a module that is off, or when the API sent no numbers', () => {
    expect(wouldBeWorthZero(row({ levelstatus: false, points: 5000, gradepoints: 5000 }))).toBe(false);
    expect(wouldBeWorthZero(row({ points: undefined, gradepoints: undefined }))).toBe(false);
  });

  test('has a reason that names the grade', () => {
    expect(zeroPointsReason('Programme One')).toBe('Programme One would be worth 0 points with this module off. Switch on another module that has lessons first.');
  });
});

test.describe('the switch button name', () => {
  test('says which module it switches, and the direction', () => {
    expect(switchLabel(row())).toBe('Switch off Module 2');
    expect(switchLabel(row({ levelstatus: false }))).toBe('Switch on Module 2');
  });
});
