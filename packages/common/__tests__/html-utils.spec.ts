import { htmlToPlainText, stripHtmlTags } from '@ever-jobs/common';

// Spec 10059 — elements that hold code, markup or a fallback, never posting text.
const NON_CONTENT_SAMPLE =
  '<p>Hi</p><svg><title>Logo</title><path d="M0"/></svg><style>.a{}</style><script>x=1</script>' +
  '<noscript>nojs</noscript><template>t</template><p>End</p>';

describe('stripHtmlTags drops non-content elements (Spec 10059)', () => {
  it('drops script, style, svg, noscript and template with their contents', () => {
    expect(stripHtmlTags(NON_CONTENT_SAMPLE)).toBe('HiEnd');
  });

  it('matches the tag name in any case', () => {
    expect(stripHtmlTags('<SCRIPT>x</SCRIPT>a')).toBe('a');
  });

  it('treats a self-closing svg as a plain tag', () => {
    expect(stripHtmlTags('<svg/>keep<svg><title>t</title></svg>')).toBe('keep');
  });

  it('keeps the text after an opener that has no closer', () => {
    expect(stripHtmlTags('<script>no closer')).toBe('no closer');
  });

  it('keeps a custom element whose name starts with svg', () => {
    expect(stripHtmlTags('<svg-icon>Apply</svg-icon> now<svg>x</svg>')).toBe('Apply now');
  });

  it('keeps the text after the closer when the input holds a dotted capital I', () => {
    // 'İ'.toLowerCase() is two code units, which shifted every index after it.
    expect(stripHtmlTags('İstanbul İş<svg><title>t</title></svg>ABCDEF')).toBe('İstanbul İşABCDEF');
    expect(stripHtmlTags('x<script>İİİ</script>ABCDEF')).toBe('xABCDEF');
  });

  it('keeps the text after a closer that has no >, as before', () => {
    expect(stripHtmlTags('a<script>x</script and the rest')).toBe('ax</script and the rest');
  });

  it('strips ordinary tags as before', () => {
    expect(stripHtmlTags('<b>a</b>')).toBe('a');
  });

  it('stays linear when many openers have no closer', () => {
    const started = Date.now();
    expect(stripHtmlTags('<script>'.repeat(100_000))).toBe('');
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe('htmlToPlainText drops non-content elements (Spec 10059)', () => {
  it('drops them and keeps the block breaks', () => {
    expect(htmlToPlainText(NON_CONTENT_SAMPLE)).toBe('Hi\nEnd');
  });
});
