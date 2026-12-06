import fs from 'node:fs';
import path from 'node:path';

export function createProjectSchemaCache(parseProjectProperties, limit = 32) {
  const cache = new Map();
  return (projectJsonPath, lang) => {
    if (typeof projectJsonPath !== 'string' || !projectJsonPath.trim()) {
      return parseProjectProperties(projectJsonPath, { lang });
    }
    const projectPath = path.resolve(projectJsonPath);
    let stat;
    try {
      stat = fs.lstatSync(projectPath);
      if (stat.isSymbolicLink() || !stat.isFile()) return parseProjectProperties(projectJsonPath, { lang });
    } catch {
      return parseProjectProperties(projectJsonPath, { lang });
    }
    const key = `${projectPath}|${lang}`;
    const cached = cache.get(key);
    if (cached?.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      cache.delete(key);
      cache.set(key, cached);
      return cached.parsed;
    }
    const parsed = parseProjectProperties(projectJsonPath, { lang });
    cache.delete(key);
    cache.set(key, { mtimeMs: stat.mtimeMs, size: stat.size, parsed });
    while (cache.size > limit) cache.delete(cache.keys().next().value);
    return parsed;
  };
}
