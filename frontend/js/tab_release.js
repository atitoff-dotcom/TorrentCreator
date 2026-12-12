// Модуль оформления и публикации релиза frontend/js/tab_release.js
import { getReleaseFormData } from './app.js';

const LANG_OPTIONS = [
  { val: "Русский", keys: ["ru", "rus", "russian", "русский"] },
  { val: "Английский", keys: ["en", "eng", "english", "английский"] },
  { val: "Украинский", keys: ["uk", "ukr", "ukrainian", "украинский"] },
  { val: "Белорусский", keys: ["be", "bel", "belarusian", "белорусский"] },
  { val: "Французский", keys: ["fr", "fra", "fre", "french", "французский"] },
  { val: "Немецкий", keys: ["de", "deu", "ger", "german", "немецкий"] },
  { val: "Итальянский", keys: ["it", "ita", "italian", "итальянский"] },
  { val: "Испанский", keys: ["es", "spa", "spanish", "испанский"] },
  { val: "Португальский", keys: ["pt", "por", "portuguese", "португальский"] },
  { val: "Японский", keys: ["ja", "jpn", "japanese", "японский"] },
  { val: "Корейский", keys: ["ko", "kor", "korean", "корейский"] },
  { val: "Китайский", keys: ["zh", "zho", "chi", "cmn", "chinese", "mandarin", "китайский"] },
  { val: "Кантонский", keys: ["yue", "zh-yue", "cantonese", "кантонский"] },
  { val: "Польский", keys: ["pl", "pol", "polish", "польский"] },
  { val: "Турецкий", keys: ["tr", "tur", "turkish", "турецкий"] },
  { val: "Шведский", keys: ["sv", "swe", "swedish", "шведский"] },
  { val: "Датский", keys: ["da", "dan", "danish", "датский"] },
  { val: "Норвежский", keys: ["no", "nor", "nb", "nob", "nn", "nno", "norwegian", "норвежский"] },
  { val: "Финский", keys: ["fi", "fin", "finnish", "финский"] },
  { val: "Нидерландский", keys: ["nl", "nld", "dut", "dutch", "нидерландский", "голландский"] },
  { val: "Чешский", keys: ["cs", "ces", "cze", "czech", "чешский"] },
  { val: "Венгерский", keys: ["hu", "hun", "hungarian", "венгерский"] },
  { val: "Румынский", keys: ["ro", "ron", "rum", "romanian", "румынский"] },
  { val: "Греческий", keys: ["el", "ell", "gre", "greek", "греческий"] },
  { val: "Хинди", keys: ["hi", "hin", "hindi", "хинди"] },
  { val: "Арабский", keys: ["ar", "ara", "arabic", "арабский"] },
  { val: "Иврит", keys: ["he", "heb", "iw", "hebrew", "иврит"] },
  { val: "Тайский", keys: ["th", "tha", "thai", "тайский"] },
  { val: "Вьетнамский", keys: ["vi", "vie", "vietnamese", "вьетнамский"] },
  { val: "Индонезийский", keys: ["id", "ind", "indonesian", "индонезийский"] },
  { val: "Персидский", keys: ["fa", "fas", "per", "persian", "персидский"] },
  { val: "Казахский", keys: ["kk", "kaz", "kazakh", "казахский"] },
  { val: "Сербский", keys: ["sr", "srp", "serbian", "сербский"] },
  { val: "Хорватский", keys: ["hr", "hrv", "croatian", "хорватский"] },
  { val: "Болгарский", keys: ["bg", "bul", "bulgarian", "болгарский"] },
  { val: "Словацкий", keys: ["sk", "slk", "slo", "slovak", "словацкий"] },
  { val: "Эстонский", keys: ["et", "est", "estonian", "эстонский"] },
  { val: "Латышский", keys: ["lv", "lav", "latvian", "латышский"] },
  { val: "Литовский", keys: ["lt", "lit", "lithuanian", "литовский"] },
  { val: "Грузинский", keys: ["ka", "kat", "geo", "georgian", "грузинский"] },
  { val: "Армянский", keys: ["hy", "hye", "arm", "armenian", "армянский"] },
  { val: "Мультиязычный", keys: ["mul", "multiple", "мультиязычный"] },
  { val: "Другой", keys: [] }
];

function detectLanguageFromTrack(rawLangValue, title = '', fallbackWhenUnd = 'Русский') {
  const rawLang = (rawLangValue || '').trim().toLowerCase().replace(/_/g, '-');

  if (rawLang && rawLang !== 'und' && rawLang !== 'none') {
    // 1. Точное совпадение (например, yue, mul, zh-yue, en, ru)
    for (const opt of LANG_OPTIONS) {
      if (opt.keys.includes(rawLang)) {
        return opt.val;
      }
    }
    // 2. Совпадение по базовому субтегу BCP-47 (например, en-us -> en, yue-hant -> yue, zh-hans -> zh)
    const baseLang = rawLang.split('-')[0];
    if (baseLang && baseLang !== rawLang) {
      for (const opt of LANG_OPTIONS) {
        if (opt.keys.includes(baseLang)) {
          return opt.val;
        }
      }
    }
    // Известный, но отсутствующий в списке код языка — не подменять на «Русский»
    return 'Другой';
  }

  // Если язык не указан (und), пробуем определить по названию дорожки
  const titleLower = (title || '').toLowerCase();
  if (titleLower) {
    const titleHints = [
      { val: 'Кантонский', re: /(?:^|[^a-zа-яё])(cantonese|кантонск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Китайский', re: /(?:^|[^a-zа-яё])(mandarin|chinese|китайск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Английский', re: /(?:^|[^a-zа-яё])(english|английск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Японский', re: /(?:^|[^a-zа-яё])(japanese|японск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Корейский', re: /(?:^|[^a-zа-яё])(korean|корейск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Французский', re: /(?:^|[^a-zа-яё])(french|французск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Немецкий', re: /(?:^|[^a-zа-яё])(german|немецк[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Итальянский', re: /(?:^|[^a-zа-яё])(italian|итальянск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Испанский', re: /(?:^|[^a-zа-яё])(spanish|испанск[а-яё]*)(?:$|[^a-zа-яё])/i },
      { val: 'Украинский', re: /(?:^|[^a-zа-яё])(ukrainian|украинск[а-яё]*|українськ[а-яёіїєґ]*)(?:$|[^a-zа-яё])/i },
      { val: 'Русский', re: /(?:^|[^a-zа-яё])(russian|русск[а-яё]*)(?:$|[^a-zа-яё])/i }
    ];
    for (const hint of titleHints) {
      if (hint.re.test(titleLower)) {
        return hint.val;
      }
    }
  }

  return fallbackWhenUnd;
}

function hasWordToken(text, words) {
  const escaped = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(?:^|[^a-zа-яё0-9])(${escaped})(?:$|[^a-zа-яё0-9])`, 'i').test(text);
}

const TYPE_OPTIONS = [
  { val: "dub", label: "Дублированный [ДБ]" },
  { val: "mvo", label: "Проф. многоголосый [ПМ]" },
  { val: "dvo", label: "Проф. двухголосый [ПД]" },
  { val: "pvo", label: "Проф. одноголосый [ПО]" },
  { val: "avo", label: "Авторский [АП]" },
  { val: "lmvo", label: "Любит. многоголосый [ЛМ]" },
  { val: "ldvo", label: "Любит. двухголосый [ЛД]" },
  { val: "lvo", label: "Любит. одноголосый [ЛО]" },
  { val: "original", label: "Без перевода / Оригинал [БП]" },
  { val: "ru", label: "Русский (оригинал) [РУ]" },
  { val: "tk", label: "Тифлокомментарии [ТК]" },
  { val: "dub_ts", label: "Дублированный (TS) [ДБ (TS)]" },
  { val: "funny", label: "Пародийный [(Смешной перевод)]" },
  { val: "nk", label: "Не требуется [НК]" },
  { val: "ai_dub", label: "Дубляж AI [ДБ (AI)]" },
  { val: "ai_mvo", label: "Любит. многоголосый AI [ЛМ (AI)]" },
  { val: "ai_ldvo", label: "Любит. двухголосый AI [ЛД (AI)]" },
  { val: "ai_lvo", label: "Любит. одноголосый AI [ЛО (AI)]" }
];

const SUBTITLE_TYPE_OPTIONS = [
  { val: "full", label: "Полные" },
  { val: "forced", label: "Форсированные / Надписи" },
  { val: "sdh", label: "Для слабослышащих (SDH)" },
  { val: "commentary", label: "Комментарии" }
];

export function checkIsDomestic(meta) {
  if (!meta) return false;
  const origLang = (meta.original_language || '').toLowerCase();
  if (origLang === 'ru' || origLang === 'rus' || Boolean(meta.is_russian)) {
    return true;
  }
  if (origLang && origLang !== 'ru' && origLang !== 'rus' && origLang !== 'und') {
    return false;
  }

  const countries = (meta.countries || '').toLowerCase();
  const foreignKeywords = [
    'сша', 'usa', 'великобритани', 'uk', 'франци', 'france', 'германи', 'germany',
    'япони', 'japan', 'коре', 'korea', 'италия', 'italy', 'испани', 'spain',
    'китай', 'china', 'канада', 'canada', 'австрали', 'australia', 'индия', 'india'
  ];
  const domesticKeywords = ['россия', 'ссср', 'russia', 'ussr', 'беларусь', 'belarus'];

  const hasDomestic = domesticKeywords.some(k => countries.includes(k));
  const hasForeign = foreignKeywords.some(k => countries.includes(k));

  if (hasDomestic && !hasForeign) return true;
  if (hasForeign && !hasDomestic) return false;

  const titleRu = (meta.title_ru || '').trim().toLowerCase();
  const titleOrig = (meta.title_orig || '').trim().toLowerCase();
  if (titleRu && titleOrig && titleRu === titleOrig && /[а-яёА-ЯЁ]/.test(titleRu) && !/[a-zA-Z]/.test(titleRu)) {
    return true;
  }

  return false;
}

export class ReleaseManager {
  constructor(appState) {
    this.state = appState;
    this.currentReleaseData = null;
    this.audioTracksData = [];
    this.subtitlesData = [];
    this.initElements();
    this.bindEvents();
  }

  onMetaUpdated(meta) {
    if (!meta) return;
    const isDomestic = checkIsDomestic(meta);

    // Автоматически обновляем подраздел RuTracker
    if (this.subcatSelect) {
      if (meta.is_series) {
        this.subcatSelect.value = isDomestic ? 'russian_serial_hd' : 'foreign_serial_hd';
      } else {
        this.subcatSelect.value = isDomestic ? 'russian_hd' : 'foreign_hd';
      }
    }

    // Обновляем аудиодорожки, если они уже отрисованы
    if (this.audioContainer && this.audioTracksData.length > 0) {
      const rows = this.audioContainer.querySelectorAll('.audio-track-item');
      rows.forEach((row, idx) => {
        const langSelect = row.querySelector('.track-lang');
        const typeSelect = row.querySelector('.track-type');
        const descInput = row.querySelector('.track-desc');
        if (!langSelect || !typeSelect || !descInput) return;

        const currentLang = langSelect.value;
        const currentType = typeSelect.value;
        const currentDesc = descInput.value.trim();

        if (currentLang === 'Русский') {
          if (isDomestic) {
            typeSelect.value = 'ru';
            if (!currentDesc || ['dub', 'mvo', 'dvo', 'pvo', 'дубляж'].includes(currentDesc.toLowerCase())) {
              descInput.value = 'Оригинал';
            }
          } else {
            // Зарубежный фильм: русский звук - это перевод!
            if (currentType === 'ru') {
              typeSelect.value = idx === 0 ? 'dub' : 'mvo';
              if (currentDesc === 'Оригинал' || currentDesc === 'Original') {
                descInput.value = '';
              }
            }
          }
        } else {
          // Иностранный язык (английский, французский и т.д.)
          if (currentType === 'ru') {
            typeSelect.value = 'original';
            descInput.value = 'Original';
          }
        }
      });
    }
  }

  initElements() {
    this.audioContainer = document.getElementById('audioTracksContainer');
    this.audioBadge = document.getElementById('audioTracksBadge');
    this.subtitlesContainer = document.getElementById('subtitlesContainer');
    this.subtitlesBadge = document.getElementById('subtitlesBadge');
    this.subcatSelect = document.getElementById('rutrackerSubcategory');
    this.infoFileInput = document.getElementById('infoFileUrl');
    this.infoFileBtn = document.getElementById('uploadInfoFileBtn');
    this.infoFileStatus = document.getElementById('infoFileStatus');
    this.autofillBrowserBtn = document.getElementById('autofillBrowserBtn');
    this.autofillBrowserBtnText = document.getElementById('autofillBrowserBtnText');
    this.publishMainBtn = document.getElementById('publishMainBtn');
    this.publishMainBtnText = document.getElementById('publishMainBtnText');
    this.currentTrackerName = document.getElementById('currentTrackerName');
    this.defaultTracker = 'kinozal';

    window.updateDefaultTracker = (tracker) => this.updateTargetTracker(tracker);
  }

  updateTargetTracker(tracker) {
    this.defaultTracker = tracker || 'kinozal';
    const isRu = this.defaultTracker === 'rutracker';
    if (this.autofillBrowserBtnText) {
      this.autofillBrowserBtnText.textContent = isRu
        ? 'Заполнить в открытом окне RuTracker'
        : 'Заполнить в открытом окне Кинозала';
    }
    if (this.publishMainBtnText) {
      this.publishMainBtnText.textContent = 'Сформировать PHPBB (вкладка Вывод)';
    }
    if (this.currentTrackerName) {
      this.currentTrackerName.textContent = isRu ? 'RuTracker' : 'Кинозал';
    }
  }

  bindEvents() {
    if (this.autofillBrowserBtn) {
      this.autofillBrowserBtn.addEventListener('click', () => {
        if (this.defaultTracker === 'rutracker') {
          this.handlePublishRuTracker();
        } else {
          this.handlePublishKinozal();
        }
      });
    }
    const outputAutofillBtn = document.getElementById('outputAutofillBtn');
    if (outputAutofillBtn) {
      outputAutofillBtn.addEventListener('click', () => {
        const activeSub = document.querySelector('.output-subtab-btn.active')?.dataset.outputTab || this.defaultTracker || 'kinozal';
        if (activeSub === 'rutracker') {
          this.handlePublishRuTracker();
        } else {
          this.handlePublishKinozal();
        }
      });
    }
    if (this.publishMainBtn) {
      this.publishMainBtn.addEventListener('click', () => this.handleGenerateToOutputTab(true));
    }
    const refreshBtn = document.getElementById('refreshOutputBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => this.handleGenerateToOutputTab(false));
    }
    const outTabBtn = document.querySelector('.tab-btn[data-tab="tab-output"]');
    if (outTabBtn) {
      outTabBtn.addEventListener('click', () => {
        this.switchOutputSubtab(this.defaultTracker || 'kinozal');
        if (this.state.currentFilePath) this.handleGenerateToOutputTab(false);
      });
    }
    document.querySelectorAll('.copy-output-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const el = document.getElementById(btn.dataset.target);
        if (!el) return;
        try {
          await navigator.clipboard.writeText(el.value || '');
        } catch (err) {
          el.select();
          document.execCommand('copy');
        }
        const orig = btn.textContent;
        btn.textContent = '✓ Скопировано';
        setTimeout(() => { btn.textContent = orig; }, 1500);
        window.showStatus('Скопировано в буфер обмена', 'success');
      });
    });
    if (this.infoFileBtn) {
      this.infoFileBtn.addEventListener('click', () => this.uploadMediaInfoPaste());
    }
    document.querySelectorAll('.output-subtab-btn').forEach(btn => {
      btn.addEventListener('click', () => this.switchOutputSubtab(btn.dataset.outputTab));
    });
  }

  switchOutputSubtab(tracker) {
    const target = tracker === 'kinozal' ? 'kinozal' : 'rutracker';
    document.querySelectorAll('.output-subtab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.outputTab === target);
    });
    const ruPane = document.getElementById('outputPaneRutracker');
    const kzPane = document.getElementById('outputPaneKinozal');
    if (ruPane) ruPane.style.display = target === 'rutracker' ? 'flex' : 'none';
    if (kzPane) kzPane.style.display = target === 'kinozal' ? 'flex' : 'none';
  }

  switchToOutputTab() {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.querySelector('.tab-btn[data-tab="tab-output"]')?.classList.add('active');
    document.getElementById('tab-output')?.classList.add('active');
    if (this.defaultTracker) {
      this.switchOutputSubtab(this.defaultTracker);
    }
  }

  populateOutputFields(payload) {
    if (!payload) return;
    const kz = payload.kinozal_fields || {};
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v || ''; };
    set('outRuTitle', payload.rutracker_title);
    set('outRuBbcode', payload.rutracker_bbcode);
    set('outKzTitle', kz.title_full);
    set('outKzPoster', kz.poster_url);
    set('outKzPre', kz.pre_description);
    set('outKzPlot', kz.plot);
    set('outKzTech', kz.techdata);
    set('outKzField5', kz.field5);
  }

  async handleGenerateToOutputTab(switchTab = true) {
    if (!this.state.currentFilePath) {
      window.showStatus('Сначала выберите видеофайл', 'error');
      return;
    }
    window.showStatus('Формируем PHPBB-шаблоны...', 'info');
    window.showLoader('Генерация PHPBB...', 'Подготовка BB-кодов для RuTracker и Кинозала');
    try {
      const opts = this.getReleaseOptions();
      const payload = await window.pywebview.api.generate_release_data(opts, this.state.uploadedScreenshots);
      if (payload?.error) {
        window.showStatus('Ошибка генерации: ' + payload.error, 'error');
        return;
      }
      if (payload?.info_file_url && this.infoFileInput) {
        this.infoFileInput.value = payload.info_file_url;
        if (this.infoFileStatus) {
          this.infoFileStatus.textContent = 'Готово ✓';
          this.infoFileStatus.style.color = 'var(--accent-green)';
        }
      }
      this.currentReleaseData = payload;
      this.populateOutputFields(payload);
      if (switchTab) this.switchToOutputTab();
      window.showStatus('PHPBB-шаблоны готовы во вкладке «Вывод»!', 'success');
    } catch (e) {
      window.showStatus('Ошибка генерации: ' + e, 'error');
    } finally {
      window.hideLoader();
    }
  }

  handlePublishMain() {
    this.handleGenerateToOutputTab(true);
  }

  async uploadMediaInfoPaste() {
    if (!this.state.currentFilePath) {
      window.showStatus('Сначала выберите видеофайл', 'error');
      return;
    }
    if (this.infoFileBtn) {
      this.infoFileBtn.disabled = true;
      this.infoFileBtn.textContent = 'Загрузка...';
    }
    window.showLoader('Создание инфо-файла...', 'Заливка отчёта MediaInfo на Rentry');
    window.showStatus('Заливаем отчёт MediaInfo на Rentry...');
    try {
      const res = await window.pywebview.api.upload_mediainfo_paste();
      if (res && res.url) {
        if (this.infoFileInput) this.infoFileInput.value = res.url;
        if (this.infoFileStatus) {
          this.infoFileStatus.textContent = 'Готово ✓';
          this.infoFileStatus.style.color = 'var(--accent-green)';
        }
        window.showStatus('Инфо-файл успешно создан: ' + res.url, 'success');
      } else {
        window.showStatus('Ошибка создания инфо-файла: ' + (res?.error || 'неизвестно'), 'error');
      }
    } catch (e) {
      window.showStatus('Ошибка сети: ' + e, 'error');
    } finally {
      if (this.infoFileBtn) {
        this.infoFileBtn.disabled = false;
        this.infoFileBtn.textContent = 'Залить';
      }
      window.hideLoader();
    }
  }

  renderAudioTracks(tracks = []) {
    this.audioTracksData = tracks;
    if (!this.audioContainer) return;

    if (!tracks || tracks.length === 0) {
      if (this.audioBadge) this.audioBadge.textContent = '0 дорожек';
      this.audioContainer.innerHTML = `
        <div style="font-size: 12px; color: var(--text-muted); padding: 12px; background: var(--bg-input); border-radius: var(--radius-sm); text-align: center;">
          Выберите видеофайл для автоматического определения аудиодорожек
        </div>
      `;
      return;
    }

    if (this.audioBadge) {
      this.audioBadge.textContent = `${tracks.length} ${tracks.length === 1 ? 'дорожка' : (tracks.length < 5 ? 'дорожки' : 'дорожек')}`;
    }

    this.audioContainer.innerHTML = '';

    tracks.forEach((t, idx) => {
      const row = this.createTrackRow(t, idx);
      this.audioContainer.appendChild(row);
    });
  }

  createTrackRow(track, idx) {
    const detectedLang = detectLanguageFromTrack(track.language, track.title, 'Русский');

    // Проверка, является ли фильм отечественным
    const meta = (typeof getReleaseFormData === 'function' ? getReleaseFormData() : null) || this.state.metaData || {};
    const isDomestic = checkIsDomestic(meta);

    // Автоопределение типа перевода
    const title = (track.title || '').toLowerCase();
    let detectedType = 'mvo';

    if (detectedLang !== 'Русский') {
      detectedType = 'original';
    } else if (title.includes('тифло') || title.includes('audio description') || title.includes('visual description')) {
      detectedType = 'tk';
    } else if (title.includes('смешной') || title.includes('пародийн')) {
      detectedType = 'funny';
    } else if (isDomestic) {
      detectedType = 'ru'; // Для отечественного фильма русская дорожка - оригинал
    } else if (hasWordToken(title, ['dub', 'дб']) || title.includes('дубл')) {
      detectedType = 'dub';
    } else if (hasWordToken(title, ['mvo', 'пм']) || (title.includes('проф') && title.includes('многоголос'))) {
      detectedType = 'mvo';
    } else if (hasWordToken(title, ['dvo', 'пд']) || title.includes('двухголос')) {
      detectedType = 'dvo';
    } else if (hasWordToken(title, ['pvo', 'по']) || title.includes('одноголос')) {
      detectedType = 'pvo';
    } else if (hasWordToken(title, ['avo', 'ап']) || title.includes('автор') || title.includes('гаврилов') || title.includes('живов') || title.includes('володарский') || title.includes('сербин') || title.includes('михалев') || title.includes('карцев')) {
      detectedType = 'avo';
    } else if (hasWordToken(title, ['lmvo', 'лм']) || (title.includes('любитель') && title.includes('многоголос'))) {
      detectedType = 'lmvo';
    } else if (hasWordToken(title, ['ldvo', 'лд']) || (title.includes('любитель') && title.includes('двухголос'))) {
      detectedType = 'ldvo';
    } else if (hasWordToken(title, ['lvo', 'ло']) || (title.includes('любитель') && title.includes('одноголос'))) {
      detectedType = 'lvo';
    } else if (title.includes('многоголос')) {
      detectedType = 'mvo';
    } else if (idx === 0) {
      detectedType = 'dub'; // Для зарубежного первая русская часто дублированная
    }

    // Технический бейдж
    let srStr = '';
    if (track.sampling_rate) {
      const num = parseFloat(track.sampling_rate);
      srStr = num > 1000 ? `${(num / 1000).toFixed(1)} KHz` : `${track.sampling_rate} Hz`;
    }
    const chStr = track.channels ? `${track.channels} ch` : '';
    const brStr = track.bitrate ? `~${track.bitrate.replace('kbps', 'Kbps')}` : '';
    const techSpecs = [srStr, track.format, chStr, brStr].filter(Boolean).join(', ');

    // Начальное описание перевода/студии (с очисткой от технического мусора кодеков и тегов типа перевода)
    const genericTags = ['dub', 'дуб', 'дб', 'дубляж', 'mvo', 'пм', 'dvo', 'пд', 'pvo', 'по', 'avo', 'ап', 'lmvo', 'лм', 'ldvo', 'лд', 'lvo', 'ло', 'original', 'оригинал', 'rus', 'eng', 'russian', 'english', 'звук', 'audio'];
    const cleanPart = (str) => {
      let s = (str || '').trim();
      s = s.replace(/(dts(-hd(\s+ma)?)?|ac3|ac-3|e-ac-3|eac3|truehd|atmos|aac|flac|lpcm|mp3)[\s,]*/gi, '');
      s = s.replace(/\b\d+\.\d+\b[\s,]*/g, '');
      s = s.replace(/\b\d+\s*ch\b[\s,]*/gi, '');
      s = s.replace(/\b\d+\s*kbps\b[\s,]*/gi, '');
      s = s.replace(/\b\d+\s*k?hz\b[\s,]*/gi, '');
      s = s.replace(/(?:^|(?<=[\s,(:;\-–—]))(двухголос[а-яё]*|одноголос[а-яё]*|многоголос[а-яё]*|дублирован[а-яё]*|дубляж[а-яё]*|профессиональн[а-яё]*|проф\.|любительск[а-яё]*|авторск[а-яё]*|закадров[а-яё]*|голос[а-яё]*|перевод[а-яё]*|озвучк[а-яё]*|запись\s+с(?=\s|$))[\s,:]*/gi, '');
      s = s.replace(/^[(),.\s\-–—:]+|[(),.\s\-–—:]+$/g, '').trim();
      if (!s || genericTags.includes(s.toLowerCase())) return '';
      return s;
    };

    let initDesc = '';
    const rawTitle = (track.title || '').trim();
    if (rawTitle) {
      const parenMatch = rawTitle.match(/^([^(]*)\(([^)]+)\)(.*)$/);
      if (parenMatch) {
        const outside = cleanPart(`${parenMatch[1]} ${parenMatch[3]}`);
        const inside = cleanPart(parenMatch[2]);
        if (outside && inside && outside.toLowerCase() !== inside.toLowerCase()) {
          initDesc = `${outside} (${inside})`;
        } else {
          initDesc = inside || outside;
        }
      } else {
        initDesc = cleanPart(rawTitle);
      }
    }

    if (detectedType === 'ru') {
      initDesc = 'Оригинал';
    } else if (!initDesc && detectedType === 'original') {
      initDesc = 'Original';
    }

    const item = document.createElement('div');
    item.className = 'audio-track-item';
    item.dataset.index = idx;
    item.style.cssText = `
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: var(--radius-md);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    `;

    // Генерация опций языка
    const langSelectHtml = LANG_OPTIONS.map(o => 
      `<option value="${o.val}" ${o.val === detectedLang ? 'selected' : ''}>${o.val}</option>`
    ).join('');

    // Генерация опций типа озвучки
    const typeSelectHtml = TYPE_OPTIONS.map(o => 
      `<option value="${o.val}" ${o.val === detectedType ? 'selected' : ''}>${o.label}</option>`
    ).join('');

    const trackNumStr = String(idx + 1).padStart(2, '0');

    item.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-weight: 700; color: #3b82f6;">🔊 Аудио ${trackNumStr}</span>
          <span style="font-size: 11px; color: var(--text-muted); background: var(--bg-input); padding: 2px 6px; border-radius: 4px; border: 1px solid var(--border-color);">
            ${techSpecs || 'Аудиодорожка'}
          </span>
        </div>
        <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; cursor: pointer; color: var(--text-muted);">
          <input type="checkbox" class="track-enabled" checked> В релиз
        </label>
      </div>

      <div style="display: grid; grid-template-columns: 130px 170px 1fr; gap: 8px; align-items: center;">
        <div>
          <select class="form-control track-lang" style="font-size: 12px; padding: 6px 8px; height: 32px;">
            ${langSelectHtml}
          </select>
        </div>
        <div>
          <select class="form-control track-type" style="font-size: 12px; padding: 6px 8px; height: 32px;">
            ${typeSelectHtml}
          </select>
        </div>
        <div>
          <input type="text" class="form-control track-desc" value="${initDesc.replace(/"/g, '&quot;')}" placeholder="Студия / Автор (СТС, Гаврилов, Original...)" style="font-size: 12px; padding: 6px 8px; height: 32px;">
        </div>
      </div>
    `;

    // Автоматическая реакция на смену языка
    const langSelect = item.querySelector('.track-lang');
    const typeSelect = item.querySelector('.track-type');
    const descInput = item.querySelector('.track-desc');

    langSelect.addEventListener('change', () => {
      if (langSelect.value !== 'Русский') {
        typeSelect.value = 'original';
        if (!descInput.value || descInput.value === 'СТС') {
          descInput.value = 'Original';
        }
      } else {
        if (typeSelect.value === 'original') {
          typeSelect.value = 'mvo';
          if (descInput.value === 'Original') descInput.value = '';
        }
      }
    });

    return item;
  }

  renderSubtitleTracks(subtitles = []) {
    this.subtitlesData = subtitles;
    if (!this.subtitlesContainer) return;

    if (!subtitles || subtitles.length === 0) {
      if (this.subtitlesBadge) this.subtitlesBadge.textContent = '0 субтитров';
      this.subtitlesContainer.innerHTML = `
        <div style="font-size: 12px; color: var(--text-muted); padding: 12px; background: var(--bg-input); border-radius: var(--radius-sm); text-align: center;">
          В видеофайле нет встроенных субтитров
        </div>
      `;
      return;
    }

    if (this.subtitlesBadge) {
      this.subtitlesBadge.textContent = `${subtitles.length} ${subtitles.length === 1 ? 'субтитр' : (subtitles.length < 5 ? 'субтитра' : 'субтитров')}`;
    }

    this.subtitlesContainer.innerHTML = '';

    subtitles.forEach((s, idx) => {
      const row = this.createSubtitleRow(s, idx);
      this.subtitlesContainer.appendChild(row);
    });
  }

  createSubtitleRow(sub, idx) {
    const fallbackSubLang = idx === 0 ? 'Русский' : (idx === 1 ? 'Русский' : 'Английский');
    const detectedLang = detectLanguageFromTrack(sub.language, sub.title, fallbackSubLang);

    const titleLower = (sub.title || '').toLowerCase();
    let detectedType = 'full';
    if (sub.forced || titleLower.includes('forced') || titleLower.includes('надпис') || titleLower.includes('форс')) {
      detectedType = 'forced';
    } else if (titleLower.includes('sdh')) {
      detectedType = 'sdh';
    } else if (titleLower.includes('comment')) {
      detectedType = 'commentary';
    }

    let initDesc = (sub.title || '').trim();
    if (['forced', 'full', 'sdh', 'субтитры', 'subtitles', 'русский', 'английский', 'utf-8'].includes(initDesc.toLowerCase())) {
      initDesc = '';
    }

    const item = document.createElement('div');
    item.className = 'subtitle-track-item';
    item.dataset.index = idx;
    item.style.cssText = `
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: var(--radius-md);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    `;

    const langSelectHtml = LANG_OPTIONS.map(o => 
      `<option value="${o.val}" ${o.val === detectedLang ? 'selected' : ''}>${o.val}</option>`
    ).join('');

    const typeSelectHtml = SUBTITLE_TYPE_OPTIONS.map(o => 
      `<option value="${o.val}" ${o.val === detectedType ? 'selected' : ''}>${o.label}</option>`
    ).join('');

    const subNumStr = String(idx + 1).padStart(2, '0');
    const formatStr = sub.format || 'SRT';

    item.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-weight: 700; color: #10b981;">💬 Субтитры ${subNumStr}</span>
          <span style="font-size: 11px; color: var(--text-muted); background: var(--bg-input); padding: 2px 6px; border-radius: 4px; border: 1px solid var(--border-color);">
            ${formatStr}${sub.forced ? ' (Forced)' : ''}
          </span>
        </div>
        <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; cursor: pointer; color: var(--text-muted);">
          <input type="checkbox" class="sub-enabled" checked> В релиз
        </label>
      </div>

      <div style="display: grid; grid-template-columns: 130px 180px 1fr; gap: 8px; align-items: center;">
        <div>
          <select class="form-control sub-lang" style="font-size: 12px; padding: 6px 8px; height: 32px;">
            ${langSelectHtml}
          </select>
        </div>
        <div>
          <select class="form-control sub-type" style="font-size: 12px; padding: 6px 8px; height: 32px;">
            ${typeSelectHtml}
          </select>
        </div>
        <div>
          <input type="text" class="form-control sub-desc" value="${initDesc.replace(/"/g, '&quot;')}" placeholder="Автор / Описание (Гоблин, Нотабеноид, надписи...)" style="font-size: 12px; padding: 6px 8px; height: 32px;">
        </div>
      </div>
    `;

    return item;
  }

  getReleaseOptions() {
    const audioRows = document.querySelectorAll('.audio-track-item');
    const tracksMeta = [];

    audioRows.forEach((row) => {
      const enabled = row.querySelector('.track-enabled')?.checked ?? true;
      if (!enabled) return;

      const idx = parseInt(row.dataset.index, 10);
      const origTrack = (this.state.mediaData?.audio_tracks || [])[idx] || {};

      const lang = row.querySelector('.track-lang')?.value || 'Русский';
      const typeKey = row.querySelector('.track-type')?.value || 'mvo';
      const desc = (row.querySelector('.track-desc')?.value || '').trim();

      const typeOpt = TYPE_OPTIONS.find(o => o.val === typeKey);
      const typeLabel = typeOpt ? typeOpt.label.split('[')[0].trim() : 'Профессиональный многоголосый';

      tracksMeta.push({
        index: tracksMeta.length + 1,
        language: lang,
        translation_type_key: typeKey,
        translation_type_label: typeLabel,
        studio_or_desc: desc,
        format: origTrack.format || '',
        commercial_name: origTrack.commercial_name || '',
        channels: origTrack.channels || 2,
        bitrate: origTrack.bitrate || '',
        sampling_rate: origTrack.sampling_rate || '',
        title: desc || origTrack.title || ''
      });
    });

    // Собираем субтитры
    const subRows = document.querySelectorAll('.subtitle-track-item');
    const subsMeta = [];
    subRows.forEach((row) => {
      const enabled = row.querySelector('.sub-enabled')?.checked ?? true;
      const idx = parseInt(row.dataset.index, 10);
      const origSub = (this.state.mediaData?.subtitles || [])[idx] || {};

      const lang = row.querySelector('.sub-lang')?.value || 'Русский';
      const typeKey = row.querySelector('.sub-type')?.value || 'full';
      const desc = (row.querySelector('.sub-desc')?.value || '').trim();

      subsMeta.push({
        index: subsMeta.length + 1,
        language: lang,
        type: typeKey,
        title: desc,
        forced: typeKey === 'forced',
        enabled: enabled,
        format: origSub.format || ''
      });
    });

    const firstTrack = tracksMeta[0] || {};
    const firstRussian = tracksMeta.find(t => t.language === 'Русский') || firstTrack;

    const currentMeta = (typeof getReleaseFormData === 'function' ? getReleaseFormData() : null) || this.state.metaData || {};

    return {
      audio_tracks: tracksMeta,
      subtitle_tracks: subsMeta,
      translation_type_key: firstRussian.translation_type_key || 'mvo',
      translation_type_label: firstRussian.translation_type_label || 'Профессиональный многоголосый',
      studio: firstRussian.studio_or_desc || '',
      subcategory_key: this.subcatSelect ? this.subcatSelect.value : 'foreign_hd',
      info_file_url: (this.infoFileInput?.value || '').trim(),
      meta: currentMeta
    };
  }

  async handlePublishRuTracker() {
    if (!this.state.currentFilePath) {
      window.showStatus('Сначала выберите видеофайл', 'error');
      return;
    }

    const subcatMap = {
      "foreign_hd": 313,
      "foreign_serial_hd": 2366,
      "russian_hd": 2200,
      "russian_serial_hd": 2100,
      "animation_hd": 539
    };
    const forumId = subcatMap[this.subcatSelect?.value] || 313;

    window.showStatus('Ищем открытое окно RuTracker и заполняем поля...', 'info');
    window.showLoader('Публикация на RuTracker...', 'Поиск открытого окна браузера и вставка текста');
    try {
      const opts = this.getReleaseOptions();
      const res = await window.pywebview.api.publish_rutracker(opts, this.state.uploadedScreenshots, forumId);
      if (res && res.error) {
        window.showStatus('Ошибка: ' + res.error, 'error');
      } else {
        if (res && res.info_file_url && this.infoFileInput) {
          this.infoFileInput.value = res.info_file_url;
          if (this.infoFileStatus) {
            this.infoFileStatus.textContent = 'Готово ✓';
            this.infoFileStatus.style.color = 'var(--accent-green)';
          }
        }
        window.showStatus(res.message || 'RuTracker успешно заполнен!', 'success');
      }
    } catch (e) {
      window.showStatus('Ошибка публикации: ' + e, 'error');
    } finally {
      window.hideLoader();
    }
  }

  async handlePublishKinozal() {
    if (!this.state.currentFilePath) {
      window.showStatus('Сначала выберите видеофайл', 'error');
      return;
    }

    try {
      const opts = this.getReleaseOptions();

      // 1. Предварительная валидация по правилам Кинозала
      if (window.pywebview && window.pywebview.api && window.pywebview.api.generate_release_data) {
        window.showStatus('Проверка релиза по правилам Кинозала...', 'info');
        const payload = await window.pywebview.api.generate_release_data(opts, this.state.uploadedScreenshots);
        const val = payload?.kinozal_validation;

        // Если обнаружены критические ошибки ручного или авто-ввода
        if (val && !val.is_valid && val.errors && val.errors.length > 0) {
          this.showKzValidationModal(val, opts);
          return;
        }
      }

      await this.executeKinozalPublish(opts);
    } catch (e) {
      window.showStatus('Ошибка публикации: ' + e, 'error');
      window.hideLoader();
    }
  }

  async executeKinozalPublish(opts) {
    window.showStatus('Ищем открытое окно Кинозала и заполняем поля...', 'info');
    window.showLoader('Публикация на Кинозале...', 'Поиск открытого окна браузера и вставка текста');
    try {
      const res = await window.pywebview.api.publish_kinozal(opts, this.state.uploadedScreenshots);
      if (res && res.error) {
        window.showStatus('Ошибка: ' + res.error, 'error');
      } else {
        if (res && res.info_file_url && this.infoFileInput) {
          this.infoFileInput.value = res.info_file_url;
          if (this.infoFileStatus) {
            this.infoFileStatus.textContent = 'Готово ✓';
            this.infoFileStatus.style.color = 'var(--accent-green)';
          }
        }
        window.showStatus(res.message || 'Кинозал успешно заполнен!', 'success');
      }
    } catch (e) {
      window.showStatus('Ошибка публикации: ' + e, 'error');
    } finally {
      window.hideLoader();
    }
  }

  showKzValidationModal(val, opts) {
    const modal = document.getElementById('kzValidationModal');
    const list = document.getElementById('kzValModalList');
    const autoFixBtn = document.getElementById('kzValModalAutoFixBtn');
    const ignoreBtn = document.getElementById('kzValModalIgnoreBtn');
    const editBtn = document.getElementById('kzValModalEditBtn');
    const closeIconBtn = document.getElementById('kzValModalCloseIconBtn');

    if (!modal || !list) return;

    const allIssues = [...(val.errors || []), ...(val.warnings || [])];
    list.innerHTML = allIssues.map(item => `
      <div style="background: var(--bg-card); border-left: 3px solid ${val.errors.includes(item) ? '#ef4444' : '#f59e0b'}; padding: 8px 10px; border-radius: 3px;">
        <div style="font-weight: 600; font-size: 12.5px; color: ${val.errors.includes(item) ? '#ef4444' : '#f59e0b'}; display: flex; align-items: center; gap: 6px;">
          <span>${val.errors.includes(item) ? '❌' : '⚠️'}</span>
          <span>${item.title}</span>
        </div>
        <div style="margin-top: 3px; color: var(--text-main); font-size: 11.5px; line-height: 1.4;">
          ${item.message}
        </div>
        ${item.example_good ? `
          <div style="margin-top: 4px; font-size: 10.5px; color: var(--text-muted); font-family: monospace;">
            Правило: ${item.example_good}
          </div>
        ` : ''}
      </div>
    `).join('');

    const closeModal = () => {
      modal.classList.remove('active');
      setTimeout(() => { modal.style.display = 'none'; }, 220);
    };

    if (closeIconBtn) closeIconBtn.onclick = closeModal;
    if (editBtn) editBtn.onclick = closeModal;

    if (ignoreBtn) {
      ignoreBtn.onclick = async () => {
        closeModal();
        await this.executeKinozalPublish(opts);
      };
    }

    if (autoFixBtn) {
      autoFixBtn.onclick = async () => {
        closeModal();
        window.showStatus('Применяем автоматические исправления...', 'info');
        try {
          // Вызываем бэкенд автоисправление
          if (window.pywebview && window.pywebview.api && window.pywebview.api.auto_fix_kinozal_release) {
            const fixedOpts = await window.pywebview.api.auto_fix_kinozal_release(opts);
            await this.executeKinozalPublish(fixedOpts || opts);
          } else {
            await this.executeKinozalPublish(opts);
          }
        } catch (e) {
          await this.executeKinozalPublish(opts);
        }
      };
    }

    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.classList.add('active'));
  }
}



