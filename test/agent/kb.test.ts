/**
 * Help-library drafts: eight explainers, no contribution amounts.
 */
import { readdir, readFile } from 'node:fs';
import path from 'node:path';
import { parseKbMarkdown } from '../../src/agent/kb/ingest';
import { deterministicEmbedding, EMBEDDING_DIMS } from '../../src/agent/kb/embed';

const KB = path.join(__dirname, '../../kb');

const TITLES = [
  'TFSA',
  'RRSP',
  'FHSA',
  'NRE and NRO accounts',
  'How CapitalPulse computes net worth',
  'Profit and loss',
  'Day change',
  'FX conversion',
];

describe('kb drafts', () => {
  it('has the eight approved-topic explainers and no dollar amounts', async () => {
    const files = (await fsReaddir(KB)).filter((name) => name.endsWith('.md')).sort();
    expect(files).toHaveLength(8);
    const titles: string[] = [];
    for (const file of files) {
      const markdown = await fsRead(path.join(KB, file));
      expect(markdown).toContain('Draft — Ankur to approve');
      expect(markdown).not.toMatch(/\$\d/);
      expect(markdown.toLowerCase()).not.toContain('contribution limit');
      const parsed = parseKbMarkdown(file.replace(/\.md$/, ''), markdown);
      titles.push(parsed.title);
      expect(parsed.chunks.length).toBeGreaterThan(0);
    }
    expect(titles.sort()).toEqual([...TITLES].sort());
  });

  it('gives coffee-like text a shared embedding direction', () => {
    const coffee = deterministicEmbedding('coffee');
    const starbucks = deterministicEmbedding('STARBUCKS #1234');
    expect(coffee).toHaveLength(EMBEDDING_DIMS);
    expect(starbucks[0]).toBe(1);
    expect(coffee[0]).toBe(1);
    expect(deterministicEmbedding('salary')[0]).toBe(0);
  });
});

function fsReaddir(dir: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    readdir(dir, (err, names) => (err ? reject(err) : resolve(names)));
  });
}

function fsRead(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    readFile(file, 'utf8', (err, text) => (err ? reject(err) : resolve(text)));
  });
}
