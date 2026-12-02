/* Where the ordering server runs. Change serverUrl if your Render service has a different name. */
window.STORE_CONFIG = {
  serverUrl: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8787' : 'https://store-ordering-bot.onrender.com'
};
