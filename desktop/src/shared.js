'use strict';
// "shared" liegt im Repo neben "desktop", in der gepackten App darin.
const fs = require('node:fs');
const path = require('node:path');

const dir = [path.join(__dirname, '..', 'shared'), path.join(__dirname, '..', '..', 'shared')]
  .find((d) => fs.existsSync(d));

module.exports = {
  blocklist: JSON.parse(fs.readFileSync(path.join(dir, 'blocklist.json'), 'utf8')),
  adblockScript: fs.readFileSync(path.join(dir, 'adblock.js'), 'utf8'),
};
