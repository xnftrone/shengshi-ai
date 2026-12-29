'use strict';
const {chromium} = require('playwright');
const path = require('node:path');

async function main() {
  const [url, ...files] = process.argv.slice(2);
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    for (const file of files) {
      console.log('Running', file);
      await require(path.resolve(file))(browser, url);
      console.log('OK', file);
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
