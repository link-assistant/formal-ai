const { rm, rmSync } = require("node:fs");

function removalOptions({ maxBusyTries }) {
  return { recursive: true, force: true, maxRetries: maxBusyTries };
}

module.exports = function removeTrackedPath(path, options, callback) {
  rm(path, removalOptions(options), callback);
};

module.exports.sync = function removeTrackedPathSync(path, options) {
  rmSync(path, removalOptions(options));
};
