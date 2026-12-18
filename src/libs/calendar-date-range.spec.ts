import {
	resolveCalendarDateRange,
	resolveLocalDateRange,
} from './calendar-date-range.js';

describe('resolveCalendarDateRange', () => {
	it.each([
		[
			'cal.m.now',
			'now',
			'2026-04-30T22:00:00.000Z',
			'2026-05-07T10:00:00.000Z',
		],
		[
			'2026_04_01T00:00:00Z',
			'cal.m.now',
			'2026-04-01T00:00:00.000Z',
			'2026-04-30T21:59:59.999Z',
		],
	])('resolves mixed range %s to %s', (from, to, expectedFrom, expectedTo) => {
		const range = resolveCalendarDateRange({
			from,
			to,
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe(expectedFrom);
		expect(range?.to.toISOString()).toBe(expectedTo);
	});
	it('resolves last yesterday in an IANA timezone', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.d.prev@00:00',
			to: 'cal.d.now@00:00',
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2026-05-05T22:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2026-05-06T21:59:59.999Z');
	});

	it('resolves last week (Monday to Sunday)', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.w.prev@00:00',
			to: 'cal.w.now@00:00',
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2026-04-26T22:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2026-05-03T21:59:59.999Z');
	});

	it('supports non-midnight local boundary times', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.d.prev@12:30',
			to: 'cal.d.now@12:30',
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2026-05-06T10:30:00.000Z');
		expect(range?.to.toISOString()).toBe('2026-05-07T10:29:59.999Z');
	});

	it('supports explicit previous day offsets', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.d.prev_2@00:00',
			to: 'cal.d.prev_1@00:00',
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2026-05-04T22:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2026-05-05T21:59:59.999Z');
	});

	it('resolves last quarter', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.q.prev@00:00',
			to: 'cal.q.now@00:00',
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2025-12-31T23:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2026-03-31T21:59:59.999Z');
	});

	it('supports explicit previous quarter offsets', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.q.prev_2@00:00',
			to: 'cal.q.prev_1@00:00',
			now: new Date('2026-11-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2026-03-31T22:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2026-06-30T21:59:59.999Z');
	});

	it('resolves last year', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.y.prev@00:00',
			to: 'cal.y.now@00:00',
			now: new Date('2026-05-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2024-12-31T23:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2025-12-31T22:59:59.999Z');
	});

	it('supports explicit previous year offsets', () => {
		const range = resolveCalendarDateRange({
			from: 'cal.y.prev_2@00:00',
			to: 'cal.y.prev_1@00:00',
			now: new Date('2026-11-07T10:00:00.000Z'),
			timeZone: 'Europe/Amsterdam',
		});

		expect(range?.from.toISOString()).toBe('2023-12-31T23:00:00.000Z');
		expect(range?.to.toISOString()).toBe('2024-12-31T22:59:59.999Z');
	});
});

describe('resolveLocalDateRange', () => {
	it.each([
		[
			'2026_05_07',
			'Europe/Amsterdam',
			{
				from: new Date('2026-05-06T22:00:00.000Z'),
				to: new Date('2026-05-07T21:59:59.999Z'),
			},
		],
		[
			'2026_03_29',
			'Europe/Amsterdam',
			{
				from: new Date('2026-03-28T23:00:00.000Z'),
				to: new Date('2026-03-29T21:59:59.999Z'),
			},
		],
		['2026_02_30', undefined, undefined],
		['2026_05_07T00:00:00Z', undefined, undefined],
		[
			'2026_05_07',
			undefined,
			{
				from: new Date('2026-05-07T00:00:00.000Z'),
				to: new Date('2026-05-07T23:59:59.999Z'),
			},
		],
	])('resolves local date %s in timezone %s', (value, timeZone, expected) => {
		expect(resolveLocalDateRange(value, timeZone)).toEqual(expected);
	});
});
