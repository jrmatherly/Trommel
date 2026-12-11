/**
 * HTML utility functions for ATS scrapers that return HTML descriptions.
 */
import { decodeHTMLStrict } from 'entities';

import { NON_CONTENT_ELEMENTS } from './non-content-elements';

/** One decoding pass; `&nbsp;` stays a plain space, as before 0.9.0, so descriptions keep their bytes. */
const decodePass = (text: string): string => decodeHTMLStrict(text.replace(/&nbsp;/gi, ' '));

/**
 * Decode HTML entities with the full HTML table and every code point
 * (Spec 10034). Runs until the text stops changing, at most twice: Greenhouse
 * escapes its content once more than the page, so `&amp;rsquo;` must become
 * `’`, as it did before; a third level stays as text.
 */
export function decodeHtmlEntities(html: string): string {
  const once = decodePass(html);
  return once === html ? once : decodePass(once);
}

/**
 * Decode HTML entities exactly once, for text escaped by one known layer, such
 * as HTML inside an RSS `<description>` (Spec 10060). Entities the page itself
 * escaped (`&lt;T&gt;`) stay escaped for the HTML converters to read as text.
 */
export function decodeHtmlEntitiesOnce(text: string): string {
  return decodePass(text);
}

/** An opening tag of a non-content element; the lookahead keeps `<svg-icon>` out. */
const NON_CONTENT_OPENER = new RegExp(`<(${NON_CONTENT_ELEMENTS.join('|')})(?=[\\s/>])[^>]*>`, 'gi');

/** Index of the `</name` that closes an element, or -1. `lower` is the lower-cased text. */
function findCloser(lower: string, name: string, from: number): number {
  for (let at = lower.indexOf(`</${name}`, from); at !== -1; at = lower.indexOf(`</${name}`, at + 1)) {
    if (/[\s>]/.test(lower.charAt(at + name.length + 2))) return at;
  }
  return -1;
}

/**
 * Remove each non-content element with its contents (Spec 10059). One pass:
 * once a name has no closer left, its later openers are not searched again,
 * and they fall to the plain tag strip with the text after them kept.
 * shortcut: the first closer ends an element, so the tail of a same-name
 * nested element (`<svg><svg></svg>x</svg>`) stays; nest-count if one turns up.
 */
function removeNonContentElements(html: string): string {
  // ASCII only: a full toLowerCase() can change the length ('İ' becomes two code units) and shift every index.
  const lower = html.replace(/[A-Z]+/g, (run) => run.toLowerCase());
  const unclosed = new Set<string>();
  let out = '';
  let from = 0;
  for (const match of html.matchAll(NON_CONTENT_OPENER)) {
    const name = match[1].toLowerCase();
    if (match.index < from || match[0].endsWith('/>') || unclosed.has(name)) continue;
    const closer = findCloser(lower, name, match.index + match[0].length);
    const closerEnd = closer === -1 ? -1 : lower.indexOf('>', closer);
    if (closerEnd === -1) {
      unclosed.add(name);
      continue;
    }
    out += html.slice(from, match.index);
    from = closerEnd + 1;
  }
  return out + html.slice(from);
}

/**
 * Strip all HTML tags from a string, returning raw text. Script, style, svg,
 * noscript and template elements go with their contents (Spec 10059).
 */
export function stripHtmlTags(html: string): string {
  return removeNonContentElements(html).replace(/<[^>]*>/g, '');
}

/**
 * Convert Markdown to plain text: headings, emphasis, inline code, block
 * quotes and horizontal rules lose their markers, links and images keep their
 * text, list items keep a "- " bullet. HTML embedded in the Markdown is
 * converted with {@link htmlToPlainText}. Never throws.
 */
export function markdownToPlainText(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, '\n');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1'); // images -> alt text
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'); // links -> link text
  text = text.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, ''); // ATX headings
  text = text.replace(/^[ \t]{0,3}(?:[-*_][ \t]*){3,}$/gm, ''); // horizontal rules
  text = text.replace(/^[ \t]{0,3}>[ \t]?/gm, ''); // block quotes
  text = text.replace(/^([ \t]*)[*+-][ \t]+/gm, '$1- '); // list bullets
  text = text.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2'); // strong
  text = text.replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1$2'); // *em*
  text = text.replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2'); // _em_
  text = text.replace(/`([^`\n]+)`/g, '$1'); // inline code
  if (/<[a-z/!][^>]*>/i.test(text)) text = htmlToPlainText(text);
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Convert HTML to clean plain text.
 * Handles block elements (p, div, br, li, h1-h6) with line breaks,
 * strips remaining tags, decodes entities, and normalizes whitespace.
 */
export function htmlToPlainText(html: string): string {
  let text = html;

  // Replace <br> variants with newline
  text = text.replace(/<br\s*\/?>/gi, '\n');

  // Replace block-level closing tags with newline
  text = text.replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote|section|article|header|footer)>/gi, '\n');

  // Replace <li> opening tags with bullet point
  text = text.replace(/<li[^>]*>/gi, '• ');

  // Strip all remaining HTML tags
  text = stripHtmlTags(text);

  // Decode HTML entities
  text = decodeHtmlEntities(text);

  // Normalize whitespace: collapse runs of spaces/tabs on same line
  text = text.replace(/[ \t]+/g, ' ');

  // Collapse more than 2 consecutive newlines into 2
  text = text.replace(/\n{3,}/g, '\n\n');

  // Trim leading/trailing whitespace from each line
  text = text
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();

  return text;
}
