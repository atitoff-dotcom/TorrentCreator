// Модуль работы со скриншотами frontend/js/tab_screens.js

export class ScreensManager {
  constructor(appState) {
    this.state = appState;
    this.currentFilePath = null;
    this.candidateScreens = [];
    this.selectedScreens = [];
    this.uploadedResults = [];
    this.fullImageCache = new Map();
    this.viewerIndex = -1;
    this.initElements();
    this.bindEvents();
  }

  initElements() {
    this.allGrid = document.getElementById('allScreensGrid');
    this.selectedGrid = document.getElementById('selectedScreensGrid');
    this.counterEl = document.getElementById('selectedScreensCount');
    this.uploadBtn = document.getElementById('uploadScreensBtn');
    this.addMoreBtn = document.getElementById('addMoreScreensBtn');
    this.viewerModal = document.getElementById('screenViewerModal');
    this.viewerTitle = document.getElementById('screenViewerTitle');
    this.viewerBody = document.getElementById('screenViewerBody');
    this.viewerImg = document.getElementById('screenViewerImg');
    this.viewerPrevBtn = document.getElementById('screenViewerPrevBtn');
    this.viewerNextBtn = document.getElementById('screenViewerNextBtn');
    this.viewerCloseBtn = document.getElementById('screenViewerCloseBtn');
  }

  reset() {
    this.candidateScreens = [];
    this.selectedScreens = [];
    this.uploadedResults = [];
    this.fullImageCache.clear();
    this.closeViewer();
    this.state.selectedScreens = [];
    this.state.uploadedScreenshots = [];

    if (this.counterEl) {
      this.counterEl.textContent = '0';
    }
    if (this.selectedGrid) {
      this.selectedGrid.innerHTML = '<div style="grid-column: 1/-1; color: var(--text-muted); text-align: center; margin-top: 40px;">Кликните на кадр слева, чтобы отобрать его</div>';
    }
    if (this.allGrid) {
      this.allGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; margin-top: 40px; color: var(--text-muted);">⏳ Ожидание анализа видео...</div>';
    }
    if (this.uploadBtn) {
      this.uploadBtn.disabled = false;
      this.uploadBtn.textContent = 'Залить на хостинг';
    }
  }

  bindEvents() {
    if (this.addMoreBtn) {
      this.addMoreBtn.addEventListener('click', () => {
        if (!this.state.currentFilePath) {
          window.showStatus('Сначала выберите видеофайл на 1-й вкладке', 'error');
          return;
        }
        this.generateScreenshots(this.state.currentFilePath, 6);
      });
    }

    if (this.uploadBtn) {
      this.uploadBtn.addEventListener('click', () => this.uploadSelected());
    }

    if (this.viewerCloseBtn) {
      this.viewerCloseBtn.addEventListener('click', () => this.closeViewer());
    }
    if (this.viewerPrevBtn) {
      this.viewerPrevBtn.addEventListener('click', () => this.stepViewer(-1));
    }
    if (this.viewerNextBtn) {
      this.viewerNextBtn.addEventListener('click', () => this.stepViewer(1));
    }
    if (this.viewerModal) {
      this.viewerModal.addEventListener('click', (e) => {
        if (e.target === this.viewerModal) this.closeViewer();
      });
    }
    if (this.viewerImg && this.viewerBody) {
      this.viewerImg.addEventListener('click', () => {
        this.viewerBody.classList.toggle('zoom-actual');
      });
    }
    document.addEventListener('keydown', (e) => {
      if (!this.viewerModal || !this.viewerModal.classList.contains('active')) return;
      if (e.key === 'Escape') {
        this.closeViewer();
      } else if (e.key === 'ArrowLeft') {
        this.stepViewer(-1);
      } else if (e.key === 'ArrowRight') {
        this.stepViewer(1);
      }
    });
  }

  async generateScreenshots(filePath, count = 12) {
    if (!filePath) return;

    const isNewFile = this.currentFilePath !== filePath;
    this.currentFilePath = filePath;
    if (isNewFile) {
      this.reset();
    }

    this.allGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; margin-top: 40px; color: var(--text-muted);">⏳ Нарезка скриншотов через FFmpeg... Пожалуйста, подождите.</div>';
    window.showStatus('Генерация скриншотов...');

    try {
      const screens = await window.pywebview.api.make_screenshots(filePath, count);
      if (Array.isArray(screens)) {
        this.candidateScreens = screens;
        this.renderCandidates();
        
        // Автоматически отбираем первые 4 кадра для удобства (только для свежего набора)
        if (this.selectedScreens.length === 0 && screens.length >= 4) {
          this.selectedScreens = screens.slice(0, 4);
          this.renderSelected();
        } else if (this.selectedScreens.length === 0 && screens.length > 0) {
          this.selectedScreens = [...screens];
          this.renderSelected();
        }
        window.showStatus(`Нарезано кадров: ${screens.length}`, 'success');
      } else if (screens.error) {
        this.allGrid.innerHTML = `<div style="grid-column: 1/-1; color: var(--accent-red); text-align: center; margin-top: 40px;">Ошибка FFmpeg: ${screens.error}</div>`;
      }
    } catch (e) {
      window.showStatus(`Ошибка при нарезке: ${e}`, 'error');
    }
  }

  renderCandidates() {
    if (!this.candidateScreens.length) {
      this.allGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; margin-top: 40px; color: var(--text-muted);">Нет доступных кадров</div>';
      return;
    }

    this.allGrid.innerHTML = '';
    this.candidateScreens.forEach(item => {
      const isSelected = this.selectedScreens.some(s => s.file_path === item.file_path);
      const div = document.createElement('div');
      div.className = 'screen-thumb';
      if (isSelected) div.style.outline = '2px solid var(--accent-green)';
      
      div.innerHTML = `
        <img src="${item.data_url}" alt="Скриншот">
        <span class="screen-badge">${item.timestamp}</span>
      `;

      div.addEventListener('click', () => {
        this.toggleSelect(item);
      });

      this.allGrid.appendChild(div);
    });
  }

  toggleSelect(item) {
    const idx = this.selectedScreens.findIndex(s => s.file_path === item.file_path);
    if (idx >= 0) {
      this.selectedScreens.splice(idx, 1);
    } else {
      if (this.selectedScreens.length >= 8) {
        window.showStatus('Обычно для трекеров достаточно 4–6 скриншотов', 'info');
      }
      this.selectedScreens.push(item);
    }
    this.renderCandidates();
    this.renderSelected();
  }

  renderSelected() {
    this.counterEl.textContent = this.selectedScreens.length;
    this.state.selectedScreens = this.selectedScreens;

    if (!this.selectedScreens.length) {
      this.selectedGrid.innerHTML = '<div style="grid-column: 1/-1; color: var(--text-muted); text-align: center; margin-top: 40px;">Кликните на кадр слева, чтобы отобрать его</div>';
      return;
    }

    this.selectedGrid.innerHTML = '';
    this.selectedScreens.forEach((item, index) => {
      const div = document.createElement('div');
      div.className = 'screen-thumb';
      div.title = 'Кликните для полного просмотра';
      div.innerHTML = `
        <img src="${item.data_url}" alt="Отобранный кадр">
        <span class="screen-badge" style="background: rgba(16, 185, 129, 0.85);">${index + 1}</span>
        <button class="screen-remove-btn" title="Убрать" style="position: absolute; bottom: 4px; right: 4px; background: rgba(239, 68, 68, 0.85); border: none; color: #fff; border-radius: 3px; width: 20px; height: 20px; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 11px;">✕</button>
      `;

      div.addEventListener('click', () => {
        this.openViewer(index);
      });

      const removeBtn = div.querySelector('.screen-remove-btn');
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectedScreens.splice(index, 1);
        this.renderCandidates();
        this.renderSelected();
      });

      this.selectedGrid.appendChild(div);
    });
  }

  async openViewer(index) {
    if (!this.viewerModal || !this.selectedScreens.length) return;
    if (index < 0 || index >= this.selectedScreens.length) return;

    this.viewerIndex = index;
    const item = this.selectedScreens[index];
    const total = this.selectedScreens.length;

    if (this.viewerBody) {
      this.viewerBody.classList.remove('zoom-actual');
    }
    if (this.viewerPrevBtn) this.viewerPrevBtn.disabled = total <= 1;
    if (this.viewerNextBtn) this.viewerNextBtn.disabled = total <= 1;

    this.viewerTitle.textContent = `Скриншот ${index + 1} из ${total} • ${item.timestamp} • загрузка оригинала...`;
    this.viewerImg.src = item.data_url;
    this.viewerModal.classList.add('active');

    let fullData = this.fullImageCache.get(item.file_path);
    if (!fullData && window.pywebview && window.pywebview.api && window.pywebview.api.get_screenshot_full) {
      try {
        const res = await window.pywebview.api.get_screenshot_full(item.file_path);
        if (res && res.data_url) {
          fullData = res;
          this.fullImageCache.set(item.file_path, res);
        }
      } catch (e) {
        console.warn('Не удалось загрузить полный скриншот:', e);
      }
    }

    // Проверяем, что пользователь не закрыл окно и не переключил кадр
    if (this.viewerIndex !== index || !this.viewerModal.classList.contains('active')) return;

    if (fullData && fullData.data_url) {
      this.viewerImg.src = fullData.data_url;
      const dims = fullData.width && fullData.height ? ` • ${fullData.width}×${fullData.height}` : '';
      const sizeTxt = fullData.size_kb ? ` • ${fullData.size_kb} КБ` : '';
      this.viewerTitle.textContent = `Скриншот ${index + 1} из ${total} • ${item.timestamp}${dims}${sizeTxt}`;
    } else {
      this.viewerTitle.textContent = `Скриншот ${index + 1} из ${total} • ${item.timestamp}`;
    }
  }

  stepViewer(delta) {
    if (!this.selectedScreens.length || this.viewerIndex < 0) return;
    const nextIdx = (this.viewerIndex + delta + this.selectedScreens.length) % this.selectedScreens.length;
    this.openViewer(nextIdx);
  }

  closeViewer() {
    if (this.viewerModal) {
      this.viewerModal.classList.remove('active');
    }
    if (this.viewerBody) {
      this.viewerBody.classList.remove('zoom-actual');
    }
    this.viewerIndex = -1;
  }

  async uploadSelected() {
    if (!this.selectedScreens.length) {
      window.showStatus('Сначала отберите хотя бы один скриншот', 'error');
      return;
    }

    const paths = this.selectedScreens.map(s => s.file_path);
    const total = paths.length;
    this.uploadBtn.disabled = true;
    this.uploadBtn.textContent = 'Загрузка...';

    window.showLoader(
      'Загрузка скриншотов на Fastpic...',
      `Подготовка к отправке ${total} скриншотов...`,
      1
    );
    window.showStatus(`Загрузка 0 из ${total} скриншотов на Fastpic...`);

    const results = [];
    const errors = [];
    let tickerId = null;
    try {
      for (let i = 0; i < total; i++) {
        if (window.loaderCancelled) {
          break;
        }
        const currentNum = i + 1;
        const basePct = (i / total) * 100;
        const nextPct = ((i + 0.92) / total) * 100;
        const stepStart = Date.now();

        const updateProgress = () => {
          const elapsedSec = (Date.now() - stepStart) / 1000;
          // Плавное асимптотическое приближение к концу текущего сегмента, чтобы бар не стоял на месте
          const fraction = 1 - Math.exp(-elapsedSec / 3.5);
          const smoothPct = Math.min(99, Math.max(1, basePct + (nextPct - basePct) * fraction));
          window.showLoader(
            'Загрузка скриншотов на Fastpic...',
            `Отправка кадра ${currentNum} из ${total} • ${elapsedSec.toFixed(1)} сек`,
            smoothPct
          );
        };

        updateProgress();
        window.showStatus(`Загрузка скриншота ${currentNum} из ${total} на Fastpic...`);
        tickerId = setInterval(updateProgress, 250);

        let res = null;
        try {
          if (window.pywebview.api.upload_single_screenshot) {
            res = await window.pywebview.api.upload_single_screenshot(paths[i]);
          } else {
            const bulk = await window.pywebview.api.upload_screenshots([paths[i]]);
            res = Array.isArray(bulk) && bulk.length > 0 ? bulk[0] : null;
          }
        } finally {
          if (tickerId) {
            clearInterval(tickerId);
            tickerId = null;
          }
        }

        if (res && res.success) {
          results.push(res);
        } else {
          const errMsg = (res && res.error) ? res.error : 'Неизвестная ошибка';
          errors.push(`Кадр ${currentNum}: ${errMsg}`);
          console.warn(`Не удалось загрузить кадр ${paths[i]}:`, res);
        }

        const donePct = Math.round((currentNum / total) * 100);
        window.showLoader(
          'Загрузка скриншотов на Fastpic...',
          currentNum < total
            ? `Готово ${currentNum} из ${total}, переход к следующему...`
            : `Завершено: ${currentNum} из ${total} (100%)`,
          donePct
        );
      }

      if (results.length > 0) {
        this.uploadedResults = results;
        this.state.uploadedScreenshots = results;
        if (errors.length > 0) {
          window.showStatus(`Загружено ${results.length} из ${total}. Ошибки: ${errors.join('; ')}`, 'error');
        } else {
          window.showStatus(`Успешно загружено ${results.length} из ${total} скриншотов!`, 'success');
        }
        
        // Уведомляем Tab 3 (Релиз) об обновлении ссылок
        if (window.onScreenshotsUploaded) {
          window.onScreenshotsUploaded(results);
        }
      } else {
        const detail = errors.length > 0 ? `: ${errors.join('; ')}` : '';
        window.showStatus(`Ошибка при загрузке скриншотов на Fastpic${detail}`, 'error');
      }
    } catch (e) {
      window.showStatus(`Ошибка загрузки: ${e}`, 'error');
    } finally {
      this.uploadBtn.disabled = false;
      this.uploadBtn.textContent = 'Залить на хостинг';
      // Небольшая задержка перед скрытием чтобы пользователь увидел 100%
      setTimeout(() => {
        window.hideLoader();
      }, 400);
    }
  }
}
