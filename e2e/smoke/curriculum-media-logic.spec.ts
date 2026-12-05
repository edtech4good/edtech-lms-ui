import { expect, test } from '@playwright/test';
import {
  MediaContent,
  PickerDoc,
  addButtonText,
  addPlan,
  addedText,
  cut,
  documentsIn,
  inOrder,
  mediaName,
  fileNameShown,
  holdsText,
  mediaRowsOf,
  refusalLine,
  switchLabel,
  pageCount,
  pickerFilter,
  refusalSentence,
  removeConsequence,
  removeQuestion,
  reorderIds,
  tileOf,
  toggled,
} from '../../src/app/modules/curriculum/workspace/curriculum-media-logic';

/** The Learning and Teacher plan sections' rules (curriculum-media-logic.ts), in Node. Names are invented and in Khmer. */
const K1 = 'វីដេអូណែនាំ';
const K2 = 'សន្លឹកគ្រូ';

const content: MediaContent = {
  learnings: [
    { lessonlearningid: 'a', lessonlearningname: K1, lessonlearningstatus: true, lessonlearningorder: 1, points: 20, documentid: 'd1', documentname: 'k1.mp4', documenttitle: K1, documenttypeid: 2 },
    { lessonlearningid: 'b', lessonlearningname: 'ទីពីរ', lessonlearningstatus: false, lessonlearningorder: 4, points: 0, documentid: 'd2', documentname: 'k2.mp4', documenttitle: null, documenttypeid: 2 },
  ],
  plans: [{ lessonplanid: 'p', lessonplanname: K2, lessonplanstatus: true, lessonplanorder: 2, documentid: 'd9', documentname: 'sheet.pdf', documenttitle: '', documenttypeid: 5 }],
};
const doc = (id: string, title: string | null, name = `${id}.mp4`, type = 2): PickerDoc => ({ documentid: id, documentname: name, documenttitle: title, documenttypeid: type });

test.describe('rows', () => {
  test('a learning row: name, the document title and its points, state, order and tile', () => {
    const rows = mediaRowsOf(content, 'learning');
    expect(rows.map((r) => [r.id, r.name, r.meta, r.off, r.order, r.documentid, r.tile])).toEqual([
      ['a', K1, `Video · k1.mp4 · 20 points`, false, 1, 'd1', 'VID'],
      ['b', 'ទីពីរ', 'Video · k2.mp4', true, 4, 'd2', 'VID'],
    ]);
  });
  test('a plan row: the title, else the file name; no points', () => {
    expect(mediaRowsOf(content, 'plan').map((r) => [r.meta, r.tile, r.off])).toEqual([['PDF · sheet.pdf', 'PDF', false]]);
  });
  test('one point is singular', () => {
    expect(mediaRowsOf({ learnings: [{ lessonlearningid: 'x', lessonlearningname: 'abc', points: 1, documenttitle: 'T' }] }, 'learning')[0].meta).toBe('File · 1 point');
  });
  test('an unknown type has the plain tile', () => {
    expect(tileOf(null)).toBe('FILE');
    expect(tileOf(99)).toBe('FILE');
  });
});

test.describe('what a row or card holds', () => {
  const KEY = '0b1c2d3e-0000-4000-8000-000000000000.pdf';
  test('the type and the file name; a bare uuid key is left out when there is a title', () => {
    expect(holdsText(2, 'Intro', 'intro.mp4')).toBe('Video · intro.mp4');
    expect(holdsText(5, null, KEY)).toBe(`PDF · ${KEY}`);
    expect(holdsText(5, 'Sheet', KEY)).toBe('PDF');
    expect(fileNameShown('', KEY)).toBe(KEY);
  });
  test('a switch is named by its row; a refusal line starts with the file\'s title, escaped', () => {
    expect(switchLabel(K1)).toBe(K1);
    expect(refusalLine(K1, 409, { errormessage: 'No.' })).toBe(`${K1}: No.`);
    expect(refusalLine('<b>x', 409, { errormessage: 'No.' })).toBe('&lt;b&gt;x: No.');
  });
});

test.describe('the already-in set', () => {
  test('is the section\'s documents, switched-off rows included', () => {
    expect([...documentsIn(mediaRowsOf(content, 'learning'))].sort()).toEqual(['d1', 'd2']);
    expect([...documentsIn(mediaRowsOf(content, 'plan'))]).toEqual(['d9']);
  });
});

test.describe('the reorder list', () => {
  test('is every row of the section in its shown order, switched-off ones included', () => {
    expect(reorderIds(mediaRowsOf(content, 'learning'))).toEqual(['a', 'b']);
  });
  test('a pending order puts rows in it, and a row it does not know goes last', () => {
    const rows = mediaRowsOf(content, 'learning');
    expect(inOrder(rows, ['b', 'a']).map((r) => r.id)).toEqual(['b', 'a']);
    expect(inOrder(rows, ['b']).map((r) => r.id)).toEqual(['b', 'a']);
    expect(inOrder(rows, null).map((r) => r.id)).toEqual(['a', 'b']);
  });
});

test.describe('the picker request', () => {
  test('learning is always videos only; a typed name is sent; the type filter is ignored', () => {
    expect(pickerFilter('learning', '  ក្លីប ', '5')).toEqual([{ key: 'documentname', value: 'ក្លីប' }, { key: 'documenttypeid', value: '2' }]);
    expect(pickerFilter('learning', '', '')).toEqual([{ key: 'documenttypeid', value: '2' }]);
  });
  test('the plan sends the chosen type only, or none', () => {
    expect(pickerFilter('plan', '', '')).toEqual([]);
    expect(pickerFilter('plan', 'sheet', '5')).toEqual([{ key: 'documentname', value: 'sheet' }, { key: 'documenttypeid', value: '5' }]);
  });
  test('pages and the selection', () => {
    expect([pageCount(0), pageCount(12), pageCount(13)]).toEqual([1, 1, 2]);
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
    expect([addButtonText(0), addButtonText(1), addButtonText(3), addedText(1), addedText(2)]).toEqual(['Add files', 'Add 1 file', 'Add 3 files', 'Added 1 file.', 'Added 2 files.']);
  });
});

test.describe('adding', () => {
  const rows = mediaRowsOf(content, 'learning'); // orders 1 and 4
  test('one request per chosen document, in the order chosen, named by its title, one place after the last row', () => {
    const plan = addPlan([doc('n1', K2), doc('n2', 'ចំណងជើងទីពីរ')], rows);
    expect(plan).toEqual([
      { documentid: 'n1', name: K2, description: K2, order: 5 },
      { documentid: 'n2', name: 'ចំណងជើងទីពីរ', description: 'ចំណងជើងទីពីរ', order: 6 },
    ]);
  });
  test('a document already in the section, or chosen twice, is left out', () => {
    expect(addPlan([doc('d1', 'x'), doc('n1', 'new title'), doc('n1', 'new title')], rows).map((p) => p.documentid)).toEqual(['n1']);
  });
  test('the name falls back to the file name when there is no title, and to a plain word when both are too short', () => {
    expect(mediaName(doc('z', null, 'clip.mp4'))).toBe('clip.mp4');
    expect(mediaName(doc('z', '  ', 'clip.mp4'))).toBe('clip.mp4');
    expect(mediaName(doc('z', 'ab', 'clip.mp4'))).toBe('clip.mp4');
    expect(mediaName(doc('z', 'ab', 'x'))).toBe('Media file');
  });
  test('a long title is cut to 100 and the description is the same words', () => {
    const long = 'ក'.repeat(130);
    const [p] = addPlan([doc('z', long)], []);
    expect(p.name).toHaveLength(100);
    expect(p.description).toBe(p.name);
    expect(p.order).toBe(1);
  });
  test('a cut never splits a surrogate pair', () => {
    expect(cut('a😀b', 2)).toBe('a');
  });
});

test.describe('words', () => {
  test('remove', () => {
    expect(removeQuestion(K1)).toBe(`Remove "${K1}" from this lesson?`);
    expect(removeConsequence('learning')).toBe("The lesson's points are shared out again over its other steps.");
    expect(removeConsequence('plan')).toBe('Learners never see the teacher plan; facilitators stop seeing it after the next publish.');
  });
  test('a refusal is central\'s own words, escaped; a missing permission and a lost connection have their own', () => {
    expect(refusalSentence(409, { errormessage: 'That <b>file</b> is in.' })).toBe('That &lt;b&gt;file&lt;/b&gt; is in.');
    expect(refusalSentence(400, { code: 'INVALID_INPUT', errormessage: "Some of the information isn't valid.", fields: [{ message: 'A video item needs a video file.' }] })).toBe('A video item needs a video file.');
    expect(refusalSentence(403, {})).toBe("You don't have permission to do that.");
    expect(refusalSentence(0, null)).toBe('Something went wrong. Check the connection and try again.');
  });
});

test.describe('the library filter and the owner organisation', () => {
  test('names the organisation first when there is one, and nothing when there is none', () => {
    expect(pickerFilter('learning', '', '', 'o-1')).toEqual([{ key: 'organisationid', value: 'o-1' }, { key: 'documenttypeid', value: '2' }]);
    expect(pickerFilter('plan', 'ក', '5', 'o-1')).toEqual([{ key: 'organisationid', value: 'o-1' }, { key: 'documentname', value: 'ក' }, { key: 'documenttypeid', value: '5' }]);
    expect(pickerFilter('plan', '', '', null)).toEqual([]);
  });
});
