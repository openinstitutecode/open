const host = location.hostname;
const isLocalPreview = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.v0.build') || host.endsWith('.v0.app');

if (!isLocalPreview) {
  window.va = window.va || function () {
    (window.vaq = window.vaq || []).push(arguments);
  };
  const script = document.createElement('script');
  script.defer = true;
  script.src = '/_vercel/insights/script.js';
  document.head.append(script);
}
