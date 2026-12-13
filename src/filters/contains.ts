import type { FieldConfig } from '../types.js';

import type { Filter } from './types.js';

export class ContainsFilter implements Filter<string[]> {
	async create(fieldConfig: FieldConfig, values: string[]) {
		const resolvedValues = fieldConfig.resolve
			? await fieldConfig.resolve(values)
			: values;

		return resolvedValues.map(value => ({
			wildcard: {
				[fieldConfig.indexField]: {
					value: `*${value.replace(/[\\*?]/g, '\\$&')}*`,
					case_insensitive: true,
				},
			},
		}));
	}
}
