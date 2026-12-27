// /presence.js
// One small heartbeat while a forum page is open and in front of the member.
//
// It says "I am here", and nothing else: the server keeps a single row per
// member and writes at most once every 45 seconds. A page left open sends one
// beat every 90 seconds; a tab in the background sends nothing; a closed tab
// simply stops, and the member's dot goes out when the window passes.
(function () {
  var API = '/api/community/presence';
  var INTERVAL_MS = 90000;
  var roomId = 0;
  var started = false;

  function beat() {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    try {
      fetch(API, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room_id: roomId || 0 }),
        keepalive: true
      }).catch(function () {});
    } catch (e) { /* presence is best effort, never an error on the page */ }
  }

  function start() {
    if (started) return;
    started = true;
    beat();
    setInterval(beat, INTERVAL_MS);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') beat();
    });
  }

  // Called by a page once it knows who is signed in. `roomId` is only passed by
  // the room page, so the rooms list can show who is in a room right now.
  window.startPresence = function (options) {
    roomId = (options && options.roomId) || 0;
    start();
  };
})();
