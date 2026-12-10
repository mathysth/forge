import { describe, expect, it } from 'vitest';
import { frontMatter } from '../src/lib/markdown';

describe('frontMatter', () => {
  it('reads the fields of a SKILL.md header and the body after it', () => {
    const { meta, body } = frontMatter('---\nname: retro\ndescription: "Find out why"\nargument-hint: \'<mr>\'\n---\n# Title\n');
    expect(meta).toEqual({ name: 'retro', description: 'Find out why', 'argument-hint': '<mr>' });
    expect(body).toBe('# Title\n');
  });

  it('joins folded lines and strips block markers', () => {
    expect(frontMatter('---\ndescription: >-\n  first\n  second\n---\n').meta.description).toBe('first second');
  });

  it('returns the whole text when there is no header, without carriage returns', () => {
    expect(frontMatter('# Only\r\ntext')).toEqual({ meta: {}, body: '# Only\ntext' });
  });
});
