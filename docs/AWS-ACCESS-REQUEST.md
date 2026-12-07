# AWS deployment access needed

The configured deployment region is **us-east-2**. The CLI credentials available during preparation did not have the deployment permissions listed below. Account IDs and local identity details are deliberately omitted from this shareable repository.

The CLI returned explicit access denials for:

- `ec2:DescribeAvailabilityZones`
- `rds:DescribeDBInstances`
- `cloudformation:ListStacks`
- `cloudformation:ValidateTemplate`
- IAM user-policy inspection

CLI Elastic Beanstalk platform discovery returned an empty platform list. A separate signed-in browser session could view existing Beanstalk and RDS resources; CLI and browser permissions must therefore be assessed separately. Changing local application code will not resolve CLI identity-policy restrictions.

Provide an authorized deployment role/profile for Elastic Beanstalk Docker, private RDS PostgreSQL and the supporting VPC, security groups, IAM instance/service roles, S3 deployment storage, Secrets Manager, and CloudWatch/Logs/SNS/KMS monitoring. The exact resources are declared in `infra/bootstrap.json`, `infra/main.json` and the monitoring generator. Keep this deployment role separate from the restricted runtime instance role. Scope `iam:PassRole` to the intended application/service roles and services.

An administrator/instructor can review those files to authorize the required resource operations. Do not paste access keys or passwords into this chat or commit them. Prefer temporary role/profile credentials. If this is a restricted school account, ask the instructor which lab role, account, or region supports this assignment.

After access is configured, run `node scripts/deploy.js` for read-only preflight. It prints the selected account and principal and stops before provisioning when its initial checks fail. A successful preflight is not proof of every provisioning permission; CloudFormation still needs to authorize resource creation.
