import { diffLines } from 'diff';

export function lineDiff(before = '', after = '') {
  const rows = [];
  for (const part of diffLines(String(before), String(after))) {
    const lines = part.value.split('\n');
    if (lines.length && lines.at(-1) === '') lines.pop();
    for (const text of lines) {
      rows.push({ type: part.added ? 'add' : part.removed ? 'remove' : 'same', text });
    }
  }
  return rows;
}
