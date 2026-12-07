// Match Python str.split() in ProfileUpdateRequest, including its additional
// control-character whitespace. Count Unicode code points, as Pydantic does.
const nameWhitespace = /[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/gu;

export function normaliseProfileName(value) {
  const name = typeof value === 'string' ? value.replace(nameWhitespace, ' ').replace(/^ | $/g, '') : '';
  if (!name) throw new Error('Enter your name.');
  if (Array.from(name).length > 80) throw new Error('Name cannot exceed 80 characters.');
  return name;
}
