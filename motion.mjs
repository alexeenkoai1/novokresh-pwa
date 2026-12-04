const running = new WeakMap();
const settle = 'cubic-bezier(.16, 1, .3, 1)';

const profiles = {
  android: {
    tab: { duration: 200, opacity: .46, scale: .988 },
    open: { duration: 230, opacity: .54, y: 13 },
    back: { duration: 185, opacity: .58, y: -7 },
    step: { duration: 180, opacity: .58, x: 14 },
  },
  ios: {
    tab: { duration: 170, opacity: .6 },
    open: { duration: 270, opacity: .7, x: 25 },
    back: { duration: 235, opacity: .67, x: -18 },
    step: { duration: 205, opacity: .62, x: 18 },
  },
};

const feedback = { duration: 180, opacity: .48, y: 5 };

export function stopMotion(element) {
  running.get(element)?.cancel();
}

export function enter(element, effect, direction = 1) {
  if (!element || !element.animate) return;
  stopMotion(element);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;

  const platform = document.documentElement.dataset.platform;
  const { duration, opacity, x = 0, y = 0, scale = 1 } = profiles[platform]?.[effect] ?? feedback;
  const animation = element.animate([
    { opacity, transform: `translate(${x * direction}px, ${y}px) scale(${scale})`, transformOrigin: '50% 0%' },
    { opacity: 1, transform: 'none', transformOrigin: '50% 0%' },
  ], { duration, easing: settle });
  running.set(element, animation);
  animation.finished.catch(() => {}).then(() => {
    if (running.get(element) === animation) running.delete(element);
  });
}
