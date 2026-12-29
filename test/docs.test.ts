import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { methodology } from '../shared/methodology.ts';

/** Two documents: why the number holds, and where it comes from. These checks fail when a folder, the version or a link goes stale. */

const read = (path: string) => readFileSync(path, 'utf8');
const architecture = read('docs/ARCHITECTURE.md');
const documents = ['README.md', 'AGENTS.md', ...readdirSync('docs').filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)];
const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? files(`${directory}/${entry.name}`) : [`${directory}/${entry.name}`]));
const source = ['api', 'server', 'shared', 'web/src', 'scripts', 'test'].flatMap(files).filter((path) => /\.(tsx?|mjs|css)$/.test(path));
const linksOf = (text: string) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
const slug = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-');
const anchors = (path: string) => new Set([...read(path).matchAll(/^#+ (.*)$/gm)].map((match) => slug(match[1])));

it('keeps two documents: accuracy and architecture', () => {
  expect(documents.slice(2).sort()).toEqual(['docs/ACCURACY.md', 'docs/ARCHITECTURE.md']);
});

it('the file map has a row for every folder with code', () => {
  const map = architecture.slice(architecture.indexOf('\n## File map\n'));
  const listed = new Set(linksOf(map).map((url) => join('docs', url)));
  expect([...new Set(source.map((path) => dirname(path)))].filter((folder) => folder !== 'web/src' && !listed.has(folder))).toEqual([]);
});

it('Accuracy names the version in shared/methodology.ts', () => {
  expect(read('docs/ACCURACY.md')).toContain(`Version \`${methodology.version}\``);
});

/** Files fixed by hash until the check on later sales is scored. Their comments still name the old sections; correct them then. */
const fixed = existsSync('validation/forward/result.json') ? [] : Object.keys(JSON.parse(read('validation/forward/plan.json')).hashes);

it('links open an existing file and heading', () => {
  const missing = (target: string, anchor?: string) => !existsSync(target) || (!!anchor && target.endsWith('.md') && !anchors(target).has(anchor));
  const inDocuments = documents.flatMap((path) => linksOf(read(path)).filter((url) => !/^(https?|mailto):/.test(url)).filter((url) => {
    const [name, anchor] = url.split('#');
    return missing(name ? join(dirname(path), name) : path, anchor);
  }).map((url) => `${path}: ${url}`));
  const inCode = source.filter((path) => path !== 'test/docs.test.ts' && !fixed.includes(path)).flatMap((path) => [...read(path).matchAll(/(?<![\w/])docs\/(\w+\.md)(?:#([\w-]+))?/g)]
    .filter((match) => missing(`docs/${match[1]}`, match[2])).map((match) => `${path}: ${match[0]}`));
  expect([...inDocuments, ...inCode]).toEqual([]);
});
