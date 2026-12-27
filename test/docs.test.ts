import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { methodology } from '../shared/methodology.ts';
import { templates } from '../server/copy/templates.ts';

/**
 * The documents describe the running code: every parameter with its value, every template
 * code family and context, and the current version. A change to one without the other fails here.
 */

const read = (path: string) => readFileSync(path, 'utf8');
const methodologyDoc = read('docs/METHODOLOGY.md');
const textDoc = read('docs/GENERATED_TEXT.md');

/** Rows of the first Markdown table after a heading, as arrays of trimmed cells. */
function table(doc: string, heading: string) {
  const start = doc.indexOf(`\n${heading}\n`);
  if (start < 0) throw new Error(`No heading ${heading}`);
  const lines = doc.slice(start + heading.length + 2).split('\n');
  const first = lines.findIndex((line) => line.startsWith('|'));
  const rows: string[][] = [];
  for (const line of lines.slice(first)) {
    if (!line.startsWith('|')) break;
    rows.push(line.slice(1, -1).split(' | ').map((cell) => cell.trim()));
  }
  return rows.slice(2);
}
const codes = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

/** Every leaf of `methodology` as a dotted key, for example `signals.turnover`. */
function leaves(value: object, prefix = ''): [string, unknown][] {
  return Object.entries(value).flatMap(([key, item]) => (
    item && typeof item === 'object' && !Array.isArray(item) && !(item instanceof RegExp)
      ? leaves(item, `${prefix}${key}.`) : [[`${prefix}${key}`, item] as [string, unknown]]));
}

describe('Methodology Parameters table', () => {
  const rows = [...table(methodologyDoc, '## Parameters'), ...table(methodologyDoc, '### Collection and display limits')];
  const documented = new Map<string, string>();
  for (const [, keyCell, valueCell] of rows) for (const key of codes(keyCell)) documented.set(key, valueCell);

  it('documents every parameter in shared/methodology.ts', () => {
    const missing = leaves(methodology).map(([key]) => key)
      .filter((key) => key !== 'version' && !documented.has(key) && !documented.has(key.split('.')[0]));
    expect(missing).toEqual([]);
  });

  it('documents no parameter the code does not have', () => {
    const known = new Set(leaves(methodology).flatMap(([key]) => [key, key.split('.')[0]]));
    expect([...documented.keys()].filter((key) => !known.has(key))).toEqual([]);
  });

  it('prints the value the code uses', () => {
    // A row may list several keys; its value cell lists their numbers in the same order.
    for (const [, keyCell, valueCell] of rows) {
      const keys = codes(keyCell).filter((key) => typeof leaves(methodology).find(([leaf]) => leaf === key)?.[1] === 'number');
      if (!keys.length) continue;
      const numbers = [...valueCell.replace(/(\d),(\d)/g, '$1$2').matchAll(/\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
      const values = keys.map((key) => leaves(methodology).find(([leaf]) => leaf === key)![1] as number);
      for (const value of values) {
        const shown = numbers.some((number) => number === value || Math.abs(number / 100 - value) < 1e-9);
        expect(shown, `${keys.join(', ')}: ${valueCell} should show ${value}`).toBe(true);
      }
    }
  });
});

describe('Methodology version', () => {
  it('At a glance names the version in shared/methodology.ts', () => {
    const row = table(methodologyDoc, '## At a glance').find(([label]) => label === 'Version');
    expect(row?.[1]).toContain(`\`${methodology.version}\``);
  });

  it('Version history has a line for the current version', () => {
    expect(table(methodologyDoc, '## Version history').some((row) => row[1] === methodology.version)).toBe(true);
  });
});

describe('Text generation tables', () => {
  it('every template code belongs to a documented code family', () => {
    const families = table(textDoc, '## Code families').flatMap(([cell]) => codes(cell));
    const orphans = [...new Set(templates.map((template) => template.code))]
      .filter((code) => !families.some((family) => (family.endsWith('_') ? code.startsWith(family) : code === family)));
    expect(orphans).toEqual([]);
  });

  it('every template context is listed in the context index', () => {
    const listed = table(textDoc, '### Context index').flatMap(([cell]) => codes(cell));
    const unlisted = [...new Set(templates.map((template) => template.context))]
      .filter((context) => !listed.some((item) => item === context || (item.endsWith('*') && context.startsWith(item.slice(0, -1)))));
    expect(unlisted).toEqual([]);
  });

  it('every Zombie signal has a row with its parameter and its evidence template', () => {
    const rows = table(methodologyDoc, '## Zombie Detector');
    for (const key of Object.keys(methodology.signals)) {
      const row = rows.find((cells) => cells[2].includes(`signals.${key}`));
      expect(row, key).toBeDefined();
      const evidence = codes(row![3])[0];
      expect(templates.some((template) => template.code === evidence && template.context === 'signal'), evidence).toBe(true);
    }
    expect(rows.length).toBe(methodology.signalCount);
  });
});

it('Version history lists versions oldest first', () => {
  const versions = table(methodologyDoc, '## Version history').map((row) => row[1].slice(1).split('.').map(Number));
  const order = versions.map(([major, minor = -1]) => major * 1000 + minor);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

describe('Math spec', () => {
  const rows = read('docs/MATH_SPEC.md').split('\n').filter((line) => line.startsWith('| <a id='));
  const file = (cell: string) => /\]\(\.\.\/([^)]+)\)/.exec(cell)?.[1];

  it('links every result to its code and to a test', () => {
    const ids = rows.map((row) => /<a id="([^"]+)">/.exec(row)![1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of rows) {
      const [, , , code, test] = row.slice(1, -1).split(' | ');
      expect(existsSync(file(code) ?? ''), row).toBe(true);
      expect(file(test), row).toMatch(/^test\/.+\.test\.tsx?$/);
      expect(existsSync(file(test)!), row).toBe(true);
    }
  });
});

it('documentation links open an existing file and heading', () => {
  const files = [...readdirSync('docs').filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`), 'README.md', 'AGENTS.md'];
  const slug = (heading: string) => heading.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-');
  const anchors = (path: string) => new Set([
    ...[...read(path).matchAll(/^#+ (.*)$/gm)].map((match) => slug(match[1])), ...[...read(path).matchAll(/id="([^"]+)"/g)].map((match) => match[1])]);
  const broken = files.flatMap((path) => [...read(path).matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1])
    .filter((url) => !/^(https?|mailto):/.test(url))
    .filter((url) => {
      const [name, anchor] = url.split('#');
      const target = name ? join(dirname(path), name) : path;
      return !existsSync(target) || (!!anchor && target.endsWith('.md') && !anchors(target).has(anchor));
    }).map((url) => `${path}: ${url}`));
  expect(broken).toEqual([]);
});
