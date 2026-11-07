// Feature 100: fix: correct URL encoding in OAuth2
export const encodeOAuthComponent = (component) => {
  return encodeURIComponent(component).replace(/[%]/g, '%25').replace(/[+]/g, '%2B').replace(/[/]/g, '%2F');
};