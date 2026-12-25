// On phones the page is an app with tabs: Drive fits on one screen, and the rest is one tap away.
// styles.css does the layout, under the same condition.
export const PHONE = window.matchMedia(
  '(max-width: 640px), (orientation: landscape) and (max-height: 500px) and (pointer: coarse)'
);

export function showTab(name) {
  document.body.dataset.view = name;
  for (const tab of document.querySelectorAll('#tabBar button')) {
    if (tab.dataset.view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

export function initTabs() {
  document.getElementById('tabBar').addEventListener('click', (e) => {
    const tab = e.target.closest('button');
    if (tab) showTab(tab.dataset.view);
  });
  document.getElementById('carBtn').addEventListener('click', () => showTab('car'));
  showTab('drive');
}

// A slider takes the value under the finger at once, also when the finger only meant to scroll past.
// The browser reports that it scrolls with pointercancel, and then the old value comes back.
export function keepSlidersWhileScrolling() {
  for (const slider of document.querySelectorAll('input[type="range"]')) {
    let before = slider.value;
    slider.addEventListener('pointerdown', () => (before = slider.value), true);
    slider.addEventListener('pointercancel', () => {
      const restore = () => {
        if (slider.value === before) return;
        slider.value = before;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      };
      restore();
      setTimeout(restore, 0); // the slider can still move right after the event
    });
  }
}
