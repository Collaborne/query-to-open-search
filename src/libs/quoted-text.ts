/**
 * The library "search-query-parser" removes the quotes from the text. So, we need to process
 * this ourselves.
 *
 * @see https://github.com/nepsilon/search-query-parser/issues/25
 */
export function getQuotedTexts(text: string) {
	if (!text) {
		return [];
	}

	// Find quoted text (but ignore if it's the value of a keyword query)
	const regex = /"((?:[^"\\]|\\.)*)"/g;
	const matches = text.matchAll(regex);

	const quotedTexts: string[] = [];

	for (const match of matches) {
		if (/\w:$/.test(text.slice(0, match.index))) {
			continue;
		}

		const quotedText = match[1].replace(/\\"/g, '"');
		if (quotedText.length === 0) {
			continue;
		}
		quotedTexts.push(quotedText);
	}
	return quotedTexts;
}
