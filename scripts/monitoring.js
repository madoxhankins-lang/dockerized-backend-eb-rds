'use strict';
// Run after the environment is healthy and Docker stdout is streaming.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const region = process.env.AWS_REGION || 'us-east-2';
const stack = process.env.STACK_NAME || 'tasks-assignment';
const aws = args => {
  const result = execFileSync(process.platform === 'win32' ? 'aws.exe' : 'aws', [...args, '--region', region, '--output', 'json', '--no-cli-pager'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return result.trim() ? JSON.parse(result) : {};
};
const sub = value => ({ 'Fn::Sub': value });
const ref = value => ({ Ref: value });
function resource(Type, Properties, why, must = [], extra = {}) {
  return { Type, Properties, Metadata: { 'com.aws.cloudformation.Context': { why, must } }, ...extra };
}
try {
  // Browser-based deployments can supply identifiers verified in the AWS console.
  // This file contains resource identifiers only, never secret values.
  const inventory = process.env.MONITORING_INVENTORY ? JSON.parse(fs.readFileSync(process.env.MONITORING_INVENTORY, 'utf8')) : null;
  const outputs = inventory?.outputs || Object.fromEntries(aws(['cloudformation', 'describe-stacks', '--stack-name', stack]).Stacks[0].Outputs.map(o => [o.OutputKey, o.OutputValue]));
  const environment = outputs.EnvironmentName;
  const resources = inventory ? { AutoScalingGroups: [{ Name: inventory.autoScalingGroup }], LoadBalancers: [{ Name: inventory.loadBalancerName }] } : aws(['elasticbeanstalk', 'describe-environment-resources', '--environment-name', environment]).EnvironmentResources;
  const asg = resources.AutoScalingGroups[0]?.Name;
  const lbName = resources.LoadBalancers[0]?.Name;
  if (!asg || !lbName) throw new Error('Environment has no ASG/ALB yet. Wait for a healthy load-balanced deployment.');
  const lbDimension = inventory?.loadBalancerDimension || aws(['elbv2', 'describe-load-balancers', '--names', lbName]).LoadBalancers[0].LoadBalancerArn.split(':loadbalancer/')[1];
  const groups = inventory ? [{ logGroupName: inventory.stdoutLogGroup || '' }] : aws(['logs', 'describe-log-groups', '--log-group-name-prefix', `/aws/elasticbeanstalk/${environment}/`]).logGroups;
  const stdout = groups.find(g => g.logGroupName.endsWith('/stdouterr.log'))?.logGroupName;
  if (!stdout) throw new Error('Docker stdout log group is not visible yet. Check Beanstalk log streaming before creating the filter.');
  const namespace = `Assignment/${environment}`;
  const r = {};
  r.NotificationKey = resource('AWS::KMS::Key', {
    Description: 'Encrypt classroom alarm notifications', EnableKeyRotation: true,
    KeyPolicy: { Version: '2012-10-17', Statement: [
      { Effect: 'Allow', Principal: { AWS: sub('arn:${AWS::Partition}:iam::${AWS::AccountId}:root') }, Action: 'kms:*', Resource: '*' },
      { Effect: 'Allow', Principal: { Service: 'cloudwatch.amazonaws.com' }, Action: ['kms:Decrypt', 'kms:GenerateDataKey*'], Resource: '*', Condition: { StringEquals: { 'aws:SourceAccount': sub('${AWS::AccountId}') } } },
    ] },
  }, 'Allow CloudWatch to publish encrypted SNS notifications using a customer-managed key.', ['Keep the CloudWatch encryption grant when changing the key policy.'], { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
  r.AlarmTopic = resource('AWS::SNS::Topic', { KmsMasterKeyId: ref('NotificationKey') }, 'Notification destination; add and confirm your own email subscription separately.');
  r.AlarmTopicPolicy = resource('AWS::SNS::TopicPolicy', { Topics: [ref('AlarmTopic')], PolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'cloudwatch.amazonaws.com' }, Action: 'sns:Publish', Resource: ref('AlarmTopic'), Condition: { StringEquals: { 'aws:SourceAccount': sub('${AWS::AccountId}') }, ArnLike: { 'aws:SourceArn': sub('arn:${AWS::Partition}:cloudwatch:${AWS::Region}:${AWS::AccountId}:alarm:*') } } }] } }, 'Only alarms in this account may publish notifications.');
  r.DatabaseFailuresFilter = resource('AWS::Logs::MetricFilter', {
    LogGroupName: stdout, FilterPattern: '"db_connection_failure"',
    MetricTransformations: [{ MetricNamespace: namespace, MetricName: 'DatabaseConnectionFailures', MetricValue: '1', DefaultValue: 0, Unit: 'Count' }],
  }, 'Count application-observed connection failures; RDS DatabaseConnections alone does not measure failures.');
  const dimension = (Name, Value) => ({ Name, Value });
  const alarm = (id, Namespace, MetricName, Dimensions, Threshold, Statistic = 'Sum', EvaluationPeriods = 1) => {
    r[id] = resource('AWS::CloudWatch::Alarm', {
      AlarmName: `${stack}-${id}`, AlarmDescription: `${id}; see docs/VIDEO-CHECKLIST.md for verification`,
      Namespace, MetricName, Dimensions, Threshold, Statistic, Period: 60,
      EvaluationPeriods, DatapointsToAlarm: EvaluationPeriods, ComparisonOperator: 'GreaterThanThreshold',
      TreatMissingData: 'notBreaching', AlarmActions: [ref('AlarmTopic')], OKActions: [ref('AlarmTopic')],
    }, 'Notify on measured threshold breaches.', ['Use matching metric namespace and dimensions.']);
  };
  alarm('HighCPU', 'AWS/EC2', 'CPUUtilization', [dimension('AutoScalingGroupName', asg)], 70, 'Average', 5);
  alarm('Api5xx', 'AWS/ApplicationELB', 'HTTPCode_Target_5XX_Count', [dimension('LoadBalancer', lbDimension)], 0);
  alarm('LoadBalancer5xx', 'AWS/ApplicationELB', 'HTTPCode_ELB_5XX_Count', [dimension('LoadBalancer', lbDimension)], 0);
  alarm('DatabaseConnectionFailures', namespace, 'DatabaseConnectionFailures', [], 0);
  const widget = (title, metrics, x, y, stat = 'Average') => ({ type: 'metric', x, y, width: 12, height: 6, properties: { title, region, metrics, period: 60, stat, view: 'timeSeries' } });
  const widgets = [
    widget('Beanstalk CPU (%)', [['AWS/EC2', 'CPUUtilization', 'AutoScalingGroupName', asg]], 0, 0),
    widget('API response time p95 (seconds)', [['AWS/ApplicationELB', 'TargetResponseTime', 'LoadBalancer', lbDimension]], 12, 0, 'p95'),
    widget('API and ALB 5XX responses', [['AWS/ApplicationELB', 'HTTPCode_Target_5XX_Count', 'LoadBalancer', lbDimension], ['AWS/ApplicationELB', 'HTTPCode_ELB_5XX_Count', 'LoadBalancer', lbDimension]], 0, 6, 'Sum'),
    widget('Database connection failures observed by app', [[namespace, 'DatabaseConnectionFailures']], 12, 6, 'Sum'),
    widget('RDS CPU (%) and active connections', [['AWS/RDS', 'CPUUtilization', 'DBInstanceIdentifier', outputs.DatabaseId], ['AWS/RDS', 'DatabaseConnections', 'DBInstanceIdentifier', outputs.DatabaseId]], 0, 12),
    widget('RDS read/write latency (seconds)', [['AWS/RDS', 'ReadLatency', 'DBInstanceIdentifier', outputs.DatabaseId], ['AWS/RDS', 'WriteLatency', 'DBInstanceIdentifier', outputs.DatabaseId]], 12, 12),
  ];
  r.Dashboard = resource('AWS::CloudWatch::Dashboard', { DashboardName: `${stack}-dashboard`, DashboardBody: JSON.stringify({ widgets }) }, 'Show web latency/errors and database performance in one recording-friendly view.');
  const template = { AWSTemplateFormatVersion: '2010-09-09', Description: 'Metrics, alarms and encrypted notification topic for the deployed Docker backend assignment.', Metadata: { AWSToolsMetrics: { AWSAgentToolkit: 'aws-cloudformation@3' } }, Resources: r, Outputs: { AlarmTopicArn: { Description: 'Subscribe and confirm your own email to receive notifications', Value: ref('AlarmTopic') }, DashboardName: { Description: 'CloudWatch dashboard', Value: `${stack}-dashboard` }, NotificationKeyId: { Description: 'Retained encryption key; schedule deletion after cleanup', Value: ref('NotificationKey') } } };
  const file = path.resolve(__dirname, '../infra/monitoring.generated.json');
  fs.writeFileSync(file, JSON.stringify(template, null, 2) + '\n');
  console.log(`Generated ${file}`);
  if (process.argv.includes('--deploy')) {
    execFileSync(process.platform === 'win32' ? 'aws.exe' : 'aws', ['cloudformation', 'deploy', '--template-file', file, '--stack-name', stack + '-monitoring', '--region', region, '--no-fail-on-empty-changeset'], { stdio: 'inherit' });
  } else console.log('Review the generated template, then run with --deploy.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
