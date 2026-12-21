(function () {
  const languages = [
    ['auto', 'Auto'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['python', 'Python'],
    ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['sql', 'SQL'], ['bash', 'Bash'], ['plain', 'Texto plano']
  ];
  const keywordSets = {
    javascript: 'const let var function return if else for while do switch case break continue new class extends import from export async await try catch throw typeof in of true false null undefined this',
    typescript: 'const let var function return if else for while do switch case break continue new class extends import from export async await try catch throw interface type enum public private readonly true false null undefined this',
    python: 'def return if elif else for while in import from as class try except finally raise with lambda yield async await True False None and or not is',
    sql: 'SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE ALTER DROP JOIN LEFT RIGHT INNER OUTER ON AS AND OR NOT NULL GROUP BY ORDER HAVING LIMIT OFFSET',
    bash: 'if then else fi for in do done case esac function export local source return true false',
    json: 'true false null'
  };
  const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  const languageLabel = (language) => languages.find(([value]) => value === language)?.[1] || 'Auto';
  const detectLanguage = (source) => {
    if (/<[a-z][\s\S]*?>/i.test(source)) return 'html';
    if (/(^|\n)\s*(def |from |import |print\(|if __name__)/.test(source)) return 'python';
    if (/\b(SELECT|INSERT\s+INTO|UPDATE|CREATE\s+TABLE|DELETE\s+FROM)\b/i.test(source)) return 'sql';
    if (/^\s*[\[{]/.test(source) && /[\]}]\s*$/.test(source)) return 'json';
    if (/(^|\n)\s*(npm |yarn |pnpm |git |curl |#!\/bin|export )/.test(source)) return 'bash';
    if (/\b(interface|type|enum)\b|:\s*(string|number|boolean)\b/.test(source)) return 'typescript';
    if (/\b(const|let|var|function|console\.log|=>)\b/.test(source)) return 'javascript';
    if (/[.#][\w-]+\s*\{|--[\w-]+\s*:/.test(source)) return 'css';
    return 'plain';
  };
  const isWord = (char) => /[A-Za-z0-9_$]/.test(char || '');
  function highlight(source, requestedLanguage) {
    const language = requestedLanguage === 'auto' ? detectLanguage(source) : requestedLanguage;
    const keywords = new Set((keywordSets[language] || '').split(/\s+/).filter(Boolean).map((word) => language === 'sql' ? word.toUpperCase() : word));
    let output = '';
    let index = 0;
    while (index < source.length) {
      const start = index;
      const current = source[index];
      const next = source[index + 1];
      if ((current === '/' && next === '/') || (current === '#' && language !== 'json') || (current === '-' && next === '-')) {
        index += current === '-' ? 2 : 1;
        while (index < source.length && source[index] !== '\n') index += 1;
        output += `<span class="code-token-comment">${esc(source.slice(start, index))}</span>`;
        continue;
      }
      if (current === '/' && next === '*') {
        index += 2;
        while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1;
        index = Math.min(source.length, index + 2);
        output += `<span class="code-token-comment">${esc(source.slice(start, index))}</span>`;
        continue;
      }
      if (current === '"' || current === "'" || current === '`') {
        const quote = current;
        index += 1;
        while (index < source.length) {
          if (source[index] === '\\') { index += 2; continue; }
          if (source[index] === quote) { index += 1; break; }
          index += 1;
        }
        output += `<span class="code-token-string">${esc(source.slice(start, index))}</span>`;
        continue;
      }
      if (/\d/.test(current) && !isWord(source[index - 1])) {
        index += 1;
        while (index < source.length && /[\d._]/.test(source[index])) index += 1;
        output += `<span class="code-token-number">${esc(source.slice(start, index))}</span>`;
        continue;
      }
      if (isWord(current) && !/\d/.test(current)) {
        index += 1;
        while (index < source.length && isWord(source[index])) index += 1;
        const word = source.slice(start, index);
        const key = language === 'sql' ? word.toUpperCase() : word;
        const after = source.slice(index).match(/^\s*\(/);
        const tokenClass = keywords.has(key) ? 'code-token-keyword' : after ? 'code-token-function' : '';
        output += tokenClass ? `<span class="${tokenClass}">${esc(word)}</span>` : esc(word);
        continue;
      }
      output += esc(current);
      index += 1;
    }
    if (!output) output = ' ';
    return output;
  }
  function currentSource(shell) { return shell.dataset.code || shell.querySelector('.code-input')?.value || ''; }
  function updateVisuals(shell) {
    const source = currentSource(shell);
    const language = shell.dataset.language || 'auto';
    const input = shell.querySelector('.code-input');
    const highlightLayer = shell.querySelector('.code-highlight');
    const gutter = shell.querySelector('.code-gutter');
    if (input && input.value !== source) input.value = source;
    if (highlightLayer) highlightLayer.innerHTML = highlight(source, language);
    if (gutter) gutter.innerHTML = source.split('\n').map((_, index) => index + 1).join('<br>');
    const languageLabelNode = shell.querySelector('.code-language-label');
    if (languageLabelNode) languageLabelNode.textContent = language === 'auto' ? `Auto · ${languageLabel(detectLanguage(source))}` : languageLabel(language);
    shell.classList.toggle('is-collapsed', shell.dataset.collapsed === 'true');
    const collapseButton = shell.querySelector('[data-code-collapse]');
    if (collapseButton) collapseButton.innerHTML = `<span class="material-symbols-rounded">${shell.dataset.collapsed === 'true' ? 'unfold_more' : 'unfold_less'}</span>`;
  }
  function notifyBody(shell) { const body = shell.closest('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); }
  function wireShell(shell) {
    if (shell.dataset.wired === 'true') { updateVisuals(shell); return; }
    shell.dataset.wired = 'true';
    const body = shell.closest('#note-body');
    const input = shell.querySelector('.code-input');
    const name = shell.querySelector('.code-name');
    const select = shell.querySelector('.code-language');
    const copy = shell.querySelector('[data-code-copy]');
    const collapse = shell.querySelector('[data-code-collapse]');
    if (input) {
      input.value = currentSource(shell);
      input.addEventListener('input', () => { shell.dataset.code = input.value; updateVisuals(shell); notifyBody(shell); });
      input.addEventListener('scroll', () => { const layer = shell.querySelector('.code-highlight'); const gutter = shell.querySelector('.code-gutter'); if (layer) { layer.scrollTop = input.scrollTop; layer.scrollLeft = input.scrollLeft; } if (gutter) gutter.scrollTop = input.scrollTop; });
      input.addEventListener('focus', () => shell.classList.add('is-editing'));
      input.addEventListener('blur', () => shell.classList.remove('is-editing'));
    }
    if (name) { name.value = shell.dataset.fileName || ''; name.addEventListener('input', () => { shell.dataset.fileName = name.value; notifyBody(shell); }); }
    if (select) { select.value = shell.dataset.language || 'auto'; select.addEventListener('change', () => { shell.dataset.language = select.value; updateVisuals(shell); notifyBody(shell); }); }
    if (copy) copy.addEventListener('click', async (event) => { event.preventDefault(); event.stopPropagation(); const source = currentSource(shell); try { await navigator.clipboard.writeText(source); showToast('Código copiado'); } catch { const helper = document.createElement('textarea'); helper.value = source; helper.style.position = 'fixed'; helper.style.opacity = '0'; document.body.appendChild(helper); helper.select(); document.execCommand('copy'); helper.remove(); showToast('Código copiado'); } });
    if (collapse) collapse.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); shell.dataset.collapsed = shell.dataset.collapsed === 'true' ? 'false' : 'true'; updateVisuals(shell); notifyBody(shell); });
    updateVisuals(shell);
  }
  function makeShell(source = '', fileName = '', language = 'auto') {
    const shell = document.createElement('section');
    shell.className = 'note-code-shell'; shell.contentEditable = 'false'; shell.dataset.code = source; shell.dataset.fileName = fileName; shell.dataset.language = language; shell.dataset.collapsed = 'false';
    const header = document.createElement('header'); header.className = 'code-shell-header';
    header.innerHTML = '<span class="code-dots"><i></i><i></i><i></i></span><input class="code-name" type="text" placeholder="nombre-del-archivo.js" spellcheck="false"><span class="code-language-label"></span><select class="code-language" aria-label="Lenguaje del código"></select><button type="button" class="code-shell-button" data-code-copy title="Copiar código"><span class="material-symbols-rounded">content_copy</span></button><button type="button" class="code-shell-button" data-code-collapse title="Plegar bloque"><span class="material-symbols-rounded">unfold_less</span></button>';
    const select = header.querySelector('.code-language'); languages.forEach(([value, label]) => { const option = document.createElement('option'); option.value = value; option.textContent = label; select.appendChild(option); });
    const content = document.createElement('div'); content.className = 'code-shell-content';
    const gutter = document.createElement('div'); gutter.className = 'code-gutter';
    const pane = document.createElement('div'); pane.className = 'code-pane';
    const highlightLayer = document.createElement('pre'); highlightLayer.className = 'code-highlight'; highlightLayer.setAttribute('aria-hidden', 'true');
    const input = document.createElement('textarea'); input.className = 'code-input'; input.spellcheck = false; input.setAttribute('aria-label', 'Código');
    pane.append(highlightLayer, input); content.append(gutter, pane); shell.append(header, content); return shell;
  }
  function decorateBlocks() {
    const body = document.querySelector('#note-body'); if (!body) return;
    body.querySelectorAll('pre.note-code-block').forEach((pre) => { if (pre.closest('.note-code-shell')) return; const shell = makeShell(pre.textContent, pre.dataset.fileName || '', pre.dataset.language || 'auto'); pre.replaceWith(shell); });
    body.querySelectorAll('.note-code-shell').forEach(wireShell);
  }
  function addTool() { const tools = document.querySelector('.format-tools'); if (!tools) return; const link = tools.querySelector('[data-editor-action="link"]'); const existing = tools.querySelector('[data-editor-action="code"]'); if (existing) { if (link && existing !== link.nextElementSibling) link.after(existing); return; } const button = document.createElement('button'); button.className = 'code-block-tool'; button.dataset.editorAction = 'code'; button.dataset.tip = 'Añadir bloque de código'; button.innerHTML = '<span class="material-symbols-rounded">code</span>'; if (link) link.after(button); else tools.append(button); }
  function placeCaretAtEnd(node) { const range = document.createRange(); range.selectNodeContents(node); range.collapse(false); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); document.querySelector('#note-body')?.focus({ preventScroll: true }); }
  function insertCode() { const body = document.querySelector('#note-body'); if (!body) return; let range = state.lastRange && body.contains(state.lastRange.startContainer) ? state.lastRange.cloneRange() : null; const selection = window.getSelection(); if (!range && selection?.rangeCount && body.contains(selection.anchorNode)) range = selection.getRangeAt(0).cloneRange(); if (!range) { range = document.createRange(); range.selectNodeContents(body); range.collapse(false); } if (range.startContainer.closest?.('.note-code-shell') || range.startContainer.parentElement?.closest?.('.note-code-shell')) { range = document.createRange(); range.selectNodeContents(body); range.collapse(false); } range.deleteContents(); const shell = makeShell('', '', 'auto'); range.insertNode(shell); wireShell(shell); const paragraph = document.createElement('p'); paragraph.innerHTML = '<br>'; shell.after(paragraph); placeCaretAtEnd(paragraph); notifyBody(shell); }
  function caretOffset(input) { return input.selectionStart || 0; }
  function exitCodeInput(event) { const input = event.target.closest?.('.code-input'); if (input && event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && input.selectionStart === input.selectionEnd && (caretOffset(input) === 0 || caretOffset(input) === input.value.length)) { event.preventDefault(); const shell = input.closest('.note-code-shell'); const paragraph = document.createElement('p'); paragraph.innerHTML = '<br>'; if (caretOffset(input) === 0) shell.before(paragraph); else shell.after(paragraph); placeCaretAtEnd(paragraph); notifyBody(shell); return; } if (event.key !== 'Backspace' || event.shiftKey || event.ctrlKey || event.metaKey) return; const selection = window.getSelection(); const anchor = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE ? selection.anchorNode : selection?.anchorNode?.parentElement; const paragraph = event.target.closest?.('#note-body p') || anchor?.closest?.('#note-body p'); if (!paragraph || paragraph.textContent.trim() || !paragraph.previousElementSibling?.classList.contains('note-code-shell')) return; event.preventDefault(); paragraph.previousElementSibling.remove(); placeCaretAtEnd(paragraph); notifyBody(paragraph); }
  const observer = new MutationObserver((mutations) => { addTool(); const needsDecoration = mutations.some((mutation) => [...mutation.addedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE && !node.closest?.('.note-code-shell'))); if (needsDecoration) decorateBlocks(); }); observer.observe(document.body, { childList: true, subtree: true }); addTool(); decorateBlocks(); document.addEventListener('mousedown', (event) => { const tool = event.target.closest?.('[data-editor-action="code"]'); if (!tool) return; event.preventDefault(); insertCode(); }); document.addEventListener('keydown', exitCodeInput);
})();
