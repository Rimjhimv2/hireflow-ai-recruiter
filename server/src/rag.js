/**
 * Transparent, zero-dependency RAG helper:
 * - Splits uploaded markdown/text documents into readable heading-aware chunks.
 * - Scores chunks against a query using normalized term frequency + phrase matching + section heading boost.
 * - Returns exact citations (document title, filename, chunk index, heading, excerpt).
 */

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does',
  'for', 'from', 'how', 'i', 'in', 'is', 'it', 'me', 'of', 'on', 'or',
  'our', 'the', 'this', 'to', 'we', 'what', 'when', 'where', 'which', 'who',
  'with', 'you', 'your', 'about', 'into', 'they', 'their', 'them', 'if',
]);

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export function chunkDocument(rawText, maxChars = 650) {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const sections = [];
  let currentHeading = 'Overview';
  let buffer = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      if (buffer.join('\n').trim()) {
        sections.push({ heading: currentHeading, text: buffer.join('\n').trim() });
      }
      currentHeading = headingMatch[1].trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  if (buffer.join('\n').trim()) {
    sections.push({ heading: currentHeading, text: buffer.join('\n').trim() });
  }

  const chunks = [];
  for (const section of sections) {
    if (section.text.length <= maxChars) {
      chunks.push({ heading: section.heading, content: section.text });
      continue;
    }

    const paragraphs = section.text.split(/\n{2,}/);
    let currentChunk = '';
    for (const para of paragraphs) {
      if ((currentChunk + '\n\n' + para).trim().length > maxChars && currentChunk) {
        chunks.push({ heading: section.heading, content: currentChunk.trim() });
        currentChunk = para;
      } else {
        currentChunk = currentChunk ? `${currentChunk}\n\n${para}` : para;
      }
    }
    if (currentChunk.trim()) {
      chunks.push({ heading: section.heading, content: currentChunk.trim() });
    }
  }

  return chunks;
}

export function indexDocument(db, { filename, title, content }) {
  const cleanTitle = title?.trim() || filename.replace(/\.[^.]+$/, '');
  const insertDoc = db.prepare(
    'INSERT INTO documents (filename, title, content) VALUES (?, ?, ?)'
  );
  const result = insertDoc.run(filename, cleanTitle, content);
  const documentId = Number(result.lastInsertRowid);

  const chunks = chunkDocument(content);
  const insertChunk = db.prepare(
    'INSERT INTO document_chunks (document_id, chunk_index, heading, content) VALUES (?, ?, ?, ?)'
  );

  chunks.forEach((chunk, index) => {
    insertChunk.run(documentId, index + 1, chunk.heading, chunk.content);
  });

  return {
    id: documentId,
    filename,
    title: cleanTitle,
    chunkCount: chunks.length,
  };
}

export function searchDocuments(db, query, limit = 4) {
  const queryTokens = tokenize(query);
  const normalizedQuery = String(query || '').toLowerCase().trim();
  if (queryTokens.length === 0 && !normalizedQuery) {
    return [];
  }

  const rows = db
    .prepare(
      `SELECT dc.id, dc.document_id, dc.chunk_index, dc.heading, dc.content,
              d.filename, d.title
       FROM document_chunks dc
       JOIN documents d ON d.id = dc.document_id`
    )
    .all();

  const scored = rows
    .map((row) => {
      const headingLower = row.heading.toLowerCase();
      const contentLower = row.content.toLowerCase();
      const headingTokens = new Set(tokenize(row.heading));
      const contentTokens = tokenize(row.content);
      const contentFreq = new Map();
      for (const tok of contentTokens) {
        contentFreq.set(tok, (contentFreq.get(tok) || 0) + 1);
      }

      let score = 0;
      let matchedTerms = 0;
      for (const qToken of queryTokens) {
        const freq = contentFreq.get(qToken) || 0;
        const inHeading = headingTokens.has(qToken);
        if (freq > 0 || inHeading) {
          matchedTerms += 1;
          score += Math.min(freq, 4) * 2 + (inHeading ? 4 : 0);
        } else {
          // Prefix/substring match for partial words (e.g. "relocat" -> "relocation")
          const partialHit = contentTokens.some(
            (t) => t.startsWith(qToken) || qToken.startsWith(t)
          );
          if (partialHit) {
            matchedTerms += 0.5;
            score += 1;
          }
        }
      }

      if (normalizedQuery.length > 4 && contentLower.includes(normalizedQuery)) {
        score += 6;
      }
      if (normalizedQuery.length > 4 && headingLower.includes(normalizedQuery)) {
        score += 6;
      }

      return {
        ...row,
        score,
        matchedTerms,
        citation: `[Doc: ${row.filename} | Section: "${row.heading}" | Chunk #${row.chunk_index}]`,
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.matchedTerms - a.matchedTerms)
    .slice(0, limit);

  return scored;
}
