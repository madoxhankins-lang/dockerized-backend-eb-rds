'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const region = process.env.AWS_REGION || 'us-east-2';
const stack = process.env.STACK_NAME || 'tasks-assignment';
if (!/^[a-z][a-z0-9-]{0,22}$/.test(stack)) throw new Error('Use a short lowercase STACK_NAME (up to 23 characters)');
const root = path.resolve(__dirname, '..');
const aws = (args, json = true) => {
  const output = execFileSync(process.platform === 'win32' ? 'aws.exe' : 'aws', [...args, '--region', region, '--output', 'json', '--no-cli-pager'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return json && output.trim() ? JSON.parse(output) : output;
};
function outputs(name) { return Object.fromEntries(aws(['cloudformation', 'describe-stacks', '--stack-name', name]).Stacks[0].Outputs.map(o => [o.OutputKey, o.OutputValue])); }
function apply(name, file, params = []) {
  aws(['cloudformation', 'deploy', '--stack-name', name, '--template-file', path.join(root, 'infra', file), '--capabilities', 'CAPABILITY_IAM', '--no-fail-on-empty-changeset', ...(params.length ? ['--parameter-overrides', ...params] : [])], false);
}
(async () => {
  const identity = aws(['sts', 'get-caller-identity']);
  console.log(`AWS account ${identity.Account}; principal ${identity.Arn}; region ${region}`);
  // Stop before any mutations if basic account permissions are absent.
  aws(['ec2', 'describe-availability-zones']);
  aws(['rds', 'describe-db-instances', '--max-records', '20']);
  aws(['cloudformation', 'list-stacks', '--max-results', '1']);
  const stacks = aws(['elasticbeanstalk', 'list-available-solution-stacks']).SolutionStacks.filter(s => /64bit Amazon Linux 2023.*Docker/.test(s) && !/ECS/.test(s));
  if (!stacks.length) throw new Error('No Docker AL2023 platform is visible. Check the selected account/project/region and AWS access.');
  const platform = stacks[0];
  console.log(`Platform: ${platform}`);
  if (!process.argv.includes('--deploy')) { console.log('Read-only preflight passed. Run again with --deploy to create billable resources.'); return; }
  const cidr = process.env.ALLOWED_CLIENT_CIDR || `${(await (await fetch('https://checkip.amazonaws.com')).text()).trim()}/32`;
  if (cidr === '0.0.0.0/0') throw new Error('Use your public IPv4 /32, not a world-open CIDR');
  const bundle = process.env.BUNDLE_PATH || path.resolve(root, '..', 'backend-api-deploy.zip');
  require('node:fs').accessSync(bundle);
  apply(stack + '-source', 'bootstrap.json');
  const bucket = outputs(stack + '-source').SourceBucket;
  const key = `releases/${Date.now()}.zip`;
  aws(['s3', 'cp', bundle, `s3://${bucket}/${key}`], false);
  apply(stack, 'main.json', [`SourceBucket=${bucket}`, `SourceKey=${key}`, `SolutionStack=${platform}`, `AllowedClientCidr=${cidr}`, `MultiAZ=${process.env.MULTI_AZ || 'false'}`, `DemoMode=${process.env.DEMO_MODE || 'false'}`, `CertificateArn=${process.env.CERTIFICATE_ARN || ''}`]);
  console.log(JSON.stringify(outputs(stack), null, 2));
  console.log('Next: node scripts/monitoring.js. Retrieve the API key locally; run the smoke test against the deployed endpoint.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
