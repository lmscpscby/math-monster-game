/**
 * 檢查 Apps Script 自動部署 workflow（.github/workflows/deploy-apps-script.yml）與 .gitignore 設定：
 * - 確保憑證檔案被 .gitignore 排除
 * - 確保 secrets 只經 env 傳入，無直接在 run: script 插值
 * - 確保能正確從 index.html 提取預設 Deployment ID
 *
 * node scripts/apps-script-deploy-workflow-test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log('ok:', msg);
}

const gitignorePath = path.join(root, '.gitignore');
assert(fs.existsSync(gitignorePath), '.gitignore exists');
const gitignore = fs.readFileSync(gitignorePath, 'utf8');
['.clasprc.json', '.clasp.json', '.env', 'node_modules/'].forEach(function (entry) {
  assert(gitignore.includes(entry), '.gitignore excludes ' + entry);
});

const wfPath = path.join(root, '.github', 'workflows', 'deploy-apps-script.yml');
assert(fs.existsSync(wfPath), 'deploy-apps-script.yml exists');
const wf = fs.readFileSync(wfPath, 'utf8');

assert(wf.includes('sheets-bridge-Code.gs'), 'workflow watches sheets-bridge-Code.gs');
assert(wf.includes('workflow_dispatch:'), 'workflow supports manual workflow_dispatch');
assert(wf.includes('/tmp/gas-stage'), 'workflow stages under /tmp/gas-stage');
assert(wf.includes('clasp pull'), 'workflow preserves remote manifest via clasp pull');
assert(wf.includes('--deploymentId'), 'workflow redeploys existing deploymentId in-place');
assert(wf.includes("'base64'"), 'workflow accepts Base64-encoded CLASPRC_JSON');
assert(wf.includes('parsed.tokens') && wf.includes('parsed.token'), 'workflow validates tokens/token structure in CLASPRC_JSON');
assert(wf.includes('rm -f "${HOME:-/root}/.clasprc.json"'), 'workflow cleans up ~/.clasprc.json in always() step');

// 確保 run: 區塊無任何 ${{ secrets.* }} 直接插值
const runBlocks = wf.split(/^\s*run:\s*\|?/m).slice(1);
assert(runBlocks.length >= 5, 'workflow contains expected run blocks');
runBlocks.forEach(function (blk, idx) {
  // 截斷至下一個 top step (`- name:` or next YAML key at lesser indent)
  const chunk = blk.split(/\n\s{4,6}- name:/)[0];
  assert(!/\$\{\{\s*secrets\./.test(chunk), 'run block #' + (idx + 1) + ' has zero direct ${{ secrets.* }} interpolation');
});

// 驗證預設 Deployment ID 正則能從 index.html 抽出目前正式 /exec Deployment ID
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const match = html.match(/https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec/);
assert(
  match && match[1] === 'AKfycbxJBh6MNQYM8s-bhyW3VOoCo8cHhJDtAZfyRQTI2L5HWnMq_7byk-FKgzVR1RxJbvQ3yg',
  'default deployment ID extracts cleanly from index.html'
);

console.log('\nAPPS SCRIPT DEPLOY WORKFLOW CHECKS PASSED!');
