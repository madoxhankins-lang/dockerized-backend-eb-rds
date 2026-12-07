# Verification record

Verified locally on December 6, 2026 (America/Chicago).

| Check | Result |
| --- | --- |
| Dependency installation / audit | Installed successfully; npm reported zero known vulnerabilities at the time of installation |
| Node tests | 2 tests passed: auth/input rejection before DB calls; generic connection-error response without secret leakage |
| Docker production image | Built successfully from Node 24 Alpine with `npm ci --omit=dev` |
| Container runtime identity | uid 1000 (`node`), non-root |
| Docker health | API and PostgreSQL containers reported healthy |
| Local HTTP integration | All 13 checks passed, including live PostgreSQL create/read/update/delete, missing/wrong keys, bad input, and not-found behavior |
| Controlled error routes | Authenticated API error returned 500; refused database demonstration returned 503 and logged `db_connection_failure` |
| Local database TLS | Disabled for local PostgreSQL only; no claim of verified RDS TLS yet |
| Infrastructure JSON generation | Bootstrap: 2 resources; application: 27 resources; both under the inline CloudFormation size limit |
| CloudFormation local schema validation | cfn-lint 1.61.0: 0 errors, 0 warnings, 0 informational messages for bootstrap, application, and an offline generated monitoring fixture |
| Selected infrastructure security checks | cfn-guard 3.4.0: 0 violations across six official AWS registry checks; non-applicable resource types skipped normally |
| AWS service-side template validation | Blocked: `cloudformation:ValidateTemplate` denied |
| AWS deployment preflight | Blocked: `ec2:DescribeAvailabilityZones` denied |
| Live RDS / Beanstalk / CloudWatch testing | Not performed; cloud deployment blocked |
| Video | Not created or submitted |

The configured CLI region was `us-east-2`. Read-only EC2, RDS, CloudFormation and IAM queries were denied by the CLI identity policy; CLI Elastic Beanstalk platform discovery returned no available platforms. A later browser inspection could view an existing healthy Docker Beanstalk environment and an existing RDS PostgreSQL instance. These pre-existing resources do not prove this repository's new version has been deployed. No new AWS infrastructure has been created from these templates yet. Browser template upload was attempted but the file-picker flow timed out.

The validators were run after user approval, without installing them globally. cfn-lint ran in a disposable Python container; cfn-guard was downloaded from its official 3.4.0 GitHub release, and its SHA-256 matched the published release asset digest. The six security rules are included with their pinned upstream commit and license in `infra/guard-rules`.

The monitoring schema check used explicit offline sample ASG/ALB/log identifiers to exercise template generation. No monitoring resources were deployed, and this does not validate real metric availability, log ingestion, alarm transitions, or SNS delivery. The Guard subset does not cover every monitoring resource or establish comprehensive compliance.

Next: have the account administrator/instructor provide a role authorized to deploy the resources described in the README, or select another authorized AWS profile. See [AWS access request](AWS-ACCESS-REQUEST.md). Then run deployment, regenerate monitoring from live resources, verify remote tests and alarms, and record the required video. Local passing tests do not replace these checks.
