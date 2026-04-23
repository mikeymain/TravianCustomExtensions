// Runs in MAIN world at document_start — before any page JS.
// Overrides HTMLMediaElement prototype so no video can ever play unmuted.
(function () {
  var vDesc = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    "volume",
  );
  var mDesc = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    "muted",
  );

  Object.defineProperty(HTMLMediaElement.prototype, "volume", {
    get: function () {
      return 0;
    },
    set: function () {
      vDesc.set.call(this, 0);
    },
    configurable: true,
  });

  Object.defineProperty(HTMLMediaElement.prototype, "muted", {
    get: function () {
      return true;
    },
    set: function () {
      mDesc.set.call(this, true);
    },
    configurable: true,
  });

  var origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    vDesc.set.call(this, 0);
    mDesc.set.call(this, true);
    return origPlay.apply(this, arguments);
  };
})();
