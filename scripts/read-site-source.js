'use strict';
const fs = require('fs');
const path = require('path');

/**
 * Reads index.html and expands `<link rel="stylesheet" href="main.css">` into
 * the `<style>` block in memory so static CSS/HTML tests inspect the exact
 * combined stylesheet without requiring CSS to stay inlined in index.html.
 */
function readCombinedIndexHtml(rootDir) {
  const root = rootDir || path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const cssPath = path.join(root, 'main.css');
  if (!fs.existsSync(cssPath)) return html;
  const css = fs.readFileSync(cssPath, 'utf8');
  return html.replace(
    /<link\s+rel="stylesheet"\s+href="main\.css"\s*>\s*<style>/,
    '<style>\n' + css + '\n'
  );
}

module.exports = { readCombinedIndexHtml };
