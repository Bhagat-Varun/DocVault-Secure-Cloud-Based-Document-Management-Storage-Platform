(function () {
  try {
    var choice = localStorage.getItem('admin-theme') || 'system'
    if (choice !== 'light' && choice !== 'dark' && choice !== 'system') choice = 'system'
    var dark =
      choice === 'dark' ||
      (choice === 'system' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches)
    var root = document.documentElement
    root.dataset.theme = dark ? 'dark' : 'light'
    root.dataset.themeChoice = choice
    root.style.colorScheme = dark ? 'dark' : 'light'
    var meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', dark ? '#101416' : '#F1F2F1')
  } catch (error) {
    /* the React provider will apply the theme when the app mounts */
  }
})()
