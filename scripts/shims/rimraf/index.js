const { rm, rmSync } = require("node:fs");

const options = { recursive: true, force: true };

module.exports = (path, settings, done) => rm(path, options, done ?? settings);
module.exports.sync = (path) => rmSync(path, options);
