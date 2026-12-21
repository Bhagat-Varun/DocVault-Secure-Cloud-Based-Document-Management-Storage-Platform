/* Set the theme before the app renders so the saved choice never flashes. */
(function () {
  var key = 'docvault-theme'
  var choice = 'system'
  try {
    var saved = localStorage.getItem(key)
    if (saved === 'light' || saved === 'dark' || saved === 'system') choice = saved
  } catch (error) {
    /* Storage may be unavailable; system preference is still safe. */
  }

  var dark =
    choice === 'dark' ||
    (choice === 'system' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)

  var root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.themeChoice = choice
  root.style.colorScheme = dark ? 'dark' : 'light'
})()
