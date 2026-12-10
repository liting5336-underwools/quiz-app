/* =========================================================
   基础医学概论（二）· 刷题室
   Vanilla JS · localStorage · no dependencies
   ========================================================= */
(function () {
  'use strict';

  const DATA = window.QUIZ_DATA || { subjects: [], meta: {} };
  const KNOWLEDGE = window.QUIZ_KNOWLEDGE || {};
  const STORAGE_KEY = 'jcyx2-quiz-v1';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  /* ---------- normalize bank ---------- */
  const CHAPTERS = [];
  const QUESTIONS = [];
  const QMAP = new Map();
  const CHAPTER_MAP = new Map();

  (DATA.subjects || []).forEach(subject => {
    (subject.chapters || []).forEach(chapter => {
      const ch = {
        ...chapter,
        subjectId: subject.id,
        subjectName: subject.name,
        subjectColor: subject.color || '#123b3a',
      };
      ch.questions = (chapter.questions || []).map((q, i) => {
        let answer = q.answer;
        if (typeof answer === 'string') {
          answer = LETTERS.indexOf(answer.trim().toUpperCase());
        }
        const item = {
          ...q,
          id: q.id || `${ch.id}-${String(i + 1).padStart(3, '0')}`,
          n: q.n || i + 1,
          answer,
          chapterId: ch.id,
          chapterTitle: ch.title,
          chapterShort: ch.short || ch.title,
          subjectId: subject.id,
          subjectName: subject.name,
          options: (q.options || []).map(String),
        };
        QMAP.set(item.id, item);
        QUESTIONS.push(item);
        return item;
      });
      CHAPTER_MAP.set(ch.id, ch);
      CHAPTERS.push(ch);
    });
  });

  const TOTAL = QUESTIONS.length;
  const SUBJECTS = (DATA.subjects || []).map(s => ({ ...s, chapters: CHAPTERS.filter(c => c.subjectId === s.id) }));

  /* ---------- state ---------- */
  function defaultState() {
    return {
      version: 1,
      mode: 'chapter',
      chapterId: CHAPTERS[0] ? CHAPTERS[0].id : '',
      activeSubject: 'all',
      order: 'seq',
      scoring: 'instant',
      progress: {},
      wrong: {},
      bookmarks: {},
      settings: { dark: false, autoNext: false, shuffle: false },
      session: null,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      const state = {
        ...base,
        ...parsed,
        progress: parsed.progress || {},
        wrong: parsed.wrong || {},
        bookmarks: parsed.bookmarks || {},
        settings: { ...base.settings, ...(parsed.settings || {}) },
      };
      if (!CHAPTER_MAP.has(state.chapterId) && CHAPTERS[0]) state.chapterId = CHAPTERS[0].id;
      return state;
    } catch (e) {
      console.warn('读取本地进度失败', e);
      return defaultState();
    }
  }

  let state = loadState();
  let session = state.session && validateSession(state.session) ? state.session : null;
  let activeKnowledgeChapter = state.chapterId || (CHAPTERS[0] && CHAPTERS[0].id) || '';

  function validateSession(s) {
    return s && Array.isArray(s.questions) && s.questions.length > 0 && s.index >= 0 && s.index < s.questions.length;
  }

  function save() {
    try {
      state.session = session;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('保存本地进度失败', e);
    }
  }

  /* ---------- helpers ---------- */
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function pct(a, b) {
    return b ? Math.round((a / b) * 100) : 0;
  }

  function toast(message, type) {
    const el = $('#toast');
    el.textContent = message;
    el.className = 'toast show' + (type === 'error' ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 2400);
  }

  function now() { return Date.now(); }

  function getChapter(id) { return CHAPTER_MAP.get(id); }

  function progressOf(id) { return state.progress[id] || null; }

  function isCorrect(q, answerIndex) {
    return Number(answerIndex) === Number(q.answer);
  }

  function chapterStats(ch) {
    let answered = 0;
    let attempts = 0;
    let correct = 0;
    ch.questions.forEach(q => {
      const p = state.progress[q.id];
      if (p && p.attempts) {
        answered++;
        attempts += p.attempts;
        correct += p.correct || 0;
      }
    });
    return { answered, attempts, correct, total: ch.questions.length, accuracy: pct(correct, attempts) };
  }

  function overallStats() {
    let answered = 0, attempts = 0, correct = 0;
    QUESTIONS.forEach(q => {
      const p = state.progress[q.id];
      if (p && p.attempts) {
        answered++;
        attempts += p.attempts;
        correct += p.correct || 0;
      }
    });
    return {
      answered,
      total: TOTAL,
      attempts,
      correct,
      accuracy: pct(correct, attempts),
      wrong: Object.keys(state.wrong).length,
      bookmarks: Object.keys(state.bookmarks).length,
      completion: pct(answered, TOTAL),
    };
  }

  /* ---------- session ---------- */
  function prepareQuestion(q) {
    if (!state.settings.shuffle) {
      return { ...q, options: q.options.slice(), answer: q.answer };
    }
    const entries = q.options.map((text, index) => ({ text, index }));
    const shuffled = shuffle(entries);
    return {
      ...q,
      options: shuffled.map(x => x.text),
      answer: shuffled.findIndex(x => x.index === q.answer),
    };
  }

  function buildSession(mode, opts) {
    opts = opts || {};
    let source = [];
    let title = '';
    let chapterId = opts.chapterId || state.chapterId;

    if (mode === 'chapter') {
      const ch = getChapter(chapterId);
      if (!ch) return null;
      source = ch.questions.slice();
      title = ch.title;
    } else if (mode === 'all') {
      source = QUESTIONS.slice();
      title = '全题库乱序';
    } else if (mode === 'wrong') {
      source = Object.keys(state.wrong).map(id => QMAP.get(id)).filter(Boolean);
      title = '错题重刷';
    } else if (mode === 'bookmark') {
      source = Object.keys(state.bookmarks).map(id => QMAP.get(id)).filter(Boolean);
      title = '收藏夹';
    } else if (mode === 'search') {
      source = (opts.ids || []).map(id => QMAP.get(id)).filter(Boolean);
      title = '搜索结果';
    } else if (mode === 'unseen') {
      source = QUESTIONS.filter(q => !state.progress[q.id] || !state.progress[q.id].attempts);
      title = '未做题';
    }

    if (!source.length) return null;
    if (state.order === 'random' || opts.shuffle) source = shuffle(source);
    const prepared = source.map(prepareQuestion);
    return {
      mode,
      title,
      chapterId: mode === 'chapter' ? chapterId : '',
      questions: prepared,
      index: 0,
      answers: {},
      skipped: {},
      submitted: false,
      startedAt: now(),
    };
  }

  function startMode(mode, opts) {
    opts = opts || {};
    if (mode === 'wrong' && !Object.keys(state.wrong).length) {
      state.mode = 'wrong';
      session = null;
      save();
      renderAll();
      toast('错题本还是空的，先去刷几题吧');
      return;
    }
    if (mode === 'bookmark' && !Object.keys(state.bookmarks).length) {
      state.mode = 'bookmark';
      session = null;
      save();
      renderAll();
      toast('还没有收藏题目，点题目右上角的 ☆ 收藏');
      return;
    }
    const s = buildSession(mode, opts);
    if (!s) {
      toast('这个范围里还没有题目', 'error');
      return;
    }
    state.mode = mode;
    if (mode === 'chapter') state.chapterId = s.chapterId;
    session = s;
    save();
    switchView('quiz');
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function startChapter(chapterId) {
    state.chapterId = chapterId;
    state.activeSubject = getChapter(chapterId) ? getChapter(chapterId).subjectId : state.activeSubject;
    startMode('chapter', { chapterId });
  }

  function restartSession() {
    if (!session) {
      startMode(state.mode === 'wrong' || state.mode === 'bookmark' || state.mode === 'all' ? state.mode : 'chapter');
      return;
    }
    if (Object.keys(session.answers).length && !session.submitted) {
      if (!window.confirm('重新开始会清空本组作答，确定吗？')) return;
    }
    const mode = session.mode;
    const chapterId = session.chapterId || state.chapterId;
    if (mode === 'wrong' || mode === 'bookmark' || mode === 'all') {
      startMode(mode);
    } else if (mode === 'search') {
      const ids = session.questions.map(q => q.id);
      startMode('search', { ids });
    } else {
      startMode('chapter', { chapterId });
    }
  }

  function currentQuestion() {
    return session ? session.questions[session.index] : null;
  }

  function isRevealed(q) {
    if (!session || !q) return false;
    if (session.submitted) return true;
    return state.scoring === 'instant' && session.answers[q.id] !== undefined;
  }

  function recordAttempt(q, answerIndex) {
    const p = state.progress[q.id] || { attempts: 0, correct: 0, lastCorrect: false, lastAnswer: null, updatedAt: 0 };
    p.attempts += 1;
    p.lastAnswer = answerIndex;
    p.lastCorrect = isCorrect(q, answerIndex);
    p.updatedAt = now();
    if (p.lastCorrect) {
      p.correct += 1;
      if (state.wrong[q.id]) {
        delete state.wrong[q.id];
        toast('答对了，已从错题本移出');
      }
    } else {
      state.wrong[q.id] = {
        count: (state.wrong[q.id] && state.wrong[q.id].count || 0) + 1,
        updatedAt: now(),
      };
    }
    state.progress[q.id] = p;
  }

  /* ---------- answering ---------- */
  function selectOption(index) {
    const q = currentQuestion();
    if (!q || !session) return;
    if (session.submitted) return;
    if (state.scoring === 'instant' && session.answers[q.id] !== undefined) return;
    if (state.scoring === 'batch' && session.answers[q.id] !== undefined && !session.submitted) {
      session.answers[q.id] = index;
      save();
      renderQuestion();
      return;
    }

    session.answers[q.id] = index;
    if (state.scoring === 'instant') {
      recordAttempt(q, index);
      save();
      renderAll();
      if (state.settings.autoNext && isCorrect(q, index)) {
        setTimeout(() => {
          if (session && currentQuestion() === q && session.index < session.questions.length - 1) goNext();
        }, 850);
      }
    } else {
      save();
      renderQuestion();
      renderAnswerSheet();
      renderBatchButton();
    }
  }

  function showAnswer() {
    const q = currentQuestion();
    if (!q || !session || session.submitted) return;
    if (state.scoring === 'batch') {
      if (!window.confirm('显示答案会把本题记为错题，确定吗？')) return;
    }
    session.answers[q.id] = -1;
    session.skipped[q.id] = true;
    recordAttempt(q, -1);
    save();
    renderAll();
  }

  function retryCurrent() {
    const q = currentQuestion();
    if (!q || !session) return;
    delete session.answers[q.id];
    delete session.skipped[q.id];
    if (session.submitted) session.submitted = false;
    save();
    renderAll();
  }

  function submitBatch() {
    if (!session) return;
    if (state.scoring !== 'batch') {
      toast('当前是即时判分模式');
      return;
    }
    if (!Object.keys(session.answers).length) {
      toast('还没有作答，先选几题吧', 'error');
      return;
    }
    session.questions.forEach(q => {
      const a = session.answers[q.id];
      if (a !== undefined && a >= 0) recordAttempt(q, a);
    });
    session.submitted = true;
    save();
    renderAll();
    const result = $('#batchResult');
    if (result) result.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function goNext() {
    if (!session) return;
    if (session.index < session.questions.length - 1) {
      session.index += 1;
      save();
      renderAll();
      scrollQuestionIntoView();
    } else {
      if (state.scoring === 'batch' && !session.submitted) {
        toast('已经是最后一题，记得提交本组');
      } else {
        toast('本组已经刷完了，可以重新开始或去错题本');
      }
    }
  }

  function goPrev() {
    if (!session) return;
    if (session.index > 0) {
      session.index -= 1;
      save();
      renderAll();
      scrollQuestionIntoView();
    }
  }

  function jumpTo(index) {
    if (!session || index < 0 || index >= session.questions.length) return;
    session.index = index;
    save();
    renderAll();
    scrollQuestionIntoView();
  }

  function scrollQuestionIntoView() {
    const el = $('#questionShell');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function toggleBookmark() {
    const q = currentQuestion();
    if (!q) return;
    if (state.bookmarks[q.id]) {
      delete state.bookmarks[q.id];
      toast('已取消收藏');
    } else {
      state.bookmarks[q.id] = true;
      toast('已收藏，可在收藏夹找到');
    }
    save();
    renderQuestion();
    renderStats();
    renderChapterList();
  }

  /* ---------- reset / data ---------- */
  function resetChapter() {
    const ch = getChapter(state.chapterId);
    if (!ch) return;
    if (!window.confirm(`确定重置「${ch.title}」的答题进度吗？错题本中本章题目也会移除。`)) return;
    ch.questions.forEach(q => {
      delete state.progress[q.id];
      delete state.wrong[q.id];
    });
    if (session && session.mode === 'chapter' && session.chapterId === ch.id) session = null;
    save();
    renderAll();
    toast('本章进度已重置');
  }

  function clearWrong() {
    if (!Object.keys(state.wrong).length) {
      toast('错题本已经是空的');
      return;
    }
    if (!window.confirm('确定清空错题本吗？答题进度不会受影响。')) return;
    state.wrong = {};
    if (session && session.mode === 'wrong') session = null;
    save();
    renderAll();
    toast('错题本已清空');
  }

  function resetAll() {
    if (!window.confirm('确定重置全部进度、错题和收藏吗？此操作不可撤销。')) return;
    const settings = state.settings;
    state = defaultState();
    state.settings = settings;
    session = null;
    save();
    closeModal();
    renderAll();
    toast('全部进度已重置');
  }

  function exportData() {
    const payload = {
      app: '基础医学概论（二）· 刷题室',
      exportedAt: new Date().toISOString(),
      progress: state.progress,
      wrong: state.wrong,
      bookmarks: state.bookmarks,
      settings: state.settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `基概二-刷题数据-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('学习数据已导出');
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || typeof data !== 'object') throw new Error('格式不对');
        if (data.progress) state.progress = data.progress;
        if (data.wrong) state.wrong = data.wrong;
        if (data.bookmarks) state.bookmarks = data.bookmarks;
        if (data.settings) state.settings = { ...state.settings, ...data.settings };
        save();
        renderAll();
        toast('学习数据已导入');
      } catch (e) {
        toast('导入失败：不是有效的备份文件', 'error');
      }
    };
    reader.readAsText(file);
  }

  /* ---------- rendering ---------- */
  function renderAll() {
    applyTheme();
    renderSubjectTabs();
    renderChapterList();
    renderStats();
    renderHero();
    renderModeBar();
    renderQuestion();
    renderAnswerSheet();
    renderBatchResult();
    renderNav();
    renderKnowledgeChapterList();
  }

  function renderNav() {
    $$('#mainNav button').forEach(btn => {
      const mode = btn.dataset.mode;
      const view = btn.dataset.view;
      if (view === 'knowledge') {
        btn.classList.toggle('active', !$('#knowledgeView').hidden);
      } else {
        btn.classList.toggle('active', $('#knowledgeView').hidden && state.mode === mode);
      }
    });
    $('#navWrongCount').textContent = Object.keys(state.wrong).length;
  }

  function renderSubjectTabs() {
    const wrap = $('#subjectTabs');
    const items = [{ id: 'all', name: '全部' }].concat(SUBJECTS.map(s => ({ id: s.id, name: s.name })));
    wrap.innerHTML = items.map(item =>
      `<button class="${state.activeSubject === item.id ? 'active' : ''}" data-subject="${esc(item.id)}">${esc(item.name)}</button>`
    ).join('');
    $$('#subjectTabs button').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeSubject = btn.dataset.subject;
        save();
        renderSubjectTabs();
        renderChapterList();
      });
    });
  }

  function renderChapterList() {
    const wrap = $('#chapterList');
    const list = state.activeSubject === 'all' ? CHAPTERS : CHAPTERS.filter(c => c.subjectId === state.activeSubject);
    if (!list.length) {
      wrap.innerHTML = '<p class="muted tiny" style="padding:12px">还没有章节</p>';
      return;
    }
    wrap.innerHTML = list.map(ch => {
      const st = chapterStats(ch);
      const active = $('#knowledgeView').hidden && state.mode === 'chapter' && state.chapterId === ch.id;
      return `<button class="chapter-item ${active ? 'active' : ''}" data-chapter="${esc(ch.id)}">
        <span class="ch-name">${esc(ch.title.replace(/^第.+?章\\s*/, ''))}</span>
        <span class="ch-count">${st.answered}/${st.total}</span>
        <span class="ch-bar"><i style="width:${pct(st.answered, st.total)}%"></i></span>
      </button>`;
    }).join('');
    $$('#chapterList .chapter-item').forEach(btn => {
      btn.addEventListener('click', () => startChapter(btn.dataset.chapter));
    });
  }

  function renderStats() {
    const s = overallStats();
    $('#statAnswered').textContent = s.answered;
    $('#statAccuracy').textContent = s.attempts ? s.accuracy + '%' : '—';
    $('#statWrong').textContent = s.wrong;
    $('#statBookmark').textContent = s.bookmarks;
    $('#progressPct').textContent = s.completion + '%';
    $('#progressRing').style.setProperty('--p', s.completion + '%');
    $('#progressBar').style.width = s.completion + '%';
    $('#progressHint').textContent = s.answered
      ? `已完成 ${s.answered}/${s.total} 题，累计作答 ${s.attempts} 次。`
      : '从任意一章开始，进度会自动保存在本机。';
    $('#navWrongCount').textContent = s.wrong;
  }

  function renderHero() {
    const s = overallStats();
    $('#heroTotal').textContent = TOTAL;
    $('#heroChapters').textContent = CHAPTERS.length;
    $('#heroDone').textContent = s.answered;
    const btn = $('#heroStart');
    if (btn) {
      btn.onclick = () => {
        const ch = getChapter(state.chapterId) || CHAPTERS[0];
        if (ch) startChapter(ch.id);
      };
    }
  }

  function renderModeBar() {
    const bar = $('.mode-bar');
    if (!bar) return;
    let kicker = 'CHAPTER PRACTICE';
    let title = '选择章节开始';
    let sub = '从左侧选择章节，或直接开始全题库乱序。';
    let count = 0;
    if (!session) {
      if (state.mode === 'wrong') {
        kicker = 'WRONG ANSWERS';
        title = '错题重刷';
        sub = '错题本还是空的。先刷几题，答错的题会自动收进来。';
      } else if (state.mode === 'bookmark') {
        kicker = 'BOOKMARKS';
        title = '收藏夹';
        sub = '还没有收藏题目。点题目右上角的 ☆ 收藏重点题。';
      } else if (state.mode === 'all') {
        kicker = 'ALL QUESTIONS';
        title = '全题库';
        sub = '点「开始刷题」或左侧章节进入练习。';
      }
    }
    if (session) {
      count = session.questions.length;
      if (session.mode === 'chapter') {
        const ch = getChapter(session.chapterId);
        kicker = 'CHAPTER PRACTICE';
        title = ch ? ch.title : '章节练习';
        sub = `${count} 题 · 按章节顺序练习`;
      } else if (session.mode === 'all') {
        kicker = 'ALL QUESTIONS';
        title = '全题库乱序';
        sub = `${count} 题 · 每次重新开始都会重新打乱`;
      } else if (session.mode === 'wrong') {
        kicker = 'WRONG ANSWERS';
        title = '错题重刷';
        sub = `${count} 题 · 答对后自动移出错题本`;
      } else if (session.mode === 'bookmark') {
        kicker = 'BOOKMARKS';
        title = '收藏夹';
        sub = `${count} 题 · 你标记的重点题`;
      } else if (session.mode === 'search') {
        kicker = 'SEARCH RESULT';
        title = '搜索结果';
        sub = `${count} 题 · 来自题干/选项搜索`;
      } else if (session.mode === 'unseen') {
        kicker = 'UNSEEN';
        title = '未做题';
        sub = `${count} 题 · 还没答过的题`;
      }
    }
    $('#modeKicker').textContent = kicker;
    $('#modeTitle').textContent = title;
    $('#modeSub').textContent = sub;
    $('#orderSelect').value = state.order;
    $$('#scoringToggle button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.scoring === state.scoring);
    });
    $('#submitAllBtn').hidden = state.scoring !== 'batch' || !session;
    $('#submitAllBtn').disabled = !session || !Object.keys(session.answers || {}).length;
    renderBatchButton();
  }

  function renderBatchButton() {
    const btn = $('#submitAllBtn');
    if (!btn) return;
    btn.hidden = state.scoring !== 'batch' || !session;
    btn.disabled = !session || !Object.keys(session.answers || {}).length;
    if (session) {
      const answered = Object.keys(session.answers || {}).length;
      btn.textContent = `提交本组（${answered}/${session.questions.length}）`;
    }
  }

  function renderEmptyState() {
    const h3 = $('#emptyState h3');
    const p = $('#emptyState p');
    const btn = $('#emptyState button');
    if (!h3 || !p || !btn) return;
    if (state.mode === 'wrong') {
      h3.textContent = '错题本还是空的';
      p.textContent = '先刷几题，答错的题会自动收进这里；答对后自动移出。';
      btn.textContent = '去章节练习';
      btn.onclick = () => startMode('chapter');
    } else if (state.mode === 'bookmark') {
      h3.textContent = '还没有收藏';
      p.textContent = '点题目右上角的 ☆，把重点题收进收藏夹。';
      btn.textContent = '去章节练习';
      btn.onclick = () => startMode('chapter');
    } else {
      h3.textContent = '准备好就开始';
      p.textContent = '选择题库和模式，第一题会出现在这里。';
      btn.textContent = '开始本章';
      btn.onclick = () => startMode('chapter');
    }
  }

  function renderQuestion() {
    const shell = $('#questionShell');
    const empty = $('#emptyState');
    const card = $('#questionCard');
    if (!session) {
      renderEmptyState();
      empty.hidden = false;
      card.hidden = true;
      $('#batchResult').hidden = true;
      $('#submitAllBtn').hidden = true;
      return;
    }
    const q = currentQuestion();
    if (!q) {
      empty.hidden = false;
      card.hidden = true;
      return;
    }
    empty.hidden = true;
    card.hidden = false;

    const revealed = isRevealed(q);
    const answer = session.answers[q.id];
    const isSkipped = session.skipped && session.skipped[q.id];
    const correct = answer !== undefined && answer >= 0 && isCorrect(q, answer);

    $('#qIndex').textContent = `${String(session.index + 1).padStart(2, '0')} / ${String(session.questions.length).padStart(2, '0')}`;
    $('#qChapter').textContent = q.chapterShort || q.chapterTitle;
    $('#qType').textContent = '单选题';
    $('#qOriginal').textContent = `原题 ${q.n} · ${q.subjectName}`;
    $('#qStem').textContent = q.stem;

    const bookmarkBtn = $('#bookmarkBtn');
    bookmarkBtn.textContent = state.bookmarks[q.id] ? '★' : '☆';
    bookmarkBtn.classList.toggle('on', !!state.bookmarks[q.id]);
    bookmarkBtn.title = state.bookmarks[q.id] ? '取消收藏' : '收藏本题';

    $('#optionList').innerHTML = q.options.map((text, i) => {
      let cls = 'opt';
      if (answer === i) cls += ' selected';
      if (revealed) {
        if (i === q.answer) cls += ' correct';
        else if (answer === i) cls += ' wrong';
        else cls += ' dim';
      }
      const disabled = revealed || (state.scoring === 'instant' && answer !== undefined);
      return `<button class="${cls}" data-opt="${i}" ${disabled ? 'disabled' : ''}>
        <span class="letter">${LETTERS[i]}</span>
        <span class="opt-text">${esc(text)}</span>
      </button>`;
    }).join('');

    $$('#optionList .opt').forEach(btn => {
      btn.addEventListener('click', () => selectOption(Number(btn.dataset.opt)));
    });

    const feedback = $('#qFeedback');
    if (revealed) {
      feedback.hidden = false;
      feedback.className = 'q-feedback ' + (correct ? 'correct' : 'wrong');
      $('#feedbackIcon').textContent = correct ? '✓' : '✕';
      $('#feedbackTitle').textContent = correct ? '回答正确' : (isSkipped ? '已显示答案' : '回答错误');
      $('#feedbackSub').textContent = `正确答案：${LETTERS[q.answer]}．${q.options[q.answer]}`;
      const answerText = `${LETTERS[q.answer]}．${q.options[q.answer]}`;
      const k = KNOWLEDGE[q.chapterId];
      const bullets = [];
      if (k && k.highYield) bullets.push(k.highYield);
      if (k && k.sections) {
        k.sections.slice(0, 1).forEach(sec => {
          (sec.items || []).slice(0, 3).forEach(item => bullets.push(item));
        });
      }
      const why = q.explanation
        ? q.explanation
        : correct
          ? `你选对了。本题答案为「${answerText}」，属于「${q.chapterShort || q.chapterTitle}」的常考点。`
          : `本题正确答案是「${answerText}」。你选的是「${answer >= 0 ? LETTERS[answer] + '．' + q.options[answer] : '未作答'}」，先对照下方考点，再回看题目。`;
      const knowledgeHtml = bullets.length
        ? `<div class="exp-know">
            <b>本题知识点 · ${esc(q.chapterShort || q.chapterTitle)}</b>
            <ul>${bullets.slice(0, 6).map(item => `<li>${item}</li>`).join('')}</ul>
            <button class="exp-link" onclick="switchView('knowledge')">打开本章完整知识点 →</button>
          </div>`
        : `<button class="exp-link" onclick="switchView('knowledge')">打开本章知识点 →</button>`;
      $('#feedbackBody').innerHTML = `<div class="exp-why"><b>解析</b><p>${esc(why)}</p></div>${knowledgeHtml}`;
      $('#showAnswerBtn').style.display = 'none';
    } else {
      feedback.hidden = true;
      $('#showAnswerBtn').style.display = '';
      if (state.scoring === 'batch' && answer !== undefined) {
        $('#qOriginal').textContent = `原题 ${q.n} · ${q.subjectName} · 已选 ${LETTERS[answer]}，提交本组后判分`;
      }
    }

    const prev = $('.q-footer .nav-btn:first-child');
    const next = $('.q-footer .nav-btn:last-child');
    if (prev) prev.disabled = session.index === 0;
    if (next) next.disabled = false;
    renderBatchButton();
  }

  function renderAnswerSheet() {
    const wrap = $('#answerSheet');
    if (!session) {
      wrap.innerHTML = '<p class="muted tiny" style="padding:6px">开始一组题后，这里会显示答题卡。</p>';
      return;
    }
    wrap.innerHTML = session.questions.map((q, i) => {
      const answer = session.answers[q.id];
      const revealed = session.submitted || (state.scoring === 'instant' && answer !== undefined);
      let cls = 'sheet-cell';
      if (i === session.index) cls += ' current';
      if (revealed) {
        if (answer >= 0 && isCorrect(q, answer)) cls += ' correct';
        else if (answer !== undefined) cls += ' wrong';
      } else if (answer !== undefined) {
        cls += ' selected';
      }
      if (state.bookmarks[q.id]) cls += ' bookmarked';
      return `<button class="${cls}" data-jump="${i}" title="第 ${i + 1} 题">${String(i + 1).padStart(2, '0')}</button>`;
    }).join('');
    $$('#answerSheet .sheet-cell').forEach(btn => {
      btn.addEventListener('click', () => jumpTo(Number(btn.dataset.jump)));
    });
  }

  function renderBatchResult() {
    const panel = $('#batchResult');
    if (!session || !session.submitted) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const answered = session.questions.filter(q => session.answers[q.id] !== undefined && session.answers[q.id] >= 0);
    const correct = answered.filter(q => isCorrect(q, session.answers[q.id])).length;
    const wrong = answered.length - correct;
    const skipped = session.questions.length - answered.length;
    const score = session.questions.length ? Math.round((correct / session.questions.length) * 100) : 0;
    $('#batchScore').textContent = score;
    $('#batchDetail').textContent = `答对 ${correct} 题，答错 ${wrong} 题，未答 ${skipped} 题（共 ${session.questions.length} 题）。`;
  }

  function renderKnowledgeChapterList() {
    const wrap = $('#knowledgeChapterList');
    if (!wrap) return;
    wrap.innerHTML = CHAPTERS.map(ch => {
      const active = ch.id === activeKnowledgeChapter;
      const hasKnowledge = !!KNOWLEDGE[ch.id];
      return `<button class="chapter-item ${active ? 'active' : ''}" data-kchapter="${esc(ch.id)}">
        <span class="ch-name">${esc(ch.title)}</span>
        <span class="ch-count">${hasKnowledge ? '有笔记' : '待补充'}</span>
      </button>`;
    }).join('');
    $$('#knowledgeChapterList .chapter-item').forEach(btn => {
      btn.addEventListener('click', () => {
        activeKnowledgeChapter = btn.dataset.kchapter;
        renderKnowledgeChapterList();
        renderKnowledgeArticle();
      });
    });
  }

  function renderKnowledgeArticle() {
    const wrap = $('#knowledgeArticle');
    if (!wrap) return;
    const ch = getChapter(activeKnowledgeChapter);
    if (!ch) {
      wrap.innerHTML = '<div class="empty-state"><h3>选择一个章节</h3><p>左侧章节会显示核心考点。</p></div>';
      return;
    }
    const k = KNOWLEDGE[ch.id];
    if (!k) {
      wrap.innerHTML = `<div class="hero-kicker">KNOWLEDGE</div><h2>${esc(ch.title)}</h2><p class="muted">这一章的知识点正在整理中，可以先刷本章题目。</p><div class="knowledge-actions"><button class="btn-primary" onclick="startChapter('${esc(ch.id)}')">去刷本章</button></div>`;
      return;
    }
    const sections = (k.sections || []).map(sec => `
      <h3>${esc(sec.title)}</h3>
      ${sec.body ? `<p>${sec.body}</p>` : ''}
      ${sec.items ? `<ul>${sec.items.map(item => `<li>${item}</li>`).join('')}</ul>` : ''}
    `).join('');
    wrap.innerHTML = `
      <div class="hero-kicker">${esc(ch.subjectName)} · ${esc(ch.title)}</div>
      <h2>${esc(k.title || ch.title)}</h2>
      <p class="muted">${esc(k.intro || '')}</p>
      ${sections}
      ${k.highYield ? `<div class="kp-highlight"><b>考前先背：</b>${k.highYield}</div>` : ''}
      <div class="knowledge-actions">
        <button class="btn-primary" onclick="startChapter('${esc(ch.id)}')">去刷本章 ${ch.questions.length} 题 →</button>
        <button class="btn-outline" onclick="switchView('quiz')">回到刷题</button>
      </div>`;
  }

  /* ---------- views ---------- */
  function switchView(view) {
    const quiz = $('#quizView');
    const knowledge = $('#knowledgeView');
    if (view === 'knowledge') {
      quiz.hidden = true;
      knowledge.hidden = false;
      activeKnowledgeChapter = state.chapterId || activeKnowledgeChapter;
      renderKnowledgeChapterList();
      renderKnowledgeArticle();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      knowledge.hidden = true;
      quiz.hidden = false;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    renderNav();
  }

  function goHome(e) {
    if (e) e.preventDefault();
    switchView('quiz');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- modal ---------- */
  function openSettings() {
    syncSettings();
    $('#modal').hidden = false;
  }

  function closeModal() {
    $('#modal').hidden = true;
  }

  function syncSettings() {
    $('#settingDark').checked = !!state.settings.dark;
    $('#settingAutoNext').checked = !!state.settings.autoNext;
    $('#settingShuffle').checked = !!state.settings.shuffle;
  }

  function applyTheme() {
    document.body.classList.toggle('dark', !!state.settings.dark);
    const btn = $('#themeBtn');
    if (btn) btn.textContent = state.settings.dark ? '☀' : '◐';
  }

  /* ---------- search ---------- */
  function openSearch() {
    $('#searchOverlay').hidden = false;
    $('#searchInput').value = '';
    renderSearchResults('');
    setTimeout(() => $('#searchInput').focus(), 30);
  }

  function closeSearch() {
    $('#searchOverlay').hidden = true;
  }

  function renderSearchResults(query) {
    const q = query.trim().toLowerCase();
    const wrap = $('#searchResults');
    if (!q) {
      wrap.innerHTML = '<div class="search-empty">输入关键词，搜索题干、选项或章节。</div>';
      return;
    }
    const results = QUESTIONS.filter(item =>
      item.stem.toLowerCase().includes(q) ||
      item.chapterTitle.toLowerCase().includes(q) ||
      item.options.some(o => o.toLowerCase().includes(q))
    ).slice(0, 40);
    if (!results.length) {
      wrap.innerHTML = '<div class="search-empty">没有找到匹配的题目。</div>';
      return;
    }
    wrap.innerHTML = results.map(item => `
      <button class="search-result" data-qid="${esc(item.id)}">
        <b>${esc(item.stem)}</b>
        <span>${esc(item.chapterTitle)} · 原题 ${item.n}</span>
      </button>`).join('');
    $$('#searchResults .search-result').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.qid;
        const q = QMAP.get(id);
        closeSearch();
        state.mode = 'search';
        session = buildSession('search', { ids: [id] });
        if (session) {
          save();
          switchView('quiz');
          renderAll();
        }
      });
    });
  }

  /* ---------- events ---------- */
  function bind() {
    $('#mainNav').addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.view === 'knowledge') {
        switchView('knowledge');
      } else if (btn.dataset.mode) {
        switchView('quiz');
        startMode(btn.dataset.mode);
      }
    });

    $('#heroStart').addEventListener('click', () => {
      const ch = getChapter(state.chapterId) || CHAPTERS[0];
      if (ch) startChapter(ch.id);
    });

    $('#orderSelect').addEventListener('change', e => {
      state.order = e.target.value;
      save();
      if (session) restartSession();
      else renderModeBar();
    });

    $('#scoringToggle').addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (state.scoring === btn.dataset.scoring) return;
      state.scoring = btn.dataset.scoring;
      save();
      if (session) {
        session.answers = {};
        session.skipped = {};
        session.submitted = false;
        save();
      }
      renderAll();
      toast(state.scoring === 'instant' ? '已切换为即时判分' : '已切换为整组判分，答完记得提交');
    });

    $('#bookmarkBtn').addEventListener('click', toggleBookmark);
    $('#showAnswerBtn').addEventListener('click', showAnswer);
    $('#themeBtn').addEventListener('click', () => {
      state.settings.dark = !state.settings.dark;
      applyTheme();
      save();
    });
    $('#settingsBtn').addEventListener('click', openSettings);
    $('#searchBtn').addEventListener('click', openSearch);

    $('#settingDark').addEventListener('change', e => {
      state.settings.dark = e.target.checked;
      applyTheme();
      save();
    });
    $('#settingAutoNext').addEventListener('change', e => {
      state.settings.autoNext = e.target.checked;
      save();
    });
    $('#settingShuffle').addEventListener('change', e => {
      state.settings.shuffle = e.target.checked;
      save();
      toast(e.target.checked ? '下次开始新一组时生效' : '已关闭选项乱序');
    });

    $('#importFile').addEventListener('change', e => {
      importData(e.target.files && e.target.files[0]);
      e.target.value = '';
    });

    $('#searchInput').addEventListener('input', e => renderSearchResults(e.target.value));
    $('#searchOverlay').addEventListener('click', e => {
      if (e.target === $('#searchOverlay')) closeSearch();
    });

    document.addEventListener('keydown', e => {
      if (!$('#modal').hidden || !$('#searchOverlay').hidden) {
        if (e.key === 'Escape') { closeModal(); closeSearch(); }
        return;
      }
      if (!$('#knowledgeView').hidden) return;
      if (!session) return;
      if (e.target.matches('input, select, textarea')) return;
      const key = e.key.toUpperCase();
      if (['1', '2', '3', '4', '5'].includes(key)) {
        e.preventDefault();
        selectOption(Number(key) - 1);
      } else if (['A', 'B', 'C', 'D', 'E'].includes(key)) {
        e.preventDefault();
        selectOption(LETTERS.indexOf(key));
      } else if (key === 'ARROWRIGHT' || e.key === 'Enter') {
        e.preventDefault();
        goNext();
      } else if (key === 'ARROWLEFT') {
        e.preventDefault();
        goPrev();
      } else if (key === 'B') {
        e.preventDefault();
        toggleBookmark();
      }
    });

    window.addEventListener('beforeunload', () => { state.session = session; save(); });
  }

  /* ---------- boot ---------- */
  function boot() {
    if (!TOTAL) {
      document.body.innerHTML = '<div style="padding:60px;font-family:sans-serif"><h1>题库未加载</h1><p>请先运行 build_data.py 生成 js/data.js。</p></div>';
      return;
    }
    if (session) state.mode = session.mode;
    bind();
    applyTheme();
    renderAll();
    renderNav();
    const note = $('#bankNote');
    if (note) {
      const corrections = (DATA.meta && DATA.meta.corrections) || [];
      note.textContent = `当前收录 ${TOTAL} 题，覆盖 ${CHAPTERS.length} 章。`
        + (corrections.length ? `已按教材校正 ${corrections.length} 处明显矛盾的答案。` : '')
        + ' 题库来自课程 DOCX/PDF，个别 OCR 噪声已清理。';
    }
  }

  window.startMode = startMode;
  window.startChapter = startChapter;
  window.switchView = switchView;
  window.goHome = goHome;
  window.restartSession = restartSession;
  window.submitBatch = submitBatch;
  window.goNext = goNext;
  window.goPrev = goPrev;
  window.resetChapter = resetChapter;
  window.clearWrong = clearWrong;
  window.resetAll = resetAll;
  window.exportData = exportData;
  window.openSettings = openSettings;
  window.closeModal = closeModal;
  window.closeSearch = closeSearch;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
