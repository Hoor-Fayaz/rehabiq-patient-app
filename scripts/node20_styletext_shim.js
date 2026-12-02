// Compatibility shim for Node 20.12.x where util.styleText only accepts a string format,
// whereas Metro (RN 0.86) passes an array of formats (added in Node 20.18+).
const util = require('util');
if (typeof util.styleText === 'function') {
  const origStyleText = util.styleText;
  util.styleText = function styleTextCompat(format, text, options) {
    if (Array.isArray(format)) {
      return format.reduce((acc, fmt) => origStyleText(fmt, acc, options), text);
    }
    return origStyleText(format, text, options);
  };
}
