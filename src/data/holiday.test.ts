/**
 * MIC-073: the one-time holiday pop-up picks 'thanks' only for a paying subscriber. A holiday or
 * 3-day Stripe trialist holds PRO (isPaid) but has paid nothing (bug hunt 2026-11-29).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { holidayPopupVariant } from './holiday.ts';

const base = {
  web: true,
  holidayOn: true,
  loading: false,
  isPaid: false,
  inAppTrial: false,
  onHolidayTrial: false,
  onTrial: false,
  eligible: false,
};

test('a paying subscriber gets the thank-you', () => {
  assert.equal(holidayPopupVariant({ ...base, isPaid: true }), 'thanks');
});

test('a holiday trialist gets no thank-you (and no offer: they are already on it)', () => {
  assert.equal(holidayPopupVariant({ ...base, isPaid: true, onHolidayTrial: true, onTrial: true }), null);
});

test('a 3-day Stripe trialist gets no thank-you', () => {
  assert.equal(holidayPopupVariant({ ...base, isPaid: true, onTrial: true }), null);
});

test('an in-app trialist gets no thank-you', () => {
  assert.equal(holidayPopupVariant({ ...base, isPaid: true, inAppTrial: true }), null);
});

test('someone who may start the holiday trial gets the offer', () => {
  assert.equal(holidayPopupVariant({ ...base, eligible: true }), 'offer');
});

test('nothing off the web, after the offer, or while loading', () => {
  assert.equal(holidayPopupVariant({ ...base, isPaid: true, web: false }), null);
  assert.equal(holidayPopupVariant({ ...base, isPaid: true, holidayOn: false }), null);
  assert.equal(holidayPopupVariant({ ...base, isPaid: true, loading: true }), null);
});
