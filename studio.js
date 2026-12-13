const screenImage = document.querySelector('#screen');
const caption = document.querySelector('#caption');
const presets = document.querySelectorAll('[data-preset]');
const lang = document.documentElement.lang;

for (const button of presets) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    for (const item of presets) item.setAttribute('aria-pressed', item === button);
    screenImage.src = `${button.dataset.preset}-${lang}.png`;
    screenImage.alt = button.dataset.alt;
    caption.textContent = button.dataset.caption;
  });
}

const zoom = document.querySelector('#zoom');
const large = zoom.querySelector('img');
document.querySelector('#expand').addEventListener('click', () => {
  large.src = screenImage.src;
  large.alt = screenImage.alt;
  zoom.showModal();
});
zoom.addEventListener('click', e => {
  if (e.target === zoom) zoom.close();
});

for (const button of document.querySelectorAll('[data-copy]')) {
  const code = document.getElementById(button.dataset.copy);
  const feedback = button.parentElement.querySelector('[role=status]');
  let reset;
  button.addEventListener('click', async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(code.textContent);
      feedback.textContent = lang === 'ru' ? 'Скопировано' : 'Copied';
    } catch (error) {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = lang === 'ru' ? 'Скопируй выделенный текст' : 'Copy the selected text';
    }
    reset = setTimeout(() => { feedback.textContent = ''; }, 3500);
  });
}
