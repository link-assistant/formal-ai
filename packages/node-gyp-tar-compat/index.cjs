const {compose} = require('node:stream');
const tar = require('tar-modern');

// node-gyp uses a writable stream when downloading headers and a promise
// when reading a local archive. Tar 8 accepts the source as an input option.
function extract(options, paths) {
  if (options.file || options.input) return tar.extract(options, paths);
  return compose(source => tar.extract({...options, input: source}, paths));
}

module.exports = {...tar, extract};
