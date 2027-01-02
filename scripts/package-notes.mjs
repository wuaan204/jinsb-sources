const summaryLimit = 165;
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

function summarize(value) {
  if (typeof value !== "string") return "";
  const firstParagraph = value.trim().split(/\r?\n/).find((line) => line.trim()) ?? "";
  const text = firstParagraph.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  if (text.length <= summaryLimit) return text;
  const firstSentence = sentences.segment(text)[Symbol.iterator]().next().value.segment.trim();
  if (firstSentence.length >= 35 && firstSentence.length <= summaryLimit) return firstSentence;
  const excerpt = text.slice(0, summaryLimit);
  const wordEnd = excerpt.lastIndexOf(" ");
  return (wordEnd > summaryLimit / 2 ? excerpt.slice(0, wordEnd) : excerpt).replace(/[,;:]$/, "") + "…";
}

export function packageNote(description, curated, saved) {
  const original = typeof description === "string" ? description.trim() : "";
  const translations = typeof description === "object" && description !== null ? description : {};
  // The John Herry catalog starts with Vietnamese and marks the English and Chinese blocks.
  const [intro, english] = original.split(/^\s*(?:🇬🇧\s*)?EN\s*:\s*/mu, 2);
  const vietnamese = intro.match(/^Tác giả:[^\r\n]*?\s+—\s+([\s\S]+)/u)?.[1];
  const en = summarize(translations.en) || (vietnamese ? summarize(english) : "") || curated?.en;
  const vi = summarize(translations.vi) || (english ? summarize(vietnamese) : "") || curated?.vi;
  if (en && vi) return { en, vi };

  const source = summarize(original);
  if (!source && !en && !vi) return saved;
  return { ...(en && { en }), ...(vi && { vi }), ...(source && { source }) };
}
