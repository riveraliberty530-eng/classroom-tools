/* Site settings.
   analyticsEndpoint / feedbackEndpoint: leave empty while the site runs offline.
     Nothing is sent anywhere; the feedback dialog lets teachers copy their message instead.
     After the site runs on your own server with server/node-server.mjs (see server/README.md), set:
       analyticsEndpoint: '/api/collect'
       feedbackEndpoint:  '/api/feedback'
   feedbackEmail: optional. If set, the offline feedback dialog also offers "send by email".
     Note: this address is visible to anyone who opens the site. */
window.CK_CONFIG = {
  version: '0.5',
  analyticsEndpoint: '',
  feedbackEndpoint: '',
  feedbackEmail: ''
};
