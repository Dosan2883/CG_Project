'use strict';

// 팀 유니폼과 장비가 함께 사용하는 이미지·틴트 캐시.
window.TEXTURE_UTILS = (function () {
  const imageCache = new Map();
  const tintCache = new Map();

  function loadImage(path) {
    if (!imageCache.has(path)) {
      imageCache.set(path, new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = path;
      }));
    }
    return imageCache.get(path);
  }

  function tintTexture(path, color) {
    const key = `${path}|${color.join(',')}`;
    if (!tintCache.has(key)) {
      tintCache.set(key, loadImage(path).then((image) => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = `rgb(${color.join(',')})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        return canvas;
      }).catch(() => null));
    }
    return tintCache.get(key);
  }

  return { tintTexture };
})();
