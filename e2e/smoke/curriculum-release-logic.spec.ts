import { expect, test } from '@playwright/test';
import { replaceBody, storedItemOf } from '../../src/app/modules/curriculum/workspace/curriculum-media-logic';
import { lessonIsEmpty } from '../../src/app/modules/curriculum/workspace/curriculum-lesson-logic';
import { LESSON_PASS_MARK_WARNING, LESSON_POINTS_WARNING, changedQuestionTexts, lessonPointsChanged, lessonPointsWarning, modulePassMarkWarning, modulePointsChanged, modulePointsQuestion, modulePointsWarning, languageName, textFieldsIn, translationNote, withNote } from '../../src/app/modules/curriculum/workspace/curriculum-release-logic';

/**
 * The words of safe live editing, as plain functions: the note after a save of text that has a translation. Names are invented,
 * in Khmer; the language is named in English ("Khmer"), not by its code.
 */
const NOTE = 'Update the Khmer too. Until you do, learners see the new text in English.';
/** A translation as central reads it: `stale` is true when the row's text is no longer the one it was translated from. */
const km = (field: string, stale = true) => ({ field, language: 'km', stale });

test.describe('the note after a save of text that has a translation', () => {
  test('a language is named, not coded', () => {
    expect(languageName('km')).toBe('Khmer');
    expect(languageName('fr')).toBe('French');
    expect(languageName('zz-nope')).toBeTruthy();
  });

  test('a changed name with a Khmer name translation says to update the Khmer', () => {
    expect(translationNote(['levelname'], { contentlanguage: 'en', translations: [km('levelname')] })).toBe(NOTE);
  });

  test('the base language is the organisation\'s own, English when it has none', () => {
    expect(translationNote(['levelname'], { contentlanguage: null, translations: [km('levelname')] })).toBe(NOTE);
    expect(translationNote(['levelname'], { contentlanguage: 'fr', translations: [km('levelname')] })).toContain('in French.');
  });

  test('no translation of what changed: no note', () => {
    expect(translationNote(['levelname'], { contentlanguage: 'en', translations: [km('leveldescription')] })).toBeNull();
    expect(translationNote(['levelname'], { contentlanguage: 'en', translations: [] })).toBeNull();
    expect(translationNote([], { contentlanguage: 'en', translations: [km('levelname')] })).toBeNull();
  });

  test('a translation that is not stale (the text was put back to what was translated) is no note', () => {
    expect(translationNote(['levelname'], { contentlanguage: 'en', translations: [km('levelname', false)] })).toBeNull();
    expect(translationNote(['levelname'], { contentlanguage: 'en', translations: [{ field: 'levelname', language: 'km' }] })).toBeNull();
    // one language is up to date and the other is not: only the one that is not is named
    expect(translationNote(['levelname'], { contentlanguage: 'en', translations: [km('levelname', false), { field: 'levelname', language: 'fr', stale: true }] })).toBe('Update the French too. Until you do, learners see the new text in English.');
  });

  test('an answer that is not a list, or none, is no note', () => {
    expect(translationNote(['levelname'], null)).toBeNull();
    expect(translationNote(['levelname'], { translations: undefined })).toBeNull();
    expect(translationNote(['levelname'], [] as never)).toBeNull();
  });

  test('two languages are both named, once each', () => {
    const read = { contentlanguage: 'en', translations: [km('levelname'), { field: 'levelname', language: 'fr', stale: true }, km('leveldescription')] };
    expect(translationNote(['levelname', 'leveldescription'], read)).toBe('Update the Khmer and French too. Until you do, learners see the new text in English.');
  });

  test('only the name and description of a row count; points do not', () => {
    expect(textFieldsIn('levels', { levelname: 'x', quiz_points: 3, passing_points: 2 })).toEqual(['levelname']);
    expect(textFieldsIn('grades', { gradedescription: 'x', passing_points: 2 })).toEqual(['gradedescription']);
    expect(textFieldsIn('lessons', { lessonname: 'x', lessondescription: 'y', total_points: 3 })).toEqual(['lessonname', 'lessondescription']);
    expect(textFieldsIn('curriculums', { curriculumname: 'x', countryid: ['k'] })).toEqual(['curriculumname']);
  });

  test('a text that is now empty is not one that changed to something learners see', () => {
    expect(textFieldsIn('levels', { levelname: 'x', leveldescription: '' })).toEqual(['levelname']);
    expect(textFieldsIn('levels', { leveldescription: '   ' })).toEqual([]);
    expect(textFieldsIn('lessons', { lessonname: 'x', lessondescription: '' })).toEqual(['lessonname']);
  });

  test('the note follows the notice after a full stop', () => {
    expect(withNote('Changes saved', NOTE)).toBe(`Changes saved. ${NOTE}`);
    expect(withNote('Changes saved', null)).toBe('Changes saved');
  });

  test('a question: the texts that differ are named by their field', () => {
    const q = (text: string, option: string, correct: string | null = null) => ({
      questionid: 'q-1',
      questiontext: text,
      questionoptions: [{ questionoptionid: 'o-1', questionoptiontext: option }],
      questionfeedback: correct === null ? null : { correctmessage: correct, incorrectmessage: null },
    });
    expect(changedQuestionTexts(q('សំណួរ', 'ជម្រើស'), q('សំណួរថ្មី', 'ជម្រើស'))).toEqual(['questiontext']);
    expect(changedQuestionTexts(q('សំណួរ', 'ជម្រើស'), q('សំណួរ', 'ជម្រើសថ្មី'))).toEqual(['questionoptiontext']);
    expect(changedQuestionTexts(q('សំណួរ', 'ជម្រើស'), q('សំណួរ', 'ជម្រើស', 'ត្រូវហើយ'))).toEqual(['feedback']);
    expect(changedQuestionTexts(q('សំណួរ', 'ជម្រើស'), q('សំណួរ', 'ជម្រើស'))).toEqual([]);
    // a text that is now empty is not named
    expect(changedQuestionTexts(q('សំណួរ', 'ជម្រើស', 'ត្រូវហើយ'), q('សំណួរ', 'ជម្រើស', ''))).toEqual([]);
  });
});

test.describe('points and empty-lesson words', () => {
  test('only a changed total or pass mark of a lesson, and quiz points or pass mark of a module, ask', () => {
    expect(lessonPointsChanged({ total_points: 5 })).toBe(true);
    expect(lessonPointsChanged({ passing_points: 5 })).toBe(true);
    expect(lessonPointsChanged({ lessonname: 'ក្រុម' })).toBe(false);
    expect(modulePointsChanged({ quiz_points: 5 })).toBe(true);
    expect(modulePointsChanged({ passing_points: 5 })).toBe(true);
    expect(modulePointsChanged({ levelname: 'ម៉ូឌុល', leveldescription: 'ពិពណ៌នា' })).toBe(false);
  });

  test('the warnings use the module\'s own word', () => {
    expect(LESSON_POINTS_WARNING).toContain('Learners who already finished may show as unfinished.');
    expect(modulePointsWarning('Unit')).toBe("After you publish, learners' percentages are worked out of the new points. Learners who already finished this unit may show as unfinished.");
  });

  test('only the pass mark changed: the question leaves out the part about percentages', () => {
    expect(LESSON_PASS_MARK_WARNING).toBe('After you publish, learners who already finished may show as unfinished.');
    expect(lessonPointsWarning({ passing_points: 5 })).toBe(LESSON_PASS_MARK_WARNING);
    expect(lessonPointsWarning({ total_points: 5 })).toBe(LESSON_POINTS_WARNING);
    expect(lessonPointsWarning({ total_points: 5, passing_points: 5 })).toBe(LESSON_POINTS_WARNING);
    expect(modulePassMarkWarning('Unit')).toBe('After you publish, learners who already finished this unit may show as unfinished.');
    expect(modulePointsQuestion('Module', { passing_points: 5 })).toBe('After you publish, learners who already finished this module may show as unfinished.');
    expect(modulePointsQuestion('Module', { quiz_points: 5 })).toBe(modulePointsWarning('Module'));
    expect(modulePointsQuestion('Module', { quiz_points: 5, passing_points: 5 })).toBe(modulePointsWarning('Module'));
  });

  test('a lesson is empty when no learner-facing row is on', () => {
    const base = { lessonid: 'l', lessonname: 'មេរៀន' };
    const q = { lessonquestionid: 'x', isdeleted: false } as never;
    expect(lessonIsEmpty(base)).toBe(true);
    // a teacher plan is not learner-facing
    expect(lessonIsEmpty({ ...base, plans: [{ lessonplanid: 'p', lessonplanname: 'ផែនការ', lessonplanstatus: true } as never] })).toBe(true);
    expect(lessonIsEmpty({ ...base, learnings: [{ lessonlearningid: 'a', lessonlearningname: 'ទាន់', lessonlearningstatus: true } as never] })).toBe(false);
    expect(lessonIsEmpty({ ...base, learnings: [{ lessonlearningid: 'a', lessonlearningname: 'ទាន់', lessonlearningstatus: false } as never] })).toBe(true);
    expect(lessonIsEmpty({ ...base, practices: [{ lessonpracticeid: 'p', lessonpracticename: 'អនុវត្ត', lessonpracticestatus: true, questions: [] }] })).toBe(true);
    expect(lessonIsEmpty({ ...base, practices: [{ lessonpracticeid: 'p', lessonpracticename: 'អនុវត្ត', lessonpracticestatus: true, questions: [q] }] })).toBe(false);
    expect(lessonIsEmpty({ ...base, quizzes: [{ lessonquizid: 'z', lessonquizname: 'ប្រលង', lessonquizstatus: false, questions: [q] }] })).toBe(true);
  });
});

test.describe('replacing the file of a row', () => {
  test('the stored item is read from either route, and a description missing is empty, not made up', () => {
    expect(storedItemOf('learning', { lessonid: 's', lessonlearningname: 'វីដេអូ', lessonlearningdescription: 'ពិពណ៌នា', documentid: 'd' })).toEqual({ lessonid: 's', name: 'វីដេអូ', description: 'ពិពណ៌នា' });
    expect(storedItemOf('plan', { lessonid: 's', lessonplanname: 'ផែនការ', lessonplandescription: null })).toEqual({ lessonid: 's', name: 'ផែនការ', description: '' });
    expect(storedItemOf('plan', { lessonplanname: 'ផែនការ' })).toBeNull();
    expect(storedItemOf('learning', null)).toBeNull();
    // an item the importer wrote has an empty description: it is kept as it is
    expect(storedItemOf('learning', { lessonid: 's', lessonlearningname: 'វីដេអូ', lessonlearningdescription: '', documentid: 'd' })).toEqual({ lessonid: 's', name: 'វីដេអូ', description: '' });
  });

  test('the body is the new file with the lesson, name and description as stored, and nothing else', () => {
    const item = { lessonid: 's', name: 'វីដេអូ', description: 'ពិពណ៌នា' };
    expect(replaceBody('learning', item, 'd9')).toEqual({ lessonid: 's', documentid: 'd9', lessonlearningname: 'វីដេអូ', lessonlearningdescription: 'ពិពណ៌នា' });
    expect(replaceBody('plan', item, 'd9')).toEqual({ lessonid: 's', documentid: 'd9', lessonplanname: 'វីដេអូ', lessonplandescription: 'ពិពណ៌នា' });
    expect(replaceBody('learning', { ...item, description: '' }, 'd9')).toEqual({ lessonid: 's', documentid: 'd9', lessonlearningname: 'វីដេអូ', lessonlearningdescription: '' });
    expect(replaceBody('plan', { ...item, description: '' }, 'd9')).toEqual({ lessonid: 's', documentid: 'd9', lessonplanname: 'វីដេអូ', lessonplandescription: '' });
  });
});
