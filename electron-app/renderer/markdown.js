(function () {
  const { Marked } = globalThis.misNotasMarked;
  const markdownTokens = new Set([
    'heading', 'blockquote', 'list', 'table', 'hr', 'code',
    'strong', 'em', 'del', 'codespan', 'image', 'br'
  ]);
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = (text) => text.replace(/[&<>"']/g, (character) => entities[character]);

  function webUrl(value) {
    if (!/^https?:\/\//i.test(value)) return '';
    try {
      return new URL(value).href;
    } catch {
      return '';
    }
  }

  function renderLink(url, label, title) {
    if (!url) return label;
    const tooltip = title ? ` title="${escapeHtml(title)}"` : '';
    return `<a class="note-link" data-external="true" href="${escapeHtml(url)}"${tooltip}>${label}</a>`;
  }

  const parser = new Marked({
    renderer: {
      html({ text }) {
        return escapeHtml(text);
      },
      text(token) {
        // Marked leaves text inside raw HTML blocks unescaped by default.
        return token.escaped ? escapeHtml(token.text) : false;
      },
      link({ href, title, tokens }) {
        return renderLink(webUrl(href), this.parser.parseInline(tokens), title);
      },
      image({ href, text, title }) {
        if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+=*$/i.test(href)) {
          return `<img class="note-image" src="${href}" alt="${escapeHtml(text)}">`;
        }
        return renderLink(webUrl(href), escapeHtml(text || 'Imagen'), title);
      }
    }
  });

  function renderPastedMarkdown(text) {
    const tokens = parser.lexer(text);
    let hasMarkdown = false;
    parser.walkTokens(tokens, (token) => {
      // Bare URLs are also recognized by Marked. The editor already handles them.
      if (markdownTokens.has(token.type) || (token.type === 'link' && /^[\[<]/.test(token.raw))) {
        hasMarkdown = true;
      }
    });
    if (!hasMarkdown) return '';

    const blocks = tokens.filter(({ type }) => type !== 'space');
    if (blocks.length === 1 && blocks[0].type === 'paragraph') {
      return parser.Parser.parseInline(blocks[0].tokens, parser.defaults);
    }
    return parser.parser(tokens).trim();
  }

  globalThis.renderPastedMarkdown = renderPastedMarkdown;
})();
