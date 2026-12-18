import { vi } from 'vitest';

import { QueryToOpenSearchBuilder } from '../builder.js';
import type {
	EntityConfig,
	OpenSearchFilters,
	OpenSearchHybridQuery,
	OpenSearchVectorQuery,
} from '../types.js';

const CONFIG: EntityConfig = {
	fields: {
		tag: { type: 'term', indexField: 'tags', logicalConnect: 'AND' },
		source: { type: 'term', indexField: 'source' },
		date: { type: 'range', indexField: 'createdAt' },
		title: { type: 'text', indexField: 'title' },
		description: { type: 'text', indexField: 'description' },
	},
	traditionalSearch: {
		fields: ['title', 'description'],
	},
};

describe('QueryToOpenSearchBuilder vector search', () => {
	test('handles two quoted filters without free-text search', async () => {
		const translator = new QueryToOpenSearchBuilder(CONFIG);
		const query = (
			await translator.build(
				'tag:"billing" source:"___label#Support___Feedback"',
			)
		).query as OpenSearchFilters;

		expect(query.bool.must).toEqual([
			{ term: { tags: 'billing' } },
			{ term: { source: '___label#Support___Feedback' } },
		]);
	});

	test('only searches genuine quoted free text alongside quoted filters', async () => {
		const translator = new QueryToOpenSearchBuilder(CONFIG);
		const query = (
			await translator.build(
				'tag:"billing" source:"___label#Support___Feedback" "refund delays"',
			)
		).query as OpenSearchFilters;

		expect(query.bool.must).toHaveLength(3);
		expect(query.bool.must).toContainEqual({ term: { tags: 'billing' } });
		expect(query.bool.must).toContainEqual({
			term: { source: '___label#Support___Feedback' },
		});
		expect(query.bool.must).toContainEqual({
			bool: {
				minimum_should_match: 1,
				should: [
					{ match_phrase: { title: 'refund delays' } },
					{ match_phrase: { description: 'refund delays' } },
				],
			},
		});
	});

	const referenceTime = '2026-05-07T10:00:00.000Z';
	const range = (gte: string, lte = referenceTime) => ({
		range: { createdAt: { gte, lte } },
	});
	const lastWeek = range('2026-04-30T10:00:00.000Z');

	test.each([
		['date:now_sub_7d-now', [lastWeek], []],
		['date:cal.m.now-now', [range('2026-04-30T22:00:00.000Z')], []],
		['-date:now_sub_7d-now', [], [lastWeek]],
		[
			'date:now_sub_30d-now -date:now_sub_7d-now',
			[range('2026-04-07T10:00:00.000Z')],
			[lastWeek],
		],
		[
			'-date:cal.d.prev-cal.d.now',
			[],
			[range('2026-05-05T22:00:00.000Z', '2026-05-06T21:59:59.999Z')],
		],
		['date:now_sub_30d-now date:now_sub_7d-now', [lastWeek], []],
		['date:now_sub_30d-now-now', [], []],
		['date:now-now,now-now -date:now-now,now-now', [], []],
	])(
		'uses a fixed reference time for %s',
		async (queryString, must, mustNot) => {
			const toEmbedding = vi
				.fn<() => Promise<number[]>>()
				.mockResolvedValue([0, 1]);
			const translator = new QueryToOpenSearchBuilder(
				{
					...CONFIG,
					vectorSearch: { embeddingField: 'embeddingField', toEmbedding },
				},
				{
					now: () => new Date(referenceTime),
					timeZone: 'Europe/Amsterdam',
				},
			);
			const { query } = await translator.build(queryString);

			expect(query).toEqual({ bool: { must, must_not: mustNot } });
			expect(toEmbedding).not.toHaveBeenCalled();
		},
	);

	test('uses vector search without building a text query', async () => {
		const embedding = [0, 1];
		const fields = [...CONFIG.traditionalSearch.fields];
		const mapFields = vi.spyOn(fields, 'map');
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			traditionalSearch: { fields },
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding: async () => embedding,
			},
		});

		const queryString = `text tag:pain`;
		const query = (await translator.build(queryString))
			.query as OpenSearchVectorQuery;

		expect(mapFields).not.toHaveBeenCalled();
		expect(query.knn.embeddingField.vector).toEqual(embedding);
		expect(query.knn.embeddingField.filter).toBeDefined();
		expect(query.knn.embeddingField.filter!.bool.must).toEqual([
			{
				term: { tags: 'pain' },
			},
		]);
	});

	test('adds default filters to vector search filters', async () => {
		const embedding = [0, 1];
		const defaultOriginFilter = {
			bool: {
				must_not: [{ exists: { field: 'origin' } }],
			},
		};
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			fields: {
				...CONFIG.fields,
				origin: { type: 'term', indexField: 'origin' },
			},
			defaultFilters: [
				{
					unlessFieldPresent: ['origin'],
					filter: defaultOriginFilter,
				},
			],
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding: async () => embedding,
			},
		});

		const query = (await translator.build(`text`))
			.query as OpenSearchVectorQuery;

		expect(query.knn.embeddingField.filter).toBeDefined();
		expect(query.knn.embeddingField.filter!.bool.must).toContainEqual(
			defaultOriginFilter,
		);
	});

	test('respects forced exact search', async () => {
		const embedding = [0, 1];
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding: async () => embedding,
			},
		});

		const queryString = `"text" tag:pain`;
		const query = (await translator.build(queryString))
			.query as OpenSearchFilters;

		expect(query.bool.must).toContainEqual({
			bool: {
				minimum_should_match: 1,
				should: [
					{ match_phrase: { title: 'text' } },
					{ match_phrase: { description: 'text' } },
				],
			},
		});
		expect(query.bool.must).toContainEqual({ term: { tags: 'pain' } });
	});

	test('skips vector search for empty queries', async () => {
		const toEmbedding = vi
			.fn<() => Promise<number[]>>()
			.mockResolvedValue([0.1, 0.2]);
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding,
			},
		});

		const queryString = ``;
		const query = (await translator.build(queryString))
			.query as OpenSearchFilters;

		expect(query.bool.must).toEqual([]);
		expect(toEmbedding).not.toHaveBeenCalled();
	});

	test('uses radial vector search with maxDistance', async () => {
		const embedding = [0.5, 0.5];
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding: async () => embedding,
				maxDistance: 0.75,
			},
		});

		const queryString = `text tag:interview`;
		const query = (await translator.build(queryString))
			.query as OpenSearchVectorQuery;

		expect(query.knn.embeddingField.vector).toEqual(embedding);
		expect(query.knn.embeddingField.max_distance).toBe(0.75);
		expect(query.knn.embeddingField.k).toBeUndefined();
		expect(query.knn.embeddingField.min_score).toBeUndefined();
		expect(query.knn.embeddingField.filter).toBeDefined();
		expect(query.knn.embeddingField.filter!.bool.must).toContainEqual({
			term: { tags: 'interview' },
		});
	});

	test('uses radial vector search with minScore', async () => {
		const embedding = [0.3, 0.9];
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding: async () => embedding,
				minScore: 0.6,
			},
		});

		const queryString = `text tag:interview`;
		const query = (await translator.build(queryString))
			.query as OpenSearchVectorQuery;

		expect(query.knn.embeddingField.vector).toEqual(embedding);
		expect(query.knn.embeddingField.min_score).toBe(0.6);
		expect(query.knn.embeddingField.k).toBeUndefined();
		expect(query.knn.embeddingField.max_distance).toBeUndefined();
		expect(query.knn.embeddingField.filter).toBeDefined();
		expect(query.knn.embeddingField.filter!.bool.must).toContainEqual({
			term: { tags: 'interview' },
		});
	});

	test('combines vector and keyword search via hybrid mode', async () => {
		const embedding = [0.2, 0.8];
		const translator = new QueryToOpenSearchBuilder({
			...CONFIG,
			vectorSearch: {
				embeddingField: 'embeddingField',
				toEmbedding: async () => embedding,
				mode: 'hybrid',
			},
		});
		const queryString = `text tag:pain`;
		const query = (await translator.build(queryString))
			.query as OpenSearchHybridQuery;
		const [vectorQuery, keywordQuery] = query.hybrid.queries;
		expect(
			(vectorQuery as OpenSearchVectorQuery).knn.embeddingField.vector,
		).toEqual(embedding);
		expect(
			(vectorQuery as OpenSearchVectorQuery).knn.embeddingField.filter?.bool
				.must,
		).toContainEqual({ term: { tags: 'pain' } });
		expect((keywordQuery as OpenSearchFilters).bool.must).toContainEqual({
			bool: {
				minimum_should_match: 1,
				should: [
					{ match_phrase: { title: 'text' } },
					{ match_phrase: { description: 'text' } },
				],
			},
		});
		expect((keywordQuery as OpenSearchFilters).bool.must).toContainEqual({
			term: { tags: 'pain' },
		});
	});
});
