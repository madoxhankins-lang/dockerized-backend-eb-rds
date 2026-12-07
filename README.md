# Dockerized Tasks API: Elastic Beanstalk + RDS

This repository improves the supplied Express/PostgreSQL task API and provides a repeatable AWS deployment. The application image uses Node 24, a lockfile install, a non-root runtime, port 3000, health checks, bounded database queries, parameterized SQL, and graceful shutdown.

**Current status:** Deployed to AWS Elastic Beanstalk with private RDS PostgreSQL. The application and monitoring CloudFormation stacks completed successfully, and all 13 live integration checks passed with verified database TLS. [Open the live API](http://tasks-assignment-web.eba-qmyhgb3u.us-east-2.elasticbeanstalk.com/) (HTTP classroom demo restricted to the configured client IP). See [verification results](docs/VERIFICATION.md). Alarm breach demonstrations and the required video remain to be completed.

## Run locally (PowerShell)

```powershell
Copy-Item .env.example .env
docker compose up -d --build --wait
$env:API_KEY='local-only-key-at-least-24-characters'
npm ci
npm test
npm run test:integration
```

Only the API is published, at `http://localhost:3000`. PostgreSQL is accessible only inside the Compose network. `.env.example` contains disposable local credentials; replace them for your own use. Never commit `.env`.

## Deploy to AWS

Use a permitted AWS profile in a region offering Elastic Beanstalk Docker and RDS PostgreSQL. This creates billable resources, including EC2, an ALB, RDS, storage, public IPv4 addresses, Secrets Manager, CloudWatch and an optional monitoring KMS key. Multi-AZ is off by default to limit classroom costs. Deployment normally takes several minutes; completion time depends on AWS.

The deploying identity needs CloudFormation stack/change-set operations and permissions to provision the services in `infra/main.json` and `infra/bootstrap.json`: EC2/VPC/subnets/routes/security groups, Elastic Beanstalk, Auto Scaling, ELBv2, RDS, Secrets Manager, S3, IAM roles/instance profiles/policies and narrowly scoped `iam:PassRole`. Monitoring additionally uses CloudWatch, Logs, SNS and KMS. An account administrator or instructor must grant an appropriate deployment role; the application runtime role is deliberately much narrower.

```powershell
# Optional: select a profile that an account administrator has authorized.
$env:AWS_PROFILE='your-authorized-profile'
$env:AWS_REGION='us-east-2'
$env:STACK_NAME='tasks-assignment'
node scripts/generate-templates.js
powershell -NoProfile -File scripts/build-bundle.ps1
node scripts/deploy.js                 # read-only preflight
node scripts/deploy.js --deploy        # provision the source bucket and application
node scripts/monitoring.js             # generate and review monitoring template
node scripts/monitoring.js --deploy
```

The bundle path defaults to `../backend-api-deploy.zip`. The ZIP contains `Dockerfile`, source, package files, certificates, and `.ebextensions` at its root. It excludes `.env`, local PostgreSQL, and `node_modules`. Beanstalk pulls the Node base image and builds the Dockerfile on its EC2 host. A `Dockerrun.aws.json` is unnecessary for this Dockerfile-based deployment; this follows [AWS's Docker deployment instructions](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/single-container-docker-configuration.html).

For a prebuilt-image workflow, publish the image to a registry and replace the source build with a `Dockerrun.aws.json` v1 pointing to that image; ECR then also requires scoped image-pull permissions. The submitted implementation uses the simpler documented Dockerfile workflow.

## Architecture and security

```mermaid
flowchart LR
  Client[Allowed client IPv4 /32] --> ALB[Application Load Balancer]
  ALB --> Nginx[Beanstalk nginx :80]
  Nginx --> API[Non-root Docker API :3000]
  API -->|Verified TLS :5432| RDS[(Private RDS PostgreSQL)]
  SM[Secrets Manager] -->|Native Beanstalk secret injection| API
  API --> Logs[CloudWatch Logs]
  ALB --> Metrics[CloudWatch metrics and alarms]
  RDS --> Metrics
  Logs --> Metrics
  Metrics --> SNS[Encrypted SNS topic]
```

The VPC has two public subnets and two private database subnets in different availability zones. The public tier has an internet gateway for image/platform downloads, avoiding a NAT gateway for this lab. The private tier has only local VPC routing. RDS is encrypted, not publicly accessible, and backed up for seven days. Set `$env:MULTI_AZ='true'` before deployment to enable Multi-AZ.

The ALB accepts requests only from `AllowedClientCidr`, automatically set to your public IPv4 `/32` unless overridden. The instance security group accepts port 80 only from the ALB security group. The RDS security group accepts port 5432 only from the application security group. Security-group references continue working when instance IPs change. SSH and direct client access to the instances are not enabled. IMDSv1 is disabled.

The default classroom endpoint is **HTTP**, restricted to your client CIDR. It is suitable only for a short, disposable demonstration with non-sensitive task data and a disposable API key. For HTTPS, provide a same-region ACM certificate via `$env:CERTIFICATE_ARN`, configure a custom DNS name to the ALB, and use that name when testing. HTTPS configuration disables the HTTP listener. Never use real credentials or sensitive data over HTTP. If your public IP changes, redeploy with the updated CIDR.

The API requires `x-api-key` on every endpoint except `/` and `/health`. Secrets Manager generates separate database and API credentials. Beanstalk injects their values through its [native secret environment integration](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/AWSHowTo.secrets.env-vars.html); no application AWS SDK or embedded access keys are needed. RDS connections verify the AWS certificate bundle, following [AWS RDS TLS guidance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html).

The instance IAM role can read this deployment's source bundle, write environment logs and health data, and read exactly two secret ARNs. `logs:DescribeLogGroups` uses `Resource: *` because it lists groups; data-writing actions are scoped to this environment. The service role uses AWS's enhanced-health policy and an external-ID trust condition. EC2 trust intentionally uses the documented instance-role service principal, which does not support ordinary service `SourceArn` protections in the same way as many other services.

For a production service, provision a separate PostgreSQL application login with only task-table permissions, use versioned migrations, add API rate limits and individual identity authentication, enable HTTPS and multiple web instances, and use a tested secret-rotation procedure. This classroom version uses the generated database owner to create the task table at startup. Generated secrets do not rotate automatically; changing credentials requires coordinating the RDS password and a Beanstalk secret refresh. Do not rotate only the stored secret.

If adding AWS SDK calls later, use static IAM analysis rather than guessing permissions. For example, after installing the official IAM Policy Autopilot tool:

```powershell
uvx iam-policy-autopilot@latest generate-policies C:\absolute\path\to\aws-calling-file.js --region us-east-2 --account YOUR_ACCOUNT_ID --pretty
```

No runtime AWS SDK calls are present in this API; the platform role supports Beanstalk itself.

## Monitoring and alarms

`.ebextensions/01-logging.config` enables seven-day application/platform and enhanced-health log streaming. Docker stdout is streamed from `/var/log/eb-docker/containers/eb-current-app/stdouterr.log`, as listed in [AWS's platform log table](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/AWSHowTo.cloudwatchlogs.html).

After deployment, `scripts/monitoring.js` discovers the live ASG, ALB, database ID, and Docker log group and generates a separate monitoring stack. Rerun it if the environment or load balancer is replaced.

If deploying through the AWS console with separate CLI permissions, set `MONITORING_INVENTORY` to a local JSON file containing console-verified identifiers: `outputs` (with `EnvironmentName` and `DatabaseId`), `autoScalingGroup`, `loadBalancerName`, `loadBalancerDimension` (the ARN suffix starting with `app/`), and `stdoutLogGroup`. Running `node scripts/monitoring.js` then generates the template without AWS API discovery calls. Upload the generated template through CloudFormation. Do not place secret values in this inventory file. The generated monitoring template is excluded from Git because it contains deployment-specific identifiers.

| Alarm | Metric | Trigger |
| --- | --- | --- |
| HighCPU | EC2 CPUUtilization, ASG dimension | Average over 70% for five consecutive 60-second periods |
| Api5xx | ALB HTTPCode_Target_5XX_Count | At least one target 5XX in a minute |
| LoadBalancer5xx | ALB HTTPCode_ELB_5XX_Count | At least one load-balancer 5XX in a minute |
| DatabaseConnectionFailures | Custom metric from `db_connection_failure` log events | At least one observed connection failure in a minute |

Missing metric samples are treated as non-breaching. A healthy liveness route does not prove database availability; use `/db-check`. The dashboard includes API p95 response time, CPU, 5XX errors, application-observed connection failures, RDS active connections/CPU, and RDS read/write latency. RDS `DatabaseConnections` measures open connections, so it is not used as a substitute for a connection-failure alarm.

Alarm and recovery actions publish to an encrypted SNS topic. In the SNS console, subscribe **your own** email address to the monitoring stack's `AlarmTopicArn` and confirm the email before recording alert delivery. Topic creation alone does not deliver an email.

## Test the deployed environment

Get `HttpUrl` and `ApiSecretArn` from the application stack outputs. Retrieve the API key directly into a shell variable without printing it:

```powershell
$apiSecretArn = aws cloudformation describe-stacks --stack-name tasks-assignment --region us-east-2 --query "Stacks[0].Outputs[?OutputKey=='ApiSecretArn'].OutputValue | [0]" --output text
$env:API_KEY = aws secretsmanager get-secret-value --secret-id $apiSecretArn --region us-east-2 --query SecretString --output text
$env:BASE_URL = 'http://YOUR-BEANSTALK-HOSTNAME' # or your HTTPS custom domain
$env:EXPECT_DB_TLS = 'true'
npm run test:integration
```

`/db-check` must show `connected: true`, database `tasksdb`, a live database timestamp, and `tls: true`. The smoke test creates, reads, updates and deletes a uniquely identified task. The list endpoint returns up to 100 tasks; use a fresh classroom database for the demonstration.

Use [the video checklist](docs/VIDEO-CHECKLIST.md) for the required recording, alarm demonstrations, and submission text. Build the complete submission ZIP with `powershell -NoProfile -File scripts/build-source.ps1`; it defaults to `../backend-api-source.zip`. Keep that separate from the smaller Beanstalk deployment bundle.

## Cleanup after grading

Do not delete resources until the video is recorded and your instructor no longer needs the endpoint. Delete the monitoring stack first, then the application stack using CloudFormation. Wait for deletion to complete before deleting the source stack.

The database deletion creates a final snapshot. The source bucket, generated secrets, and notification KMS key are retained deliberately. These can continue to incur charges after stacks are deleted. Review and explicitly remove the final RDS snapshot, all S3 object versions and the retained bucket, and retained secrets when no longer needed. Schedule deletion of the retained KMS key only after its encrypted notifications are no longer needed. Beanstalk-created resources and PostgreSQL log groups should also be checked for leftovers. Stopping RDS alone is not permanent cleanup.

Local cleanup: `docker compose down` stops the containers and retains database data. Only use `docker compose down --volumes` when you intend to erase the disposable local database.
