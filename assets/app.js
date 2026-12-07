const STORAGE_KEY = 'rustlld.reader.v1',
    STORAGE_VERSION = 1;

function loadState() {
    const fallback = {
        version: STORAGE_VERSION,
        preferences: {
            theme: 'system',
            fontSize: 'medium',
            readingWidth: 'medium',
            distractionFree: false,
            lineNumbers: false
        },
        progress: {
            lastChapter: 1,
            completed: [],
            positions: {}
        }
    };
    try {
        const p = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (!p || p.version !== STORAGE_VERSION || typeof p !== 'object') return fallback;
        return {
            version: STORAGE_VERSION,
            preferences: {
                ...fallback.preferences,
                ...(p.preferences || {})
            },
            progress: {
                lastChapter: Number.isInteger(p.progress?.lastChapter) ? p.progress.lastChapter : 1,
                completed: Array.isArray(p.progress?.completed) ? p.progress.completed.filter(Number.isInteger) : [],
                positions: p.progress?.positions && typeof p.progress.positions === 'object' ? p.progress.positions : {}
            }
        };
    } catch (_) {
        return fallback
    }
}
let state = loadState();

function saveState() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch (_) {}
}

function escapeHtml(v) {
    return String(v).replace(/[&<>'"]/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
    } [c]))
}

function systemTheme() {
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function appliedTheme() {
    return state.preferences.theme === 'system' ? systemTheme() : state.preferences.theme
}

function applyTheme(choice) {
    state.preferences.theme = choice;
    document.documentElement.dataset.theme = appliedTheme();
    document.querySelectorAll('[data-theme-option]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.themeOption === choice)));
    saveState()
}

function applyPreferences() {
    document.documentElement.dataset.readerFont = state.preferences.fontSize;
    document.documentElement.dataset.readerWidth = state.preferences.readingWidth;
    const chapter = document.querySelector('.chapter');
    if (chapter) {
        chapter.style.fontSize = {
            small: '16px',
            medium: '18px',
            large: '20px'
        } [state.preferences.fontSize] || '18px';
        chapter.style.maxWidth = {
            narrow: '620px',
            medium: '740px',
            wide: '860px'
        } [state.preferences.readingWidth] || '740px';
    }
    document.body.classList.toggle('distraction-free', !!state.preferences.distractionFree);
    document.querySelectorAll('[data-font]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.font === state.preferences.fontSize)));
    document.querySelectorAll('[data-width]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.width === state.preferences.readingWidth)));
    const d = document.getElementById('distraction-button');
    if (d) {
        d.setAttribute('aria-pressed', String(!!state.preferences.distractionFree));
        d.setAttribute('aria-label', state.preferences.distractionFree ? 'Exit distraction-free mode' : 'Enter distraction-free mode')
    }
}
applyPreferences();
applyTheme(state.preferences.theme);
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (state.preferences.theme === 'system') document.documentElement.dataset.theme = systemTheme()
});

const article = document.querySelector('.chapter'),
    chapterNumber = Number(article?.dataset.chapter || 0);
if (chapterNumber >= 1) state.progress.lastChapter = chapterNumber;
state.progress.completed = [...new Set(state.progress.completed.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 73))];
saveState();
const menu = document.querySelector('.menu-trigger');
menu?.addEventListener('click', () => {
    const open = document.body.classList.toggle('nav-open');
    menu.setAttribute('aria-expanded', String(open))
});
const themeButton = document.getElementById('theme-button'),
    themeMenu = document.getElementById('theme-menu');
themeButton?.addEventListener('click', () => {
    if (settingsPanel && !settingsPanel.hidden) {
        settingsPanel.hidden = true;
        settingsButton?.setAttribute('aria-expanded', 'false')
    }
    const open = themeMenu.hidden;
    themeMenu.hidden = !open;
    themeButton.setAttribute('aria-expanded', String(open))
});
document.querySelectorAll('[data-theme-option]').forEach(b => b.addEventListener('click', () => {
    applyTheme(b.dataset.themeOption);
    themeMenu.hidden = true;
    themeButton.setAttribute('aria-expanded', 'false');
    themeButton.focus()
}));
const settingsButton = document.getElementById('reader-settings-button'),
    settingsPanel = document.getElementById('reader-settings');
settingsButton?.addEventListener('click', () => {
    if (themeMenu && !themeMenu.hidden) {
        themeMenu.hidden = true;
        themeButton?.setAttribute('aria-expanded', 'false')
    }
    const open = settingsPanel.hidden;
    settingsPanel.hidden = !open;
    settingsButton.setAttribute('aria-expanded', String(open))
});
document.querySelectorAll('[data-font]').forEach(b => b.addEventListener('click', () => {
    state.preferences.fontSize = b.dataset.font;
    applyPreferences();
    saveState();
    settingsPanel.hidden = true;
    settingsButton?.setAttribute('aria-expanded', 'false')
}));
document.querySelectorAll('[data-width]').forEach(b => b.addEventListener('click', () => {
    state.preferences.readingWidth = b.dataset.width;
    applyPreferences();
    saveState();
    settingsPanel.hidden = true;
    settingsButton?.setAttribute('aria-expanded', 'false')
}));
const lineField = document.createElement('fieldset');
lineField.innerHTML = '<legend>Code blocks</legend><label><input type="checkbox" id="line-numbers-control"> Show line numbers</label>';
settingsPanel?.append(lineField);
const lineInput = document.getElementById('line-numbers-control');
if (lineInput) {
    lineInput.checked = !!state.preferences.lineNumbers;
    lineInput.addEventListener('change', () => {
        state.preferences.lineNumbers = lineInput.checked;
        applyLineNumbers();
        saveState()
    })
}
document.querySelector('.reset-progress')?.addEventListener('click', () => {
    if (confirm('Reset all reading progress and completed chapters?')) {
        state.progress = {
            lastChapter: chapterNumber,
            completed: [],
            positions: {}
        };
        saveState();
        updateProgressUI();
    }
});

const dialog = document.querySelector('.search-dialog'),
    trigger = document.querySelector('.search-trigger'),
    input = document.querySelector('#search-input'),
    results = document.querySelector('#search-results');
let index = [];
async function loadIndex() {
    if (index.length) return index;
    try {
        index = await (await fetch('assets/search-index.json')).json()
    } catch (_) {
        index = []
    }
    return index
}

function openSearch() {
    if (!dialog) return;
    dialog.showModal();
    input?.focus();
    renderResults('')
}
async function renderResults(q) {
    await loadIndex();
    const n = q.trim().toLowerCase();
    const matches = index.filter(i => !n || `${i.title} ${i.part} ${i.text}`.toLowerCase().includes(n)).slice(0, 12);
    if (results) results.innerHTML = matches.length ? matches.map(i => `<a class="search-result" href="${i.href}"><strong>${escapeHtml(i.number)}. ${escapeHtml(i.title)}</strong><small>${escapeHtml(i.part)} · ${escapeHtml(i.reading_minutes||1)} min read</small></a>`).join('') : '<p style="padding:12px;color:var(--muted)">No matching chapters.</p>'
}
trigger?.addEventListener('click', openSearch);
input?.addEventListener('input', e => renderResults(e.target.value));
document.addEventListener('keydown', e => {
    if (e.key === '/' && !dialog?.open && !/input|textarea/i.test(document.activeElement?.tagName || '')) {
        e.preventDefault();
        openSearch()
    }
    if (e.key === 'Escape') {
        dialog?.open && dialog.close();
        settingsPanel?.setAttribute('hidden', '');
        themeMenu?.setAttribute('hidden', '')
    }
});
dialog?.addEventListener('click', e => {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
});

function slugify(t) {
    return t.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
}

function buildToc() {
    const toc = document.querySelector('.chapter-toc');
    if (!toc || !article) return;
    const hs = [...article.querySelectorAll('h2,h3')];
    if (hs.length < 2) {
        toc.hidden = true;
        return
    }
    hs.forEach(h => {
        let id = h.id || slugify(h.textContent),
            base = id,
            n = 1;
        while (document.getElementById(id) && document.getElementById(id) !== h) id = `${base}-${n++}`;
        h.id = id;
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'anchor-copy';
        copy.setAttribute('aria-label', `Copy link to ${h.textContent}`);
        copy.textContent = '#';
        copy.addEventListener('click', async () => {
            const url = location.origin + location.pathname + '#' + encodeURIComponent(id);
            try {
                await navigator.clipboard.writeText(url);
                copy.textContent = '✓';
                setTimeout(() => copy.textContent = '#', 1200)
            } catch (_) {
                location.hash = id
            }
        });
        h.append(copy)
    });
    toc.hidden = false;
    toc.innerHTML = '<h2>On this chapter</h2>' + hs.map(h => `<a class="${h.tagName==='H3'?'toc-h3':''}" href="#${encodeURIComponent(h.id)}">${escapeHtml(h.textContent.replace(/#$/,'').trim())}</a>`).join('')
}
buildToc();

const readingProgress = document.querySelector('.reading-progress'),
    backToTop = document.querySelector('.back-to-top');

function estimateReadingTime() {
    const nodes = [...article?.querySelectorAll('p,li,td,th,h1,h2,h3') || []];
    const words = nodes.reduce((n, e) => n + e.textContent.trim().split(/\s+/).filter(Boolean).length, 0);
    return Math.max(1, Math.ceil(words / 220))
}

function insertMeta() {
    if (chapterNumber === 0) return;
    if (!article || article.querySelector('.chapter-meta')) return;
    const title = article.querySelector('h1:not(:first-child)') || article.querySelector('h2');
    if (!title) return;
    const meta = document.createElement('div');
    meta.className = 'chapter-meta';
    meta.innerHTML = `<span>${estimateReadingTime()} min read</span><button class="completion-button" type="button" aria-pressed="false">Mark complete</button>`;
    title.after(meta);
    meta.querySelector('button').addEventListener('click', () => {
        state.progress.completed = state.progress.completed.includes(chapterNumber) ? state.progress.completed.filter(n => n !== chapterNumber) : [...state.progress.completed, chapterNumber];
        saveState();
        updateProgressUI()
    })
}

function updateProgressUI() {
    const complete = state.progress.completed.includes(chapterNumber),
        button = article?.querySelector('.completion-button');
    if (button) {
        button.setAttribute('aria-pressed', String(complete));
        button.textContent = complete ? 'Completed ✓' : 'Mark complete'
    }
    document.querySelectorAll('[data-nav-chapter]').forEach(link => link.classList.toggle('nav-complete', state.progress.completed.includes(Number(link.dataset.navChapter))));
    document.querySelectorAll('details[data-part]').forEach(details => {
        const links = [...details.querySelectorAll('[data-nav-chapter]')];
        const completed = links.filter(link => state.progress.completed.includes(Number(link.dataset.navChapter))).length;
        const total = Number(details.dataset.partTotal || links.length);
        const badge = details.querySelector('.part-progress');
        if (badge) badge.textContent = `${completed}/${total}`
    });
    const total = 73,
        percent = Math.round(state.progress.completed.length / total * 100);
    let summary = document.querySelector('.progress-summary');
    if (!summary) {
        summary = document.createElement('div');
        summary.className = 'progress-summary';
        document.querySelector('.sidebar')?.append(summary)
    }
    summary.innerHTML = `<div class="progress-summary-top"><span>${state.progress.completed.length}/${total} chapters · ${Number(document.body.dataset.bookReadingMinutes||0)} min overall</span><strong>${percent}%</strong></div><div class="progress-track" role="progressbar" aria-label="Overall book progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>`
}
insertMeta();
updateProgressUI();

function scrollPercent() {
    if (!article || chapterNumber === 0) return 0;
    const max = Math.max(1, article.offsetHeight - innerHeight * .55);
    return Math.max(0, Math.min(100, (-article.getBoundingClientRect().top + innerHeight * .12) / max * 100))
}
let scrollTimer;
window.addEventListener('scroll', () => {
    const p = scrollPercent();
    if (readingProgress) readingProgress.style.width = `${p}%`;
    backToTop?.classList.toggle('visible', scrollY > 700);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        if (chapterNumber !== 0) {
            state.progress.positions[String(chapterNumber)] = Math.round(scrollY);
            saveState()
        }
    }, 250)
}, {
    passive: true
});
const saved = chapterNumber === 0 ? 0 : Number(state.progress.positions?.[String(chapterNumber)] || 0);
if (chapterNumber === 0 && !location.hash) {
    requestAnimationFrame(() => scrollTo({
        top: 0,
        behavior: 'auto'
    }));
} else if (!location.hash && saved > 0) {
    requestAnimationFrame(() => scrollTo({
        top: saved,
        behavior: 'auto'
    }));
}
backToTop?.addEventListener('click', () => scrollTo({
    top: 0,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}));

function escapeSource(s) {
    return escapeHtml(s)
}

function highlightRust(source) {
    const keywords = new Set([
        'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn',
        'else', 'enum', 'extern', 'false', 'fn', 'for', 'if', 'impl', 'in',
        'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return',
        'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type',
        'unsafe', 'use', 'where', 'while', 'try'
    ]);
    const types = new Set([
        'bool', 'char', 'str', 'String', 'Option', 'Result', 'Vec', 'Box',
        'Rc', 'Arc', 'Cell', 'RefCell', 'Mutex', 'RwLock', 'OnceLock',
        'HashMap', 'HashSet', 'BTreeMap', 'BTreeSet', 'Iterator', 'Future',
        'Pin', 'Poll', 'Self', 'u8', 'u16', 'u32', 'u64', 'u128', 'usize',
        'i8', 'i16', 'i32', 'i64', 'i128', 'isize', 'f32', 'f64'
    ]);
    const isIdentStart = c => /[A-Za-z_]/.test(c || '');
    const isIdent = c => /[A-Za-z0-9_]/.test(c || '');
    const wrap = (kind, value) => `<span class="token-${kind}">${escapeSource(value)}</span>`;
    const len = source.length;
    let i = 0;
    let output = '';

    // Scan the original source instead of applying overlapping regular-expression
    // replacements. This keeps comment markers inside strings from being treated
    // as comments and lets nested Rust block comments be handled correctly.
    while (i < len) {
        const rest = source.slice(i);
        let end = i;
        let kind = null;

        // Line comments, including /// and //! documentation comments.
        if (source.startsWith('//', i)) {
            end = source.indexOf('\n', i);
            if (end === -1) end = len;
            kind = 'comment';
        }
        // Rust block comments can be nested.
        else if (source.startsWith('/*', i)) {
            let depth = 1;
            end = i + 2;
            while (end < len && depth > 0) {
                if (source.startsWith('/*', end)) {
                    depth++;
                    end += 2;
                } else if (source.startsWith('*/', end)) {
                    depth--;
                    end += 2;
                } else {
                    end++;
                }
            }
            kind = 'comment';
        }
        // Raw strings and raw byte strings: r##"..."## / br##"..."##.
        else {
            const rawPrefix = /^(?:b)?r(#{0,})"/.exec(rest);
            if (rawPrefix) {
                const closing = `"${rawPrefix[1]}`;
                const closeAt = source.indexOf(closing, i + rawPrefix[0].length);
                end = closeAt === -1 ? len : closeAt + closing.length;
                kind = 'string';
            }
        }
        // Normal strings and byte strings, with escaped quotes respected.
        if (!kind) {
            const stringPrefix = source.startsWith('b"', i) ? 2 : source[i] === '"' ? 1 : 0;
            if (stringPrefix) {
                end = i + stringPrefix;
                while (end < len) {
                    if (source[end] === '\\') {
                        end += 2;
                    } else if (source[end] === '"') {
                        end++;
                        break;
                    } else {
                        end++;
                    }
                }
                kind = 'string';
            }
        }
        // Character literals. A lifetime such as 'a or 'static is left as code.
        if (!kind && source[i] === "'") {
            const charLiteral = /^'(?:\\.|[^'\\\n])'/.exec(rest);
            if (charLiteral) {
                end = i + charLiteral[0].length;
                kind = 'string';
            }
        }

        if (kind) {
            output += wrap(kind, source.slice(i, end));
            i = end;
            continue;
        }

        // Identifiers, keywords, types, function names, and macros.
        if (isIdentStart(source[i])) {
            end = i + 1;
            while (end < len && isIdent(source[end])) end++;
            const word = source.slice(i, end);
            let lookahead = end;
            while (lookahead < len && /\s/.test(source[lookahead])) lookahead++;
            if (source[lookahead] === '!') {
                output += wrap('macro', word);
            } else if (keywords.has(word)) {
                output += wrap('keyword', word);
            } else if (types.has(word) || /^[A-Z]/.test(word)) {
                output += wrap('type', word);
            } else if (source[lookahead] === '(') {
                output += wrap('function', word);
            } else {
                output += escapeSource(word);
            }
            i = end;
            continue;
        }

        // Numeric literals, including common integer/float suffixes and radix forms.
        const number = /^(?:0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?))(?:[iu](?:8|16|32|64|128|size)|f(?:32|64))?/.exec(rest);
        if (number) {
            output += wrap('number', number[0]);
            i += number[0].length;
            continue;
        }

        output += escapeSource(source[i]);
        i++;
    }
    return output;
}
function applyCodeBlocks() {
    document.querySelectorAll('.chapter pre').forEach(pre => {
        if (pre.closest('.code-block')) return;

        const code = pre.querySelector('code') || pre;
        const source = code.textContent.replace(/\n$/, '');
        const lang = (code.className.match(/language-(\w+)/) || [])[1] || 'text';
        const wrapper = document.createElement('div');

        // Preserve the original source so every toggle starts from it.
        code.dataset.originalSource = source;
        code.dataset.language = lang;

        wrapper.className = 'code-block';

        const toolbar = document.createElement('div');
        toolbar.className = 'code-toolbar';
        toolbar.innerHTML = `<span class="code-language">${escapeHtml(lang)}</span><button class="copy-code-button" type="button">Copy</button>`;

        toolbar.querySelector('button').addEventListener('click', async e => {
            const b = e.currentTarget;
            try {
                await navigator.clipboard.writeText(source);
                b.textContent = 'Copied';
                setTimeout(() => b.textContent = 'Copy', 1400);
            } catch (_) {
                b.textContent = 'Unavailable';
            }
        });

        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.append(toolbar, pre);
    });

    applyLineNumbers();
}

function applyLineNumbers() {
    document.querySelectorAll('.chapter pre code').forEach(code => {
        const source = code.dataset.originalSource ?? code.textContent;
        const lang = code.dataset.language || 'text';

        // Always rebuild syntax highlighting from the original source.
        const highlighted = lang === 'rust'
            ? highlightRust(source)
            : escapeSource(source);

        if (!state.preferences.lineNumbers) {
            code.innerHTML = highlighted;
            code.dataset.linesApplied = '';
            return;
        }

        let line = 1;

        code.innerHTML =
            `<span class="line-number">${line}</span>` +
            highlighted.replace(/\n/g, () =>
                `\n<span class="line-number">${++line}</span>`
            );

        code.dataset.linesApplied = '1';
    });
}

applyCodeBlocks();
const technicalCompleted = [...new Set(state.progress.completed.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 73))];
state.progress.completed = technicalCompleted;
if (state.progress.positions && Object.prototype.hasOwnProperty.call(state.progress.positions, '0')) delete state.progress.positions['0'];
const eligibleChapter = chapterNumber >= 1 && chapterNumber <= 73;
if (!eligibleChapter && article?.querySelector('.chapter-meta')) article.querySelector('.chapter-meta').remove();

const focusExit = document.getElementById('focus-exit');

function syncFocusExit() {
    if (focusExit) focusExit.hidden = !state.preferences.distractionFree
}
document.getElementById('distraction-button')?.addEventListener('click', () => {
    state.preferences.distractionFree = !state.preferences.distractionFree;
    applyPreferences();
    syncFocusExit();
    saveState()
});
focusExit?.addEventListener('click', () => {
    state.preferences.distractionFree = false;
    applyPreferences();
    syncFocusExit();
    saveState()
});
document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.preferences.distractionFree) {
        state.preferences.distractionFree = false;
        applyPreferences();
        syncFocusExit();
        saveState()
    }
});
syncFocusExit();
document.querySelectorAll('details[data-part]').forEach(details => {
    const links = [...details.querySelectorAll('[data-nav-chapter]')];
    const completed = links.filter(link => state.progress.completed.includes(Number(link.dataset.navChapter))).length;
    const total = Number(details.dataset.partTotal || links.length);
    const badge = details.querySelector('.part-progress');
    if (badge) badge.textContent = `${completed}/${total}`
});