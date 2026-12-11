#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { createHash } from 'crypto';
import { execSync } from 'child_process';
import { join, dirname, relative, basename, resolve } from 'path';

const file = process.argv[2];
if (!file) {
  console.error('Usage: marp-mermaid.mjs <markdown-file>');
  process.exit(1);
}

const content = readFileSync(file, 'utf8');
const mermaidRegex = /```mermaid\n([\s\S]*?)```/g;
const genDir = resolve('docs/gen/mermaid');
mkdirSync(genDir, { recursive: true });

let match;
let newContent = content;
let index = 0;

console.log(`Processing ${file}...`);

const matches = [...content.matchAll(mermaidRegex)];

if (matches.length === 0) {
  console.log('No mermaid blocks found.');
  process.exit(0);
}

for (const match of matches) {
  const code = match[1];
  const hash = createHash('sha256').update(code).digest('hex').substring(0, 10);
  const svgPath = join(genDir, `${hash}.svg`);
  
  if (!existsSync(svgPath)) {
    console.log(`Rendering diagram ${hash}...`);
    const tempMmd = join(genDir, `${hash}.mmd`);
    writeFileSync(tempMmd, code);
    try {
      execSync(`npx -y @mermaid-js/mermaid-cli -i ${tempMmd} -o ${svgPath}`, { stdio: 'inherit' });
    } finally {
      if (existsSync(tempMmd)) execSync(`rm ${tempMmd}`);
    }
  } else {
    console.log(`Diagram ${hash} already exists, skipping render.`);
  }

  // Calculate relative path from the markdown file to the SVG
  const mdDir = dirname(resolve(file));
  const relSvgPath = relative(mdDir, svgPath);
  
  // Replace the mermaid block with the image link for the temporary version
  // We'll output a temporary markdown file
  newContent = newContent.replace(match[0], `![mermaid](${relSvgPath})`);
}

const tempMd = file.replace(/\.md$/, '.marp.md');
writeFileSync(tempMd, newContent);
console.log(`Generated ${tempMd} with images.`);
console.log(`Now run: npx @marp-team/marp-cli ${tempMd} --allow-local-files --html -o ${file.replace(/\.md$/, '.html')}`);
