export function tokenize(text) {
  const stopWords = new Set(["the", "is", "and", "of", "to", "in"]); // Add more stop words as needed
  return text
    .toLowerCase()
    .match(/\b\w+\b/g)
    .filter(word => !stopWords.has(word)); // Filter out stop words
}

export function build_inverted_index(documents) {
  const index = {};
  const docFrequency = {}; // Tracks document frequency for each term

  documents.forEach(([docId, text]) => {
    const tokens = tokenize(text);
    const uniqueTokens = new Set(tokens);

    uniqueTokens.forEach(word => {
      if (!index[word]) index[word] = {};
      if (!index[word][docId]) index[word][docId] = new Set();
    });

    tokens.forEach((word, position) => {
      index[word][docId].add(position); // Store positions as a set for unique entries
    });

    uniqueTokens.forEach(word => {
      docFrequency[word] = (docFrequency[word] || 0) + 1;
    });
  });

  return { index, docFrequency, totalDocs: documents.length };
}

export function search(indexObj, query) {
  const { index } = indexObj;
  const tokens = tokenize(query);
  const result = {};

  tokens.forEach((token) => {
    if (index[token]) {
      Object.entries(index[token]).forEach(([docId, positions]) => {
        if (!result[docId]) result[docId] = [];
        result[docId].push(...positions); // Concatenate positions
      });
    }
  });

  return result;
}

export function rank_results(searchResults, indexObj) {
  const { docFrequency, totalDocs } = indexObj;
  const scores = {};

  Object.entries(searchResults).forEach(([docId, positions]) => {
    const termFrequency = positions.length;
    const idfScore = positions.map(term => {
      const docFreq = docFrequency[term] || 1; // Avoid division by zero
      return Math.log(totalDocs / docFreq); // IDF formula
    }).reduce((a, b) => a + b, 0);

    scores[docId] = termFrequency * idfScore; // TF-IDF score
  });

  return Object.entries(scores)
    .sort((a, b) => b[1] - a[1]) // Sort by score in descending order
    .map(([docId]) => docId);     // Return sorted document IDs
}
