import { resolveCalendarDateRange } from '../libs/calendar-date-range.js';
import { parseDateTerm } from '../libs/parse-date-term.js';
import type { FieldConfig, QueryBuilderOptions } from '../types.js';

import type { Filter } from './types.js';

type RangeValue = { from: string; to: string };

function createRangeQuery(indexField: string, from: Date, to: Date) {
	return {
		range: {
			[indexField]: {
				gte: from.toISOString(),
				lte: to.toISOString(),
			},
		},
	};
}

export class RangeFilter implements Filter<RangeValue> {
	async create(
		fieldConfig: FieldConfig,
		value: RangeValue,
		options?: QueryBuilderOptions,
	) {
		const now = options?.now?.() ?? new Date();
		const calendarRange = resolveCalendarDateRange({
			from: value.from,
			to: value.to,
			now,
			timeZone: options?.timeZone,
		});
		if (calendarRange) {
			return [
				createRangeQuery(
					fieldConfig.indexField,
					calendarRange.from,
					calendarRange.to,
				),
			];
		}

		const from = parseDateTerm(value.from, () => now);
		const to = parseDateTerm(value.to, () => now);

		if (!from || !to) {
			return [];
		}

		return [createRangeQuery(fieldConfig.indexField, from, to)];
	}
}
