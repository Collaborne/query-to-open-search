import { QueryToOpenSearchBuilder } from '../builder.js';
import type { EntityConfig, OpenSearchFilters } from '../types.js';

const CONFIG: EntityConfig = {
	fields: {
		tag: { type: 'term', indexField: 'tags' },
		series_contains: { type: 'contains', indexField: 'series' },
	},
	traditionalSearch: { fields: ['title', 'description'] },
};

describe('contains filters', () => {
	test('combines a contains filter with free text, other filters and exclusions', async () => {
		const translator = new QueryToOpenSearchBuilder(CONFIG);

		const { query } = (await translator.build(
			'weekly report tag:billing series_contains:"customer feedback" series_contains:onboarding -series_contains:archived',
		)) as { query: OpenSearchFilters };
		expect(query.bool.must).toContainEqual({ term: { tags: 'billing' } });
		expect(query.bool.must).toContainEqual({
			bool: {
				should: [
					{ match_phrase: { title: 'weekly report' } },
					{ match_phrase: { description: 'weekly report' } },
				],
				minimum_should_match: 1,
			},
		});
		expect(query.bool.must).toContainEqual({
			bool: {
				should: [
					{
						wildcard: {
							series: { value: '*customer feedback*', case_insensitive: true },
						},
					},
					{
						wildcard: {
							series: { value: '*onboarding*', case_insensitive: true },
						},
					},
				],
				minimum_should_match: 1,
			},
		});
		expect(query.bool.must_not).toEqual([
			{ wildcard: { series: { value: '*archived*', case_insensitive: true } } },
		]);
	});

	test('treats wildcard characters in a contains filter value literally', async () => {
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			fields: {
				...CONFIG.fields,
				series_contains: {
					type: 'contains',
					indexField: 'series',
					decodeValues: (values: string[]) =>
						values.map(value => decodeURIComponent(value)),
				},
			},
		});

		const { query } = (await translator.build(
			'series_contains:customer%20%2A%3F%5C',
		)) as { query: OpenSearchFilters };
		expect(query.bool.must).toEqual([
			{
				wildcard: {
					series: { value: '*customer \\*\\?\\\\*', case_insensitive: true },
				},
			},
		]);
	});
});
