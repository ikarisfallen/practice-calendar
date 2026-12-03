// Builds index.html in the project root from src/. Run: npm install (once), then: node build.js
const fs = require('fs');
const safe = s => s.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('src/index.tpl.html', 'utf8')
  .replace('/*ABCJS*/', () => safe(fs.readFileSync('node_modules/abcjs/dist/abcjs-basic-min.js', 'utf8')))
  .replace('/*CORE*/', () => safe(fs.readFileSync('src/core.js', 'utf8')))
  .replace('/*AUDIO*/', () => safe(fs.readFileSync('src/audio.js', 'utf8')))
  .replace('/*LISTEN*/', () => safe(fs.readFileSync('src/listen.js', 'utf8')))
  .replace('/*APP*/', () => safe(fs.readFileSync('src/app.js', 'utf8')));
fs.writeFileSync('index.html', html);
console.log('built index.html', (html.length / 1024 | 0) + 'KB');
