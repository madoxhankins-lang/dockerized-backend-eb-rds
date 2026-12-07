'use strict';
// JSON CloudFormation keeps the templates usable without a YAML/CDK toolchain.
const fs = require('node:fs');
const path = require('node:path');
const ref = name => ({ Ref: name });
const sub = text => ({ 'Fn::Sub': text });
const att = (name, key) => ({ 'Fn::GetAtt': [name, key] });
const join = values => ({ 'Fn::Join': [',', values] });
const context = (why, must = []) => ({ 'com.aws.cloudformation.Context': { why, must } });
const resource = (Type, Properties, why, must = [], extra = {}) => ({ Type, Metadata: context(why, must), Properties, ...extra });
const metadata = { AWSToolsMetrics: { AWSAgentToolkit: 'aws-cloudformation@3' } };
const bootstrap = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description: 'Private source bundle storage for the Docker backend assignment; separate from environment lifecycle.',
  Metadata: metadata,
  Resources: {
    SourceBucket: resource('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true },
      BucketEncryption: { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }] },
      VersioningConfiguration: { Status: 'Enabled' },
      LifecycleConfiguration: { Rules: [{ Status: 'Enabled', NoncurrentVersionExpiration: { NoncurrentDays: 7 }, AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 } }] },
    }, 'Keep deployment bundles private and recoverable.', ['Never enable public access.'], { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' }),
    SourceBucketPolicy: resource('AWS::S3::BucketPolicy', {
      Bucket: ref('SourceBucket'), PolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: [att('SourceBucket', 'Arn'), sub('${SourceBucket.Arn}/*')], Condition: { Bool: { 'aws:SecureTransport': 'false' } } }] },
    }, 'Reject unencrypted transport to source bundles.'),
  },
  Outputs: { SourceBucket: { Description: 'Private deployment bucket', Value: ref('SourceBucket') } },
};
const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description: 'Docker task API on Elastic Beanstalk with private RDS PostgreSQL, scoped instance permissions, and centralized logs; sized for a classroom demonstration.',
  Metadata: metadata,
  Parameters: {
    SourceBucket: { Type: 'String', AllowedPattern: '[a-z0-9.-]+' },
    SourceKey: { Type: 'String', AllowedPattern: '[A-Za-z0-9/_.-]+' },
    SolutionStack: { Type: 'String', Description: 'Current 64bit Amazon Linux 2023 Docker solution stack, discovered by the deploy script' },
    AllowedClientCidr: { Type: 'String', Description: 'Your public IPv4 address /32; HTTP demo is restricted to this CIDR', AllowedPattern: '(\\d{1,3}\\.){3}\\d{1,3}/(3[0-2]|[12]?\\d)' },
    MultiAZ: { Type: 'String', Default: 'false', AllowedValues: ['true', 'false'] },
    DemoMode: { Type: 'String', Default: 'false', AllowedValues: ['true', 'false'] },
    CertificateArn: { Type: 'String', Default: '', Description: 'Optional same-region ACM certificate for your custom domain' },
  },
  Conditions: { UseMultiAZ: { 'Fn::Equals': [ref('MultiAZ'), 'true'] }, UseHttps: { 'Fn::Not': [{ 'Fn::Equals': [ref('CertificateArn'), ''] }] } },
  Resources: {}, Outputs: {},
};
const r = template.Resources;
r.Vpc = resource('AWS::EC2::VPC', { CidrBlock: '10.42.0.0/16', EnableDnsSupport: true, EnableDnsHostnames: true }, 'Isolate the assignment from existing workloads.');
r.InternetGateway = resource('AWS::EC2::InternetGateway', {}, 'Permit Beanstalk public-subnet instances to pull base images without a NAT gateway.');
r.GatewayAttachment = resource('AWS::EC2::VPCGatewayAttachment', { VpcId: ref('Vpc'), InternetGatewayId: ref('InternetGateway') }, 'Attach internet egress for the public tier.');
r.PublicRoutes = resource('AWS::EC2::RouteTable', { VpcId: ref('Vpc') }, 'Only the web tier has an internet route.');
r.InternetRoute = resource('AWS::EC2::Route', { RouteTableId: ref('PublicRoutes'), DestinationCidrBlock: '0.0.0.0/0', GatewayId: ref('InternetGateway') }, 'Support managed platform downloads and Docker image pulls.', [], { DependsOn: 'GatewayAttachment' });
r.PrivateRoutes = resource('AWS::EC2::RouteTable', { VpcId: ref('Vpc') }, 'RDS needs only local VPC connectivity.', ['No internet default route.']);
for (let i = 0; i < 2; i++) {
  const az = { 'Fn::Select': [i, { 'Fn::GetAZs': '' }] };
  r[`Public${i}`] = resource('AWS::EC2::Subnet', { VpcId: ref('Vpc'), AvailabilityZone: az, CidrBlock: `10.42.${i}.0/24`, MapPublicIpOnLaunch: true }, 'ALB and cost-conscious Beanstalk instance placement.');
  r[`Private${i}`] = resource('AWS::EC2::Subnet', { VpcId: ref('Vpc'), AvailabilityZone: az, CidrBlock: `10.42.${10 + i}.0/24`, MapPublicIpOnLaunch: false }, 'Database subnet in a second availability zone for RDS subnet-group requirements.', ['Keep database subnets private.']);
  for (const tier of ['Public', 'Private']) r[`${tier}Association${i}`] = resource('AWS::EC2::SubnetRouteTableAssociation', { SubnetId: ref(`${tier}${i}`), RouteTableId: ref(`${tier}Routes`) }, 'Apply the intended tier routing.');
}
r.LoadBalancerSecurityGroup = resource('AWS::EC2::SecurityGroup', { VpcId: ref('Vpc'), GroupDescription: 'Web access only from the requested client CIDR', SecurityGroupIngress: [
  { IpProtocol: 'tcp', FromPort: 80, ToPort: 80, CidrIp: ref('AllowedClientCidr') },
  { 'Fn::If': ['UseHttps', { IpProtocol: 'tcp', FromPort: 443, ToPort: 443, CidrIp: ref('AllowedClientCidr') }, ref('AWS::NoValue')] },
] }, 'Limit the classroom endpoint to the student network.', ['Do not open SSH or database ports to clients.']);
r.AppSecurityGroup = resource('AWS::EC2::SecurityGroup', { VpcId: ref('Vpc'), GroupDescription: 'Only ALB can reach Beanstalk nginx', SecurityGroupIngress: [{ IpProtocol: 'tcp', FromPort: 80, ToPort: 80, SourceSecurityGroupId: ref('LoadBalancerSecurityGroup') }] }, 'Instance public addresses provide egress; ingress is through the ALB only.', ['No direct client ingress.']);
r.DatabaseSecurityGroup = resource('AWS::EC2::SecurityGroup', { VpcId: ref('Vpc'), GroupDescription: 'Only Beanstalk instances can reach PostgreSQL', SecurityGroupIngress: [{ IpProtocol: 'tcp', FromPort: 5432, ToPort: 5432, SourceSecurityGroupId: ref('AppSecurityGroup') }] }, 'Use a source security-group reference instead of changing instance IP ranges.', ['Never allow PostgreSQL ingress from a public CIDR.']);
r.DatabaseSubnets = resource('AWS::RDS::DBSubnetGroup', { DBSubnetGroupDescription: 'Private subnets for assignment PostgreSQL', SubnetIds: [ref('Private0'), ref('Private1')] }, 'Keep the database independent of the Beanstalk environment.');
r.DatabaseSecret = resource('AWS::SecretsManager::Secret', { Description: 'Assignment database credentials', GenerateSecretString: { SecretStringTemplate: '{"username":"tasksadmin"}', GenerateStringKey: 'password', PasswordLength: 40, ExcludePunctuation: true } }, 'Generate the database password without placing it in code or stack parameters.', ['Never output the SecretString.'], { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
r.ApiSecret = resource('AWS::SecretsManager::Secret', { Description: 'Assignment API key', GenerateSecretString: { PasswordLength: 48, ExcludePunctuation: true } }, 'Separate API authentication from database credentials.', ['Never output the SecretString.'], { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
r.Database = resource('AWS::RDS::DBInstance', {
  Engine: 'postgres', DBInstanceClass: 'db.t4g.micro', AllocatedStorage: '20', StorageType: 'gp3', StorageEncrypted: true,
  DBName: 'tasksdb', MasterUsername: sub('{{resolve:secretsmanager:${DatabaseSecret}:SecretString:username}}'), MasterUserPassword: sub('{{resolve:secretsmanager:${DatabaseSecret}:SecretString:password}}'),
  DBSubnetGroupName: ref('DatabaseSubnets'), VPCSecurityGroups: [ref('DatabaseSecurityGroup')], PubliclyAccessible: false,
  BackupRetentionPeriod: 7, MultiAZ: { 'Fn::If': ['UseMultiAZ', true, false] }, AutoMinorVersionUpgrade: true, CopyTagsToSnapshot: true,
  EnableCloudwatchLogsExports: ['postgresql'], Tags: [{ Key: 'Purpose', Value: 'DockerBackendAssignment' }],
}, 'Small managed PostgreSQL with backups; optional Multi-AZ costs more.', ['Private endpoint only; preserve data in a final snapshot on stack deletion.'], { DeletionPolicy: 'Snapshot', UpdateReplacePolicy: 'Snapshot' });
const trust = service => ({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }] });
const allow = (Action, Resource, extra = {}) => ({ Effect: 'Allow', Action, Resource, ...extra });
const envName = sub('${AWS::StackName}-web');
const appName = sub('${AWS::StackName}-api');
r.InstanceRole = resource('AWS::IAM::Role', {
  AssumeRolePolicyDocument: trust('ec2.amazonaws.com'), Policies: [{ PolicyName: 'ScopedBeanstalkInstance', PolicyDocument: { Version: '2012-10-17', Statement: [
    allow(['s3:GetObject'], [sub('arn:${AWS::Partition}:s3:::${SourceBucket}/*'), sub('arn:${AWS::Partition}:s3:::elasticbeanstalk-${AWS::Region}-${AWS::AccountId}/*')]),
    allow(['s3:ListBucket', 's3:GetBucketLocation'], [sub('arn:${AWS::Partition}:s3:::${SourceBucket}'), sub('arn:${AWS::Partition}:s3:::elasticbeanstalk-${AWS::Region}-${AWS::AccountId}')]),
    allow(['s3:PutObject'], sub('arn:${AWS::Partition}:s3:::elasticbeanstalk-${AWS::Region}-${AWS::AccountId}/resources/environments/logs/*')),
    allow(['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents', 'logs:DescribeLogStreams'], sub('arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/elasticbeanstalk/${AWS::StackName}-web/*:*')),
    allow(['logs:DescribeLogGroups'], '*'),
    allow(['elasticbeanstalk:PutInstanceStatistics'], [sub('arn:${AWS::Partition}:elasticbeanstalk:${AWS::Region}:${AWS::AccountId}:application/${AWS::StackName}-api'), sub('arn:${AWS::Partition}:elasticbeanstalk:${AWS::Region}:${AWS::AccountId}:environment/${AWS::StackName}-api/${AWS::StackName}-web')]),
    allow(['secretsmanager:GetSecretValue'], [ref('DatabaseSecret'), ref('ApiSecret')]),
  ] } }],
}, 'Permit only bundle downloads, environment logs/health, and the two named secrets.', ['No IAM administration, database management, or account-wide S3 access.']);
r.InstanceProfile = resource('AWS::IAM::InstanceProfile', { Roles: [ref('InstanceRole')] }, 'Attach the scoped runtime role to Beanstalk EC2 instances.');
r.ServiceRole = resource('AWS::IAM::Role', {
  AssumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'elasticbeanstalk.amazonaws.com' }, Action: 'sts:AssumeRole', Condition: { StringEquals: { 'sts:ExternalId': 'elasticbeanstalk' } } }] },
  ManagedPolicyArns: [sub('arn:${AWS::Partition}:iam::aws:policy/service-role/AWSElasticBeanstalkEnhancedHealth')],
}, 'Use the documented Beanstalk enhanced-health service role separately from application permissions.');
r.Application = resource('AWS::ElasticBeanstalk::Application', { ApplicationName: appName, Description: 'Task CRUD API assignment' }, 'Container application managed by Beanstalk.');
r.Version = resource('AWS::ElasticBeanstalk::ApplicationVersion', { ApplicationName: ref('Application'), SourceBundle: { S3Bucket: ref('SourceBucket'), S3Key: ref('SourceKey') } }, 'A ZIP containing a Dockerfile triggers a container build on the Docker platform.');
const opt = (Namespace, OptionName, Value) => ({ Namespace, OptionName, Value });
const opts = [
  opt('aws:elasticbeanstalk:environment', 'EnvironmentType', 'LoadBalanced'),
  opt('aws:elasticbeanstalk:environment', 'LoadBalancerType', 'application'),
  opt('aws:elasticbeanstalk:environment', 'ServiceRole', att('ServiceRole', 'Arn')),
  opt('aws:autoscaling:launchconfiguration', 'IamInstanceProfile', ref('InstanceProfile')),
  opt('aws:autoscaling:launchconfiguration', 'SecurityGroups', ref('AppSecurityGroup')),
  opt('aws:autoscaling:launchconfiguration', 'DisableDefaultEC2SecurityGroup', 'true'),
  opt('aws:autoscaling:launchconfiguration', 'DisableIMDSv1', 'true'),
  opt('aws:autoscaling:launchconfiguration', 'MonitoringInterval', '1 minute'),
  opt('aws:ec2:instances', 'InstanceTypes', 't3.small'),
  opt('aws:autoscaling:asg', 'MinSize', '1'), opt('aws:autoscaling:asg', 'MaxSize', '1'),
  opt('aws:ec2:vpc', 'VPCId', ref('Vpc')),
  opt('aws:ec2:vpc', 'Subnets', join([ref('Public0'), ref('Public1')])),
  opt('aws:ec2:vpc', 'ELBSubnets', join([ref('Public0'), ref('Public1')])),
  opt('aws:ec2:vpc', 'AssociatePublicIpAddress', 'true'),
  opt('aws:elbv2:loadbalancer', 'SecurityGroups', ref('LoadBalancerSecurityGroup')),
  opt('aws:elbv2:loadbalancer', 'ManagedSecurityGroup', ref('LoadBalancerSecurityGroup')),
  opt('aws:elasticbeanstalk:environment:process:default', 'HealthCheckPath', '/health'),
  opt('aws:elasticbeanstalk:environment:process:default', 'MatcherHTTPCode', '200'),
  opt('aws:elasticbeanstalk:command', 'DeploymentPolicy', 'AllAtOnce'),
  opt('aws:elasticbeanstalk:application:environment', 'DB_HOST', att('Database', 'Endpoint.Address')),
  opt('aws:elasticbeanstalk:application:environment', 'DB_NAME', 'tasksdb'),
  opt('aws:elasticbeanstalk:application:environment', 'DB_SSL', 'true'),
  opt('aws:elasticbeanstalk:application:environment', 'DEMO_MODE', ref('DemoMode')),
  opt('aws:elasticbeanstalk:application:environmentsecrets', 'DB_SECRET_JSON', ref('DatabaseSecret')),
  opt('aws:elasticbeanstalk:application:environmentsecrets', 'API_KEY', ref('ApiSecret')),
  { 'Fn::If': ['UseHttps', opt('aws:elbv2:listener:443', 'ListenerEnabled', 'true'), ref('AWS::NoValue')] },
  { 'Fn::If': ['UseHttps', opt('aws:elbv2:listener:443', 'Protocol', 'HTTPS'), ref('AWS::NoValue')] },
  { 'Fn::If': ['UseHttps', opt('aws:elbv2:listener:443', 'SSLCertificateArns', ref('CertificateArn')), ref('AWS::NoValue')] },
  { 'Fn::If': ['UseHttps', opt('aws:elbv2:listener:default', 'ListenerEnabled', 'false'), ref('AWS::NoValue')] },
];
r.Environment = resource('AWS::ElasticBeanstalk::Environment', { ApplicationName: ref('Application'), EnvironmentName: envName, VersionLabel: ref('Version'), SolutionStackName: ref('SolutionStack'), Tier: { Name: 'WebServer', Type: 'Standard', Version: '1.0' }, OptionSettings: opts }, 'One small web instance behind an ALB for a short-lived classroom demo.', ['Use a current Docker AL2023 platform with native secrets support.', 'Never attach the database lifecycle to Beanstalk.'], { DependsOn: ['InternetRoute', 'PublicAssociation0', 'PublicAssociation1'] });
template.Outputs = {
  EnvironmentName: { Description: 'Beanstalk environment', Value: ref('Environment') },
  ApplicationName: { Description: 'Beanstalk application', Value: ref('Application') },
  HttpUrl: { Description: 'HTTP demo only; use a custom domain plus ACM for HTTPS', Value: sub('http://${Environment.EndpointURL}') },
  DatabaseId: { Description: 'RDS identifier', Value: ref('Database') },
  DatabaseEndpoint: { Description: 'Private RDS hostname', Value: att('Database', 'Endpoint.Address') },
  DatabaseSecurityGroup: { Description: 'PostgreSQL ingress security group', Value: ref('DatabaseSecurityGroup') },
  AppSecurityGroup: { Description: 'Source security group authorized for PostgreSQL', Value: ref('AppSecurityGroup') },
  InstanceRole: { Description: 'Scoped EC2 runtime role', Value: ref('InstanceRole') },
  ApiSecretArn: { Description: 'ARN only; retrieve API key locally and do not record it', Value: ref('ApiSecret') },
};
const dir = path.join(__dirname, '..', 'infra');
fs.mkdirSync(dir, { recursive: true });
for (const [name, value] of Object.entries({ bootstrap, main: template })) {
  const data = JSON.stringify(value, null, 2) + '\n';
  if (Buffer.byteLength(data) > 51200) throw new Error('Template exceeds inline size limit');
  fs.writeFileSync(path.join(dir, name + '.json'), data);
  console.log(`${name}.json: ${Buffer.byteLength(data)} bytes, ${Object.keys(value.Resources).length} resources`);
}
