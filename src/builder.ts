import { parse } from 'search-query-parser';
import type {
	SearchParserOptions,
	SearchParserResult,
} from 'search-query-parser';

import { Filters } from './filters/index.js';
import { getQuotedTexts } from './libs/quoted-text.js';
import type {
	BuildResponse,
	EntityConfig,
	OpenSearchQuery,
	QueryBuilderOptions,
	QueryBuilder,
} from './types.js';

const OPTIONS: SearchParserOptions = {
	offsets: true,
	alwaysArray: true,
};

function convertRangeFields(
	parsedQuery: SearchParserResult,
	queryString: string,
	entityConfig: EntityConfig,
) {
	// Keyword arrays flatten comma-separated values. Offsets preserve each
	// original value and its position, so repeated ranges still use the last one.
	for (const offset of parsedQuery.offsets ?? []) {
		if (
			!('keyword' in offset) ||
			entityConfig.fields[offset.keyword]?.type !== 'range'
		) {
			continue;
		}

		const value = offset.value ?? '';
		const endpoints = value.split('-');
		let range: { from: string; to?: string } = { from: value };
		if (endpoints.length === 2) {
			const [from, to] = endpoints;
			range = { from, to };
		}

		// The parser's keyword offset starts after the exclusion prefix.
		const isExcluded = queryString[offset.offsetStart - 1] === '-';
		if (isExcluded) {
			parsedQuery.exclude ??= {};
			parsedQuery.exclude[offset.keyword] = range;
		} else {
			parsedQuery[offset.keyword] = range;
		}
	}

	delete parsedQuery.offsets;
}

function parseQueryString(queryString: string, entityConfig: EntityConfig) {
	const parsedQuery = parse(queryString, {
		...OPTIONS,
		keywords: Object.keys(entityConfig.fields),
	});
	if (typeof parsedQuery !== 'string') {
		convertRangeFields(parsedQuery, queryString, entityConfig);
	}
	return parsedQuery;
}

function getFreeText(
	queryString: string,
	parsedQuery: string | SearchParserResult,
): { freeText: string | undefined; quoted: boolean } {
	const quotedText = getQuotedTexts(queryString);
	if (quotedText.length > 0) {
		return { freeText: quotedText.join(' '), quoted: true };
	}

	if (typeof parsedQuery === 'string') {
		return { freeText: parsedQuery, quoted: false };
	}

	const parsedTexts = parsedQuery.text;
	const freeText = Array.isArray(parsedTexts) ? parsedTexts[0] : parsedTexts;
	return { freeText, quoted: false };
}

function hasFieldFilter(
	parsedQuery: string | SearchParserResult,
	field: string,
): boolean {
	return (
		typeof parsedQuery !== 'string' &&
		(field in parsedQuery || field in (parsedQuery.exclude ?? {}))
	);
}

export class QueryToOpenSearchBuilder implements QueryBuilder {
	private entityConfig: EntityConfig;
	private filterHandler = new Filters();
	private options: QueryBuilderOptions;

	constructor(entityConfig: EntityConfig, options: QueryBuilderOptions = {}) {
		this.entityConfig = entityConfig;
		this.options = options;
	}

	async build(queryString: string): Promise<BuildResponse> {
		const parsedQuery = parseQueryString(queryString, this.entityConfig);

		const requiredFilters = Object.entries(
			this.entityConfig.requiredFilters ?? {},
		).map(([filter, value]) => ({
			term: {
				[filter]: value,
			},
		}));
		const defaultFilters = (this.entityConfig.defaultFilters ?? [])
			.filter(({ unlessFieldPresent }) => {
				return !unlessFieldPresent.some(field =>
					hasFieldFilter(parsedQuery, field),
				);
			})
			.map(({ filter }) => filter);

		let query: OpenSearchQuery = {
			bool: {
				must: [...requiredFilters, ...defaultFilters],
				must_not: [],
			},
		};

		if (typeof parsedQuery !== 'string') {
			const includeFilters = await this.createFilters(parsedQuery);
			query.bool.must.push(...includeFilters);

			// Handle excluded fields (negation)
			const excludeFilters = await this.createFilters(parsedQuery.exclude);
			query.bool.must_not.push(...excludeFilters);
		}

		const { freeText, quoted } = getFreeText(queryString, parsedQuery);
		const hasFreeText =
			typeof freeText === 'string' && freeText.trim().length > 0;
		const vectorSearch = this.entityConfig.vectorSearch;
		const shouldUseVectorSearch = vectorSearch && !quoted && hasFreeText;
		const useHybridMode =
			shouldUseVectorSearch && vectorSearch.mode === 'hybrid';

		let traditionalSearchQuery: Record<string, unknown> | undefined;

		if (hasFreeText && (!shouldUseVectorSearch || useHybridMode)) {
			const prefixSearch = this.entityConfig.prefixSearch;
			if (prefixSearch && freeText.length >= (prefixSearch.minChars ?? 1)) {
				const normalizedFreeText = freeText.toLowerCase();
				const filters = prefixSearch.fields.map(field => ({
					prefix: {
						[field]: normalizedFreeText,
					},
				}));
				traditionalSearchQuery = {
					bool: {
						should: filters,
						minimum_should_match: 1,
					},
				};
			} else {
				const filters = this.entityConfig.traditionalSearch.fields.map(
					field => ({
						// Exact matching
						match_phrase: {
							[field]: freeText,
						},
					}),
				);
				traditionalSearchQuery = {
					bool: {
						should: filters,
						minimum_should_match: 1, // At least one of the match queries must return true
					},
				};
			}

			if (!shouldUseVectorSearch) {
				query.bool.must.push(traditionalSearchQuery);
			}
		}

		if (shouldUseVectorSearch) {
			const inputEmbedding = await vectorSearch.toEmbedding(freeText);
			const vectorQuery = {
				knn: {
					[vectorSearch.embeddingField]: {
						vector: inputEmbedding,
						max_distance: vectorSearch.maxDistance,
						min_score: vectorSearch.minScore,
						k: vectorSearch.k,
						filter: {
							bool: query.bool,
						},
					},
				},
			};

			if (useHybridMode && traditionalSearchQuery) {
				query = {
					hybrid: {
						queries: [
							vectorQuery,
							{
								bool: {
									must: [...query.bool.must, traditionalSearchQuery],
									must_not: [...query.bool.must_not],
								},
							},
						],
					},
				};
			} else {
				query = vectorQuery;
			}
		}
		return {
			query,
			parsedQuery: typeof parsedQuery !== 'string' ? parsedQuery : undefined,
		};
	}

	private async createFilters(
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		valueByField: { [key: string]: any } | undefined,
	) {
		if (!valueByField) {
			return [];
		}

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const filters: Record<string, any>[] = [];
		for (const [key, values] of Object.entries(valueByField)) {
			const fieldConfig = this.entityConfig.fields[key];
			if (fieldConfig) {
				const decodedValues = fieldConfig.decodeValues?.(values) ?? values;
				const fieldFilters = await this.filterHandler.create(
					fieldConfig,
					decodedValues,
					this.options,
				);
				filters.push(...fieldFilters);
			}
		}
		return filters;
	}
}
