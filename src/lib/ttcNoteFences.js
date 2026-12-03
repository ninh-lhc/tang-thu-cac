// Gộp các khối TTC và các đoạn inline cần giữ nguyên khi lưu ghi chép.
// Bộ bọc wiki và bộ đồng bộ định dạng dùng cùng vị trí trong Markdown gốc.
// Quét phần văn xuôi riêng để một wiki-link trong query không che mất biên của block.
export function* protectedNoteSegments(text, inlinePattern) {
  const fences = /^[ \t>]*```[ \t]*ttc-(?:query|data)[ \t]*\r?\n[\s\S]*?(?:^[ \t>]*```[^\n]*|(?![\s\S]))/gim;
  let start = 0;
  function* inlineUntil(end) {
    for (const match of text.slice(start, end).matchAll(inlinePattern)) {
      yield { start: start + match.index, text: match[0] };
    }
  }
  for (const fence of text.matchAll(fences)) {
    yield* inlineUntil(fence.index);
    yield { start: fence.index, text: fence[0], fence: true };
    start = fence.index + fence[0].length;
  }
  yield* inlineUntil(text.length);
}
