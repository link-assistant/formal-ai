const upstream = require('glob-modern');

// @electron/asar promisifies glob.glob and rimraf uses the callback, sync, and
// hasMagic forms. Keep those entry points on the same supported glob engine.
function glob(pattern, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = undefined;
  }
  const pending = upstream.glob(pattern, options);
  if (typeof callback !== 'function') return pending;
  void pending.then(matches => callback(null, matches), callback);
}

Object.assign(glob, upstream, { glob });
glob.hasMagic = (pattern, options) => upstream.hasMagic(pattern, { magicalBraces: true, ...options });
module.exports = glob;
