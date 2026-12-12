import { expect, test } from '@playwright/test';
import {
  IMAGE_MAX_SIDE,
  fittedSize,
  imageAddress,
  imageStatusOf,
  isAcceptedImage,
  removeImageQuestion,
} from '../../src/app/modules/curriculum/workspace/curriculum-module-image-logic';

/** The module image rules (curriculum-module-image-logic.ts), in Node. Names are invented, in Khmer. */
test.describe('fittedSize', () => {
  test('a picture whose long side is at most 1600 keeps its size', () => {
    expect(fittedSize(1600, 900)).toEqual({ width: 1600, height: 900 });
    expect(fittedSize(640, 400)).toEqual({ width: 640, height: 400 });
  });
  test('a larger picture is scaled so that its long side is 1600, in either direction', () => {
    expect(fittedSize(2400, 1200)).toEqual({ width: 1600, height: 800 });
    expect(fittedSize(1200, 4800)).toEqual({ width: 400, height: 1600 });
    expect(fittedSize(1601, 1601)).toEqual({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE });
  });
  test('a very thin picture keeps at least one pixel', () => {
    expect(fittedSize(100000, 10)).toEqual({ width: 1600, height: 1 });
  });
});

test.describe('isAcceptedImage', () => {
  test('JPEG, PNG and WebP by type; nothing else', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'IMAGE/PNG']) expect(isAcceptedImage({ type, name: 'ပုံ' })).toBe(true);
    for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'text/plain']) expect(isAcceptedImage({ type, name: 'ပုံ.jpg' })).toBe(false);
  });
  test('a blank type falls back to the extension', () => {
    expect(isAcceptedImage({ type: '', name: 'ပုံ.JPEG' })).toBe(true);
    expect(isAcceptedImage({ type: '', name: 'ပုံ.webp' })).toBe(true);
    expect(isAcceptedImage({ type: '', name: 'ပုံ.gif' })).toBe(false);
    expect(isAcceptedImage({ type: '', name: 'ပုံ' })).toBe(false);
  });
});

test.describe('imageAddress', () => {
  test('the media address, the module id and a stamp', () => {
    expect(imageAddress('https://media.example/', 'm-1', '1764584430000')).toBe('https://media.example/level-m-1.jpg?v=1764584430000');
    expect(imageAddress('https://media.example', 'm-1', null)).toBe('https://media.example/level-m-1.jpg');
  });
});

test.describe('imageStatusOf', () => {
  test('exists and a stamp from the time central gives', () => {
    expect(imageStatusOf({ exists: true, lastupdated: '2026-12-01T10:20:30.000Z' })).toEqual({ exists: true, stamp: String(Date.parse('2026-12-01T10:20:30.000Z')) });
    expect(imageStatusOf({ exists: false, lastupdated: null })).toEqual({ exists: false, stamp: null });
  });
  test('an answer that is not one is null', () => {
    for (const bad of [null, undefined, 'x', {}, { exists: 'yes' }]) expect(imageStatusOf(bad)).toBeNull();
  });
});

test('the remove question names the module', () => {
  expect(removeImageQuestion('ម៉ូឌុលមួយ')).toBe('Remove the image of ម៉ូឌុលមួយ? Learners stop seeing it straight away.');
});
