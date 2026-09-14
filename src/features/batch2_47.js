// Feature 47: style: improve focus accessibility
const FocusUtils = {
  trapFocus: (element, callback) => {
    const focusableEls = element.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const firstFocusable = focusableEls[0];
    const lastFocusable = focusableEls[focusableEls.length - 1];

    const handleKeyDown = (event) => {
      if (event.key === 'Tab') {
        if (event.shiftKey) {
          if (document.activeElement === firstFocusable) {
            event.preventDefault();
            lastFocusable.focus();
          }
        } else {
          if (document.activeElement === lastFocusable) {
            event.preventDefault();
            firstFocusable.focus();
          }
        }
      }
    };

    element.addEventListener('keydown', handleKeyDown);
    firstFocusable.focus();

    return () => {
      element.removeEventListener('keydown', handleKeyDown);
    };
  },
  manageFocus: (element) => {
    element.focus();
    element.select();
  }
};