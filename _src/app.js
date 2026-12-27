/* =========================================================
   诗里山河 · 古诗词闯关
   纯原生 JavaScript，无任何外部依赖；所有数据存在本机。
   ========================================================= */
(() => {
  'use strict';

  const BUILTIN_POEMS = __POEMS_JSON__;
  const STORAGE_KEY = 'shili_shanhe_v1';
  const ROUND_SECONDS_DEFAULT = 60;
  const ROUND_SECONDS_MIN = 15;
  const ROUND_SECONDS_MAX = 300;
  const ROUND_SECONDS_PRESETS = [30, 45, 60, 90, 120];
  const LEGACY_ROUND_SECONDS = 30;
  const TOTAL_ROUNDS = 5;
  const GRADE_NAMES = ['', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级'];
  const CHINESE_ROUND = ['一', '二', '三', '四', '五'];
  const AVATAR_COLORS = [
    { value: '#b6473d', name: '朱砂红', char: '朱' },
    { value: '#36756c', name: '青玉绿', char: '青' },
    { value: '#bd8a3e', name: '鎏金棕', char: '金' },
    { value: '#536da3', name: '黛蓝色', char: '蓝' },
    { value: '#8b5980', name: '烟紫色', char: '紫' }
  ];
  const AUTHOR_ALIASES = { p050: ['卢梅坡'], p102: ['郑板桥'] };
  const TITLE_EXTRA = {
    p023: ['草'],
    p088: ['望湖楼醉书']
  };
  const Q_META = {
    next: { label: '接句', lead: '请接出下一句', placeholder: '写下紧接的下一句…', bubble: '请接出下一句，慢慢想。' },
    blank: { label: '补句', lead: '补全诗中空缺的一句', placeholder: '补上诗中空缺的一句…', bubble: '诗中缺了一句，替它补上吧。' },
    title: { label: '寻诗题', lead: '这两句诗出自哪首诗？', placeholder: '写下诗题…', bubble: '这样的好句，出自哪首诗呢？' },
    author: { label: '认诗人', lead: '这首诗的作者是谁？', placeholder: '写下作者的姓名…', bubble: '猜猜看，这位诗人是谁？' }
  };
  const TIERS = [
    { ratio: 2 / 3, score: 300, label: '文采惊鸿', msg: '文思如泉，落笔生花！' },
    { ratio: 0.4, score: 220, label: '妙笔生花', msg: '才思敏捷，好句天成。' },
    { ratio: 1 / 6, score: 160, label: '渐入佳境', msg: '稳稳答对，渐入佳境。' },
    { ratio: 0, score: 100, label: '勤学有得', msg: '压线落笔，勤学有得！' }
  ];
  const RESULT_TIERS = [
    { line: 1400, name: '诗中状元', seal: '魁', title: '五关全胜，诗才卓然' },
    { line: 1150, name: '才思泉涌', seal: '才', title: '笔下有山河，胸中藏锦绣' },
    { line: 850, name: '吟风弄月', seal: '雅', title: '一程诗路，满袖清香' },
    { line: 500, name: '小小诗童', seal: '童', title: '诗苗初长，来日方长' },
    { line: 0, name: '初涉诗海', seal: '初', title: '初见诗海，已闻墨香' }
  ];
  const SAMPLE_BATCH = [
    '山村咏怀｜邵雍｜宋｜一年级上册',
    '一去二三里，烟村四五家。',
    '亭台六七座，八九十枝花。',
    '译：一眼望去有两三里的远，轻烟笼罩着四五户人家。路边有六七座亭台，还有八九十枝花。',
    '',
    '江上｜王安石｜宋｜三年级上册',
    '江北秋阴一半开，晚云含雨却低回。',
    '青山缭绕疑无路，忽见千帆隐映来。',
    '译：江北秋天的阴云散开了一半，傍晚的云带着雨意低低徘徊。青山层层环绕，正怀疑没有路了，忽然看见许多帆船在远处时隐时现地驶来。'
  ].join('\n');

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function normalize(value) {
    return String(value == null ? '' : value)
      .replace(/[\s\u3000]/g, '')
      .replace(/[，。！？；：、,.!?;:'"“”‘’（）()《》〈〉【】\[\]{}「」『』—\-－…·•~～]/g, '')
      .toLowerCase();
  }
  function stripPunctuation(value) {
    return String(value == null ? '' : value).replace(/[\s\u3000，。！？；：、,.!?;:'"“”‘’（）()《》〈〉【】\[\]{}「」『』—\-－…·•~～]/g, '');
  }
  function cleanLongText(value, limit = 1200) {
    return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim().slice(0, limit);
  }
  function normalizeRoundSeconds(value, fallback = ROUND_SECONDS_DEFAULT) {
    if (value === '' || value === null || value === undefined) return fallback;
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(ROUND_SECONDS_MAX, Math.max(ROUND_SECONDS_MIN, Math.round(number)));
  }
  function formatSecondsText(value) {
    const rounded = Math.round(Number(value) * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }
  function tierAnswerLimit(tier, totalSeconds) {
    return Math.round((Number(totalSeconds) || ROUND_SECONDS_DEFAULT) * (1 - tier.ratio) * 10) / 10;
  }
  function randInt(n) {
    if (n <= 1) return 0;
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        const limit = Math.floor(0x100000000 / n) * n;
        const arr = new Uint32Array(1);
        let attempt = 0;
        do {
          window.crypto.getRandomValues(arr);
          attempt += 1;
        } while (arr[0] >= limit && attempt < 6);
        if (arr[0] < limit) return arr[0] % n;
      }
    } catch (err) { /* fall through to Math.random */ }
    return Math.floor(Math.random() * n);
  }
  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = randInt(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${randInt(1679616).toString(36).padStart(4, '0')}${randInt(1679616).toString(36).padStart(4, '0')}`;
  }
  function firstChar(value) {
    const chars = Array.from(String(value || '').trim());
    return chars[0] || '童';
  }
  function formatDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '刚刚';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  function gradeTermText(grade, term) {
    return `${GRADE_NAMES[grade] || ''}${term === '上' ? '上册' : term === '下' ? '下册' : ''}`;
  }
  function parseGradeTerm(raw) {
    const map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6 };
    const text = String(raw == null ? '' : raw).trim().replace(/\s+/g, '');
    const match = text.match(/^([一二三四五六1-6])(?:年级)?([上下])册?$/);
    if (!match) return null;
    return { grade: map[match[1]], term: match[2] };
  }

  /* ---------------- 本机档案数据 ---------------- */
  function freshDB() {
    return {
      version: 2, profiles: [], records: [], customPoems: [],
      settings: { activeProfileId: null, music: true, roundSeconds: ROUND_SECONDS_DEFAULT }
    };
  }
  function loadDB() {
    const base = freshDB();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return base;
      if (Array.isArray(data.profiles)) {
        const seen = new Set();
        base.profiles = data.profiles.filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && !seen.has(p.id) && (seen.add(p.id), true)).map((p) => ({
          id: String(p.id),
          name: String(p.name || '小诗童').slice(0, 16),
          grade: Number.isInteger(Number(p.grade)) && Number(p.grade) >= 1 && Number(p.grade) <= 6 ? Number(p.grade) : 1,
          color: AVATAR_COLORS.some((c) => c.value === p.color) ? p.color : AVATAR_COLORS[0].value,
          createdAt: Number(p.createdAt) || Date.now()
        })).filter((p) => p.name.trim().length > 0);
      }
      if (Array.isArray(data.records)) {
        const validIds = new Set(base.profiles.map((p) => p.id));
        base.records = data.records.filter((r) => r && typeof r === 'object' && validIds.has(r.profileId) && Number.isFinite(Number(r.score))).map((r) => ({
          id: typeof r.id === 'string' ? r.id : uid('r'),
          profileId: r.profileId,
          score: Math.max(0, Math.round(Number(r.score) || 0)),
          correct: Math.max(0, Math.min(TOTAL_ROUNDS, Math.round(Number(r.correct) || 0))),
          total: TOTAL_ROUNDS,
          duration: Math.max(0, Math.round(Number(r.duration) || 0)),
          scope: String(r.scope || '全部诗卷').slice(0, 30),
          roundSeconds: (r.roundSeconds === undefined || r.roundSeconds === null || r.roundSeconds === '')
            ? LEGACY_ROUND_SECONDS : normalizeRoundSeconds(r.roundSeconds, LEGACY_ROUND_SECONDS),
          date: Number.isNaN(new Date(r.date).getTime()) ? new Date().toISOString() : new Date(r.date).toISOString()
        })).slice(-800);
      }
      if (Array.isArray(data.customPoems)) {
        base.customPoems = data.customPoems.filter((p) => p && typeof p === 'object' && p.title && p.author && p.text && Number.isInteger(Number(p.grade)) && Number(p.grade) >= 1 && Number(p.grade) <= 6 && (p.term === '上' || p.term === '下')).map((p) => ({
          id: typeof p.id === 'string' && p.id.startsWith('c_') ? p.id : uid('c'),
          title: String(p.title).slice(0, 40),
          author: String(p.author).slice(0, 24),
          dynasty: String(p.dynasty || '').slice(0, 12),
          grade: Number(p.grade),
          term: p.term,
          text: String(p.text),
          translation: cleanLongText(p.translation || p.meaning || ''),
          notes: cleanLongText(p.notes),
          custom: true
        }));
      }
      if (data.settings && typeof data.settings === 'object') {
        base.settings.music = data.settings.music !== false;
        base.settings.roundSeconds = normalizeRoundSeconds(data.settings.roundSeconds);
        base.settings.activeProfileId = base.profiles.some((p) => p.id === data.settings.activeProfileId) ? data.settings.activeProfileId : (base.profiles[0] ? base.profiles[0].id : null);
      } else if (base.profiles.length) {
        base.settings.activeProfileId = base.profiles[0].id;
      }
      return base;
    } catch (error) {
      console.warn('读取本机档案失败，将使用临时新档案。', error);
      return base;
    }
  }
  let db = loadDB();
  function saveDB() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      return true;
    } catch (error) {
      console.warn('保存本机档案失败。', error);
      toast('浏览器暂时不能保存档案，请检查是否处于隐私模式或存储空间已满。', 'warn');
      return false;
    }
  }
  function activeProfile() {
    return db.profiles.find((p) => p.id === db.settings.activeProfileId) || null;
  }
  function colorMeta(color) {
    return AVATAR_COLORS.find((c) => c.value === color) || AVATAR_COLORS[0];
  }
  function allPoems() {
    return BUILTIN_POEMS.concat(db.customPoems);
  }
  function poemById(id) {
    return allPoems().find((p) => p.id === id) || null;
  }
  function linesOf(poem) {
    return String(poem.text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }
  function scopePoems(scope) {
    const grade = Number(scope.grade) || 0;
    const term = scope.term || 'all';
    return allPoems().filter((p) => (grade === 0 || p.grade === grade) && (grade === 0 || term === 'all' || p.term === term));
  }
  function scopeLabel(scope) {
    const grade = Number(scope.grade) || 0;
    if (!grade) return '全部诗卷';
    if (!scope.term || scope.term === 'all') return `${GRADE_NAMES[grade]}全学年`;
    return `${GRADE_NAMES[grade]}${scope.term}册`;
  }
  function poemScopeText(poem) {
    return `${GRADE_NAMES[poem.grade]}${poem.term}册`;
  }

  /* ---------------- 出题与判题 ---------------- */
  function titleVariants(poem) {
    const variants = [poem.title];
    const base = String(poem.title).replace(/[（(][^）)]*[）)]/g, '').trim();
    if (base && base !== poem.title) variants.push(base);
    if (TITLE_EXTRA[poem.id]) variants.push(...TITLE_EXTRA[poem.id]);
    if (/^己亥杂诗/.test(poem.title)) variants.push('己亥杂诗其五');
    if (/^四时田园杂兴/.test(poem.title)) variants.push(poem.title.replace(/[（(][^）)]*[）)]/g, '').trim());
    return Array.from(new Set(variants.map(normalize).filter(Boolean)));
  }
  function authorVariants(poem) {
    return Array.from(new Set([poem.author].concat(AUTHOR_ALIASES[poem.id] || []).map(normalize).filter(Boolean)));
  }
  function questionTypesFor(poem) {
    const lines = linesOf(poem);
    const types = [];
    if (lines.length >= 2) {
      types.push('next', 'blank');
    }
    types.push('title');
    if (poem.author && normalize(poem.author) !== '佚名') types.push('author');
    return types;
  }
  function buildQuestion(poem, type) {
    const lines = linesOf(poem);
    const meta = poem.dynasty && poem.dynasty.trim() ? `${poem.dynasty} · ${poem.author}` : poem.author;
    const q = {
      type, poemId: poem.id, title: poem.title, author: poem.author, dynasty: poem.dynasty || '',
      lines, answers: [], target: '', answerDisplay: '', hint: '', contextLabel: '', lead: Q_META[type].lead,
      placeholder: Q_META[type].placeholder, highlight: [], prevIndex: -1, missingIndex: -1, blankStart: 0, blankEnd: -1
    };
    if (type === 'next') {
      const idx = randInt(lines.length - 1);
      const target = lines[idx + 1];
      q.prevIndex = idx; q.target = target; q.answerDisplay = target; q.answers = [normalize(target)];
      q.highlight = [idx + 1]; q.contextLabel = `《${poem.title}》 · ${meta}`;
      const clean = stripPunctuation(target);
      q.hint = `下一句以“${firstChar(clean)}”开头，共 ${normalize(target).length} 个字。`;
    } else if (type === 'blank') {
      const idx = 1 + randInt(lines.length - 1);
      const target = lines[idx];
      q.missingIndex = idx; q.target = target; q.answerDisplay = target; q.answers = [normalize(target)];
      q.blankStart = Math.max(0, idx - 1); q.blankEnd = Math.min(lines.length - 1, idx + 1);
      q.highlight = [idx]; q.contextLabel = `《${poem.title}》 · ${meta}`;
      q.hint = `空缺的一句以“${firstChar(stripPunctuation(target))}”开头，共 ${normalize(target).length} 个字。`;
    } else if (type === 'title') {
      const baseTitle = String(poem.title).replace(/[（(][^）)]*[）)]/g, '').trim() || poem.title;
      q.answers = titleVariants(poem); q.target = poem.title; q.answerDisplay = poem.title;
      q.highlight = lines.length > 1 ? [0, 1] : [0];
      q.contextLabel = meta;
      q.hint = `诗题以“${firstChar(baseTitle)}”开头，共 ${normalize(baseTitle).length} 个字（不计标点）。`;
    } else if (type === 'author') {
      q.answers = authorVariants(poem); q.target = poem.author; q.answerDisplay = poem.author;
      q.highlight = lines.length > 1 ? [0, 1] : [0];
      q.contextLabel = `《${poem.title}》${poem.dynasty ? ` · ${poem.dynasty}` : ''}`;
      q.hint = `作者以“${firstChar(stripPunctuation(poem.author))}”开头，共 ${normalize(poem.author).length} 个字。`;
    }
    return q;
  }
  function tierForRemaining(seconds, totalSeconds = ROUND_SECONDS_DEFAULT) {
    const total = Math.max(1, Number(totalSeconds) || ROUND_SECONDS_DEFAULT);
    const remaining = Number(seconds) || 0;
    return TIERS.find((tier) => remaining >= total * tier.ratio) || TIERS[TIERS.length - 1];
  }

  /* ---------------- 本机合成音乐（Web Audio） ---------------- */
  function createAudioController(initialEnabled) {
    let enabled = initialEnabled !== false;
    let ctx = null;
    let master = null;
    let musicBus = null;
    let sfxBus = null;
    let reverb = null;
    let running = false;
    let unlocked = false;
    let timerId = null;
    let events = [];
    let phraseStart = 0;
    let phraseCount = 0;
    let lastPattern = -1;
    let notesScheduled = 0;
    let starting = false;
    const pluckCache = new Map();
    const BEAT = 0.72;
    const PHRASE_BEATS = 16;
    const F = {
      C2: 65.41, G2: 98.0, C3: 130.81, D3: 146.83, E3: 164.81, G3: 196.0, A3: 220.0,
      C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.0, A4: 440.0,
      C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0, C6: 1046.5
    };
    // 每句以五声音阶写成：古筝拨弦为骨，洞箫长音为气，低音为山河底色。
    const PHRASES = [
      {
        pluck: [[0, 'E4', .22], [1, 'G4', .18], [2, 'A4', .22], [3.5, 'C5', .24], [5, 'A4', .19], [6, 'G4', .17], [7.5, 'E4', .20], [9, 'D4', .16], [10.5, 'E4', .18], [11.5, 'G4', .18], [13, 'E4', .20], [14.5, 'D4', .15]],
        flute: [[3.5, 'A4', 3.0, .052], [11, 'G4', 3.3, .048]]
      },
      {
        pluck: [[0, 'C5', .22], [1, 'D5', .18], [2, 'E5', .22], [3, 'D5', .18], [4.5, 'C5', .19], [6, 'A4', .19], [7.5, 'G4', .16], [9, 'A4', .18], [10, 'G4', .16], [11.5, 'E4', .19], [13, 'D4', .15], [14.5, 'C4', .14]],
        flute: [[2, 'E5', 3.0, .046], [9, 'A4', 3.4, .05]]
      },
      {
        pluck: [[0, 'G4', .21], [1.5, 'A4', .18], [2.5, 'C5', .21], [3.5, 'D5', .20], [5, 'E5', .23], [6.5, 'D5', .18], [7.5, 'C5', .19], [9, 'A4', .18], [10.5, 'G4', .16], [12, 'E4', .20], [13.5, 'G4', .16]],
        flute: [[5, 'C5', 3.2, .046], [12, 'E4', 2.8, .052]]
      },
      {
        pluck: [[0, 'E4', .20], [1, 'D4', .16], [2, 'E4', .18], [3.5, 'G4', .20], [5, 'A4', .22], [6.5, 'G4', .17], [8, 'E4', .18], [9.5, 'D4', .15], [11, 'E4', .19], [12.5, 'G4', .18], [14, 'E4', .19]],
        flute: [[5, 'A4', 3.4, .048], [12.5, 'G4', 2.4, .044]]
      },
      {
        pluck: [[0, 'C4', .18], [1, 'E4', .18], [2, 'G4', .20], [3, 'A4', .21], [4.5, 'C5', .23], [6, 'A4', .18], [7, 'G4', .17], [8.5, 'E4', .18], [10, 'G4', .19], [11.5, 'A4', .19], [13, 'C5', .21], [14.5, 'A4', .15]],
        flute: [[4.5, 'E5', 3.2, .04], [11, 'C5', 3.2, .044]]
      }
    ];

    function announce() {
      if (typeof updateMusicButton === 'function') updateMusicButton();
    }
    function ensureContext() {
      if (ctx) return ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createDynamicsCompressor();
        master.threshold.value = -17;
        master.knee.value = 22;
        master.ratio.value = 3;
        master.attack.value = 0.008;
        master.release.value = 0.25;
        const output = ctx.createGain();
        output.gain.value = 0.82;
        master.connect(output);
        output.connect(ctx.destination);
        musicBus = ctx.createGain();
        musicBus.gain.value = 0.0001;
        musicBus.connect(master);
        sfxBus = ctx.createGain();
        sfxBus.gain.value = 0.75;
        sfxBus.connect(master);
        reverb = ctx.createConvolver();
        const seconds = 2.9;
        const length = Math.floor(ctx.sampleRate * seconds);
        const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
        for (let ch = 0; ch < 2; ch += 1) {
          const data = impulse.getChannelData(ch);
          for (let i = 0; i < length; i += 1) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.7);
          }
        }
        reverb.buffer = impulse;
        const wet = ctx.createGain();
        wet.gain.value = 0.31;
        reverb.connect(wet);
        wet.connect(master);
        musicBus.connect(reverb);
        const sfxSend = ctx.createGain();
        sfxSend.gain.value = 0.42;
        sfxBus.connect(sfxSend);
        sfxSend.connect(reverb);
        ctx.onstatechange = () => {
          if (ctx && ctx.state === 'running' && enabled && unlocked) {
            if (!running) startMusic();
            else schedulerTick();
          }
          announce();
        };
        return ctx;
      } catch (error) {
        console.warn('本机暂时无法启用音乐。', error);
        ctx = null;
        return null;
      }
    }
    function makePluckBuffer(freq) {
      const key = Math.round(freq * 100);
      if (pluckCache.has(key)) return pluckCache.get(key);
      const sr = ctx.sampleRate;
      const duration = 2.35;
      const length = Math.floor(sr * duration);
      const period = Math.max(2, Math.round(sr / freq));
      const out = new Float32Array(length);
      let lp = 0;
      for (let i = 0; i <= period && i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        lp += 0.48 * (white - lp);
        out[i] = lp;
      }
      for (let i = period + 1; i < length; i += 1) {
        out[i] = (out[i - period] + out[i - period - 1]) * 0.5 * 0.9973;
      }
      let peak = 0.0001;
      for (let i = 0; i < length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
      const scale = 0.62 / peak;
      const fadeIn = Math.min(64, length);
      const fadeOut = Math.min(length, Math.floor(sr * 0.45));
      for (let i = 0; i < length; i += 1) {
        let value = out[i] * scale;
        if (i < fadeIn) value *= i / fadeIn;
        const tailFrom = length - fadeOut;
        if (i > tailFrom) {
          const t = (length - i) / fadeOut;
          value *= t * t;
        }
        out[i] = value;
      }
      const buffer = ctx.createBuffer(1, length, sr);
      buffer.copyToChannel(out, 0);
      pluckCache.set(key, buffer);
      return buffer;
    }
    function playPluck(dest, time, freq, gain, pan = 0.5) {
      try {
        const source = ctx.createBufferSource();
        source.buffer = makePluckBuffer(freq);
        const g = ctx.createGain();
        g.gain.value = gain;
        source.connect(g);
        if (ctx.createStereoPanner) {
          const panner = ctx.createStereoPanner();
          panner.pan.value = Math.max(-1, Math.min(1, (pan - 0.5) * 1.6));
          g.connect(panner);
          panner.connect(dest);
        } else {
          g.connect(dest);
        }
        source.start(Math.max(ctx.currentTime, time));
        source.stop(Math.max(ctx.currentTime, time) + 2.4);
        notesScheduled += 1;
      } catch (error) { /* 忽略单次合成失败，不影响游戏 */ }
    }
    function playFlute(dest, time, dur, freq, gain, attack = 0.24, release = 0.55) {
      try {
        const start = Math.max(ctx.currentTime, time);
        const end = start + dur + release;
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(0.0001, start);
        envelope.gain.linearRampToValueAtTime(gain, start + attack);
        envelope.gain.setValueAtTime(gain, start + Math.max(attack + 0.05, dur - 0.12));
        envelope.gain.exponentialRampToValueAtTime(0.0001, end);
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const osc2 = ctx.createOscillator();
        osc2.type = 'triangle';
        osc2.frequency.value = freq * 2;
        const shimmer = ctx.createGain();
        shimmer.gain.value = 0.065;
        osc.connect(envelope);
        osc2.connect(shimmer);
        shimmer.connect(envelope);
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 4.5 + Math.random() * 0.7;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 3.2 + Math.min(3, freq * 0.002);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.detune);
        lfoGain.connect(osc2.detune);
        envelope.connect(dest);
        osc.start(start); osc2.start(start); lfo.start(start);
        osc.stop(end + 0.04); osc2.stop(end + 0.04); lfo.stop(end + 0.04);
        notesScheduled += 1;
      } catch (error) { /* noop */ }
    }
    function playPad(dest, time, dur, freq, gain) {
      try {
        const start = Math.max(ctx.currentTime, time);
        const end = start + dur + 2.4;
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(0.0001, start);
        envelope.gain.linearRampToValueAtTime(gain, start + 2.2);
        envelope.gain.setValueAtTime(gain, start + Math.max(2.35, dur));
        envelope.gain.exponentialRampToValueAtTime(0.0001, end);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 420;
        filter.Q.value = 0.4;
        const oscA = ctx.createOscillator();
        oscA.type = 'sine';
        oscA.frequency.value = freq * 0.998;
        const oscB = ctx.createOscillator();
        oscB.type = 'triangle';
        oscB.frequency.value = freq * 1.002;
        const bGain = ctx.createGain();
        bGain.gain.value = 0.22;
        oscA.connect(filter);
        oscB.connect(bGain);
        bGain.connect(filter);
        filter.connect(envelope);
        envelope.connect(dest);
        oscA.start(start); oscB.start(start);
        oscA.stop(end + 0.05); oscB.stop(end + 0.05);
        notesScheduled += 1;
      } catch (error) { /* noop */ }
    }
    function planPhrase() {
      let choice = randInt(PHRASES.length);
      if (choice === lastPattern) choice = (choice + 1 + randInt(PHRASES.length - 1)) % PHRASES.length;
      lastPattern = choice;
      const pattern = PHRASES[choice];
      const t0 = phraseStart;
      const jitter = () => (Math.random() - 0.5) * 0.028;
      events.push({ kind: 'pluck', time: t0 + 0.01, freq: F.C3, gain: 0.11, pan: 0.48 });
      for (const [beat, note, gain] of pattern.pluck) {
        const t = t0 + beat * BEAT + jitter();
        events.push({ kind: 'pluck', time: t, freq: F[note], gain, pan: 0.34 + Math.random() * 0.32 });
        if (beat >= 2 && F[note] > 400 && Math.random() < 0.5) {
          events.push({ kind: 'pluck', time: t + 0.028, freq: F[note] / 2, gain: gain * 0.3, pan: 0.68 });
        }
      }
      for (const [beat, note, dur, gain] of pattern.flute) {
        events.push({ kind: 'flute', time: t0 + beat * BEAT + 0.03, freq: F[note], dur, gain });
      }
      if (phraseCount % 2 === 0) {
        events.push({ kind: 'pad', time: t0, freq: F.C3, gain: 0.034, dur: PHRASE_BEATS * BEAT * 2 + 0.8 });
        events.push({ kind: 'pad', time: t0, freq: F.G3, gain: 0.019, dur: PHRASE_BEATS * BEAT * 2 + 0.8 });
      }
      events.sort((a, b) => a.time - b.time);
      phraseCount += 1;
      phraseStart += PHRASE_BEATS * BEAT;
    }
    function schedulerTick() {
      if (!ctx || !running || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      while (phraseStart < now + 1.7) planPhrase();
      while (events.length && events[0].time < now + 0.5) {
        const evt = events.shift();
        if (evt.time < now - 0.08) continue;
        if (evt.kind === 'pluck') playPluck(musicBus, evt.time, evt.freq, evt.gain, evt.pan);
        else if (evt.kind === 'flute') playFlute(musicBus, evt.time, evt.dur, evt.freq, evt.gain);
        else if (evt.kind === 'pad') playPad(musicBus, evt.time, evt.dur, evt.freq, evt.gain);
      }
    }
    function startMusic() {
      if (!ctx || !enabled || running || ctx.state !== 'running') return;
      running = true;
      const now = ctx.currentTime;
      events = [];
      phraseStart = now + 0.45;
      phraseCount = 0;
      lastPattern = -1;
      try {
        musicBus.gain.cancelScheduledValues(now);
        musicBus.gain.setValueAtTime(Math.max(0.0001, musicBus.gain.value), now);
        musicBus.gain.linearRampToValueAtTime(0.88, now + 1.1);
      } catch (error) { /* noop */ }
      schedulerTick();
      if (timerId) clearInterval(timerId);
      timerId = setInterval(schedulerTick, 90);
      announce();
    }
    function stopMusic() {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      running = false;
      events = [];
      if (ctx && musicBus) {
        try {
          const now = ctx.currentTime;
          musicBus.gain.cancelScheduledValues(now);
          musicBus.gain.setValueAtTime(Math.max(0.0001, musicBus.gain.value), now);
          musicBus.gain.linearRampToValueAtTime(0.0001, now + 0.28);
        } catch (error) { /* noop */ }
      }
      announce();
    }
    async function unlock() {
      if (!enabled) return;
      const c = ensureContext();
      if (!c) return;
      unlocked = true;
      if (c.state === 'running') {
        if (!running) startMusic();
        return;
      }
      try {
        await c.resume();
      } catch (error) { /* 等待下一次用户手势 */ }
      if (enabled && c.state === 'running') {
        if (!running) startMusic();
      } else {
        announce();
      }
    }
    function setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled) stopMusic();
      else if (ctx && ctx.state === 'running') {
        unlocked = true;
        if (!running) startMusic();
      }
      announce();
    }
    function sfx(kind) {
      if (!enabled || !ctx || ctx.state !== 'running' || !sfxBus) return;
      const t = ctx.currentTime + 0.015;
      if (kind === 'correct') {
        [[0, 'C5', .14], [.085, 'E5', .13], [.17, 'G5', .12], [.255, 'C6', .105]].forEach(([d, n, g]) => playPluck(sfxBus, t + d, F[n], g, 0.5));
      } else if (kind === 'win') {
        [['C5', 0], ['D5', .1], ['E5', .2], ['G5', .31], ['A5', .42], ['C6', .54]].forEach(([n, d]) => playPluck(sfxBus, t + d, F[n], .13, 0.5));
        playFlute(sfxBus, t + .32, 1.5, F.E5, .045, .2, .7);
      } else if (kind === 'wrong') {
        playPluck(sfxBus, t, F.D3, .13, 0.45);
        playPluck(sfxBus, t + .12, F.C3 * 0.94, .10, 0.55);
      } else if (kind === 'timeout') {
        playPluck(sfxBus, t, F.A4, .1, 0.5);
        playPluck(sfxBus, t + .17, F.E4, .085, 0.45);
      } else if (kind === 'hint') {
        playPluck(sfxBus, t, F.E5, .085, 0.5);
        playPluck(sfxBus, t + .1, F.A5, .07, 0.56);
      }
    }
    return {
      unlock, setEnabled, sfx,
      isRunning: () => running,
      isEnabled: () => enabled,
      state: () => ({
        enabled, unlocked, running,
        context: ctx ? ctx.state : 'none',
        phrases: phraseCount,
        notesScheduled,
        pendingEvents: events.length
      })
    };
  }
  const audio = createAudioController(db.settings.music !== false);

  /* ---------------- 画面人物：诗卷先生 / 小诗童 ---------------- */
  function poetSVG() {
    return `
    <svg viewBox="0 0 260 460" role="img" aria-label="诗卷先生">
      <ellipse cx="132" cy="440" rx="92" ry="12" fill="#16312f" opacity=".25"/>
      <path d="M79 188 C57 250 51 344 63 421 C94 442 163 447 206 421 C211 348 200 248 176 181 Z" fill="#1e4343"/>
      <path d="M83 178 C103 157 146 157 170 176 L198 407 C176 430 106 435 68 411 L72 290 Z" fill="#326a65"/>
      <path d="M83 178 C92 227 85 322 68 411 C88 423 107 429 126 432 L128 234 L113 173 Z" fill="#3c7770"/>
      <path d="M105 163 L128 213 L154 161 L140 151 L128 177 L115 151 Z" fill="#f4eddf" stroke="#d4c4a6" stroke-width="1"/>
      <path d="M107 164 L128 204 L149 163" fill="none" stroke="#bca783" stroke-width="1.4"/>
      <path d="M154 162 C159 200 173 220 188 231 L180 188 Z" fill="#254f4e" opacity=".9"/>
      <path d="M82 183 C52 204 31 259 34 320 C36 349 54 360 76 343 C88 321 92 286 101 252 Z" fill="#3b7770"/>
      <path d="M43 306 C48 329 61 336 75 326" fill="none" stroke="#244e4d" stroke-width="2" opacity=".55"/>
      <path d="M39 280 C45 251 59 220 78 198" fill="none" stroke="#82b0a4" stroke-width="2" opacity=".35"/>
      <path d="M171 183 C203 207 227 259 224 320 C222 347 203 356 183 335 C172 314 167 280 159 244 Z" fill="#2d615d"/>
      <path d="M214 304 C209 328 195 333 184 320" fill="none" stroke="#1d4544" stroke-width="2" opacity=".5"/>
      <path d="M75 274 C108 285 155 286 188 273 L194 293 C158 305 106 306 69 295 Z" fill="#9d3c30"/>
      <path d="M129 284 L129 322" stroke="#7e2f25" stroke-width="8" stroke-linecap="round" opacity=".9"/>
      <path d="M129 307 l0 24" stroke="#b38a4e" stroke-width="3" stroke-linecap="round"/>
      <circle cx="129" cy="289" r="6" fill="#e8cc96"/><circle cx="129" cy="289" r="3" fill="#b99254"/>
      <path d="M164 292 C167 305 167 320 163 334" fill="none" stroke="#d9b477" stroke-width="2"/>
      <circle cx="163" cy="339" r="8" fill="#78a99a" stroke="#d8c08e" stroke-width="1.5"/>
      <ellipse cx="70" cy="342" rx="14" ry="11" fill="#efd1aa" transform="rotate(-24 70 342)"/>
      <g transform="rotate(-10 190 298)">
        <rect x="160" y="272" width="72" height="28" rx="13" fill="#f2e4c8" stroke="#9d7e4d" stroke-width="1.6"/>
        <ellipse cx="163" cy="286" rx="8" ry="15" fill="#d9c199" stroke="#8f6f42" stroke-width="1.6"/>
        <path d="M181 279 H217 M181 286 H219 M181 293 H210" stroke="#8f744b" stroke-width="1.2" opacity=".6" stroke-linecap="round"/>
        <path d="M160 286 C148 292 154 308 161 314" fill="none" stroke="#b33f32" stroke-width="2.2"/>
      </g>
      <ellipse cx="199" cy="333" rx="15" ry="11" fill="#efd1aa" transform="rotate(20 199 333)"/>
      <path d="M112 153 h35 v30 h-35z" fill="#e4c39a"/>
      <path d="M87 94 C86 55 111 34 139 36 C172 35 194 66 187 107 C183 126 176 140 167 148 L103 149 C92 135 86 116 87 94Z" fill="#273b3a"/>
      <ellipse cx="139" cy="31" rx="27" ry="24" fill="#263b3a"/>
      <ellipse cx="138" cy="30" rx="16" ry="13" fill="none" stroke="#3e5a56" stroke-width="2.5" opacity=".7"/>
      <path d="M98 38 L176 29" stroke="#caa25f" stroke-width="5" stroke-linecap="round"/>
      <circle cx="98" cy="38" r="4.5" fill="#e3c27f"/><circle cx="176" cy="29" r="4.5" fill="#e3c27f"/>
      <path d="M101 108 C100 80 116 64 139 64 C164 64 178 82 176 109 C175 137 160 164 138 169 C116 163 103 138 101 108Z" fill="#f2d5ae"/>
      <path d="M101 110 C88 101 85 121 96 130 C100 132 104 130 104 126" fill="#edcda4" stroke="#c99b72" stroke-width="1.4"/>
      <path d="M176 109 C187 104 190 121 181 129" fill="#edcda4" stroke="#c99b72" stroke-width="1.4"/>
      <path d="M98 100 C106 74 127 67 140 68 C155 68 172 80 179 101 C166 88 157 82 147 80 C138 96 118 104 99 108 Z" fill="#293d3b"/>
      <path d="M100 94 C95 106 94 121 99 136" fill="none" stroke="#293d3b" stroke-width="8" stroke-linecap="round"/>
      <path d="M177 97 C182 110 180 125 176 136" fill="none" stroke="#293d3b" stroke-width="7" stroke-linecap="round"/>
      <path d="M111 108 q10 -6 21 -1 M147 106 q11 -4 20 2" fill="none" stroke="#4a4a43" stroke-width="2.5" stroke-linecap="round"/>
      <g class="poet-eye">
        <path d="M112 117 q9 7 19 0" fill="none" stroke="#2c3c3a" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M149 116 q9 6 18 0" fill="none" stroke="#2c3c3a" stroke-width="2.2" stroke-linecap="round"/>
      </g>
      <path d="M114 125 q8 4 15 0 M151 123 q8 4 14 0" stroke="#d7a784" stroke-width="1.5" fill="none" opacity=".55" stroke-linecap="round"/>
      <path d="M139 116 C137 127 136 134 134 139 C137 143 142 142 146 140" fill="none" stroke="#bf8e66" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M109 143 C105 182 115 224 138 255 C159 224 171 185 167 143 C153 152 146 156 138 156 C129 155 121 152 109 143 Z" fill="#f4eee1" stroke="#d7cebb" stroke-width="1.4"/>
      <path d="M124 157 C119 186 125 213 136 236 M148 156 C154 183 151 208 141 236 M137 165 C135 190 137 212 138 232" fill="none" stroke="#cfc6b5" stroke-width="1.5" stroke-linecap="round" opacity=".8"/>
      <path d="M117 145 C126 137 133 141 139 147 C144 141 152 139 162 145" fill="none" stroke="#e8e0d0" stroke-width="5" stroke-linecap="round"/>
      <path d="M123 147 C128 151 133 152 140 149 C146 152 153 150 158 146" fill="none" stroke="#a86b56" stroke-width="2" stroke-linecap="round" opacity=".7"/>
      <path d="M90 342 C99 369 92 397 83 415 M158 342 C160 374 159 399 158 423 M119 326 C116 355 117 387 122 415" fill="none" stroke="#275651" stroke-width="2" opacity=".55" stroke-linecap="round"/>
      <path d="M76 407 C110 425 161 426 193 407" fill="none" stroke="#c6a265" stroke-width="3" opacity=".52"/>
      <rect x="162" y="248" width="21" height="21" rx="3" fill="#a74235" opacity=".9"/>
      <text x="172.5" y="264" font-size="15" text-anchor="middle" fill="#f7e8cb" font-family="KaiTi,STKaiti,serif">诗</text>
    </svg>`;
  }
  function studentSVG() {
    return `
    <svg viewBox="0 0 230 340" role="img" aria-label="正在答题的小诗童">
      <ellipse cx="115" cy="326" rx="84" ry="10" fill="#142b28" opacity=".25"/>
      <g class="kid-inner">
        <path d="M151 133 C174 146 190 172 189 197 C184 212 168 213 160 199 C158 179 151 158 143 146 Z" style="fill:var(--kid-color)" opacity=".92"/>
        <ellipse cx="177" cy="206" rx="9" ry="8" fill="#f5d7b5" stroke="#d7aa84" stroke-width="1"/>
        <path d="M86 270 C86 286 85 300 81 314 L102 316 C102 301 103 285 107 270 Z" fill="#3c5653"/>
        <path d="M122 270 C124 286 125 300 126 314 L146 314 C142 300 139 285 137 270 Z" fill="#314a48"/>
        <path d="M77 312 C87 308 97 310 103 314 L104 324 C93 327 82 326 76 321 Z" fill="#3e2b22"/>
        <path d="M123 312 C133 309 142 310 149 314 L148 324 C138 327 127 325 121 321 Z" fill="#3e2b22"/>
        <path d="M75 134 C92 118 143 117 158 135 C168 176 169 238 176 296 C148 310 87 311 53 296 C64 238 64 176 75 134 Z" style="fill:var(--kid-color)"/>
        <path d="M75 134 C68 180 64 245 54 295 C70 303 83 303 91 302 C85 245 88 182 97 127 Z" fill="#000" opacity=".1"/>
        <path d="M158 135 C163 189 168 246 176 296 C168 300 160 302 152 303 C153 244 147 186 138 125 Z" fill="#000" opacity=".13"/>
        <path d="M103 126 L119 163 L136 125 L128 119 L119 140 L110 119 Z" fill="#fff2db" stroke="#e2c59b" stroke-width="1"/>
        <path d="M110 123 C108 146 110 168 122 187 C132 168 137 146 137 123" fill="none" stroke="#f5d9a2" stroke-width="3" opacity=".88"/>
        <path d="M122 186 C119 193 122 201 128 204 C135 200 137 193 134 186 Z" fill="#f8ecd6" opacity=".92"/>
        <path d="M71 194 C93 204 136 204 159 193 L162 206 C135 216 92 216 68 207 Z" fill="#e8c78c" opacity=".9"/>
        <path d="M77 197 C98 205 133 205 153 197" fill="none" stroke="#fff0cf" stroke-width="1.4" opacity=".6"/>
        <path d="M143 207 C141 221 144 230 145 238" fill="none" stroke="#c89e5c" stroke-width="2"/>
        <circle cx="145" cy="241" r="6.5" fill="#7bb1a1" stroke="#f0d7a5" stroke-width="1.4"/>
        <path d="M146 248 l-2 12" stroke="#b64438" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M55 287 C87 301 142 301 173 287" fill="none" stroke="#f3d7a2" stroke-width="3" opacity=".8"/>
        <path d="M58 278 C90 291 141 291 170 278" fill="none" stroke="#f3d7a2" stroke-width="1.6" stroke-dasharray="3 7" opacity=".7"/>
        <path d="M111 118 h25 v22 h-25 z" fill="#e7c59d"/>
        <ellipse class="kid-ribbon" cx="82" cy="31" rx="20" ry="19" fill="#283d3c"/>
        <ellipse class="kid-ribbon2" cx="144" cy="30" rx="19" ry="18" fill="#283d3c"/>
        <path d="M70 35 C56 40 51 52 47 65 C58 59 67 55 76 48 Z" fill="#bd4035"/>
        <path d="M95 38 C104 43 112 50 119 60 C108 56 99 52 90 46 Z" fill="#bd4035" opacity=".92"/>
        <path d="M132 34 C126 42 120 50 113 60 C123 55 133 51 141 44 Z" fill="#bd4035" opacity=".9"/>
        <path d="M157 37 C168 43 176 51 182 63 C172 58 162 54 153 49 Z" fill="#bd4035"/>
        <circle cx="82" cy="44" r="4.8" fill="#e6c47e"/><circle cx="144" cy="42" r="4.8" fill="#e6c47e"/>
        <path d="M69 81 C63 52 84 32 114 32 C142 32 164 51 158 85 C153 65 140 56 127 54 C116 67 94 78 71 82 Z" fill="#283d3c"/>
        <path d="M70 75 C69 53 90 40 114 40 C140 40 157 56 157 80 C156 108 137 129 111 131 C88 127 72 105 70 75Z" fill="#f7dcc0" stroke="#d9ab87" stroke-width="1.2"/>
        <path d="M156 82 C167 82 167 98 157 102" fill="#f5d5b3" stroke="#d9ab87" stroke-width="1.2"/>
        <path d="M158 83 C162 93 161 106 155 116" fill="none" stroke="#283d3c" stroke-width="8" stroke-linecap="round"/>
        <path d="M85 71 q8 -5 16 -1 M119 69 q8 -4 16 1" fill="none" stroke="#4b443c" stroke-width="2.1" stroke-linecap="round"/>
        <ellipse cx="94" cy="83" rx="6.6" ry="7.3" fill="#fffaf0"/>
        <ellipse cx="126" cy="82" rx="6.5" ry="7.2" fill="#fffaf0"/>
        <circle cx="91.6" cy="84" r="3.8" fill="#263938"/><circle cx="123.5" cy="83" r="3.8" fill="#263938"/>
        <circle cx="90.5" cy="82.6" r="1.25" fill="#fff"/><circle cx="122.4" cy="81.6" r="1.25" fill="#fff"/>
        <path d="M87 75 q7 -3 13 0 M119 74 q7 -3 13 0" fill="none" stroke="#35403c" stroke-width="1.5" stroke-linecap="round" opacity=".65"/>
        <path d="M108 92 C106 96 105 98 104 100 C106 102 109 102 111 100" fill="none" stroke="#cf9e7d" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M103 107 C108 112 117 113 123 106" fill="none" stroke="#a86454" stroke-width="2" stroke-linecap="round"/>
        <ellipse cx="82" cy="100" rx="10" ry="5" fill="#e89d8f" opacity=".38"/>
        <ellipse cx="137" cy="99" rx="9" ry="5" fill="#e89d8f" opacity=".34"/>
        <g class="brush-arm">
          <path d="M85 131 C64 143 47 164 37 185 C37 198 50 206 64 198 C77 180 85 167 99 152 Z" style="fill:var(--kid-color)"/>
          <path d="M85 131 C80 152 66 175 47 192" fill="none" stroke="#fff0d4" stroke-width="2" opacity=".3"/>
          <path d="M39 183 C34 183 32 190 35 195" fill="none" stroke="#f4d79d" stroke-width="5" stroke-linecap="round"/>
          <path d="M46 180 L4 256" stroke="#8a5c34" stroke-width="4.6" stroke-linecap="round"/>
          <path d="M46 180 L50 172" stroke="#6f4829" stroke-width="4.6" stroke-linecap="round"/>
          <path d="M4 256 C2 262 0 268 0 275 C7 272 12 264 15 257 Z" fill="#2b302d"/>
          <path d="M0 275 C5 273 10 267 14 259" fill="none" stroke="#655b4c" stroke-width="1.4" opacity=".65"/>
          <ellipse cx="34" cy="202" rx="10" ry="8" fill="#f7d9b6" stroke="#dcb18d" stroke-width="1" transform="rotate(-30 34 202)"/>
          <path d="M40 196 q3 2 5 5" fill="none" stroke="#d6a582" stroke-width="1.2" stroke-linecap="round"/>
        </g>
      </g>
    </svg>`;
  }

  /* ---------------- 花瓣、弹窗、轻提示 ---------------- */
  const ui = {
    view: 'home',
    scope: { grade: 0, term: 'all' },
    preview: { grade: 1, term: 'all', search: '' },
    boardRoundSeconds: ROUND_SECONDS_DEFAULT,
    importTab: 'single',
    importLastGrade: null,
    modal: { open: false, allowClose: true, onClose: null, lastFocus: null, label: '' }
  };
  const modalLayer = $('#modalLayer');
  const toastEl = $('#toast');
  let toastTimer = null;
  function initPetals() {
    const layer = $('#petalLayer');
    if (!layer) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const count = window.innerWidth < 700 ? 8 : 16;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const petal = document.createElement('span');
      petal.className = 'petal';
      const size = 6 + randInt(9);
      petal.style.left = `${randInt(100)}%`;
      petal.style.width = `${size}px`;
      petal.style.height = `${Math.round(size * (0.65 + Math.random() * 0.3))}px`;
      petal.style.setProperty('--drift', `${randInt(130) - 55}px`);
      petal.style.animationDuration = `${15 + randInt(17)}s`;
      petal.style.animationDelay = `-${randInt(28)}s`;
      petal.style.opacity = `${0.42 + Math.random() * 0.34}`;
      frag.appendChild(petal);
    }
    layer.appendChild(frag);
  }
  function toast(message, type = '') {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.className = `toast ${type}`.trim();
    toastEl.hidden = false;
    requestAnimationFrame(() => toastEl.classList.add('show'));
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
      setTimeout(() => { if (!toastEl.classList.contains('show')) toastEl.hidden = true; }, 280);
    }, 2800);
  }
  function openModal(innerHTML, options = {}) {
    const prevFocus = document.activeElement;
    if (!ui.modal.open) ui.modal.lastFocus = prevFocus;
    ui.modal.open = true;
    ui.modal.allowClose = options.close !== false;
    ui.modal.onClose = options.onClose || null;
    ui.modal.label = options.label || '对话框';
    const closeButton = options.close === false ? '' : '<button class="modal-close" type="button" aria-label="关闭对话框">×</button>';
    modalLayer.innerHTML = `<div class="modal-card ${options.cardClass || ''}" role="dialog" aria-modal="true" aria-label="${esc(options.label || '对话框')}">${closeButton}${innerHTML}</div>`;
    modalLayer.hidden = false;
    setTimeout(() => {
      if (!ui.modal.open) return;
      const root = $('.modal-card', modalLayer);
      if (!root) return;
      const target = root.querySelector('[autofocus]') || root.querySelector('input:not([type="hidden"]), select, textarea') || root.querySelector('button:not(.modal-close)') || root.querySelector('.modal-close');
      if (target && typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (error) { target.focus(); }
      }
    }, 40);
  }
  function closeModal() {
    if (!ui.modal.open) return;
    const callback = ui.modal.onClose;
    const last = ui.modal.lastFocus;
    modalLayer.hidden = true;
    modalLayer.innerHTML = '';
    ui.modal.open = false;
    ui.modal.allowClose = true;
    ui.modal.onClose = null;
    ui.modal.label = '';
    if (callback) {
      try { callback(); } catch (error) { console.error(error); }
    }
    if (last && document.contains(last) && typeof last.focus === 'function') {
      try { last.focus({ preventScroll: true }); } catch (error) { /* noop */ }
    }
  }

  /* ---------------- 顶栏、首页、范围选择 ---------------- */
  function updateMusicButton() {
    const btn = $('#musicBtn');
    const label = $('#musicLabel');
    if (!btn || !label) return;
    const playing = Boolean(db.settings.music && audio.isRunning());
    const waiting = Boolean(db.settings.music && !audio.isRunning());
    btn.classList.toggle('is-on', playing);
    btn.classList.toggle('is-waiting', waiting);
    label.textContent = !db.settings.music ? '丝竹已歇' : (playing ? '丝竹和鸣' : '丝竹待启');
    btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    btn.title = !db.settings.music ? '点一下开启丝竹音乐' : (playing ? '丝竹音乐正在轻奏，点一下可以歇一歇' : '点一下开启丝竹音乐');
  }
  function toggleMusic() {
    const playing = Boolean(db.settings.music && audio.isRunning());
    if (playing) {
      db.settings.music = false;
      saveDB();
      audio.setEnabled(false);
    } else {
      db.settings.music = true;
      saveDB();
      audio.setEnabled(true);
      audio.unlock();
    }
    updateMusicButton();
  }
  function applyProfileStyles() {
    const profile = activeProfile();
    if (profile) {
      document.documentElement.style.setProperty('--kid-color', profile.color);
      const avatar = $('#headerAvatar');
      avatar.style.setProperty('--avatar-color', profile.color);
      avatar.textContent = firstChar(profile.name);
    } else {
      document.documentElement.style.setProperty('--kid-color', '#b6473d');
      const avatar = $('#headerAvatar');
      avatar.style.setProperty('--avatar-color', '#9aa89a');
      avatar.textContent = '童';
    }
  }
  function renderHeaderProfile() {
    const select = $('#profileSelect');
    const current = activeProfile();
    const opts = [];
    if (!db.profiles.length) {
      opts.push('<option value="">领取诗笺</option>');
    } else {
      db.profiles.forEach((p) => {
        opts.push(`<option value="${esc(p.id)}"${current && p.id === current.id ? ' selected' : ''}>${esc(p.name)} · ${GRADE_NAMES[p.grade]}</option>`);
      });
    }
    opts.push('<option value="__new__">＋ 新添学童…</option>');
    select.innerHTML = opts.join('');
    if (current) select.value = current.id;
    applyProfileStyles();
  }
  function renderHomeProfile() {
    const el = $('#heroProfileLine');
    if (!el) return;
    const profile = activeProfile();
    if (!profile) {
      el.innerHTML = '<span>还没有诗笺？先领取一张，再入诗海。</span>';
    } else {
      el.innerHTML = `<span class="profile-dot"></span><span>今日执笔</span><b>${esc(profile.name)}</b><span>· ${GRADE_NAMES[profile.grade]}</span><span class="little-seal" aria-hidden="true">墨</span>`;
    }
  }
  function renderScoreTeaser(seconds) {
    const wrap = $('#scoreTeaser');
    if (!wrap) return;
    wrap.innerHTML = TIERS.map((tier, index) => {
      const label = index === TIERS.length - 1 ? '压线答对' : `${formatSecondsText(tierAnswerLimit(tier, seconds))} 秒内`;
      return `<div class="teaser-item"><b>${label}</b><span>${tier.label} · ${tier.score}</span></div>`;
    }).join('');
  }
  function renderTimeSetting() {
    const seconds = normalizeRoundSeconds(db.settings.roundSeconds);
    const current = $('#timeCurrent');
    if (current) current.textContent = `当前每关 ${seconds} 秒 · 可点选或自定义`;
    const presets = $('#timePresets');
    if (presets) {
      presets.innerHTML = ROUND_SECONDS_PRESETS.map((value) => `<button class="time-chip${value === seconds ? ' active' : ''}" type="button" data-round-seconds="${value}" aria-pressed="${value === seconds}">${value} 秒</button>`).join('');
    }
    const input = $('#customRoundSeconds');
    if (input && document.activeElement !== input) input.value = String(seconds);
    renderScoreTeaser(seconds);
  }
  function setRoundSeconds(raw) {
    const value = Number(raw);
    if (raw === '' || raw === null || raw === undefined || !Number.isInteger(value) || value < ROUND_SECONDS_MIN || value > ROUND_SECONDS_MAX) {
      toast(`每关限时请填 ${ROUND_SECONDS_MIN} 到 ${ROUND_SECONDS_MAX} 之间的整数秒。`, 'warn');
      const input = $('#customRoundSeconds');
      if (input) {
        input.classList.add('is-invalid');
        try { input.focus({ preventScroll: true }); input.select(); } catch (error) { /* noop */ }
      }
      return false;
    }
    db.settings.roundSeconds = value;
    saveDB();
    const input = $('#customRoundSeconds');
    if (input) {
      input.classList.remove('is-invalid');
      input.value = String(value);
      try { input.blur(); } catch (error) { /* noop */ }
    }
    renderTimeSetting();
    audio.sfx('click');
    toast(`已把每关答题时间设为 ${value} 秒。`, 'success');
    return true;
  }
  function renderScope() {
    const gradeWrap = $('#scopeGrades');
    const termWrap = $('#scopeTerms');
    if (!gradeWrap || !termWrap) return;
    const scope = ui.scope;
    const gradeButtons = [{ grade: 0, name: '全部' }].concat(GRADE_NAMES.slice(1).map((name, i) => ({ grade: i + 1, name })).map((g) => ({ ...g, name: g.name.replace('年级', '') + '年级' })));
    gradeWrap.innerHTML = gradeButtons.map((g) => `<button class="scope-chip${scope.grade === g.grade ? ' active' : ''}" type="button" data-scope-grade="${g.grade}" aria-pressed="${scope.grade === g.grade}">${g.name}</button>`).join('');
    if (scope.grade > 0) {
      const opts = [{ key: 'all', label: '全学年' }, { key: '上', label: '上册' }, { key: '下', label: '下册' }];
      termWrap.innerHTML = opts.map((t) => `<button class="term-chip${scope.term === t.key ? ' active' : ''}" type="button" data-scope-term="${t.key}" aria-pressed="${scope.term === t.key}">${t.label}</button>`).join('');
    } else {
      termWrap.innerHTML = '<span class="term-note">跨年级 · 全部册别一起入卷，每局随机抽五首</span>';
    }
    const count = scopePoems(scope).length;
    $('#scopeSummary').textContent = `${scope.grade ? `${GRADE_NAMES[scope.grade]}${scope.term === 'all' ? '全学年' : `${scope.term}册`}` : '全部年级'} · 共 ${count} 首`;
  }
  function renderHome() {
    renderHomeProfile();
    renderTimeSetting();
    renderScope();
  }
  function applyView(name) {
    ui.view = name;
    $$('.view').forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
    $$('.nav-btn').forEach((btn) => {
      const nav = btn.dataset.nav;
      btn.classList.toggle('active', nav === name || (name === 'game' && nav === 'home'));
      btn.setAttribute('aria-current', (nav === name || (name === 'game' && nav === 'home')) ? 'page' : 'false');
    });
    if (name !== 'game' && game.phase === 'result') {
      hideResult();
      game.phase = 'idle';
    }
    if (name === 'home') renderHome();
    else if (name === 'preview') renderPreview();
    else if (name === 'archive') renderArchive();
    else if (name === 'import') renderImport();
    if (name !== 'game') {
      const page = $(`#view-${name}`);
      if (page && name !== 'home') page.scrollTop = 0;
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }
  function setView(name) {
    if (!['home', 'preview', 'archive', 'import'].includes(name)) return;
    if (ui.view === name) return;
    if (ui.view === 'game' && game.active && (game.phase === 'question' || game.phase === 'feedback')) {
      openLeaveConfirm(name);
      return;
    }
    applyView(name);
  }

  /* ---------------- 通用确认框 ---------------- */
  function confirmDialog(options) {
    const { seal = '问', title = '确认一下', text = '', confirmLabel = '确定', cancelLabel = '再想想', onConfirm = () => {}, label = '确认对话框' } = options;
    openModal(`
      <div class="confirm-seal" aria-hidden="true">${esc(seal)}</div>
      <h2 class="confirm-title">${esc(title)}</h2>
      <p class="confirm-text">${text}</p>
      <div class="confirm-actions">
        <button class="btn btn-ghost" id="confirmCancel" type="button">${esc(cancelLabel)}</button>
        <button class="btn btn-primary" id="confirmOk" type="button">${esc(confirmLabel)}</button>
      </div>`, { cardClass: 'confirm-card', label, close: true });
    const cancel = $('#confirmCancel', modalLayer);
    const ok = $('#confirmOk', modalLayer);
    if (cancel) cancel.addEventListener('click', closeModal);
    if (ok) ok.addEventListener('click', () => {
      closeModal();
      try { onConfirm(); } catch (error) { console.error(error); }
    });
  }
  function openLeaveConfirm(targetView) {
    const targetLabel = { home: '书斋', preview: '诗卷阁', archive: '档案榜', import: '添诗入卷' }[targetView] || '别处';
    confirmDialog({
      seal: '舍', title: '要离开这场诗会吗？',
      text: '这一局还没有结束。离开后，已答过的题目不会计入档案，本局成绩也不会保存。',
      confirmLabel: '离开，去' + targetLabel, cancelLabel: '继续答题', label: '离开诗会',
      onConfirm: () => {
        abandonGame();
        applyView(targetView);
      }
    });
  }

  /* ---------------- 诗卷阁：分年级预习 ---------------- */
  function refreshPoemCollections() {
    const total = allPoems().length;
    const custom = db.customPoems.length;
    const stat = $('#previewStat');
    if (stat) stat.innerHTML = `<b>${total}</b><span>首诗词 · 六载书香<br>其中自添 ${custom} 首</span>`;
    const customCount = $('#customCount');
    if (customCount) customCount.textContent = String(custom);
    renderScope();
    if (ui.view === 'preview') renderPreview();
    else if (ui.view === 'home') renderHome();
  }
  function renderPreviewStat() {
    const stat = $('#previewStat');
    if (!stat) return;
    stat.innerHTML = `<b>${allPoems().length}</b><span>首诗词 · 六载书香<br>其中自添 ${db.customPoems.length} 首</span>`;
    const customCount = $('#customCount');
    if (customCount) customCount.textContent = String(db.customPoems.length);
  }
  function renderPreview() {
    let grade = Number(ui.preview.grade) || 1;
    if (grade < 1 || grade > 6) grade = 1;
    ui.preview.grade = grade;
    if (!['all', '上', '下'].includes(ui.preview.term)) ui.preview.term = 'all';
    const term = ui.preview.term;
    const all = allPoems();
    const gradePoems = all.filter((p) => p.grade === grade);
    const countAll = gradePoems.length;
    const countUp = gradePoems.filter((p) => p.term === '上').length;
    const countDown = gradePoems.filter((p) => p.term === '下').length;
    $('#gradeTabs').innerHTML = GRADE_NAMES.slice(1).map((name, i) => {
      const g = i + 1;
      const count = all.filter((p) => p.grade === g).length;
      return `<button class="grade-tab${g === grade ? ' active' : ''}" type="button" role="tab" aria-selected="${g === grade}" data-preview-grade="${g}">${name}<b>${count}</b></button>`;
    }).join('');
    const termItems = [
      { key: 'all', label: '全学年', count: countAll },
      { key: '上', label: '上册', count: countUp },
      { key: '下', label: '下册', count: countDown }
    ];
    $('#termTabs').innerHTML = termItems.map((t) => `<button class="seg-tab${t.key === term ? ' active' : ''}" type="button" role="tab" aria-selected="${t.key === term}" data-preview-term="${t.key}">${t.label} <span class="soft-count">${t.count}</span></button>`).join('');
    const searchInput = $('#previewSearch');
    if (searchInput) searchInput.value = ui.preview.search || '';
    renderPreviewStat();
    renderPreviewGrid();
  }
  function renderPreviewGrid() {
    const grade = Number(ui.preview.grade) || 1;
    const term = ui.preview.term || 'all';
    const rawQuery = (ui.preview.search || '').trim();
    const q = normalize(rawQuery);
    const list = allPoems().filter((p) => {
      if (p.grade !== grade) return false;
      if (term !== 'all' && p.term !== term) return false;
      if (!q) return true;
      return normalize([p.title, p.author, p.dynasty, ...linesOf(p), p.translation || '', p.notes || ''].join('')).includes(q);
    }).sort((a, b) => {
      const termOrder = (p) => (p.term === '上' ? 0 : 1);
      return termOrder(a) - termOrder(b) || (a.order || 999) - (b.order || 999) || String(a.title).localeCompare(String(b.title), 'zh');
    });
    const meta = $('#previewMeta');
    const grid = $('#poemGrid');
    const empty = $('#previewEmpty');
    const termText = term === 'all' ? '全学年' : `${term}册`;
    if (meta) {
      meta.innerHTML = rawQuery
        ? `<span>在 <b>${GRADE_NAMES[grade]}</b>${termText}里查找“${esc(rawQuery)}” · 找到 <b>${list.length}</b> 首</span><span>点开诗笺，读原文、看译文，再遮一遮背着玩</span>`
        : `<span>正在读 <b>${GRADE_NAMES[grade]}</b> · ${termText} · 共 <b>${list.length}</b> 首</span><span>点任意诗笺，看译文和注释，再遮一遮背着玩</span>`;
    }
    if (!list.length) {
      grid.innerHTML = '';
      grid.hidden = true;
      empty.hidden = false;
      empty.innerHTML = `这一方诗卷里，还没有找到你要找的诗。<small>换个词试试，或者看看其他年级与册别。</small><button class="link-btn" id="resetPreviewFilter" type="button" style="margin-top:8px">清除查找与筛选</button>`;
      return;
    }
    grid.hidden = false;
    empty.hidden = true;
    empty.innerHTML = '';
    grid.innerHTML = list.map((p) => {
      const lines = linesOf(p);
      const metaText = `${p.dynasty ? `${p.dynasty} · ` : ''}${p.author}`;
      return `<button class="poem-card" type="button" data-poem-id="${esc(p.id)}" aria-label="展卷细读《${esc(p.title)}》，含译文与注释">
        <span class="poem-card-top"><span class="poem-card-title">${esc(p.title)}</span></span>
        <span class="poem-meta"><span>${esc(metaText)}</span><span class="term-badge">${p.term}册</span>${p.custom ? '<span class="term-badge custom-badge">自添</span>' : ''}</span>
        <span class="poem-snippet">${esc(lines.slice(0, 2).join('　'))}</span>
        <span class="poem-gloss"><b aria-hidden="true">译</b><span>${esc(p.translation || '这首诗还没有写译文，点开可读原文。')}</span></span>
        <span class="poem-card-foot"><span>${lines.length} 句</span><span class="poem-open">展卷细读 →</span></span>
      </button>`;
    }).join('');
  }
  function openReader(id) {
    const poem = poemById(id);
    if (!poem) return;
    const lines = linesOf(poem);
    const hasMeaning = Boolean(poem.translation || poem.notes);
    const meaningMarkup = `
      <div class="reader-meaning${hasMeaning ? '' : ' is-missing'}" id="readerMeaning">
        <div class="meaning-head">
          <span class="meaning-seal" aria-hidden="true">译</span>
          <h3>译文与注释</h3>
          <span class="meaning-hint">${hasMeaning ? '先读懂，再记牢' : '自添诗篇'}</span>
        </div>
        ${poem.translation ? `<p class="reader-translation" id="readerTranslation">${esc(poem.translation)}</p>` : ''}
        ${poem.notes ? `<p class="reader-notes"><b>字词小注</b><span>${esc(poem.notes)}</span></p>` : ''}
        ${!hasMeaning ? '<p class="reader-translation reader-meaning-empty">这首诗添入诗卷时还没有写译文。可先移出诗卷，补上译文后再重新收入。</p>' : ''}
      </div>`;
    openModal(`
      <p class="reader-kicker">诗卷阁 · 预习诗笺</p>
      <h2 class="reader-title">${esc(poem.title)}</h2>
      <div class="reader-meta">
        <span>${poem.dynasty ? `${esc(poem.dynasty)} · ` : ''}${esc(poem.author)}</span>
        <span class="term-badge">${gradeTermText(poem.grade, poem.term)}</span>
        ${poem.custom ? '<span class="term-badge custom-badge">自添诗篇</span>' : ''}
      </div>
      <div class="reader-poem" id="readerPoem">${lines.map((line) => `<p data-line="0">${esc(line)}</p>`).join('')}</div>
      ${meaningMarkup}
      <div class="reader-tools">
        <button class="btn-mask" id="readerMask" type="button" aria-pressed="false"><span aria-hidden="true">◐</span> <span id="readerMaskLabel">遮一遮，背一背</span></button>
        <span class="reader-note">遮住后，点某一句可以偷看那一句</span>
      </div>
      <div class="reader-actions">
        <div class="reader-actions-left">
          ${poem.custom ? '<button class="btn-tiny danger" id="readerDeleteCustom" type="button">移出诗卷</button>' : ''}
          <span class="reader-note">试着自己背一遍，再去闯关吧。</span>
        </div>
        <button class="btn btn-primary" id="readerStart" type="button">从这一册入局</button>
      </div>`, { cardClass: 'wide reader-modal', label: `朗读《${poem.title}》` });
    const poemEl = $('#readerPoem', modalLayer);
    const maskBtn = $('#readerMask', modalLayer);
    const maskLabel = $('#readerMaskLabel', modalLayer);
    const startBtn = $('#readerStart', modalLayer);
    const deleteBtn = $('#readerDeleteCustom', modalLayer);
    if (poemEl) {
      poemEl.addEventListener('click', (event) => {
        if (!poemEl.classList.contains('masked')) return;
        const line = event.target.closest('p');
        if (line) line.classList.add('revealed');
      });
    }
    if (maskBtn && poemEl && maskLabel) {
      maskBtn.addEventListener('click', () => {
        const masked = poemEl.classList.toggle('masked');
        maskBtn.classList.toggle('active', masked);
        maskBtn.setAttribute('aria-pressed', masked ? 'true' : 'false');
        maskLabel.textContent = masked ? '遮住了 · 点句可偷看' : '遮一遮，背一背';
        if (!masked) {
          $$('p.revealed', poemEl).forEach((line) => line.classList.remove('revealed'));
        }
        maskBtn.blur();
        audio.sfx('click');
      });
    }
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        const scope = { grade: poem.grade, term: poem.term };
        closeModal();
        startGame(scope);
      });
    }
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        const targetId = poem.id;
        closeModal();
        confirmDeleteCustom(targetId);
      });
    }
  }
  function confirmDeleteCustom(poemId) {
    const poem = db.customPoems.find((p) => p.id === poemId);
    if (!poem) return;
    confirmDialog({
      seal: '删', title: '把这首诗移出诗卷？',
      text: `《${esc(poem.title)}》会从诗卷阁和随机题库里移除，已经取得的闯关成绩不受影响。`,
      confirmLabel: '移出诗卷', cancelLabel: '留着它', label: '移出自添诗篇',
      onConfirm: () => {
        db.customPoems = db.customPoems.filter((p) => p.id !== poemId);
        saveDB();
        refreshPoemCollections();
        toast(`《${poem.title}》已移出诗卷。`, 'success');
      }
    });
  }

  /* ---------------- 学童档案 ---------------- */
  function profileSummary(profile, roundSeconds = null) {
    const records = db.records.filter((r) => r.profileId === profile.id && (roundSeconds === null || r.roundSeconds === roundSeconds));
    let bestRecord = null;
    let totalCorrect = 0;
    records.forEach((r) => {
      totalCorrect += r.correct;
      if (!bestRecord || r.score > bestRecord.score || (r.score === bestRecord.score && r.correct > bestRecord.correct)) bestRecord = r;
    });
    const totalQuestions = records.reduce((sum, record) => sum + (Number(record.total) || TOTAL_ROUNDS), 0);
    return {
      records, runs: records.length,
      bestScore: bestRecord ? bestRecord.score : null,
      bestCorrect: bestRecord ? bestRecord.correct : null,
      bestSeconds: bestRecord ? bestRecord.roundSeconds : null,
      accuracy: totalQuestions ? Math.round((totalCorrect / totalQuestions) * 100) : null
    };
  }
  function renderArchive() {
    const profiles = db.profiles;
    const current = activeProfile();
    const currentSeconds = normalizeRoundSeconds(db.settings.roundSeconds);
    const availableSeconds = Array.from(new Set([currentSeconds, ...db.records.map((r) => r.roundSeconds)])).sort((a, b) => a - b);
    if (!availableSeconds.includes(ui.boardRoundSeconds)) ui.boardRoundSeconds = currentSeconds;
    const boardSeconds = ui.boardRoundSeconds;
    const filterEl = $('#boardFilter');
    if (filterEl) {
      filterEl.innerHTML = profiles.length
        ? `<span class="board-filter-label">比较限时</span>${availableSeconds.map((value) => `<button class="board-filter-chip${value === boardSeconds ? ' active' : ''}" type="button" data-board-seconds="${value}" aria-pressed="${value === boardSeconds}">${value} 秒</button>`).join('')}`
        : '';
    }
    const boardNote = $('#boardRoundNote');
    if (boardNote) boardNote.textContent = `每关 ${boardSeconds} 秒 · 同分看答对题数`;
    const countEl = $('#profileCount');
    if (countEl) countEl.textContent = profiles.length ? `共 ${profiles.length} 位学童` : '还没有学童';
    const cards = $('#profileCards');
    if (cards) {
      if (!profiles.length) {
        cards.innerHTML = '<div class="recent-empty">还没有诗笺。点右上角“新添学童”，先领取一张吧。</div>';
      } else {
        cards.innerHTML = profiles.map((p) => {
          const s = profileSummary(p);
          const isActive = current && current.id === p.id;
          return `<div class="profile-card${isActive ? ' active' : ''}" data-profile-id="${esc(p.id)}">
            <div class="avatar-lg" style="--avatar-color:${p.color}" aria-hidden="true">${esc(firstChar(p.name))}</div>
            <div class="profile-info">
              <div class="profile-name-row">
                <span class="profile-name" title="${esc(p.name)}">${esc(p.name)}</span>
                <span class="profile-grade">${GRADE_NAMES[p.grade]}</span>
                ${isActive ? '<span class="profile-current-tag">当前执笔</span>' : ''}
              </div>
              <div class="profile-stats-mini">
                <span>最佳 <b>${s.bestScore === null ? '—' : s.bestScore}</b> 文墨${s.bestSeconds === null ? '' : `（${s.bestSeconds}秒）`}</span>
                <span>闯关 <b>${s.runs}</b> 局</span>
                <span>最佳答对 <b>${s.bestCorrect === null ? '—' : `${s.bestCorrect}/5`}</b></span>
              </div>
            </div>
            <div class="profile-actions">
              ${isActive ? '<span class="btn-tiny used">正在执笔</span>' : `<button class="btn-tiny use-profile" type="button" data-profile-action="use" data-id="${esc(p.id)}">换 TA 执笔</button>`}
              <button class="btn-tiny danger delete-profile" type="button" data-profile-action="delete" data-id="${esc(p.id)}">删除</button>
            </div>
          </div>`;
        }).join('');
      }
    }
    const recent = $('#recentBox');
    if (recent) {
      if (!current) {
        recent.innerHTML = '<div class="recent-empty">先领取一张诗笺，闯关成绩就会记在这里。</div>';
      } else {
        const records = db.records.filter((r) => r.profileId === current.id).slice().sort((a, b) => new Date(b.date) - new Date(a.date));
        const recentItems = records.slice(0, 10);
        recent.innerHTML = `
          <div class="recent-head"><span>${esc(current.name)} 的最近战绩</span><small>${records.length ? `共 ${records.length} 局 · 最近在前` : '还没有战绩'}</small></div>
          <div class="recent-list">${recentItems.length ? recentItems.map((r) => `<div class="recent-item"><span>${formatDate(r.date)} · ${esc(r.scope)} · ${r.roundSeconds}秒</span><span class="recent-right">答对 ${r.correct}/5 · <b>${r.score}</b> 文墨</span></div>`).join('') : '<div class="recent-empty">还没有闯关记录。去摇一支诗签，写下第一笔吧。</div>'}</div>`;
      }
    }
    const board = $('#leaderboard');
    if (board) {
      if (!profiles.length) {
        board.innerHTML = '<div class="board-empty"><svg class="empty-brush" viewBox="0 0 120 60" aria-hidden="true"><path d="M14 39 C33 15 49 53 68 29 C78 17 92 20 108 12" fill="none" stroke="#41685f" stroke-width="3" stroke-linecap="round" opacity=".55"/><path d="M23 49 C43 40 76 46 103 37" fill="none" stroke="#a83f32" stroke-width="1.6" stroke-linecap="round" opacity=".45"/></svg>榜上还空着，等一位小诗童留下第一笔。<small>每完成一局，成绩就会自动记入档案。</small></div>';
      } else {
        const rows = profiles.map((p, index) => ({ profile: p, stats: profileSummary(p, boardSeconds), index }));
        rows.sort((a, b) => {
          const aHas = a.stats.bestScore !== null;
          const bHas = b.stats.bestScore !== null;
          if (aHas !== bHas) return aHas ? -1 : 1;
          if (aHas) {
            if (b.stats.bestScore !== a.stats.bestScore) return b.stats.bestScore - a.stats.bestScore;
            if (b.stats.bestCorrect !== a.stats.bestCorrect) return b.stats.bestCorrect - a.stats.bestCorrect;
            if (b.stats.accuracy !== a.stats.accuracy) return b.stats.accuracy - a.stats.accuracy;
          }
          return a.profile.createdAt - b.profile.createdAt;
        });
        let rankCounter = 0;
        const body = rows.map((row) => {
          const { profile: p, stats: s } = row;
          const hasRecord = s.bestScore !== null;
          const rank = hasRecord ? (rankCounter += 1) : null;
          const rankClass = rank && rank <= 3 ? ` r${rank}` : '';
          const isMe = current && current.id === p.id;
          return `<tr class="${isMe ? 'me ' : ''}${hasRecord ? '' : 'no-record'}">
            <td><span class="rank-badge${rankClass}">${rank || '·'}</span></td>
            <td><div class="board-name"><span class="board-avatar" style="--avatar-color:${p.color}" aria-hidden="true">${esc(firstChar(p.name))}</span><span>${esc(p.name)}${isMe ? '<small>我</small>' : ''}</span></div></td>
            <td><span class="board-grade">${GRADE_NAMES[p.grade]}</span></td>
            <td>${hasRecord ? `<span class="board-score">${s.bestScore}</span>` : '<span class="board-muted">—</span>'}</td>
            <td>${hasRecord ? `${s.bestCorrect}/5` : '<span class="board-muted">—</span>'}</td>
            <td>${s.runs}</td>
            <td>${hasRecord ? `${s.accuracy}%` : '<span class="board-muted">—</span>'}</td>
          </tr>`;
        }).join('');
        board.innerHTML = `<table class="board-table" aria-label="每关 ${boardSeconds} 秒限时排行榜">
          <thead><tr><th>排名</th><th>学童</th><th>年级</th><th>最佳总分</th><th>最佳答对</th><th>闯关局数</th><th>累计正确率</th></tr></thead>
          <tbody>${body}</tbody>
        </table>`;
      }
    }
  }
  function switchProfile(profileId) {
    if (!db.profiles.some((p) => p.id === profileId)) return;
    if (db.settings.activeProfileId === profileId) return;
    db.settings.activeProfileId = profileId;
    saveDB();
    const profile = activeProfile();
    renderHeaderProfile();
    renderHomeProfile();
    applyProfileStyles();
    if (ui.view === 'archive') renderArchive();
    if (profile) toast(`已换成 ${profile.name} 执笔。`, 'success');
  }
  function openProfileModal(mode = 'add', onDone) {
    const isOnboard = mode === 'onboard';
    const suggestedColor = AVATAR_COLORS[db.profiles.length % AVATAR_COLORS.length].value;
    let selectedColor = suggestedColor;
    const colorButtons = AVATAR_COLORS.map((c) => `<button class="avatar-option${c.value === selectedColor ? ' selected' : ''}" type="button" data-color="${c.value}" style="background:${c.value}" aria-label="${c.name}" aria-pressed="${c.value === selectedColor}" title="${c.name}">${c.char}</button>`).join('');
    const art = `<div class="onboard-art" aria-hidden="true"><svg viewBox="0 0 120 72"><circle cx="60" cy="35" r="25" fill="none" stroke="#a83f32" stroke-width="2" opacity=".45"/><path d="M18 52 C34 39 42 44 53 32 C62 22 69 41 80 30 C88 22 96 26 105 18" fill="none" stroke="#3d7069" stroke-width="2.6" stroke-linecap="round" opacity=".72"/><path d="M27 59 C44 52 71 57 96 48" fill="none" stroke="#bd9353" stroke-width="1.7" stroke-linecap="round" opacity=".8"/><circle cx="93" cy="23" r="3.2" fill="#b6473d" opacity=".72"/></svg></div>`;
    openModal(`
      <form class="profile-form" id="profileForm" novalidate>
        ${isOnboard ? art : ''}
        <div class="modal-top"><span class="modal-seal" aria-hidden="true">童</span><h2 class="modal-title">${isOnboard ? '领取你的诗笺' : '新添一位学童'}</h2></div>
        <p class="modal-sub">${isOnboard ? '先给自己取一个诗号，选好年级和代表色。往后每一次闯关，都会记在你的小档案里。' : '给小伙伴也建一份诗笺。选一个代表色，往后可以随时在顶栏切换执笔人。'}</p>
        <label class="field"><span>诗号 <em>*</em></span><input id="profileName" type="text" maxlength="10" placeholder="例如：小诗仙" autocomplete="off" required autofocus></label>
        <div class="form-row two">
          <label class="field"><span>年级 <em>*</em></span><select id="profileGrade" required>
            <option value="">请选择年级</option>
            ${GRADE_NAMES.slice(1).map((name, i) => `<option value="${i + 1}"${(isOnboard && i + 1 === 4) ? ' selected' : ''}>${name}</option>`).join('')}
          </select></label>
          <div class="field"><span>代表色</span><div class="avatar-picker" id="avatarPicker" role="group" aria-label="选择代表色">${colorButtons}</div></div>
        </div>
        <p class="form-error" id="profileError" role="alert"></p>
        <div class="modal-actions">
          ${isOnboard ? '' : '<button class="btn btn-ghost" id="profileCancel" type="button">取消</button>'}
          <button class="btn btn-primary" type="submit">${isOnboard ? '领取诗笺，入山读诗' : '收下新学童'}</button>
        </div>
      </form>`, { close: !isOnboard, label: isOnboard ? '领取诗笺' : '新添学童' });
    const form = $('#profileForm', modalLayer);
    const nameInput = $('#profileName', modalLayer);
    const gradeInput = $('#profileGrade', modalLayer);
    const errorEl = $('#profileError', modalLayer);
    const picker = $('#avatarPicker', modalLayer);
    const cancel = $('#profileCancel', modalLayer);
    if (cancel) cancel.addEventListener('click', closeModal);
    if (picker) {
      picker.addEventListener('click', (event) => {
        const btn = event.target.closest('.avatar-option');
        if (!btn) return;
        selectedColor = btn.dataset.color;
        $$('.avatar-option', picker).forEach((item) => {
          const on = item === btn;
          item.classList.toggle('selected', on);
          item.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    }
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (errorEl) errorEl.textContent = '';
        const name = String(nameInput ? nameInput.value : '').trim();
        const grade = Number(gradeInput ? gradeInput.value : 0);
        if (!name) {
          if (errorEl) errorEl.textContent = '先给自己取一个诗号吧，1 到 10 个字都可以。';
          if (nameInput) nameInput.focus();
          return;
        }
        if (Array.from(name).length > 10) {
          if (errorEl) errorEl.textContent = '诗号最多 10 个字，简短一些更好记。';
          if (nameInput) nameInput.focus();
          return;
        }
        if (db.profiles.some((p) => p.name === name)) {
          if (errorEl) errorEl.textContent = '这个诗号已经有人在用了，换一个吧。';
          if (nameInput) nameInput.focus();
          return;
        }
        if (!Number.isInteger(grade) || grade < 1 || grade > 6) {
          if (errorEl) errorEl.textContent = '请选择现在的年级，闯关和读书建议都会按年级来。';
          if (gradeInput) gradeInput.focus();
          return;
        }
        const displayColor = AVATAR_COLORS.some((c) => c.value === selectedColor) ? selectedColor : AVATAR_COLORS[0].value;
        const profile = { id: uid('u'), name, grade, color: displayColor, createdAt: Date.now() };
        const wasEmpty = db.profiles.length === 0;
        db.profiles.push(profile);
        db.settings.activeProfileId = profile.id;
        saveDB();
        if (wasEmpty) {
          ui.scope.grade = grade;
          ui.scope.term = 'all';
          ui.preview.grade = grade;
          ui.preview.term = 'all';
          ui.preview.search = '';
        }
        closeModal();
        renderHeaderProfile();
        renderHomeProfile();
        applyProfileStyles();
        if (ui.view === 'archive') renderArchive();
        else if (ui.view === 'preview') renderPreview();
        else if (ui.view === 'home' && wasEmpty) renderHome();
        toast(isOnboard ? `诗笺已备好，欢迎你，${name}。` : `${name} 的诗笺已备好，现在由 TA 执笔。`, 'success');
        if (typeof onDone === 'function') onDone(profile);
        if (ui.view === 'home') setTimeout(() => { const start = $('#startBtn'); if (start) start.focus({ preventScroll: true }); }, 120);
      });
    }
  }
  function confirmDeleteProfile(profileId) {
    const profile = db.profiles.find((p) => p.id === profileId);
    if (!profile) return;
    const isActive = db.settings.activeProfileId === profileId;
    confirmDialog({
      seal: '删', title: `删除 ${esc(profile.name)} 的诗笺？`,
      text: `TA 的 <b>${db.records.filter((r) => r.profileId === profileId).length}</b> 条闯关记录和成绩会一并删除，无法恢复。`,
      confirmLabel: '确认删除', cancelLabel: '留着它', label: '删除学童档案',
      onConfirm: () => {
        db.profiles = db.profiles.filter((p) => p.id !== profileId);
        db.records = db.records.filter((r) => r.profileId !== profileId);
        if (isActive || !db.profiles.some((p) => p.id === db.settings.activeProfileId)) {
          db.settings.activeProfileId = db.profiles[0] ? db.profiles[0].id : null;
        }
        saveDB();
        renderHeaderProfile();
        renderHomeProfile();
        applyProfileStyles();
        renderArchive();
        toast(`已删除 ${profile.name} 的诗笺。`, 'success');
        if (!db.profiles.length) setTimeout(() => openProfileModal('onboard'), 180);
      }
    });
  }

  /* ---------------- 添诗入卷：单篇 / 批量导入 ---------------- */
  function initImportSelects() {
    const select = $('#singleGradeTerm');
    if (!select) return;
    const opts = [];
    for (let g = 1; g <= 6; g += 1) {
      for (const term of ['上', '下']) {
        opts.push(`<option value="${g}|${term}">${GRADE_NAMES[g]}${term}册</option>`);
      }
    }
    select.innerHTML = opts.join('');
    select.value = '1|上';
  }
  function renderImport() {
    const tab = ui.importTab === 'batch' ? 'batch' : 'single';
    $$('.import-tab').forEach((btn) => {
      const on = btn.dataset.importTab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const single = $('#importSinglePane');
    const batch = $('#importBatchPane');
    if (single) single.hidden = tab !== 'single';
    if (batch) batch.hidden = tab !== 'batch';
    const result = $('#importResult');
    if (result) { result.hidden = true; result.innerHTML = ''; }
    const customCount = $('#customCount');
    if (customCount) customCount.textContent = String(db.customPoems.length);
  }
  function setImportTab(tab) {
    ui.importTab = tab === 'batch' ? 'batch' : 'single';
    renderImport();
    if (ui.importTab === 'single') {
      const title = $('#singleTitle');
      if (title && !title.value) title.focus({ preventScroll: true });
    } else {
      const text = $('#batchText');
      if (text) text.focus({ preventScroll: true });
    }
  }
  function poemDuplicate(candidate) {
    const cTitle = normalize(candidate.title);
    const cAuthor = normalize(candidate.author);
    const cFirst = normalize(linesOf(candidate)[0] || '');
    const cText = normalize(linesOf(candidate).join(''));
    return allPoems().some((p) => {
      const sameTitleAndFirst = normalize(p.title) === cTitle && normalize(linesOf(p)[0] || '') === cFirst;
      const sameAuthorAndText = cAuthor && normalize(p.author) === cAuthor && normalize(linesOf(p).join('')) === cText;
      return sameTitleAndFirst || sameAuthorAndText;
    });
  }
  function showImportResult(kind, added, duplicates, errors, lastGrade) {
    const box = $('#importResult');
    if (!box) return;
    const hasErrors = errors.length > 0;
    box.hidden = false;
    box.classList.toggle('has-error', hasErrors);
    const parts = [];
    if (added.length) {
      const names = added.map((p) => `《${esc(p.title)}》`).join('、');
      parts.push(`<div><b>已收入 ${added.length} 首：</b>${names}<button class="link-btn" type="button" data-import-go="preview">去诗卷阁读一读 →</button></div>`);
    }
    if (duplicates > 0) parts.push(`<div>另有 <b>${duplicates}</b> 首与诗卷中已有诗篇相同，已自动跳过，不会重复收录。</div>`);
    if (errors.length) {
      parts.push(`<div><b>有 ${errors.length} 处需要改一改：</b><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`);
    }
    if (!parts.length) parts.push('<div>还没有读到可收入诗卷的内容，请检查格式后再试。</div>');
    box.innerHTML = parts.join('');
    if (lastGrade) ui.importLastGrade = lastGrade;
    if (added.length) {
      const grade = added[0].grade;
      const btn = box.querySelector('[data-import-go="preview"]');
      if (btn) {
        btn.addEventListener('click', () => {
          ui.preview.grade = grade;
          ui.preview.term = 'all';
          ui.preview.search = '';
          applyView('preview');
        });
      }
    }
  }
  function handleSingleImport(event) {
    event.preventDefault();
    const titleEl = $('#singleTitle');
    const authorEl = $('#singleAuthor');
    const dynastyEl = $('#singleDynasty');
    const gradeEl = $('#singleGradeTerm');
    const textEl = $('#singleText');
    const meaningEl = $('#singleMeaning');
    if (!titleEl || !authorEl || !gradeEl || !textEl) return;
    const title = titleEl.value.trim();
    const author = authorEl.value.trim();
    const dynasty = dynastyEl ? dynastyEl.value.trim() : '';
    const text = textEl.value.replace(/\r\n?/g, '\n').trim();
    if (!title) { toast('请先写下诗题。', 'warn'); titleEl.focus(); return; }
    if (!author) { toast('请写下作者姓名。', 'warn'); authorEl.focus(); return; }
    const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
    if (lines.length < 2) { toast('诗句至少写两行，一句一行。', 'warn'); textEl.focus(); return; }
    const gt = parseGradeTerm(String(gradeEl.value || '').replace('|', ''));
    if (!gt) { toast('请选择年级与册别。', 'warn'); gradeEl.focus(); return; }
    const translation = cleanLongText(meaningEl ? meaningEl.value : '');
    const poem = { id: uid('c'), title: title.slice(0, 40), author: author.slice(0, 24), dynasty: dynasty.slice(0, 12), grade: gt.grade, term: gt.term, text: lines.join('\n'), translation, notes: '', custom: true };
    if (poemDuplicate(poem)) {
      showImportResult('single', [], 1, [], null);
      toast(`《${poem.title}》已经在诗卷里啦，换一首吧。`, 'warn');
      return;
    }
    db.customPoems.push(poem);
    saveDB();
    showImportResult('single', [poem], 0, [], poem.grade);
    const form = $('#singleForm');
    if (form) form.reset();
    refreshPoemCollections();
    toast(`《${poem.title}》已收入诗卷。`, 'success');
  }
  function parseBatch(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const poems = [];
    const errors = [];
    let current = null;
    function flush() {
      if (!current) return;
      const cur = current;
      current = null;
      if (cur.invalid) return;
      const poemLines = cur.lines.map((line) => line.trim()).filter(Boolean);
      if (!cur.title || !cur.author) {
        errors.push(`第 ${cur.line} 行抬头缺少诗题或作者。`);
        return;
      }
      if (poemLines.length < 2) {
        errors.push(`《${cur.title}》：诗句至少写两行，一句一行。`);
        return;
      }
      poems.push({
        id: uid('c'), title: cur.title.slice(0, 40), author: cur.author.slice(0, 24), dynasty: cur.dynasty.slice(0, 12),
        grade: cur.grade, term: cur.term, text: poemLines.join('\n'),
        translation: cleanLongText(cur.translation.join('\n')), notes: cleanLongText(cur.notes.join('\n')), custom: true, _line: cur.line
      });
    }
    lines.forEach((raw, index) => {
      const line = raw.trim();
      if (!line) return;
      if (/[｜|]/.test(line)) {
        flush();
        const parts = line.split(/[｜|]/).map((s) => s.trim());
        if (parts.length < 4) {
          errors.push(`第 ${index + 1} 行：抬头应写成“诗题｜作者｜朝代｜年级册别”，用竖线隔开四项。`);
          current = { invalid: true, line: index + 1, lines: [] };
          return;
        }
        const [title, author, dynasty, gradeRaw] = parts;
        const gt = parseGradeTerm(gradeRaw);
        if (!gt) {
          errors.push(`第 ${index + 1} 行：年级册别“${gradeRaw || '（空）'}”看不懂，请写成“三年级上册”“3上”或“三上”。`);
          current = { invalid: true, line: index + 1, lines: [] };
          return;
        }
        current = { line: index + 1, title, author, dynasty, grade: gt.grade, term: gt.term, lines: [], translation: [], notes: [], meaningSection: null, invalid: false };
      } else if (!current) {
        errors.push(`第 ${index + 1} 行：诗句前缺少抬头，请先写“诗题｜作者｜朝代｜年级册别”。`);
      } else if (!current.invalid) {
        const meaningMatch = line.match(/^(?:白话译文|译文|释义|译)\s*[:：]\s*(.*)$/);
        const notesMatch = line.match(/^(?:字词小注|注释|注)\s*[:：]\s*(.*)$/);
        if (meaningMatch) {
          if (meaningMatch[1].trim()) current.translation.push(meaningMatch[1].trim());
          current.meaningSection = 'translation';
        } else if (notesMatch) {
          if (notesMatch[1].trim()) current.notes.push(notesMatch[1].trim());
          current.meaningSection = 'notes';
        } else if (current.meaningSection === 'translation') {
          current.translation.push(line);
        } else if (current.meaningSection === 'notes') {
          current.notes.push(line);
        } else {
          current.lines.push(line);
        }
      }
    });
    flush();
    return { poems, errors };
  }
  function handleBatchImport(event) {
    event.preventDefault();
    const textEl = $('#batchText');
    if (!textEl) return;
    const raw = textEl.value.trim();
    if (!raw) { toast('先在诗卷文本里写下要导入的诗。也可以点“填入示例”看看格式。', 'warn'); textEl.focus(); return; }
    const parsed = parseBatch(raw);
    const added = [];
    let duplicates = 0;
    parsed.poems.forEach((poem) => {
      delete poem._line;
      if (poemDuplicate(poem)) duplicates += 1;
      else {
        added.push(poem);
        db.customPoems.push(poem);
      }
    });
    if (added.length) {
      saveDB();
      refreshPoemCollections();
    }
    const errors = parsed.errors.slice();
    if (parsed.poems.length > 0 && added.length === 0 && duplicates === parsed.poems.length) {
      // 全部重名时不再算错误，结果里说明即可
    }
    showImportResult('batch', added, duplicates, errors, added.length ? added[0].grade : null);
    if (added.length && !errors.length) textEl.value = '';
    if (added.length) toast(`已收入 ${added.length} 首${duplicates ? `，跳过重名 ${duplicates} 首` : ''}。`, errors.length ? 'warn' : 'success');
    else if (errors.length) toast('有几处格式需要修改，看看下方的提示。', 'warn');
    else if (duplicates) toast(`这 ${duplicates} 首都已经在诗卷里啦，没有重复收录。`, 'warn');
  }

  /* ---------------- 闯关引擎 ---------------- */
  const game = {
    active: false, phase: 'idle',
    scope: { grade: 0, term: 'all' }, profileId: null,
    rounds: [], roundIndex: 0, current: null,
    totalScore: 0, correctCount: 0,
    roundSeconds: ROUND_SECONDS_DEFAULT, roundMs: ROUND_SECONDS_DEFAULT * 1000,
    rafId: null, deadline: 0, writingTimer: null, popTimer: null,
    composing: false, lastResult: null
  };
  const gameStage = $('#gameStage');
  const verdictLayer = $('#verdictLayer');
  const resultLayer = $('#resultLayer');
  const verdictContent = $('#verdictContent');
  const verdictCard = $('.verdict-card', verdictLayer);
  const resultContent = $('#resultContent');
  const answerInput = $('#answerInput');
  const answerDock = $('#answerDock');
  const submitBtn = $('#submitBtn');
  const hintBtn = $('#hintBtn');
  const promptHint = $('#promptHint');
  const paperWriting = $('#paperWriting');
  const paperSheet = $('#paperSheet');
  const paperStamp = $('#paperStamp');
  const PRAISE_LINES = ['好句天成，落笔生花！', '这一笔，写得真漂亮！', '诗兴正浓，再接再厉！', '妙笔一挥，满纸生香。'];

  function resetHintButton() {
    if (!hintBtn) return;
    hintBtn.innerHTML = '提示 <small>−50</small>';
  }
  function stopGameTimers() {
    if (game.rafId) {
      cancelAnimationFrame(game.rafId);
      game.rafId = null;
    }
  }
  function stopWriting() {
    if (game.writingTimer) {
      clearTimeout(game.writingTimer);
      game.writingTimer = null;
    }
    if (gameStage) gameStage.classList.remove('is-writing');
  }
  function clearScorePop() {
    if (game.popTimer) {
      clearTimeout(game.popTimer);
      game.popTimer = null;
    }
    const wrap = $('.hud-score');
    if (wrap) wrap.classList.remove('pop');
  }
  function hideVerdict() {
    if (!verdictLayer) return;
    verdictLayer.hidden = true;
    verdictContent.innerHTML = '';
    if (verdictCard) verdictCard.classList.remove('is-miss');
  }
  function hideResult() {
    if (!resultLayer) return;
    resultLayer.hidden = true;
    resultContent.innerHTML = '';
  }
  function setBubble(text) {
    const bubble = $('#poetBubble');
    if (!bubble) return;
    bubble.textContent = text;
    bubble.classList.remove('change');
    void bubble.offsetWidth;
    bubble.classList.add('change');
  }
  function resetPaper() {
    if (!paperWriting) return;
    paperWriting.textContent = '沾墨落笔…';
    paperWriting.className = 'paper-writing is-empty';
    if (paperSheet) paperSheet.classList.remove('lit');
    if (paperStamp) paperStamp.textContent = '诗';
  }
  function promptMarkup(q) {
    if (q.type === 'next') {
      return `<span class="q-clue-line">${esc(q.lines[q.prevIndex])}</span><div class="q-next-row"><span>下一句</span><span class="arrow">→</span><span class="ink-blank" aria-hidden="true"></span></div>`;
    }
    if (q.type === 'blank') {
      const start = Math.max(0, Number(q.blankStart) || 0);
      const end = Math.min(q.lines.length - 1, Number(q.blankEnd) || 0);
      const rows = [];
      for (let i = start; i <= end; i += 1) {
        rows.push(`<div class="q-clause">${i === q.missingIndex ? '<span class="blank-slot" aria-hidden="true"></span>' : esc(q.lines[i])}</div>`);
      }
      return `<div class="q-poem-lines">${rows.join('')}</div>`;
    }
    const count = q.lines.length > 1 ? 2 : 1;
    return `<div class="q-poem-lines">${q.lines.slice(0, count).map((line) => `<div class="q-clause">${esc(line)}</div>`).join('')}</div>`;
  }
  function renderHud() {
    const scopeEl = $('#hudScope');
    if (scopeEl) scopeEl.textContent = `${scopeLabel(game.scope)} · 每关 ${game.roundSeconds} 秒`;
    const scoreEl = $('#hudScore');
    if (scoreEl) scoreEl.textContent = String(game.totalScore);
    const marks = $('#roundMarks');
    if (marks) {
      marks.innerHTML = game.rounds.map((round, i) => {
        let cls = 'round-mark';
        let text = String(i + 1);
        let label = `第 ${i + 1} 关：待答`;
        if (round.status === 'correct') { cls += ' done'; text = '✓'; label = `第 ${i + 1} 关：答对`; }
        else if (round.status === 'missed') { cls += ' missed'; text = '×'; label = `第 ${i + 1} 关：未答对`; }
        else if (i === game.roundIndex) { cls += ' current'; label = `第 ${i + 1} 关：正在进行`; }
        return `<span class="${cls}" aria-label="${label}" title="${label}">${text}</span>`;
      }).join('');
    }
  }
  function paintTimer(remaining) {
    const totalMs = Math.max(1000, game.roundMs || ROUND_SECONDS_DEFAULT * 1000);
    const total = totalMs / 1000;
    const sec = Math.max(0, Math.min(total, Number(remaining) || 0));
    const textEl = $('#timerText');
    const barEl = $('#timerBar');
    const wrap = $('#timerWrap');
    const moodEl = $('#timerMood');
    if (textEl) textEl.textContent = sec.toFixed(1);
    if (barEl) barEl.style.width = `${(sec / total) * 100}%`;
    if (wrap) {
      wrap.classList.toggle('warn', sec <= total * 0.4 && sec > total / 6);
      wrap.classList.toggle('urgent', sec <= total / 6);
    }
    if (moodEl) {
      moodEl.textContent = sec > total * (2 / 3) ? '诗意正浓' : sec > total * 0.4 ? '文思泉涌' : sec > total / 6 ? '渐入佳境' : '分秒必争';
    }
  }
  function tickTimer(now) {
    if (game.phase !== 'question') return;
    const remaining = Math.max(0, (game.deadline - now) / 1000);
    paintTimer(remaining);
    if (remaining <= 0) {
      handleTimeout();
      return;
    }
    game.rafId = requestAnimationFrame(tickTimer);
  }
  function buildRunQuestions(scope) {
    const pool = scopePoems(scope);
    if (!pool.length) return [];
    const order = shuffle(pool);
    const rounds = [];
    let lastType = '';
    for (let i = 0; i < TOTAL_ROUNDS; i += 1) {
      const poem = order[i % order.length];
      const types = questionTypesFor(poem);
      let type = types[randInt(types.length)];
      if (types.length > 1 && type === lastType) {
        const alternatives = types.filter((item) => item !== lastType);
        type = alternatives[randInt(alternatives.length)];
      }
      lastType = type;
      rounds.push({
        question: buildQuestion(poem, type),
        status: 'pending', score: 0, remaining: 0, secondsUsed: 0, tier: null, hintUsed: false, input: ''
      });
    }
    return rounds;
  }
  function startGame(scope) {
    const profile = activeProfile();
    if (!profile) {
      openProfileModal('onboard', (created) => {
        if (created && created.grade) startGame({ grade: created.grade, term: 'all' });
        else startGame(scope);
      });
      return;
    }
    const normalized = {
      grade: Number(scope && scope.grade) || 0,
      term: (scope && scope.term) || 'all'
    };
    if (!normalized.grade) normalized.term = 'all';
    if (!['all', '上', '下'].includes(normalized.term)) normalized.term = 'all';
    const rounds = buildRunQuestions(normalized);
    if (!rounds.length) {
      toast('这一卷里暂时没有诗，换一个年级或册别试试吧。', 'warn');
      return;
    }
    if (db.settings.music) audio.unlock();
    stopGameTimers();
    stopWriting();
    clearScorePop();
    hideVerdict();
    hideResult();
    game.scope = normalized;
    game.profileId = profile.id;
    game.rounds = rounds;
    game.roundIndex = 0;
    game.current = null;
    game.totalScore = 0;
    game.correctCount = 0;
    game.roundSeconds = normalizeRoundSeconds(db.settings.roundSeconds);
    game.roundMs = game.roundSeconds * 1000;
    game.composing = false;
    game.lastResult = null;
    game.active = true;
    game.phase = 'question';
    const select = $('#profileSelect');
    if (select) select.disabled = true;
    applyView('game');
    startRound(0);
  }
  function startRound(index) {
    if (!game.rounds[index]) return;
    stopGameTimers();
    stopWriting();
    hideVerdict();
    game.roundIndex = index;
    game.current = game.rounds[index];
    game.phase = 'question';
    game.composing = false;
    const round = game.current;
    const q = round.question;
    round.status = 'pending';
    round.score = 0;
    round.remaining = 0;
    round.secondsUsed = 0;
    round.tier = null;
    round.hintUsed = false;
    answerInput.value = '';
    answerInput.disabled = false;
    answerInput.placeholder = q.placeholder;
    submitBtn.disabled = false;
    hintBtn.disabled = false;
    resetHintButton();
    promptHint.hidden = true;
    promptHint.textContent = '';
    const typeEl = $('#roundType');
    if (typeEl) {
      typeEl.textContent = Q_META[q.type].label;
      typeEl.dataset.type = q.type;
    }
    const counterEl = $('#roundCounter');
    if (counterEl) counterEl.textContent = `第 ${index + 1} 关 · 共 ${game.rounds.length} 关`;
    const contextEl = $('#promptContext');
    if (contextEl) contextEl.textContent = q.contextLabel;
    const leadEl = $('#promptLead');
    if (leadEl) leadEl.textContent = q.lead;
    const bodyEl = $('#promptBody');
    if (bodyEl) bodyEl.innerHTML = promptMarkup(q);
    resetPaper();
    answerDock.classList.remove('shake');
    renderHud();
    paintTimer(game.roundSeconds);
    setBubble(Q_META[q.type].bubble);
    game.deadline = performance.now() + game.roundMs;
    game.rafId = requestAnimationFrame(tickTimer);
    window.setTimeout(() => {
      if (ui.view === 'game' && game.phase === 'question' && game.current === round) {
        try { answerInput.focus({ preventScroll: true }); } catch (error) { answerInput.focus(); }
      }
    }, 240);
  }
  function syncPaperFromInput(text) {
    if (!paperWriting) return;
    const raw = String(text == null ? '' : text).trim();
    paperWriting.classList.remove('is-empty', 'is-long', 'is-very-long');
    if (!raw) {
      paperWriting.classList.add('is-empty');
      paperWriting.textContent = '沾墨落笔…';
      if (paperSheet) paperSheet.classList.remove('lit');
      return;
    }
    const length = Array.from(raw).length;
    if (length > 14) paperWriting.classList.add('is-very-long');
    else if (length > 7) paperWriting.classList.add('is-long');
    paperWriting.textContent = raw;
    if (paperSheet) paperSheet.classList.add('lit');
  }
  function onAnswerInput() {
    if (game.phase !== 'question' || game.composing) return;
    syncPaperFromInput(answerInput.value);
    if (game.writingTimer) {
      clearTimeout(game.writingTimer);
      game.writingTimer = null;
    }
    if (String(answerInput.value).trim()) {
      gameStage.classList.add('is-writing');
      game.writingTimer = window.setTimeout(() => {
        game.writingTimer = null;
        if (game.phase === 'question') gameStage.classList.remove('is-writing');
      }, 1050);
    } else {
      gameStage.classList.remove('is-writing');
    }
  }
  function useHint() {
    if (game.phase !== 'question' || !game.current || game.current.hintUsed) return;
    game.current.hintUsed = true;
    promptHint.textContent = `诗卷先生悄悄告诉你：${game.current.question.hint}`;
    promptHint.hidden = false;
    hintBtn.disabled = true;
    hintBtn.innerHTML = '提示已展 <small>−50</small>';
    audio.sfx('hint');
    setBubble('诗卷先生悄悄递来一句提醒，看了可要记在心里。');
    try { answerInput.focus({ preventScroll: true }); } catch (error) { /* noop */ }
  }
  function popScore() {
    const wrap = $('.hud-score');
    if (!wrap) return;
    wrap.classList.remove('pop');
    void wrap.offsetWidth;
    wrap.classList.add('pop');
    if (game.popTimer) clearTimeout(game.popTimer);
    game.popTimer = window.setTimeout(() => {
      wrap.classList.remove('pop');
      game.popTimer = null;
    }, 500);
  }
  function submitAnswer() {
    if (game.phase !== 'question' || !game.current) return;
    const raw = answerInput.value;
    const normalized = normalize(raw);
    if (!normalized) {
      toast('先在宣纸上写下答案，再落墨。', 'warn');
      answerDock.classList.remove('shake');
      void answerDock.offsetWidth;
      answerDock.classList.add('shake');
      try { answerInput.focus({ preventScroll: true }); } catch (error) { /* noop */ }
      return;
    }
    stopGameTimers();
    const remaining = Math.max(0, (game.deadline - performance.now()) / 1000);
    if (remaining <= 0) {
      handleTimeout();
      return;
    }
    const round = game.current;
    const q = round.question;
    const correct = q.answers.includes(normalized);
    round.input = raw;
    round.remaining = remaining;
    round.secondsUsed = Math.max(0, game.roundSeconds - remaining);
    if (correct) {
      const tier = tierForRemaining(remaining, game.roundSeconds);
      const score = Math.max(0, tier.score - (round.hintUsed ? 50 : 0));
      round.status = 'correct';
      round.score = score;
      round.tier = tier.label;
      game.totalScore += score;
      game.correctCount += 1;
      audio.sfx('correct');
      renderHud();
      popScore();
      setBubble(PRAISE_LINES[randInt(PRAISE_LINES.length)]);
      if (paperStamp) paperStamp.textContent = '妙';
    } else {
      round.status = 'missed';
      round.score = 0;
      round.tier = null;
      audio.sfx('wrong');
      answerDock.classList.remove('shake');
      void answerDock.offsetWidth;
      answerDock.classList.add('shake');
      renderHud();
      setBubble('没关系，好诗都是多读几遍记住的。');
      if (paperStamp) paperStamp.textContent = '惜';
    }
    showVerdict({ correct, timedOut: false });
  }
  function handleTimeout() {
    if (game.phase !== 'question' || !game.current) return;
    stopGameTimers();
    stopWriting();
    const round = game.current;
    round.status = 'missed';
    round.score = 0;
    round.tier = null;
    round.remaining = 0;
    round.secondsUsed = game.roundSeconds;
    round.input = answerInput.value;
    renderHud();
    audio.sfx('timeout');
    setBubble('时间到啦，慢慢记，下一次会更快。');
    if (paperStamp) paperStamp.textContent = '惜';
    showVerdict({ correct: false, timedOut: true });
  }
  function showVerdict({ correct, timedOut }) {
    if (!game.current) return;
    game.phase = 'feedback';
    stopWriting();
    answerInput.disabled = true;
    submitBtn.disabled = true;
    hintBtn.disabled = true;
    try { answerInput.blur(); } catch (error) { /* noop */ }
    const round = game.current;
    const q = round.question;
    let title = '';
    let message = '';
    if (correct) {
      const tier = TIERS.find((item) => item.label === round.tier) || tierForRemaining(round.remaining, game.roundSeconds);
      title = `${tier.label}！`;
      message = tier.msg + (round.hintUsed ? '　这题用了提示，已从得分中扣去 50 文墨。' : '');
    } else if (timedOut) {
      title = '时间到啦，且听先生讲诗';
      message = '这一句没来得及落墨。读一读正确答案，记住它，下次一定更快。';
    } else {
      title = '只差一点点，且听先生讲诗';
      message = '没关系，好诗都是多读几遍记住的。看看正确答案，再记一遍吧。';
    }
    const scoreText = correct ? `+${round.score}` : '+0';
    const tierText = correct ? round.tier : '';
    const detail = correct
      ? `用时 ${round.secondsUsed.toFixed(1)} 秒 · 剩余 ${round.remaining.toFixed(1)} 秒 · 限时 ${game.roundSeconds} 秒${round.hintUsed ? ' · 已用提示 −50' : ''}`
      : timedOut ? '倒计时结束 · 本题未得分' : '本题未得分 · 记下它，下次再来';
    const tip = correct ? `答对 ${game.correctCount} / ${game.roundIndex + 1} 题` : `正确答案：${q.answerDisplay}`;
    verdictContent.innerHTML = `
      <div class="verdict-top">
        <div class="verdict-seal" aria-hidden="true">${correct ? '妙' : '惜'}</div>
        <div><h2 class="verdict-title" id="verdictTitle">${esc(title)}</h2><p class="verdict-message">${esc(message)}</p></div>
      </div>
      <div class="verdict-score-row">
        <span class="score-pill"><span>本题得分</span><b>${scoreText}</b>${tierText ? `<span>文墨 · ${esc(tierText)}</span>` : ''}</span>
        <span class="score-detail">${esc(detail)}</span>
      </div>
      <div class="verdict-poem">
        <div class="verdict-poem-head"><b>《${esc(q.title)}》</b><span>${esc(poemScopeText(poemById(q.poemId) || { grade: 1, term: '上' }))} · ${esc(q.dynasty ? `${q.dynasty} · ${q.author}` : q.author)}</span></div>
        <div class="verdict-poem-body">${q.lines.map((line, i) => `<p class="poem-line${q.highlight.includes(i) ? ' hl' : ''}">${esc(line)}</p>`).join('')}</div>
      </div>
      <div class="verdict-actions">
        <span class="verdict-tip">${esc(tip)}</span>
        <button class="btn btn-primary" id="nextRoundBtn" type="button">${game.roundIndex >= game.rounds.length - 1 ? '看看本局成绩' : '下一关'}</button>
      </div>`;
    if (verdictCard) verdictCard.classList.toggle('is-miss', !correct);
    verdictLayer.hidden = false;
    const nextBtn = $('#nextRoundBtn', verdictLayer);
    if (nextBtn) {
      nextBtn.addEventListener('click', nextRound);
      window.setTimeout(() => {
        if (game.phase === 'feedback' && verdictLayer.contains(nextBtn)) {
          try { nextBtn.focus({ preventScroll: true }); } catch (error) { /* noop */ }
        }
      }, 60);
    }
  }
  function nextRound() {
    if (game.phase !== 'feedback') return;
    const next = game.roundIndex + 1;
    hideVerdict();
    if (next >= game.rounds.length) finishGame();
    else startRound(next);
  }
  function finishGame() {
    if (!game.rounds.length) return;
    stopGameTimers();
    stopWriting();
    hideVerdict();
    game.totalScore = game.rounds.reduce((sum, round) => sum + (round.score || 0), 0);
    game.correctCount = game.rounds.filter((round) => round.status === 'correct').length;
    game.phase = 'result';
    game.active = false;
    answerInput.disabled = true;
    submitBtn.disabled = true;
    hintBtn.disabled = true;
    const select = $('#profileSelect');
    if (select) select.disabled = false;
    const profile = db.profiles.find((p) => p.id === game.profileId) || activeProfile();
    let saved = false;
    let isFirst = false;
    let previousBest = 0;
    if (profile) {
      const previous = db.records.filter((r) => r.profileId === profile.id && r.roundSeconds === game.roundSeconds);
      isFirst = previous.length === 0;
      previousBest = previous.reduce((max, r) => Math.max(max, r.score), 0);
      const record = {
        id: uid('r'), profileId: profile.id, score: game.totalScore, correct: game.correctCount,
        total: game.rounds.length, scope: scopeLabel(game.scope), date: new Date().toISOString(),
        roundSeconds: game.roundSeconds,
        details: game.rounds.map((round) => ({ poemId: round.question.poemId, title: round.question.title, type: round.question.type, status: round.status, score: round.score }))
      };
      db.records.push(record);
      if (db.records.length > 3000) db.records = db.records.slice(-3000);
      saved = saveDB();
    }
    game.lastResult = { saved, isFirst, previousBest, roundSeconds: game.roundSeconds, newBest: saved && (isFirst || game.totalScore > previousBest) };
    audio.sfx(game.totalScore >= 500 ? 'win' : 'correct');
    renderResult(game.lastResult);
  }
  function renderResult(info) {
    if (!resultLayer) return;
    const profile = db.profiles.find((p) => p.id === game.profileId) || null;
    const total = game.totalScore;
    const tier = RESULT_TIERS.find((item) => total >= item.line) || RESULT_TIERS[RESULT_TIERS.length - 1];
    const rounds = game.rounds;
    const correct = game.correctCount;
    const roundSeconds = info.roundSeconds || game.roundSeconds;
    const avg = rounds.reduce((sum, round) => sum + (round.secondsUsed || 0), 0) / Math.max(1, rounds.length);
    const bestRound = rounds.reduce((max, round) => Math.max(max, round.score || 0), 0);
    const name = profile ? profile.name : '小诗童';
    let note = '';
    if (correct === rounds.length) {
      note = `五关全部答对，太棒了！${esc(name)} 的诗囊又鼓了一些。`;
    } else {
      const missed = rounds.filter((round) => round.status !== 'correct').map((round) => `《${esc(round.question.title)}》`);
      note = `这一局答对 <b>${correct} / ${rounds.length}</b> 题。${missed.length ? `有空去诗卷阁再读一读 ${missed.join('、')}，下一次会答得更顺。` : ''}`;
    }
    let recordNote = '';
    if (!info.saved) {
      recordNote = '这一局未能写入本机档案，请检查浏览器的存储设置。';
    } else if (info.newBest) {
      recordNote = `已把这一局记入 ${esc(name)} 的档案（每关 ${roundSeconds} 秒）${info.isFirst ? '。' : `，超过了这一限时之前的 ${info.previousBest} 文墨。`}`;
    } else {
      recordNote = `已记入档案（每关 ${roundSeconds} 秒）。这一限时的最佳成绩是 <b>${Math.max(info.previousBest, total)}</b> 文墨，再摇一签，向更高的诗境出发吧。`;
    }
    resultContent.innerHTML = `
      <p class="result-eyebrow">${esc(name)} · ${esc(scopeLabel(game.scope))} · 每关 ${roundSeconds} 秒</p>
      <h2 class="result-title" id="resultTitle">${esc(tier.title)}</h2>
      <div class="result-tier"><span>${esc(tier.name)}</span>${info.newBest ? `<span class="result-new">${info.isFirst ? '首次入档' : '刷新最佳'}</span>` : ''}</div>
      <div class="result-medallion"><small>本局文墨</small><b>${total}</b><span class="seal-corner" aria-hidden="true">${esc(tier.seal)}</span></div>
      <div class="result-stats">
        <div class="result-stat"><b>${correct} / ${rounds.length}</b><span>答对题数</span></div>
        <div class="result-stat"><b>${bestRound}</b><span>单题最高文墨</span></div>
        <div class="result-stat"><b>${avg.toFixed(1)} 秒</b><span>平均用时</span></div>
      </div>
      <p class="result-note">${note}</p>
      <p class="result-note">${recordNote}</p>
      <div class="result-actions">
        <button class="btn btn-primary" id="resultAgain" type="button">再摇一签</button>
        <button class="btn btn-ghost" id="resultPreview" type="button">去诗卷阁</button>
        <button class="btn btn-ghost" id="resultArchive" type="button">看排行榜</button>
      </div>`;
    resultLayer.hidden = false;
    const again = $('#resultAgain', resultLayer);
    const preview = $('#resultPreview', resultLayer);
    const archive = $('#resultArchive', resultLayer);
    if (again) again.addEventListener('click', () => startGame(game.scope));
    if (preview) preview.addEventListener('click', () => {
      const grade = game.scope.grade >= 1 && game.scope.grade <= 6 ? game.scope.grade : (activeProfile() ? activeProfile().grade : 1);
      ui.preview.grade = grade;
      ui.preview.term = 'all';
      ui.preview.search = '';
      applyView('preview');
    });
    if (archive) archive.addEventListener('click', () => applyView('archive'));
    if (again) {
      window.setTimeout(() => {
        if (game.phase === 'result' && ui.view === 'game' && resultLayer.contains(again)) {
          try { again.focus({ preventScroll: true }); } catch (error) { /* noop */ }
        }
      }, 70);
    }
  }
  function abandonGame() {
    stopGameTimers();
    stopWriting();
    clearScorePop();
    hideVerdict();
    hideResult();
    game.active = false;
    game.phase = 'idle';
    game.rounds = [];
    game.current = null;
    game.roundIndex = 0;
    game.totalScore = 0;
    game.correctCount = 0;
    game.composing = false;
    answerInput.value = '';
    answerInput.disabled = false;
    answerInput.placeholder = '在这里写下诗句，不用标点…';
    submitBtn.disabled = false;
    hintBtn.disabled = false;
    resetHintButton();
    promptHint.hidden = true;
    promptHint.textContent = '';
    answerDock.classList.remove('shake');
    resetPaper();
    const select = $('#profileSelect');
    if (select) select.disabled = false;
  }
  /* ---------------- 事件绑定与启动 ---------------- */
  function trapModalFocus(event) {
    if (!ui.modal.open || event.key !== 'Tab') return;
    const root = $('.modal-card', modalLayer);
    if (!root) return;
    const focusable = $$('button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter((el) => el.getClientRects().length > 0);
    if (!focusable.length) { event.preventDefault(); return; }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !root.contains(active)) { event.preventDefault(); last.focus(); }
    } else if (active === last || !root.contains(active)) {
      event.preventDefault(); first.focus();
    }
  }
  function handleGlobalKeydown(event) {
    if (event.key === 'Escape' && ui.modal.open && ui.modal.allowClose) {
      event.preventDefault();
      closeModal();
      return;
    }
    if (ui.modal.open) {
      trapModalFocus(event);
      return;
    }
    if (event.key === 'Enter' && ui.view === 'game' && game.phase === 'feedback' && !event.isComposing) {
      const nextBtn = $('#nextRoundBtn', verdictLayer);
      if (nextBtn) {
        event.preventDefault();
        nextRound();
      }
    }
  }
  function initStageCharacters() {
    const poet = $('#poetWrap');
    const student = $('#studentWrap');
    if (poet) poet.innerHTML = poetSVG();
    if (student) student.innerHTML = studentSVG();
  }
  function bindEvents() {
    /* 顶栏与航路 */
    $$('.nav-btn').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.nav)));
    const brand = $('#brandBtn');
    if (brand) brand.addEventListener('click', () => setView('home'));
    const musicBtn = $('#musicBtn');
    if (musicBtn) musicBtn.addEventListener('click', toggleMusic);
    const profileSelect = $('#profileSelect');
    if (profileSelect) {
      profileSelect.addEventListener('change', () => {
        if (game.active) { renderHeaderProfile(); return; }
        const value = profileSelect.value;
        if (value === '__new__') {
          openProfileModal('add');
          renderHeaderProfile();
          return;
        }
        if (value) switchProfile(value);
        else renderHeaderProfile();
      });
    }
    /* 首页诗签范围 */
    const startBtn = $('#startBtn');
    if (startBtn) startBtn.addEventListener('click', () => startGame(ui.scope));
    const homePreviewBtn = $('#homePreviewBtn');
    if (homePreviewBtn) homePreviewBtn.addEventListener('click', () => setView('preview'));
    const homeArchiveBtn = $('#homeArchiveBtn');
    if (homeArchiveBtn) homeArchiveBtn.addEventListener('click', () => setView('archive'));
    const timePresets = $('#timePresets');
    if (timePresets) {
      timePresets.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-round-seconds]');
        if (!btn) return;
        setRoundSeconds(btn.dataset.roundSeconds);
      });
    }
    const applyCustomTime = $('#applyCustomTime');
    if (applyCustomTime) applyCustomTime.addEventListener('click', () => {
      const input = $('#customRoundSeconds');
      setRoundSeconds(input ? input.value : '');
    });
    const customRoundSeconds = $('#customRoundSeconds');
    if (customRoundSeconds) {
      customRoundSeconds.addEventListener('input', () => customRoundSeconds.classList.remove('is-invalid'));
      customRoundSeconds.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        setRoundSeconds(customRoundSeconds.value);
      });
    }
    const scopeGrades = $('#scopeGrades');
    if (scopeGrades) {
      scopeGrades.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-scope-grade]');
        if (!btn) return;
        const grade = Number(btn.dataset.scopeGrade) || 0;
        ui.scope.grade = grade;
        if (!grade) ui.scope.term = 'all';
        else if (!['all', '上', '下'].includes(ui.scope.term)) ui.scope.term = 'all';
        renderScope();
      });
    }
    const scopeTerms = $('#scopeTerms');
    if (scopeTerms) {
      scopeTerms.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-scope-term]');
        if (!btn) return;
        if (ui.scope.grade === 0) return;
        ui.scope.term = btn.dataset.scopeTerm;
        renderScope();
      });
    }
    /* 诗卷阁 */
    const gradeTabs = $('#gradeTabs');
    if (gradeTabs) {
      gradeTabs.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-preview-grade]');
        if (!btn) return;
        ui.preview.grade = Number(btn.dataset.previewGrade) || 1;
        renderPreview();
      });
    }
    const termTabs = $('#termTabs');
    if (termTabs) {
      termTabs.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-preview-term]');
        if (!btn) return;
        ui.preview.term = btn.dataset.previewTerm;
        renderPreview();
      });
    }
    const previewSearch = $('#previewSearch');
    if (previewSearch) {
      previewSearch.addEventListener('input', () => {
        ui.preview.search = previewSearch.value;
        renderPreviewGrid();
      });
    }
    const previewEmpty = $('#previewEmpty');
    if (previewEmpty) {
      previewEmpty.addEventListener('click', (event) => {
        if (!event.target.closest('#resetPreviewFilter')) return;
        ui.preview.search = '';
        ui.preview.term = 'all';
        renderPreview();
      });
    }
    const poemGrid = $('#poemGrid');
    if (poemGrid) {
      poemGrid.addEventListener('click', (event) => {
        const card = event.target.closest('[data-poem-id]');
        if (!card) return;
        openReader(card.dataset.poemId);
        audio.sfx('click');
      });
    }
    /* 学童档案与排行榜 */
    const addProfileBtn = $('#addProfileBtn');
    if (addProfileBtn) addProfileBtn.addEventListener('click', () => openProfileModal('add'));
    const profileCards = $('#profileCards');
    if (profileCards) {
      profileCards.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-profile-action]');
        if (!btn) return;
        const id = btn.dataset.id;
        if (btn.dataset.profileAction === 'use') switchProfile(id);
        else if (btn.dataset.profileAction === 'delete') confirmDeleteProfile(id);
      });
    }
    const boardFilter = $('#boardFilter');
    if (boardFilter) {
      boardFilter.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-board-seconds]');
        if (!btn) return;
        const value = Number(btn.dataset.boardSeconds);
        if (!Number.isFinite(value) || value === ui.boardRoundSeconds) return;
        ui.boardRoundSeconds = value;
        renderArchive();
      });
    }
    /* 添诗入卷 */
    $$('.import-tab').forEach((btn) => btn.addEventListener('click', () => setImportTab(btn.dataset.importTab)));
    const singleForm = $('#singleForm');
    if (singleForm) singleForm.addEventListener('submit', handleSingleImport);
    const batchForm = $('#batchForm');
    if (batchForm) batchForm.addEventListener('submit', handleBatchImport);
    const fillSample = $('#fillBatchSample');
    if (fillSample) {
      fillSample.addEventListener('click', () => {
        const textarea = $('#batchText');
        if (!textarea) return;
        textarea.value = SAMPLE_BATCH;
        const box = $('#importResult');
        if (box) { box.hidden = true; box.innerHTML = ''; }
        textarea.focus({ preventScroll: true });
        toast('示例诗卷已填入，可以直接点“一次收入诗卷”试一试。', 'success');
      });
    }
    const clearBatch = $('#clearBatchBtn');
    if (clearBatch) {
      clearBatch.addEventListener('click', () => {
        const textarea = $('#batchText');
        if (textarea) textarea.value = '';
        const box = $('#importResult');
        if (box) { box.hidden = true; box.innerHTML = ''; }
        if (textarea) textarea.focus({ preventScroll: true });
      });
    }

    /* 闯关作答 */
    if (hintBtn) hintBtn.addEventListener('click', useHint);
    if (submitBtn) submitBtn.addEventListener('click', submitAnswer);
    if (answerInput) {
      answerInput.addEventListener('input', onAnswerInput);
      answerInput.addEventListener('compositionstart', () => { game.composing = true; });
      answerInput.addEventListener('compositionend', () => {
        game.composing = false;
        onAnswerInput();
      });
      answerInput.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        if (event.isComposing || game.composing || event.keyCode === 229) return;
        event.preventDefault();
        submitAnswer();
      });
    }

    /* 弹窗、键盘与首次手势解锁音乐 */
    if (modalLayer) {
      modalLayer.addEventListener('click', (event) => {
        if (event.target.closest('.modal-close')) {
          event.preventDefault();
          closeModal();
          return;
        }
        if (event.target === modalLayer && ui.modal.allowClose) closeModal();
      });
    }
    document.addEventListener('keydown', handleGlobalKeydown);
    const primeAudio = () => {
      if (db.settings.music) audio.unlock();
    };
    document.addEventListener('pointerdown', primeAudio, { once: true, passive: true });
    document.addEventListener('keydown', primeAudio, { once: true });
  }

  function boot() {
    const profile = activeProfile();
    const initialGrade = profile ? profile.grade : 4;
    ui.scope = { grade: initialGrade, term: 'all' };
    ui.preview.grade = initialGrade;
    initPetals();
    initStageCharacters();
    initImportSelects();
    bindEvents();
    renderHeaderProfile();
    applyView('home');
    updateMusicButton();
    if (!db.profiles.length) {
      window.setTimeout(() => {
        if (!db.profiles.length && !ui.modal.open) openProfileModal('onboard');
      }, 420);
    }
  }

  /* 供自动化检查使用的只读/调试接口，不影响正常玩法 */
  window.__SHILI__ = {
    get db() { return db; },
    get game() { return game; },
    get ui() { return ui; },
    audio,
    allPoems, scopePoems, scopeLabel, poemById, poemScopeText, linesOf,
    normalize, normalizeRoundSeconds, tierAnswerLimit, poemDuplicate, buildQuestion, buildRunQuestions, questionTypesFor,
    tierForRemaining, startGame, abandonGame, startRound, submitAnswer, nextRound,
    finishGame, useHint, handleTimeout, renderPreview, renderPreviewGrid,
    renderArchive, renderImport, renderHome, renderHeaderProfile, applyView, setView,
    switchProfile, openProfileModal, closeModal, parseBatch,
    activeProfile, profileSummary,
    saveDB, refreshPoemCollections, updateMusicButton, SAMPLE_BATCH, TIERS, RESULT_TIERS
  };

  boot();
})();
