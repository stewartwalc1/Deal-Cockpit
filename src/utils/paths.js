// Read and write a value by dotted path ("commercial_hints.contract_term").
// Writes are immutable: every object along the path is copied, so React state
// and the stored deal never share a mutated reference.

export function getPath(obj, path) {
  return path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), obj);
}

export function setPath(obj, path, value) {
  const [key, ...rest] = path.split('.');
  const base = obj && typeof obj === 'object' ? obj : {};
  if (rest.length === 0) return { ...base, [key]: value };
  return { ...base, [key]: setPath(base[key], rest.join('.'), value) };
}
