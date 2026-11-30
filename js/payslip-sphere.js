/* Fibonacci sphere for payslips, hostel photography and shift videos. */
(() => {
  'use strict';

  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  const RADIUS = 4.6;
  const CAMERA_FOV = 40;
  const DEFAULT_ZOOM = 15;
  const MIN_ZOOM = 8.5;
  const MAX_ZOOM = 26;
  const AUTO_ROTATION = 0.045;
  const DAMPING = 0.92;
  const FRAME_PADDING = 1.12;
  const NARROW_FRAME_PADDING = 1.2;
  const CARD_EDGE = 2.25;
  const REAR_BRIGHTNESS = 0.58;
  const HOVER_SCALE = 1.15;
  const HOVER_LIFT = 0.4;
  const OVERLAY_INSET = 10;
  const NOISE_BASE = 0.09;
  const NOISE_AMPLITUDE = 0.075;
  const IDLE_PREVIEW_DELAY = 2.5;
  const IDLE_PREVIEW_STEP = 2.4;
  const VIDEO_PREVIEW_STEP = 6;
  const CARD_IMAGE = /^(?:sheet-|photo-|thumb-)?\d+(?:-thumb)?\.(?:webp|png|jpe?g)$/i;
  const CARD_VIDEO = /^video-\d+\.mp4$/i;
  const CARD_VIDEO_PREVIEW = /^preview-\d+\.mp4$/i;
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const lerp = (from, to, amount) => from + (to - from) * amount;

  function hashNoise(index) {
    const value = 43758.5453 * Math.sin(127.1 * index + 311.7);
    return value - Math.floor(value) - 0.5;
  }

  function cardDimensions(width, height) {
    const scale = CARD_EDGE / Math.max(width, height);
    return { width: width * scale, height: height * scale };
  }

  class SoundEffects {
    constructor(button) {
      this.button = button;
      this.context = null;
      this.Context = window.AudioContext || window.webkitAudioContext;
      this.enabled = !!this.Context;
      this.activate = event => {
        if (!this.button?.contains(event.target)) this.unlock(event);
      };
      this.updateState();
    }

    updateState() {
      const active = this.enabled && this.context?.state === 'running';
      if (this.button) {
        this.button.setAttribute('aria-pressed', String(active));
        this.button.title = active ? 'Выключить звуки сферы' : 'Включить звуки сферы';
      }
      for (const type of ['click', 'keydown']) {
        if (this.enabled && !active) document.addEventListener(type, this.activate, true);
        else document.removeEventListener(type, this.activate, true);
      }
    }

    unlock(event) {
      if (!this.enabled || !event.isTrusted || this.context?.state === 'running') return;
      try {
        if (!this.context || this.context.state === 'closed') {
          this.context = new this.Context();
          this.context.addEventListener('statechange', () => this.updateState());
        }
        if (this.context.state === 'running') this.updateState();
        else this.context.resume().catch(() => {});
      } catch {
        this.context = null;
      }
    }

    toggle(event) {
      this.enabled = !(this.enabled && this.context?.state === 'running');
      if (this.enabled) this.unlock(event);
      this.updateState();
    }

    dispose() {
      this.enabled = false;
      this.updateState();
      if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
      this.context = null;
    }

    tone(type, frequencies, gains, duration) {
      if (!this.enabled || this.context?.state !== 'running') return;
      const time = this.context.currentTime;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequencies[0][0], time);
      for (const [frequency, offset] of frequencies.slice(1)) {
        oscillator.frequency.exponentialRampToValueAtTime(frequency, time + offset);
      }
      gain.gain.setValueAtTime(gains[0][0], time);
      for (const [volume, offset, linear] of gains.slice(1)) {
        if (linear) gain.gain.linearRampToValueAtTime(volume, time + offset);
        else gain.gain.exponentialRampToValueAtTime(volume, time + offset);
      }
      oscillator.connect(gain);
      gain.connect(this.context.destination);
      oscillator.start(time);
      oscillator.stop(time + duration);
    }

    hover() {
      this.tone('sine', [[1400, 0], [700, 0.012]], [[0.035, 0], [0.0001, 0.012]], 0.015);
    }

    focus() {
      this.tone('triangle', [[320, 0], [110, 0.04]], [[0.12, 0], [0.0001, 0.045]], 0.05);
      this.tone('sine', [[1850, 0], [920, 0.06]], [[0.06, 0], [0.0001, 0.06]], 0.07);
    }

    unfocus() {
      this.tone('sine', [[440, 0], [180, 0.035]], [[0.07, 0], [0.0001, 0.035]], 0.04);
    }

    reset() {
      this.tone('sine', [[260, 0], [620, 0.09], [380, 0.18]],
        [[0.001, 0], [0.05, 0.05, true], [0.0001, 0.18]], 0.19);
    }
  }

  async function loadCards(manifest, kind = 'sheet') {
    const url = new URL(manifest, document.baseURI);
    if (url.origin !== location.origin) throw new Error('The gallery manifest must be local.');
    const response = await fetch(url, { mode: 'same-origin', redirect: 'error' });
    if (!response.ok) throw new Error('Cannot load the gallery manifest.');
    const data = await response.json();
    const entries = Array.isArray(data) ? data : data?.items;
    if (!Array.isArray(entries)) throw new Error('Invalid gallery manifest.');

    const items = [];
    const isVideo = kind === 'video';
    const sourcePattern = isVideo ? CARD_VIDEO : CARD_IMAGE;
    for (const entry of entries) {
      const { src, thumb, preview, width, height, thumbWidth, thumbHeight, caption } = entry || {};
      if (!sourcePattern.test(src) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) continue;
      if (isVideo && !CARD_IMAGE.test(thumb)) continue;
      const source = new URL(src, url).href;
      const thumbnail = CARD_IMAGE.test(thumb) ? new URL(thumb, url).href : source;
      const videoPreview = isVideo && CARD_VIDEO_PREVIEW.test(preview) ? new URL(preview, url).href : null;
      const hasThumbSize = thumbnail !== source && thumbWidth > 0 && thumbHeight > 0 &&
        Number.isFinite(thumbWidth) && Number.isFinite(thumbHeight);
      const number = items.length + 1;
      const mediaCaption = typeof caption === 'string' ? caption.trim() : '';
      items.push({
        source, thumbnail, videoPreview, kind, width, height,
        thumbWidth: hasThumbSize ? thumbWidth : width,
        thumbHeight: hasThumbSize ? thumbHeight : height,
        caption: kind === 'sheet' ? `Расчётный листок №${number}` :
          mediaCaption || (isVideo ? `Видео №${number}` : `Фото хостела №${number}`)
      });
    }
    return items;
  }

  function spreadVideoCards(items) {
    const videos = items.filter(item => item.kind === 'video');
    if (!videos.length) return items;
    const images = items.filter(item => item.kind !== 'video');
    const slots = new Map();
    // Give each video a latitude band and a different longitude on the same sphere.
    for (const [index, video] of videos.entries()) {
      const start = Math.floor(index * items.length / videos.length);
      const end = Math.floor((index + 1) * items.length / videos.length);
      const longitude = Math.PI / 2 + 2 * Math.PI * ((index + 0.5) / videos.length - 0.5);
      let closest = start;
      let bestAlignment = -Infinity;
      for (let slot = start; slot < end; slot++) {
        const alignment = Math.cos(slot * GOLDEN_ANGLE - longitude);
        if (alignment > bestAlignment) {
          bestAlignment = alignment;
          closest = slot;
        }
      }
      slots.set(closest, video);
    }
    let imageIndex = 0;
    return items.map((_, index) => slots.get(index) || images[imageIndex++]);
  }

  function showFallback(root, items, unavailable) {
    const canvas = root.querySelector('[data-sphere-canvas]');
    const overlay = root.querySelector('[data-sphere-overlay]');
    const fallback = root.querySelector('[data-sphere-fallback]');
    const status = root.querySelector('[data-sphere-status]');
    if (canvas) canvas.hidden = true;
    if (overlay) overlay.hidden = true;
    if (status) status.textContent = '';
    root.dataset.sphereState = items.length ? 'fallback' : 'empty';
    for (const control of root.querySelectorAll('button[data-sphere-action]')) control.disabled = true;
    if (!fallback) return;

    fallback.hidden = false;
    fallback.replaceChildren();
    if (!items.length) {
      fallback.textContent = unavailable ? 'Образцы сейчас недоступны.' : 'Образцы пока не добавлены.';
      return;
    }

    const list = document.createElement('ul');
    for (const item of items) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      const image = document.createElement('img');
      link.href = item.source;
      link.target = '_blank';
      link.rel = 'noopener';
      image.src = item.thumbnail;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.width = item.thumbWidth;
      image.height = item.thumbHeight;
      link.append(image, item.caption);
      row.append(link);
      list.append(row);
    }
    fallback.append(list);
  }

  class PayslipSphere {
    constructor(root, stage, items, sound, onContextLoss) {
      this.root = root;
      this.stage = stage;
      this.items = items;
      this.canvas = stage.querySelector('[data-sphere-canvas]');
      this.overlay = stage.querySelector('[data-sphere-overlay]');
      this.bbox = stage.querySelector('[data-sphere-bbox]');
      this.caption = stage.querySelector('[data-sphere-caption]');
      this.angleLabel = stage.querySelector('[data-sphere-angle]');
      const countLabel = stage.querySelector('[data-sphere-count]');
      if (countLabel) countLabel.textContent = `Карточки · ${items.length}`;
      this.outline = null;
      this.projectedCard = {};
      this.previewCard = null;
      this.previewIndex = 0;
      this.nextPreviewAt = IDLE_PREVIEW_DELAY;
      this.videoPreview = null;
      this.nextVideoAt = 0;
      this.status = root.querySelector('[data-sphere-status]');
      this.controls = Array.from(root.querySelectorAll('button[data-sphere-action]'));
      this.reader = root.querySelector('[data-sphere-reader]');
      if (!this.reader?.showModal) throw new Error('Gallery reader unavailable.');
      this.readerTitle = this.reader.querySelector('[data-reader-title]');
      this.readerSource = this.reader.querySelector('[data-reader-source]');
      this.readerScroll = this.reader.querySelector('[data-reader-scroll]');
      this.readerMedia = this.reader.querySelector('[data-reader-media]');
      this.readerImage = this.reader.querySelector('[data-reader-image]');
      this.readerVideo = this.reader.querySelector('[data-reader-video]');
      this.readerZoomButton = this.reader.querySelector('[data-reader-action="zoom"]');
      this.pausedScroll = null;
      this.sound = sound;
      this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.visible = false;
      this.contextLost = false;
      this.frame = 0;
      this.lastFrame = null;
      this.time = 0;
      this.yaw = 0;
      this.impulse = 0;
      this.pointer = null;
      this.drag = null;
      this.hovered = null;
      this.focused = null;
      this.onContextLoss = onContextLoss;

      this.initScene();
      this.initEvents();
      this.resize();
      for (const control of this.controls) {
        control.disabled = control.dataset.sphereAction === 'sound' && !this.sound.Context;
      }
    }

    initScene() {
      const THREE = window.THREE;
      if (!THREE || !this.canvas) throw new Error('3D renderer unavailable.');
      const attributes = { alpha: true, antialias: true };
      const context = this.canvas.getContext('webgl2', attributes) || this.canvas.getContext('webgl', attributes);
      if (!context) throw new Error('WebGL unavailable.');
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, context, ...attributes });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 120);
      this.viewHeightAtUnitDistance = 2 * Math.tan(CAMERA_FOV * Math.PI / 360);
      this.camera.position.z = DEFAULT_ZOOM;
      this.raycaster = new THREE.Raycaster();
      this.cursor = new THREE.Vector2();
      this.hit = [];
      this.textureLoader = new THREE.TextureLoader();

      const geometry = new THREE.PlaneGeometry(1, 1);
      this.cards = this.items.map((item, index) => {
        const { width, height } = cardDimensions(item.thumbWidth, item.thumbHeight);
        const material = new THREE.MeshBasicMaterial({
          color: 0xe8e5e2, depthTest: false, depthWrite: false, transparent: true, opacity: 0.99
        });
        const frameMaterial = new THREE.MeshBasicMaterial({
          color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95
        });
        const image = new THREE.Mesh(geometry, material);
        const border = new THREE.Mesh(geometry, frameMaterial);
        image.scale.set(width, height, 1);
        border.scale.set(width + 0.016, height + 0.016, 1);
        border.position.z = -0.005;
        image.userData.cardIndex = index;
        const group = new THREE.Group();
        group.add(border, image);
        this.scene.add(group);

        const y = this.items.length === 1 ? 0 : 1 - 2 * index / (this.items.length - 1);
        const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y)) * RADIUS;
        const theta = index * GOLDEN_ANGLE;
        const base = new THREE.Vector3(Math.cos(theta) * radiusAtY, y * RADIUS * 0.90, Math.sin(theta) * radiusAtY);
        const card = {
          item, group, image, border, material, width, height, base,
          target: new THREE.Vector3(), thumbnail: null, scale: 0.001, hoverScale: 1, elevation: 0,
          noiseX: hashNoise(3 * index + 1) * 6, noiseY: hashNoise(3 * index + 2) * 6
        };

        this.loadTexture(item.thumbnail, texture => {
          card.thumbnail = texture;
          this.setTexture(card, texture);
        }, () => {
          if (item.kind !== 'video' && item.thumbnail !== item.source) {
            this.loadTexture(item.source, texture => {
              card.thumbnail = texture;
              this.setTexture(card, texture);
              this.fitOverview();
            });
          }
        });
        return card;
      });
      this.meshes = this.cards.map(card => card.image);
      this.videoCards = this.cards.filter(card => card.item.videoPreview);
    }

    loadTexture(url, onLoad, onError) {
      this.textureLoader.load(url, texture => {
        if (this.contextLost) {
          texture.dispose();
          return;
        }
        texture.colorSpace = window.THREE.SRGBColorSpace;
        onLoad(texture);
      }, undefined, onError);
    }

    setTexture(card, texture) {
      const { width, height } = texture?.image || { width: card.item.thumbWidth, height: card.item.thumbHeight };
      const size = cardDimensions(width, height);
      card.width = size.width;
      card.height = size.height;
      card.image.scale.set(size.width, size.height, 1);
      card.border.scale.set(size.width + 0.016, size.height + 0.016, 1);
      card.material.map = texture;
      card.material.needsUpdate = true;
      this.requestFrame();
    }

    initEvents() {
      const canvas = this.canvas;
      const clearPointerFocus = () => canvas.classList.remove('is-pointer-focused');
      canvas.addEventListener('blur', clearPointerFocus);
      canvas.addEventListener('keydown', clearPointerFocus);
      canvas.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || this.drag) return;
        this.noteActivity();
        if (event.pointerType === 'mouse') this.sound.unlock(event);
        canvas.classList.add('is-pointer-focused');
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(event.pointerId);
        this.drag = {
          id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, moved: false, rotates: false
        };
        canvas.classList.add('is-dragging');
        this.requestFrame();
      });
      canvas.addEventListener('pointermove', event => {
        if (!event.isPrimary) return;
        this.noteActivity();
        this.pointer = { x: event.clientX, y: event.clientY };
        if (this.drag?.id === event.pointerId) {
          const dx = event.clientX - this.drag.x;
          const dy = event.clientY - this.drag.y;
          if (!this.drag.moved && Math.hypot(dx, dy) >= 6) {
            this.drag.moved = true;
            this.drag.rotates = event.pointerType !== 'touch' || Math.abs(dx) > Math.abs(dy);
          }
          if (this.drag.rotates) {
            const impulse = 0.0052 * (event.clientX - this.drag.lastX);
            if (this.motion.matches) this.yaw += impulse;
            else this.impulse = impulse;
            this.drag.lastX = event.clientX;
          }
        }
        this.requestFrame();
      });
      const release = event => {
        if (this.drag?.id !== event.pointerId) return;
        const isClick = event.type === 'pointerup' && !this.drag.moved &&
          Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y) < 6;
        if (event.type === 'pointerup') this.sound.unlock(event);
        this.drag = null;
        canvas.classList.remove('is-dragging');
        if (isClick) this.select(this.focused ? null : this.pick(event.clientX, event.clientY));
        if (event.pointerType !== 'mouse') this.pointer = null;
        this.requestFrame();
      };
      canvas.addEventListener('pointerup', release);
      canvas.addEventListener('pointercancel', release);
      canvas.addEventListener('lostpointercapture', release);
      canvas.addEventListener('pointerleave', () => {
        this.noteActivity();
        this.pointer = null;
        this.requestFrame();
      });
      this.root.addEventListener('keydown', event => {
        if (this.contextLost || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
        if (event.target === this.readerVideo && event.key !== 'Escape') return;
        let action;
        switch (event.key) {
          case 'ArrowLeft': action = () => this.step(-1); break;
          case 'ArrowRight': action = () => this.step(1); break;
          case '+': case '=':
            if (!this.focused) return;
            action = () => this.setReaderZoom(true);
            break;
          case '-':
            if (!this.focused) return;
            action = () => this.setReaderZoom(false);
            break;
          case 'Escape':
            if (this.focused) action = () => this.select(null);
            else if (document.activeElement === canvas) action = () => canvas.blur();
            else return;
            break;
          default: return;
        }
        this.sound.unlock(event);
        action();
        event.preventDefault();
        event.stopPropagation();
      });
      const actions = {
        previous: () => this.step(-1),
        next: () => this.step(1),
        sound: event => this.sound.toggle(event),
        reset: () => this.reset()
      };
      for (const control of this.controls) {
        const action = actions[control.dataset.sphereAction];
        if (action) control.addEventListener('click', event => {
          if (control.dataset.sphereAction !== 'sound') this.sound.unlock(event);
          action(event);
        });
      }
      this.reader.addEventListener('click', event => {
        const action = event.target.closest('[data-reader-action]')?.dataset.readerAction;
        if (action === 'previous') this.step(-1);
        if (action === 'next') this.step(1);
        if (action === 'zoom') this.setReaderZoom(!this.reader.classList.contains('is-magnified'));
        if (action === 'close' || event.target === this.readerMedia || event.target === this.readerScroll) this.select(null);
      });
      this.reader.addEventListener('close', () => this.finishReader());
      canvas.addEventListener('webglcontextlost', () => {
        this.contextLost = true;
        this.select(null);
        this.updatePlayback();
        this.onContextLoss();
      });
      if ('ResizeObserver' in window) new ResizeObserver(() => this.resize()).observe(this.stage);
      else window.addEventListener('resize', () => this.resize());
      document.addEventListener('visibilitychange', () => this.updatePlayback());
      this.motion.addEventListener('change', () => {
        this.impulse = 0;
        this.requestFrame();
      });
    }

    pick(x, y) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
      this.cursor.set((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
      this.raycaster.setFromCamera(this.cursor, this.camera);
      this.hit.length = 0;
      this.raycaster.intersectObjects(this.meshes, false, this.hit);
      return this.hit.length ? this.cards[this.hit[0].object.userData.cardIndex] : null;
    }

    select(card) {
      if (this.focused === card) return;
      if (!card) {
        this.reader.close();
        this.finishReader();
        return;
      }

      const opening = !this.reader.open;
      const source = opening ? this.cardBounds(card) : null;
      const canvasRect = opening ? this.canvas.getBoundingClientRect() : null;
      const item = card.item;
      const isVideo = item.kind === 'video';
      const media = isVideo ? this.readerVideo : this.readerImage;
      if (this.focused) this.focused.group.visible = true;
      this.focused = card;
      card.group.visible = false;
      this.clearReaderMedia();
      this.reader.dataset.kind = item.kind;
      this.readerTitle.textContent = item.caption;
      this.readerSource.href = item.source;
      this.readerImage.hidden = isVideo;
      this.readerVideo.hidden = !isVideo;
      this.readerZoomButton.hidden = isVideo;
      media.width = item.width;
      media.height = item.height;
      media.style.setProperty('--media-ratio', item.width / item.height);
      if (isVideo) {
        media.poster = item.thumbnail;
        media.setAttribute('aria-label', item.caption);
      } else {
        media.alt = item.caption;
        media.style.backgroundImage = `url("${item.thumbnail}")`;
      }
      media.src = item.source;
      this.setReaderZoom(false);

      if (opening) {
        this.reader.showModal();
        const scroll = window.AS?.lenis;
        if (scroll && !scroll.isStopped) {
          scroll.stop();
          this.pausedScroll = scroll;
        }
        this.pointer = null;
        this.impulse = 0;
        this.updatePlayback();
      }

      this.readerScroll.scrollTo(0, 0);
      if (this.overlay) this.overlay.hidden = true;
      this.renderer.render(this.scene, this.camera);
      if (opening && !this.motion.matches) this.animateReader(media, source, canvasRect);
      if (isVideo) media.play().catch(() => {});
      this.sound.focus();
    }

    clearReaderMedia() {
      this.readerImage.getAnimations().forEach(animation => animation.cancel());
      this.readerImage.removeAttribute('src');
      this.readerImage.style.backgroundImage = '';
      this.readerVideo.getAnimations().forEach(animation => animation.cancel());
      if (this.readerVideo.hasAttribute('src')) {
        this.readerVideo.pause();
        this.readerVideo.removeAttribute('src');
        this.readerVideo.removeAttribute('poster');
        this.readerVideo.load();
      }
    }

    finishReader() {
      if (this.reader.open || !this.focused) return;
      this.focused.group.visible = true;
      this.focused = null;
      this.clearReaderMedia();
      this.pausedScroll?.start();
      this.pausedScroll = null;
      if (this.status) this.status.textContent = 'Общий вид сферы';
      this.sound.unfocus();
      this.noteActivity();
      this.updatePlayback();
    }

    animateReader(media, source, canvasRect) {
      const destination = media.getBoundingClientRect();
      if (source.width < 8 || !destination.width || !destination.height) return;
      const visibleHeight = Math.min(destination.height, this.readerScroll.clientHeight);
      const scale = Math.min(source.width / destination.width, source.height / visibleHeight);
      const x = canvasRect.left + source.left + (source.width - destination.width * scale) / 2 - destination.left;
      const y = canvasRect.top + source.top + (source.height - visibleHeight * scale) / 2 - destination.top;
      media.animate([
        { transformOrigin: 'top left', transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: 0.74 },
        { transformOrigin: 'top left', transform: 'none', opacity: 1 }
      ], { duration: 410, easing: 'cubic-bezier(.2,.72,.24,1)' });
    }

    setReaderZoom(magnified) {
      if (magnified && this.reader.dataset.kind === 'video') return;
      const viewport = this.readerScroll;
      const x = (viewport.scrollLeft + viewport.clientWidth / 2) / Math.max(1, viewport.scrollWidth);
      const y = (viewport.scrollTop + viewport.clientHeight / 2) / Math.max(1, viewport.scrollHeight);
      this.reader.classList.toggle('is-magnified', magnified);
      this.readerZoomButton.setAttribute('aria-pressed', String(magnified));
      this.readerZoomButton.textContent = magnified ? 'Уменьшить' : 'Увеличить';
      viewport.scrollTo(x * viewport.scrollWidth - viewport.clientWidth / 2,
        y * viewport.scrollHeight - viewport.clientHeight / 2);
    }

    step(direction) {
      const index = this.focused
        ? (this.focused.image.userData.cardIndex + direction + this.cards.length) % this.cards.length
        : 0;
      this.select(this.cards[index]);
    }

    reset() {
      this.noteActivity();
      this.select(null);
      this.yaw = 0;
      this.impulse = 0;
      this.sound.reset();
      this.requestFrame();
    }

    resize() {
      if (this.contextLost) return;
      this.outline = null;
      this.width = this.canvas.clientWidth;
      this.height = this.canvas.clientHeight;
      if (!this.width || !this.height) return;
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      this.fitOverview();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(this.width, this.height, false);
      if (this.focused) {
        this.renderer.render(this.scene, this.camera);
      } else {
        this.requestFrame();
      }
    }

    fitOverview() {
      if (!this.width || !this.height) return;
      const immersive = getComputedStyle(this.stage).getPropertyValue('--sphere-immersive').trim() === '1';
      // Leave extra room for wide previews as they cross the edges of a square stage.
      const narrowness = clamp((1.25 - this.camera.aspect) / 0.25, 0, 1);
      const padding = lerp(FRAME_PADDING, NARROW_FRAME_PADDING, narrowness);
      const fit = padding * Math.max(1, 1 / this.camera.aspect);
      const verticalSlope = this.viewHeightAtUnitDistance / 2;
      // The full-screen scene eases its vertical edges into the backdrop with a mask.
      const visibleWidth = immersive ? 0.81 : Math.max(0.5, 1 - 2 * OVERLAY_INSET / this.width);
      const visibleHeight = immersive ? 1.24 : Math.max(0.5, 1 - 2 * OVERLAY_INSET / this.height);
      const slopeX = verticalSlope * this.camera.aspect * visibleWidth;
      const slopeY = verticalSlope * visibleHeight;
      const horizontalOrbit = Math.hypot(1, 1 / slopeX);
      const hoverRadius = 1 + HOVER_LIFT / RADIUS;
      let nearestDistance = 0;

      // Fit the largest projected card corners across all yaw angles and breathing states.
      for (const card of this.cards) {
        const { width, height } = card.thumbnail?.image || { width: card.item.thumbWidth, height: card.item.thumbHeight };
        const size = cardDimensions(width, height);
        const halfWidth = (size.width + 0.016) * HOVER_SCALE / 2;
        const halfHeight = (size.height + 0.016) * HOVER_SCALE / 2;
        for (const noise of [NOISE_BASE, NOISE_BASE + 2 * NOISE_AMPLITUDE]) {
          const radius = Math.hypot(card.base.x + card.noiseX * noise, card.base.z) * hoverRadius;
          const y = Math.abs(card.base.y + card.noiseY * noise) * hoverRadius;
          nearestDistance = Math.max(nearestDistance,
            radius * horizontalOrbit + halfWidth / slopeX,
            radius + (y + halfHeight) / slopeY);
        }
      }

      const overviewMinZoom = clamp(nearestDistance / fit, MIN_ZOOM, MAX_ZOOM);
      const zoom = immersive ? overviewMinZoom + 0.5 : Math.max(DEFAULT_ZOOM, overviewMinZoom + 0.9);
      this.camera.position.z = Math.min(MAX_ZOOM, zoom) * fit;
      this.camera.updateMatrixWorld();
    }

    setVisible(visible) {
      if (this.visible !== visible) this.noteActivity();
      this.visible = visible;
      if (!visible) this.pointer = null;
      this.updatePlayback();
    }

    updatePlayback() {
      if (!this.visible || document.hidden || this.contextLost || this.focused) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.lastFrame = null;
        this.stopVideoPreview();
        this.nextVideoAt = this.time;
      } else {
        this.requestFrame();
      }
    }

    requestFrame() {
      if (!this.visible || document.hidden || this.contextLost || this.focused || this.frame || !this.width || !this.height) return;
      this.frame = requestAnimationFrame(time => this.render(time));
    }

    noteActivity() {
      this.previewCard = null;
      this.nextPreviewAt = this.time + IDLE_PREVIEW_DELAY;
    }

    idlePreview() {
      if (this.motion.matches) return null;
      if (this.time < this.nextPreviewAt) return this.previewCard;

      this.nextPreviewAt = this.time + IDLE_PREVIEW_STEP;
      const previous = this.previewCard;
      this.previewCard = null;
      for (let offset = 0; offset < this.cards.length; offset++) {
        const index = (this.previewIndex + offset) % this.cards.length;
        const card = this.cards[index];
        if (card === previous || !card.material.map || card.group.position.z < 1) continue;
        const rect = this.cardBounds(card, this.projectedCard);
        if (rect.left < this.width * 0.14 || rect.left + rect.width > this.width * 0.87 ||
            rect.top < this.height * 0.17 || rect.top + rect.height > this.height * 0.82) continue;
        this.previewCard = card;
        this.previewIndex = (index + 17) % this.cards.length;
        break;
      }
      return this.previewCard;
    }

    canPreviewVideo(card) {
      return !!(card?.item.videoPreview && card.thumbnail && !card.previewFailed &&
        card.scale > 0.9 && card.group.position.z > 0.7);
    }

    updateVideoPreview(hoveredCard) {
      if (this.motion.matches || this.drag) {
        this.stopVideoPreview();
        this.nextVideoAt = this.time;
        return;
      }
      const featured = this.canPreviewVideo(hoveredCard) ? hoveredCard : null;
      const current = this.videoPreview?.card;
      const currentVisible = this.canPreviewVideo(current);
      if (featured === current || (!featured && (currentVisible || !current) && this.time < this.nextVideoAt)) return;

      let next = featured;
      if (!next) {
        for (const card of this.videoCards) {
          if (card === current || !this.canPreviewVideo(card)) continue;
          if (next && card.group.position.z <= next.group.position.z) continue;
          const bounds = this.cardBounds(card);
          const canvas = this.canvas.getBoundingClientRect();
          if (this.pick(canvas.left + bounds.left + bounds.width / 2, canvas.top + bounds.top + bounds.height / 2) === card) {
            next = card;
          }
        }
        if (!next && currentVisible) next = current;
      }
      this.nextVideoAt = this.time + (next ? VIDEO_PREVIEW_STEP : 1);
      if (next === current) return;
      this.stopVideoPreview();
      if (!next) return;

      const video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      const preview = { card: next, video, texture: null };
      this.videoPreview = preview;
      const failed = () => {
        if (this.videoPreview !== preview) return;
        next.previewFailed = true;
        this.stopVideoPreview();
        this.nextVideoAt = this.time;
      };
      video.addEventListener('error', failed, { once: true });
      video.src = next.item.videoPreview;
      video.play().then(() => {
        if (this.videoPreview !== preview) return;
        const THREE = window.THREE;
        preview.texture = new THREE.VideoTexture(video);
        preview.texture.colorSpace = THREE.SRGBColorSpace;
        next.material.map = preview.texture;
        next.material.needsUpdate = true;
      }).catch(failed);
    }

    stopVideoPreview() {
      if (!this.videoPreview) return;
      const { card, video, texture } = this.videoPreview;
      this.videoPreview = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (texture) {
        card.material.map = card.thumbnail;
        card.material.needsUpdate = true;
        texture.dispose();
      }
    }

    render(time) {
      this.frame = 0;
      const reduced = this.motion.matches;
      const delta = this.lastFrame === null ? 1 / 60 : Math.min(0.05, (time - this.lastFrame) / 1000);
      this.lastFrame = time;
      this.time += reduced ? 0 : delta;
      const frames = delta * 60;
      const approach = amount => reduced ? 1 : 1 - (1 - amount) ** frames;
      const decay = DAMPING ** frames;

      this.yaw += this.impulse * (1 - decay) / (1 - DAMPING);
      this.impulse *= decay;
      if (!reduced && !this.drag) this.yaw += AUTO_ROTATION * delta;

      if (!this.drag) {
        const hovered = this.pointer ? this.pick(this.pointer.x, this.pointer.y) : null;
        if (hovered !== this.hovered) {
          this.hovered = hovered;
          this.canvas.classList.toggle('is-hovering', !!hovered);
          if (hovered) this.sound.hover();
        }
      }

      const noise = NOISE_BASE + NOISE_AMPLITUDE * (1 + Math.sin(0.045 * this.time + 2));
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      const lift = approach(0.15);
      const grow = approach(0.12);
      const move = approach(0.14);
      const hoveredCard = this.drag ? null : this.hovered;
      const activeCard = hoveredCard || (this.drag ? null : this.idlePreview());
      const cloud = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

      for (const card of this.cards) {
        const hovered = card === activeCard;
        card.scale = lerp(card.scale, 1, grow);
        card.hoverScale = lerp(card.hoverScale, hovered ? HOVER_SCALE : 1, lift);
        card.elevation = lerp(card.elevation, hovered ? HOVER_LIFT : 0, lift);
        const x = card.base.x + card.noiseX * noise;
        const y = card.base.y + card.noiseY * noise;
        const z = card.base.z;
        const elevation = 1 + card.elevation / RADIUS;
        card.target.set((x * cos + z * sin) * elevation, y * elevation, (-x * sin + z * cos) * elevation);
        card.group.position.lerp(card.target, move);
        card.group.scale.setScalar(card.scale * card.hoverScale);
        const depth = clamp(0.5 + card.group.position.z / (2 * RADIUS), 0, 1);
        const brightness = hovered ? 1 : lerp(REAR_BRIGHTNESS, 1, depth);
        card.material.color.setScalar(card.material.map ? brightness : 0.8 * brightness);
        card.border.material.color.setScalar(brightness);
        const distance = card.group.position.distanceTo(this.camera.position);
        const order = (100 - distance) * 10 + (hovered ? 50000 : 0);
        card.border.renderOrder = order;
        card.image.renderOrder = order + 0.5;
        const rect = this.cardBounds(card, this.projectedCard);
        cloud.left = Math.min(cloud.left, rect.left);
        cloud.top = Math.min(cloud.top, rect.top);
        cloud.right = Math.max(cloud.right, rect.left + rect.width);
        cloud.bottom = Math.max(cloud.bottom, rect.top + rect.height);
      }
      this.updateVideoPreview(hoveredCard);
      const frameMode = hoveredCard ? 'card' : activeCard ? 'preview' : 'scene';
      this.updateOverlay(activeCard, cloud, frameMode, approach(0.23));
      this.renderer.render(this.scene, this.camera);
      if (!reduced) this.requestFrame();
    }

    cardBounds(card, rect = {}) {
      const { x, y, z } = card.group.position;
      // The cards face a camera moving straight along the Z axis.
      const pixelsPerUnit = this.height / (this.viewHeightAtUnitDistance * (this.camera.position.z - z));
      rect.width = card.width * card.group.scale.x * pixelsPerUnit;
      rect.height = card.height * card.group.scale.y * pixelsPerUnit;
      rect.left = this.width / 2 + x * pixelsPerUnit - rect.width / 2;
      rect.top = this.height / 2 - y * pixelsPerUnit - rect.height / 2;
      return rect;
    }

    updateOverlay(card, cloud, mode, amount) {
      if (!this.overlay || !this.bbox) return;
      this.overlay.hidden = cloud.right - cloud.left < 32 || cloud.bottom - cloud.top < 32;
      if (this.overlay.hidden) return;

      let target;
      if (card) {
        const rect = this.cardBounds(card, this.projectedCard);
        const left = clamp(rect.left - OVERLAY_INSET, 1, this.width - 1);
        const top = clamp(rect.top - OVERLAY_INSET, 1, this.height - 1);
        const right = clamp(rect.left + rect.width + OVERLAY_INSET, left, this.width - 1);
        const bottom = clamp(rect.top + rect.height + OVERLAY_INSET, top, this.height - 1);
        target = { left, top, width: right - left, height: bottom - top };
      } else {
        const width = Math.min((cloud.right - cloud.left) * 0.82, this.width - 24);
        const height = Math.min((cloud.bottom - cloud.top) * 0.76, this.height - 60);
        target = {
          left: clamp((cloud.left + cloud.right - width) / 2, 12, this.width - width - 12),
          top: clamp((cloud.top + cloud.bottom - height) / 2, 28, this.height - height - 32),
          width, height
        };
        const angle = `${Math.round((this.yaw * 180 / Math.PI % 360 + 360) % 360) % 360}°`;
        if (this.angleLabel && this.angleLabel.textContent !== angle) this.angleLabel.textContent = angle;
      }

      if (!this.outline) this.outline = target;
      for (const key of ['left', 'top', 'width', 'height']) {
        this.outline[key] = lerp(this.outline[key], target[key], amount);
      }
      const { left, top, width, height } = this.outline;
      if (this.overlay.dataset.frameMode !== mode) this.overlay.dataset.frameMode = mode;
      this.bbox.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      this.bbox.style.width = `${width}px`;
      this.bbox.style.height = `${height}px`;
      if (this.caption) {
        this.caption.hidden = !card;
        if (card) {
          if (this.caption.textContent !== card.item.caption) this.caption.textContent = card.item.caption;
          const x = clamp(left, 1, this.width - this.caption.offsetWidth - 1);
          const tagHeight = this.caption.offsetHeight;
          const y = top > tagHeight + 2 ? top - tagHeight : Math.min(top + height, this.height - tagHeight);
          this.caption.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }
      }
    }
  }

  function mount(root) {
    const stage = root.querySelector('[data-sphere-stage]');
    if (!stage) return;
    root.dataset.sphereState = 'loading';
    for (const button of root.querySelectorAll('button[data-sphere-action]')) button.disabled = true;
    // Catch the first interaction even if the gallery is still waiting to load.
    const sound = new SoundEffects(root.querySelector('[data-sphere-action="sound"]'));
    const fallback = (items, unavailable) => {
      sound.dispose();
      showFallback(root, items, unavailable);
    };
    let sphere;
    let visible = !('IntersectionObserver' in window);
    const load = async () => {
      const sources = [loadCards(root.dataset.manifest || 'assets/img/payslips/manifest.json')];
      if (root.dataset.hostelManifest) sources.push(loadCards(root.dataset.hostelManifest, 'photo'));
      if (root.dataset.videoManifest) sources.push(loadCards(root.dataset.videoManifest, 'video'));
      const results = await Promise.allSettled(sources);
      // Space the media types evenly across the sphere, even with different source counts.
      const interleaved = results.flatMap(result => result.status === 'fulfilled'
        ? result.value.map((item, index, group) => ({ item, position: (index + 0.5) / group.length }))
        : [])
        .sort((a, b) => a.position - b.position)
        .map(entry => entry.item);
      const items = spreadVideoCards(interleaved);
      if (!items.length) {
        fallback(items, results.some(result => result.status === 'rejected'));
        return;
      }
      try {
        sphere = new PayslipSphere(root, stage, items, sound, () => fallback(items, false));
      } catch {
        fallback(items, false);
        return;
      }
      root.dataset.sphereState = 'ready';
      sphere.setVisible(visible);
    };

    if (visible) {
      load();
      return;
    }
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (sphere) sphere.setVisible(visible);
    }).observe(stage);
    const preload = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      preload.disconnect();
      load();
    }, { rootMargin: '220px 0px' });
    preload.observe(stage);
  }

  for (const root of document.querySelectorAll('[data-payslip-sphere]')) mount(root);
})();
